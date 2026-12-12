const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHmac, createHash, generateKeyPairSync, createPublicKey, diffieHellman, webcrypto } = require("node:crypto");
const test = require("node:test");
const vm = require("node:vm");

const serverId = "fedcba9876543210fedcba9876543210";
const secret = (value, role, seq) => createHmac("sha256", Buffer.from(value, "hex"))
  .update("ps5-discovery-v1|" + role + "|" + seq).digest("hex");

function network({ wrongFirst = false, samsungFallback = false, handshakeDelay = 0, inputDelay = 1000 } = {}) {
  const settings = new Map([["tabletIp", "192.168.1.3"]]);
  const statuses = [];
  const contacts = [];
  const connections = [];
  const failures = [];
  let serverAddress = "192.168.1.3", serverKey;
  let timerId = 0, now = 0;
  const timers = new Map();
  const queue = (fn, delay = 0) => { timers.set(++timerId, { fn, at: now + delay }); return timerId; };
  const root = {
    crypto: webcrypto,
    setTimeout: queue,
    clearTimeout: (id) => timers.delete(id),
    tizen: { systeminfo: { getPropertyValue(_name, done) {
      done(samsungFallback ? {ipAddress: "192.168.1.2", subnetMask: "0.0.0.0", status: "DISCONNECTED"} :
        {ipAddress: "192.168.1.2", subnetMask: "255.255.255.248"});
    } } },
    webapis: samsungFallback ? {network: {getIp: () => "192.168.1.2", getSubnetMask: () => "255.255.255.248"}} : undefined,
    WebSocket: function (url) {
      const host = new URL(url).hostname;
      contacts.push(host);
      let closed = false, seq, key, request, serverPublic, ephemeral;
      const receive = (packet) => queue(() => { if (!closed && this.onmessage) this.onmessage({ data: JSON.stringify(packet) }); });
      this.close = () => { closed = true; };
      this.send = (text) => {
        const msg = JSON.parse(text);
        if (msg.type === "discover") {
          request = msg;
          const nonce = "0".repeat(32);
          seq = [serverId, msg.tvId, msg.nonce, nonce, host, 8787].join("|");
          if (msg.pair) {
            assert.equal(msg.version, 2);
            assert(!statuses.some(line => line.includes("Kod ")));
            ephemeral = generateKeyPairSync("x25519");
            serverPublic = ephemeral.publicKey.export({format:"der", type:"spki"}).subarray(-32).toString("hex");
            receive({type:"offer", serverId, nonce, host, port:8787, publicKey:serverPublic});
          } else {
            key = host === serverAddress ? serverKey : "f".repeat(32);
            receive({type:"challenge",serverId,nonce,host,port:8787,proof:secret(key,"server",seq)});
          }
        } else if (msg.type === "reveal") {
          assert.equal(createHash("sha256").update(["ps5-tv-pair-v2",request.tvId,request.nonce,msg.publicKey,msg.salt].join("|")).digest("hex"), request.commit);
          const pub = createPublicKey({key:Buffer.from("302a300506032b656e032100"+msg.publicKey,"hex"),format:"der",type:"spki"});
          const shared = diffieHellman({privateKey:ephemeral.privateKey,publicKey:pub}).toString("hex");
          const ctx = [seq,request.commit,serverPublic,msg.publicKey,msg.salt].join("|");
          key = secret(shared,"pair-key",ctx).slice(0,32);
          const expected = String(parseInt(secret(shared,"pair-code",ctx).slice(0,12),16)%1000000).padStart(6,"0");
          receive({type:"pending",version:2});
          queue(() => {
            if (closed) return;
            const code = statuses.at(-1).match(/Kod (\d{3}) (\d{3})$/);
            assert(code);
            assert.equal(code[1]+code[2],expected);
            if (wrongFirst) return this.onclose();
            receive({type:"challenge",serverId,nonce:"0".repeat(32),host,port:8787,proof:secret(key,"server",seq)});
          }, inputDelay);
        } else {
          assert.equal(msg.proof, secret(key, "tv", seq));
          serverKey = key;
          receive({type: "accepted", proof: secret(key, "accepted", seq)});
        }
      };
      queue(() => {
        if (!closed && (host === serverAddress || (host === "192.168.1.3" && serverKey))) this.onopen();
        else if (!closed) this.onerror();
      }, handshakeDelay);
    },
  };
  const context = vm.createContext({window: root, self: root});
  for (const file of ["vendor/sha256.min.js", "vendor/nacl-fast.min.js", "device-discovery.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../Ps5AltyaziTV/js", file), "utf8"), context);
  }
  const start = () => new root.Ps5DeviceDiscovery({
    read: (key) => settings.get(key),
    write: (key, value) => settings.set(key, value),
    status: (value) => statuses.push(value),
    failed: (enroll) => failures.push(enroll),
    connected: (host, port) => connections.push([host, port]),
  });
  const run = () => {
    for (let i = 0; timers.size && i < 100; i++) {
      const [id, {fn, at}] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      timers.delete(id);
      now = at;
      fn();
    }
    assert.equal(timers.size, 0);
  };
  return { contacts, connections, failures, start, run, move: (address) => { serverAddress = address; } };
}

test("pairs with mutual proofs, reloads the saved identity, and finds a changed Android address", () => {
  const lan = network();
  const discovery = lan.start();
  assert.equal(discovery.search(false), false);
  assert.equal(discovery.search(true), true);
  lan.run();
  assert.deepEqual(lan.connections, [["192.168.1.3", 8787]]);
  assert.equal(lan.contacts[0], "192.168.1.3");
  assert(lan.contacts.every(host => /^192\.168\.1\.[1-6]$/.test(host)));
  lan.move("192.168.1.5");
  const restarted = lan.start();
  assert.equal(restarted.saved(), true);
  restarted.search(false);
  lan.run();
  assert.deepEqual(lan.connections, [["192.168.1.3", 8787], ["192.168.1.5", 8787]]);
  assert.deepEqual(lan.failures, []);
});

test("rejects a peer without the pairing code and leaves manual connection available", () => {
  const lan = network({ wrongFirst: true });
  const discovery = lan.start();
  discovery.search(true);
  lan.run();
  assert.equal(discovery.saved(), false);
  assert.deepEqual(lan.failures, [true]);
  assert.deepEqual(lan.connections, []);
});

test("uses the configured Samsung network when SystemInfo is stale and tolerates a TCP retransmit", () => {
  const lan = network({samsungFallback: true, handshakeDelay: 1100});
  lan.start().search(true);
  lan.run();
  lan.move("192.168.1.5");
  lan.start().search(false);
  lan.run();
  assert.deepEqual(lan.connections, [["192.168.1.3", 8787], ["192.168.1.5", 8787]]);
});

test("a two-minute entry succeeds and an expired code cannot pair", () => {
  for (const [inputDelay, paired] of [[120000, true], [181000, false]]) {
    const lan = network({inputDelay});
    const discovery = lan.start();
    discovery.search(true);
    lan.run();
    assert.equal(discovery.saved(), paired);
  }
});

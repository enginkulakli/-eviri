// Runs in Android CI against its production discovery WebSocket server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const os = require("node:os");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const readline = require("node:readline");
const ip = Object.values(os.networkInterfaces()).flat().find(n => n.family === "IPv4" && !n.internal).address;
const child = spawn("java", ["-cp", process.argv[2], "PairingInteropKt"], {stdio:["pipe","pipe","inherit"]});
const lines = readline.createInterface({input:child.stdout});
const output = lines[Symbol.asyncIterator]();
async function exercise() {
  const startup = await output.next();
  const port = Number(startup.value);
  assert(port > 0);
  const settings = new Map([["tabletIp",ip]]);
  const root = {
    crypto:require("node:crypto").webcrypto, setTimeout, clearTimeout,
    WebSocket: function(url) {
      assert.equal(new URL(url).hostname, ip);
      return new WebSocket(url.replace(":8790/", ":"+port+"/"));
    }
  };
  const context = vm.createContext({window:root,self:root});
  for (const file of ["vendor/sha256.min.js","vendor/nacl-fast.min.js","device-discovery.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,"../Ps5AltyaziTV/js",file),"utf8"),context);
  }
  async function attempt(mode) {
    let codes = 0;
    const outcome = await new Promise((resolve,reject) => {
      const discovery = new root.Ps5DeviceDiscovery({
        read:k => settings.get(k), write:(k,v) => settings.set(k,v),
        status:msg => {
          const code = /Kod (\d{3}) (\d{3})$/.exec(msg);
          if (!code) return;
          codes++;
          const actual = code[1]+code[2];
          const entered = mode === "wrong" ? String((Number(actual)+1)%1000000).padStart(6,"0") : actual;
          child.stdin.write(entered+"\n");
        },
        connected:(host,port) => host === ip && port === 8787 ? resolve(true) : reject(Error("Unexpected address")),
        failed:() => resolve(false)
      });
      if (!discovery.search(mode !== "resume")) reject(Error("Discovery did not start"));
    });
    assert.equal(codes,mode === "resume" ? 0 : 1);
    assert.equal(outcome,mode !== "wrong");
  }
  await attempt("wrong");
  assert(!settings.has("deviceDiscoveryPair"));
  await attempt("pair");
  await attempt("resume");
  console.log("TV/Android WebSocket interop passed: wrong PIN, enrollment, saved-key reconnect");
}
const timeout = setTimeout(() => { child.kill(); process.exit(1); },30000);
exercise().catch(e => {console.error(e);process.exitCode=1;}).finally(() => {clearTimeout(timeout);child.stdin.end();});

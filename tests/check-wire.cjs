const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const path = require("node:path");
const message = JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
assert.equal(message.blocks.length,3);
function apply(script) {
  const window={};
  vm.runInNewContext(fs.readFileSync(script,"utf8"),{window});
  const layer={clientWidth:1920,clientHeight:1080,children:[],appendChild(c){this.children.push(c);},
    ownerDocument:{createElement(){return {style:{},textContent:"",offsetHeight:26,scrollHeight:26,scrollWidth:40};}}};
  const overlay=new window.Ps5TextOverlay(layer,{setTimeout(){},clearTimeout(){}});
  assert.ok(overlay.update(message));
  assert.equal(layer.children.length,3);
  return layer.children;
}
const boxes=apply(path.join(__dirname,"../Ps5AltyaziTV/js/text-overlay.js"));
assert.ok(boxes.every(n=>n.className==="text-box chat"));
assert.equal(boxes[0].style.textAlign,"left");
assert.equal(boxes[1].style.textAlign,"left");
assert.ok(parseFloat(boxes[1].style.left)>parseFloat(boxes[0].style.left));
const end = Math.max(...message.blocks.map(b=>b.x+b.w));
assert.ok(boxes.every(b=>parseFloat(b.style.left) > (1920-1620)/2+1620*end));
assert.equal(boxes[1].style.backgroundColor,"#0040bb");
assert.ok(apply(process.argv[3]).every(n=>n.className==="text-box outline"));
console.log("Kotlin bubble payload accepted by Tizen 3.2.2 and 3.3.2");

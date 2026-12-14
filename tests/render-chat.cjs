// Browser test and synthetic comparison. No video frames or game assets are uploaded.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {execFileSync} = require("node:child_process");
(async () => {
  const browser = await chromium.launch({executablePath:execFileSync("which",["google-chrome"],{encoding:"utf8"}).trim()});
  try {
    fs.mkdirSync("previews",{recursive:true});
    for (const [width,height] of [[1280,720],[1920,1080],[1280,960]]) {
      const page = await browser.newPage({viewport:{width,height}});
      await page.setContent('<div id="scene"><div id="phone"><strong>Mira</strong><hr>Bugün</div></div><div id="textOverlay"></div>');
      await page.addStyleTag({path:"Ps5AltyaziTV/css/style.css"});
      await page.addStyleTag({content:
        '#scene {position:absolute; inset:0; background:linear-gradient(140deg,#16263e,#35485c 40%,#102239)}' +
        '#phone {position:absolute; background:#f4f6fa; border-radius:22px; box-shadow:0 0 0 10px #101722; color:#374455;text-align:center;padding-top:2%;font:18px Arial}' +
        '.source {position:absolute; border-radius:9px; font-family:Arial; overflow:hidden; padding:3px; line-height:1.12}'});
      await page.addScriptTag({path:"Ps5AltyaziTV/js/text-overlay.js"});
      const data = await page.evaluate(() => {
        const area = {w:innerWidth,h:innerWidth*9/16,y:(innerHeight-innerWidth*9/16)/2};
        const scene=document.getElementById("scene");
        function place(el,x,y,w,h) {
          Object.assign(el.style,{left:x*area.w+"px",top:(area.y+y*area.h)+"px",width:w*area.w+"px",height:h*area.h+"px"});
        }
        place(document.getElementById("phone"),.39,.09,.22,.82);
        const messages=[
          ["I can't believe you're selling that house!", "O evi satacağına inanamıyorum!", .405,.31,.152,.09,0xdde1e8,"left"],
          ["You don't want me to mess with it?", "O işe karışmamı istemiyor musun?",.442,.43,.153,.09,0x0862cf,"right"],
          ["Nobody lives there anymore.", "Artık orada kimse yaşamıyor.",.445,.55,.150,.089,0x0862cf,"right"]
        ];
        window.sample={frameWidth:1920,frameHeight:1080,blocks:messages.map(([src,text,x,y,w,h,rgb,align],i)=>{
          const el=document.createElement("div");
          el.className="source";el.textContent=src;
          Object.assign(el.style,{color:i?"white":"black",backgroundColor:"#"+rgb.toString(16).padStart(6,"0"),fontSize:area.h*.023+"px"});
          place(el,x,y,w,h);scene.appendChild(el);
          return {id:String(i),text,x,y,w,h,ttlMs:14000,bubble:{v:1,rgb,align,lines:2}};
        })};
        return area;
      });
      const prefix="previews/"+width+"x"+height;
      await page.screenshot({path:prefix+"-source.png"});
      await page.evaluate(() => {
        window.overlay=new Ps5TextOverlay(document.getElementById("textOverlay"),window);
        overlay.update(sample);
      });
      await page.screenshot({path:prefix+"-turkish.png"});
      const results=await page.evaluate(area=>{
        const layer=document.getElementById("textOverlay");
        const nodes=Array.from(layer.children);
        function check(ok,msg) {if(!ok)throw Error(msg);}
        check(nodes.length===3,"missing boxes");
        nodes.forEach((node,i)=>{
          const r=node.getBoundingClientRect(), b=sample.blocks[i];
          check(r.x>=0 && r.right < document.getElementById("phone").getBoundingClientRect().left-10,"must stay left of phone");
          check(Math.abs(r.y-area.y-b.y*area.h)<=1,"lost vertical anchor");
          check(r.width<=b.w*area.w*1.1+1 && r.height<=b.h*area.h+.01,"grew");
          check(node.scrollHeight<=node.clientHeight && node.scrollWidth<=node.clientWidth && node.textContent===b.text,"clipped ordinary text");
          check(node.style.textAlign==="left","paragraph direction");
          check(getComputedStyle(node).color===(i?"rgb(255, 255, 255)":"rgb(0, 0, 0)"),"contrast");
        });
        const bounds = n => n.getBoundingClientRect();
        check(bounds(nodes[0]).left < bounds(nodes[1]).left && bounds(nodes[1]).right===bounds(nodes[2]).right,"incoming/outgoing stagger");
        const observer=new MutationObserver(()=>{});
        observer.observe(layer,{childList:true,subtree:true,attributes:true,characterData:true});
        for(let ms=0;ms<60000;ms+=500) overlay.update(JSON.parse(JSON.stringify(sample)));
        check(observer.takeRecords().length===0,"unexpected DOM writes");
        const right = bounds(nodes[1]).right;
        sample.blocks.shift();sample.blocks[0].y-=.1;
        sample.blocks.push({...sample.blocks[1],id:"new",text:"İ".repeat(650),y:.68});
        overlay.update(sample);
        check(!nodes[0].parentNode && layer.children[0]===nodes[1],"scroll reconciliation");
        check(Math.abs(nodes[1].getBoundingClientRect().y-area.y-.33*area.h)<=1,"scroll anchor");
        check(bounds(nodes[1]).right===right,"side column jumped while scrolling");
        const long=layer.lastChild;
        check(long.textContent==="İ".repeat(650) && long.scrollWidth<=long.clientWidth && long.scrollHeight<=long.clientHeight,"overflow");
        const plain={...sample.blocks[0],text:"Hatırlatıcılar",x:.43,w:.14,y:.22};
        delete plain.bubble;
        overlay.update({...sample,phone:true,blocks:[plain]});
        check(bounds(nodes[1]).right < .39*area.w && nodes[1].textContent===plain.text,"unboxed notification covered phone");
        const list=Array.from({length:6},(_,i)=>({...plain,id:String(i),x:.42,y:.18+i*.096,w:.17,h:.085,text:"Mesaj "+i}));
        overlay.update({...sample,phone:true,blocks:list});
        check(Array.from(layer.children).every(n=>bounds(n).right<.39*area.w),"list covered phone");
        const five = list.slice(0,5).map((b,i)=>({...b,y:.21+i*.069,h:.09,
          text:i===1?"Bu akşam hep birlikte istasyona gideceğiz. Oraya varmadan beni mutlaka ara, seni bekleyeceğim.":"Buluşma yeri "+i}));
        overlay.update({...sample,phone:true,blocks:five});
        const stable=Array.from(layer.children);
        stable.forEach(n=>{
          const r=bounds(n), b=five.find(b=>b.text===n.textContent);
          check(b && Math.abs(r.top-area.y-b.y*area.h)<=1 && r.bottom<=area.y+(b.y+(b===five[4]?b.h:.069))*area.h+1,"downward drift "+JSON.stringify([n.textContent,r.top,r.bottom,area,b]));
          check(r.left>=0 && r.right<.39*area.w && n.scrollWidth<=n.clientWidth && n.scrollHeight<=n.clientHeight,"long row clipped");
        });
        observer.takeRecords();
        for(let ms=0;ms<60000;ms+=500) {
          if (ms%5000===0) check(overlay.renewPhone(14000,5),"heartbeat");
          overlay.update({...sample,phone:true,blocks:five.map(b=>({...b}))});
        }
        check(!observer.takeRecords().length,"five stationary messages redrawn");
        const changed=five.map((b,i)=>i===2?{...b,text:"Yola çıktım."}:b);
        overlay.update({...sample,phone:true,blocks:changed});
        check(observer.takeRecords().every(r=>r.target.textContent==="Yola çıktım."),"unchanged sibling redrawn");
        const shifted=list.map(b=>({...b,x:.04}));
        overlay.update({...sample,phone:true,blocks:shifted});
        check(Array.from(layer.children).every(n=>bounds(n).left>.24*area.w && bounds(n).right<=area.w),"no room on left");
        overlay.update({...sample,phone:true,blocks:shifted.map(b=>({...b,y:.92,h:.11}))});
        const packed=Array.from(layer.children).map(bounds).sort((a,b)=>a.y-b.y);
        check(packed[0].y>=area.y && packed[5].bottom<=area.y+area.h && packed.slice(1).every((r,i)=>r.top>packed[i].bottom),"bottom collision");
        const reused=layer.firstChild;
        overlay.update({...sample,blocks:list});
        check(!reused.classList.contains("chat") && !reused.style.height,"legacy reset");
        list[1].bubble={v:1,rgb:"red",lines:0,align:"right"};
        overlay.update({...sample,blocks:list});
        check(Array.from(layer.children).every(n=>!n.classList.contains("chat")),"unsafe style");
        overlay.update({...sample,blocks:[]});
        return layer.children.length;
      },data);
      assert.equal(results,0);
      console.log(width,height,"chat geometry, contrast, 5 rows, 120 updates without mutation, long text, scroll, legacy passed");
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

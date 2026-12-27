// V27: compact icons/buttons, mobile crowded screen, mobile viewport.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import os from 'node:os';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p==='/')p='/index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res)});
await new Promise(r=>server.listen(18085,r));
const exe=process.env.CHROMIUM||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
const chrome=spawn(exe,['--headless','--no-sandbox','--disable-gpu','--remote-debugging-port=19226','--user-data-dir=/tmp/daleel-v27-test','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch('http://127.0.0.1:19226/json')).json();wsUrl=j[0]?.webSocketDebuggerUrl}catch{}await sleep(200)}
if(!wsUrl)throw Error('chromium CDP unavailable');
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send('Page.navigate',{url:'http://localhost:18085/'});await sleep(2800);
const results=[];const ok=(n,c,x='')=>{results.push(c);console.log(c?'✓':'✗',n,x);if(!c)process.exitCode=1};
const geo=await ev(`(()=>{const b=document.getElementById('helpBtn');const r=b.getBoundingClientRect();const cs=getComputedStyle(b);const others=['mapLocateBtn','zoomInBtn','zoomOutBtn','mapMenuToggleBtn','satelliteBtn','terrainBtn','addPinBtn','menuBtn'].map(id=>{const e=document.getElementById(id);const q=e.getBoundingClientRect();return{id,overlap:!(r.right<=q.left||q.right<=r.left||r.bottom<=q.top||q.bottom<=r.top),visible:q.width>0&&getComputedStyle(e).display!=='none'}});return{text:b.textContent.trim(),w:r.width,h:r.height,radius:cs.borderRadius,left:r.left,top:r.top,inView:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,others:others.concat(['.map-legend','.map-instruction'].map(sel=>{const q=document.querySelector(sel).getBoundingClientRect();return{id:sel,overlap:!(r.right<=q.left||q.right<=r.left||r.bottom<=q.top||q.bottom<=r.top),visible:q.width>0}})),logo:document.querySelector('.brand-mark').naturalWidth>0}})()`);
ok('small circular ? icon visible in viewport',geo.text==='؟'&&geo.w>=30&&geo.w<=38&&Math.abs(geo.w-geo.h)<2&&parseFloat(geo.radius)>=geo.w/2-1&&geo.inView,JSON.stringify(geo));
ok('no overlap with map controls',geo.others.every(o=>!o.overlap),JSON.stringify(geo.others));
ok('logo kept',geo.logo);
const sizes=await ev(`(()=>{const g=id=>{const r=document.getElementById(id).getBoundingClientRect();return{w:r.width,h:r.height}};return{brand:g('menuBtn'),logo:(()=>{const r=document.querySelector('.brand-mark').getBoundingClientRect();return{w:r.width,h:r.height}})(),locate:g('mapLocateBtn'),zoom:g('zoomInBtn'),sat:g('satelliteBtn'),toggle:g('mapMenuToggleBtn'),topbar:document.querySelector('.topbar').getBoundingClientRect().height,toolbar:document.querySelector('.map-toolbar').getBoundingClientRect().height,mapH:document.getElementById('map').getBoundingClientRect().height}})()`);
ok('compact mobile sizes',sizes.logo.w<=30&&sizes.locate.w<=30&&sizes.zoom.w<=30&&sizes.sat.h<=38&&sizes.toggle.w<=38&&sizes.topbar<=58,sizes);
ok('more map visible',sizes.mapH>560,'mapH='+sizes.mapH+' toolbar='+sizes.toolbar);
await ev(`document.getElementById('helpBtn').click();true`);await sleep(500);
const open=await ev(`(()=>{const d=document.getElementById('helpDialog');const r=d.getBoundingClientRect();return{open:d.open,w:r.width,h:r.height,inView:r.left>=0&&r.right<=innerWidth+1,title:document.getElementById('helpTitle').textContent,sections:d.querySelectorAll('.help-body section').length,text:d.textContent}})()`);
ok('opens instructions dialog',open.open&&open.inView&&open.title.includes('تعليمات'),JSON.stringify({w:open.w,h:open.h,sections:open.sections}));
const topics=['السماح بالموقع','اختيار وجهة','إنهاء الرحلة','المواقع المحفوظة','عرض','تسجيل مسارك','حفظ الخرائط','القمر الصناعي','الأسماء','حدود بدون إنترنت','البحث وإضافة موقع','نسخ الإحداثيات','تجهيز رحلة دون إنترنت','GPX','النسخ الاحتياطي','تثبيت','إذا ما اشتغل','سلامة','بيانات الطرق','عرض النسخة المحفوظة','حساب مسار دون إنترنت'];
const missing=topics.filter(t=>!open.text.includes(t));
ok('comprehensive: all site topics covered',open.sections>=16&&missing.length===0,'missing='+JSON.stringify(missing)+' sections='+open.sections);
// scrollable body
ok('help body scrolls',await ev(`(()=>{const b=document.querySelector('.help-body');b.scrollTop=b.scrollHeight;return b.scrollHeight>b.clientHeight&&b.scrollTop>0})()`));
await ev(`document.getElementById('helpCloseBtn').click();true`);await sleep(300);
ok('closes with ×',await ev(`!document.getElementById('helpDialog').open`));
await ev(`document.getElementById('helpBtn').click();true`);await sleep(300);
await ev(`document.getElementById('helpDoneBtn').click();true`);await sleep(300);
ok('closes with تمام فهمت',await ev(`!document.getElementById('helpDialog').open`));
// backdrop click (top-left corner outside dialog)
await ev(`document.getElementById('helpBtn').click();true`);await sleep(300);
await ev(`(()=>{const d=document.getElementById('helpDialog');d.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:2,clientY:2}));return true})()`);await sleep(300);
ok('closes on backdrop click',await ev(`!document.getElementById('helpDialog').open`));
// v25 features still present
ok('v26 features kept',await ev(`!!document.getElementById('mapMenuToggleBtn')&&!document.getElementById('labelsBtn')&&![...document.querySelectorAll('h2')].some(e=>e.textContent.includes('نطاق الخرائط'))&&document.querySelector('footer').textContent.includes('27.0')`));
ws.close();chrome.kill();server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} v27 checks passed`);
process.exit(results.every(Boolean)?0:1);

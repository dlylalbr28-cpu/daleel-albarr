// V24 regression: labels toggle/zoom, location prompt before start, logo, end clears destination.
// Run: node tests/labels-location.test.mjs (headless Chromium via CDP, mobile viewport, OSRM/Overpass mocked)
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import os from 'node:os';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p==='/')p='/index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res)});
await new Promise(r=>server.listen(18082,r));
const exe=process.env.CHROMIUM||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
const chrome=spawn(exe,['--headless','--no-sandbox','--disable-gpu','--remote-debugging-port=19223','--user-data-dir=/tmp/daleel-v24-test','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch('http://127.0.0.1:19223/json')).json();wsUrl=j[0]?.webSocketDebuggerUrl}catch{}await sleep(200)}
if(!wsUrl)throw Error('chromium CDP unavailable');
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send('Browser.grantPermissions',{origin:'http://localhost:18082',permissions:['geolocation']});
await send('Emulation.setGeolocationOverride',{latitude:27.6226,longitude:38.5393,accuracy:8});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__origFetch=window.fetch;window.fetch=(u,o)=>{const s=String(u);if(s.includes('router.project-osrm.org'))return Promise.resolve(new Response(JSON.stringify({code:'Ok',routes:[{distance:8300,duration:600,geometry:{type:'LineString',coordinates:[[38.5393,27.6226],[38.57,27.635],[38.60,27.65]]},legs:[{steps:[{distance:8300,name:'طريق تجريبي',maneuver:{type:'depart'}}]}]}]}),{headers:{'Content-Type':'application/json'}}));if(s.includes('overpass'))return Promise.resolve(new Response(JSON.stringify({elements:[{lat:27.63,lon:38.55,tags:{name:'جبل تجريبي',natural:'peak'}},{lat:27.61,lon:38.52,tags:{name:'وادي تجريبي',waterway:'wadi'}},{lat:27.6226,lon:38.5393,tags:{name:'تيماء',place:'town'}}]}),{headers:{'Content-Type':'application/json'}}));return window.__origFetch(u,o)};`});
await send('Page.navigate',{url:'http://localhost:18082/'});await sleep(2800);
const results=[];const ok=(n,c,x='')=>{results.push(c);console.log(c?'✓':'✗',n,x);if(!c)process.exitCode=1};
ok('logo visible on mobile',await ev(`(()=>{const i=document.querySelector('.brand-mark');const r=i.getBoundingClientRect();return i.complete&&i.naturalWidth>0&&r.width>0&&r.top<90})()`));
const btn=await ev(`(()=>{const b=document.getElementById('labelsBtn');const r=b.getBoundingClientRect();return {text:b.textContent,pressed:b.getAttribute('aria-pressed'),top:r.top,visible:r.width>0&&r.height>0}})()`);
ok('labels toggle at top, on by default',btn.visible&&btn.top<260&&btn.text==='إخفاء الأسماء'&&btn.pressed==='true',JSON.stringify(btn));
for(let i=0;i<5;i++){await ev(`document.getElementById('zoomInBtn').click();true`);await sleep(350)}
await sleep(1600);
const labels1=await ev(`[...document.querySelectorAll('.wild-label-icon')].map(e=>e.textContent)`);
ok('wilderness names show when zooming in',labels1.length>=3&&labels1.some(t=>t.includes('جبل')),JSON.stringify(labels1));
await ev(`document.getElementById('labelsBtn').click();true`);await sleep(700);
const off=await ev(`({wild:document.querySelectorAll('.wild-label-icon').length,labelTiles:document.querySelectorAll('.leaflet-labels-pane img').length,text:document.getElementById('labelsBtn').textContent,pressed:document.getElementById('labelsBtn').getAttribute('aria-pressed')})`);
ok('toggle off hides all names',off.wild===0&&off.labelTiles===0&&off.text==='إظهار الأسماء'&&off.pressed==='false',JSON.stringify(off));
await ev(`document.getElementById('labelsBtn').click();true`);await sleep(1600);
ok('toggle on shows names again',await ev(`document.querySelectorAll('.wild-label-icon').length>=3&&document.getElementById('labelsBtn').textContent==='إخفاء الأسماء'`));
// destination + route (open sidebar on mobile)
await ev(`document.getElementById('menuBtn').click();true`);await sleep(600);
await ev(`document.getElementById('searchInput').value='27.65, 38.60';document.getElementById('searchBtn').click();true`);await sleep(700);
await ev(`document.getElementById('routeBtn').click();true`);
for(let i=0;i<30;i++){if(await ev(`!document.getElementById('startNavBtn').disabled`))break;await sleep(300)}
ok('route ready',await ev(`!document.getElementById('startNavBtn').disabled`));
await ev(`document.getElementById('startNavBtn').click();true`);await sleep(700);
ok('start asks to open location first (no navigation yet)',await ev(`document.getElementById('locationDialog').open&&!document.body.classList.contains('navigation-mode')&&/افتح الموقع/.test(document.getElementById('locationDialog').textContent)`));
// denied
await ev(`window.__realGeo=navigator.geolocation;Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:(okCb,errCb)=>errCb({code:1,message:'denied'}),watchPosition:()=>1,clearWatch:()=>{}}});true`);
await ev(`document.getElementById('enableLocationBtn').click();true`);await sleep(900);
const denied=await ev(`({open:document.getElementById('locationDialog').open,nav:document.body.classList.contains('navigation-mode'),text:document.getElementById('locationDialogText').textContent,hint:document.getElementById('locationDialogHint').textContent})`);
ok('denied location: clear instructions, trip not started',denied.open&&!denied.nav&&/رُفض/.test(denied.text)&&/GPS/.test(denied.hint),JSON.stringify(denied));
// granted
await ev(`Object.defineProperty(navigator,'geolocation',{configurable:true,value:window.__realGeo});true`);
await ev(`document.getElementById('enableLocationBtn').click();true`);await sleep(2000);
ok('granted location starts trip + car',await ev(`document.body.classList.contains('navigation-mode')&&!!document.querySelector('.vehicle-marker')&&!document.getElementById('locationDialog').open`),await ev(`document.getElementById('navRemaining').textContent`));
await ev(`document.getElementById('navEndButton').click();true`);await sleep(800);
const cleared=await ev(`({dest:document.getElementById('destinationName').textContent,navDest:document.getElementById('navDestination').textContent,rem:document.getElementById('navRemaining').textContent,blue:document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length,navMode:document.body.classList.contains('navigation-mode'),startBtn:document.getElementById('startNavBtn').disabled,logo:document.querySelector('.brand-mark').naturalWidth>0})`);
ok('end clears selected destination (logo kept)',cleared.dest==='لم تُحدد وجهة بعد'&&cleared.navDest==='—'&&cleared.rem==='—'&&cleared.blue===0&&!cleared.navMode&&cleared.startBtn&&cleared.logo,JSON.stringify(cleared));
ws.close();chrome.kill();server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} v24 checks passed`);
process.exit(results.every(Boolean)?0:1);

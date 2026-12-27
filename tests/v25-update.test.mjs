// V24 regression: labels toggle/zoom, location prompt before start, logo, end clears destination.
// Run: node tests/labels-location.test.mjs (headless Chromium via CDP, mobile viewport, OSRM/Overpass mocked)
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import os from 'node:os';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p==='/')p='/index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res)});
await new Promise(r=>server.listen(18083,r));
const exe=process.env.CHROMIUM||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
const chrome=spawn(exe,['--headless','--no-sandbox','--disable-gpu','--remote-debugging-port=19224','--user-data-dir=/tmp/daleel-v25-test','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch('http://127.0.0.1:19224/json')).json();wsUrl=j[0]?.webSocketDebuggerUrl}catch{}await sleep(200)}
if(!wsUrl)throw Error('chromium CDP unavailable');
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send('Browser.grantPermissions',{origin:'http://localhost:18083',permissions:['geolocation']});
await send('Emulation.setGeolocationOverride',{latitude:27.6226,longitude:38.5393,accuracy:8});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.setItem('daleel-albarr-v2',JSON.stringify({places:[{id:'p1',name:'موقعي التجريبي',notes:'',lat:27.65,lng:38.60}],tracks:[],preparedTrips:[]}));window.__origFetch=window.fetch;window.fetch=(u,o)=>{const s=String(u);if(s.includes('router.project-osrm.org'))return Promise.resolve(new Response(JSON.stringify({code:'Ok',routes:[{distance:8300,duration:600,geometry:{type:'LineString',coordinates:[[38.5393,27.6226],[38.57,27.635],[38.60,27.65]]},legs:[{steps:[{distance:8300,name:'طريق تجريبي',maneuver:{type:'depart'}}]}]}]}),{headers:{'Content-Type':'application/json'}}));if(s.includes('overpass'))return Promise.resolve(new Response(JSON.stringify({elements:[{lat:27.63,lon:38.55,tags:{name:'جبل تجريبي',natural:'peak'}},{lat:27.61,lon:38.52,tags:{name:'وادي تجريبي',waterway:'wadi'}},{lat:27.6226,lon:38.5393,tags:{name:'تيماء',place:'town'}}]}),{headers:{'Content-Type':'application/json'}}));return window.__origFetch(u,o)};`});
await send('Page.navigate',{url:'http://localhost:18083/'});await sleep(2800);
const results=[];const ok=(n,c,x='')=>{results.push(c);console.log(c?'✓':'✗',n,x);if(!c)process.exitCode=1};
ok('logo visible on mobile',await ev(`(()=>{const i=document.querySelector('.brand-mark');const r=i.getBoundingClientRect();return i.complete&&i.naturalWidth>0&&r.width>0&&r.top<90})()`));
ok('no labels button, no map-range section',await ev(`!document.getElementById('labelsBtn')&&![...document.querySelectorAll('h2')].some(e=>e.textContent.includes('نطاق الخرائط'))&&!document.getElementById('saudiBtn')`));
const arrow=await ev(`(()=>{const b=document.getElementById('menuBtn');return {svg:!!b.querySelector('.menu-icon svg'),text:b.textContent.trim(),emoji:/[\u{1F300}-\u{1FAFF}▶◀☰]/u.test(b.textContent)}})()`);
ok('menu arrow is custom SVG, no emoji',arrow.svg&&!arrow.emoji,JSON.stringify(arrow));
// labels still show by default on zoom
for(let i=0;i<5;i++){await ev(`document.getElementById('zoomInBtn').click();true`);await sleep(350)}
await sleep(1600);
const labels1=await ev(`[...document.querySelectorAll('.wild-label-icon')].map(e=>e.textContent)`);
ok('names still show by default when zooming',labels1.length>=3,JSON.stringify(labels1));
// map top menu collapse arrow
const before=await ev(`(()=>{const a=document.getElementById('mapActions');return {display:getComputedStyle(a).display,btns:[...a.querySelectorAll('button')].map(b=>b.textContent.trim())}})()`);
await ev(`document.getElementById('mapMenuToggleBtn').click();true`);await sleep(400);
const collapsed=await ev(`({display:getComputedStyle(document.getElementById('mapActions')).display,expanded:document.getElementById('mapMenuToggleBtn').getAttribute('aria-expanded'),label:document.getElementById('mapMenuToggleBtn').getAttribute('aria-label'),toggleVisible:document.getElementById('mapMenuToggleBtn').getBoundingClientRect().width>0})`);
ok('arrow hides top map menu',before.display!=='none'&&collapsed.display==='none'&&collapsed.expanded==='false'&&collapsed.toggleVisible,JSON.stringify({before,collapsed}));
await ev(`document.getElementById('mapMenuToggleBtn').click();true`);await sleep(400);
ok('arrow shows top map menu again',await ev(`getComputedStyle(document.getElementById('mapActions')).display!=='none'&&document.getElementById('mapMenuToggleBtn').getAttribute('aria-expanded')==='true'`));
// saved place عرض flow
await ev(`document.getElementById('menuBtn').click();true`);await sleep(600);
ok('saved place listed with عرض',await ev(`[...document.querySelectorAll('#savedList .saved-item')].some(r=>r.textContent.includes('موقعي التجريبي')&&[...r.querySelectorAll('button')].some(b=>b.textContent==='عرض'))`));
await ev(`[...document.querySelectorAll('#savedList .saved-item button')].find(b=>b.textContent==='عرض').click();true`);await sleep(800);
const asked=await ev(`({dialog:document.getElementById('locationDialog').open,dest:document.getElementById('destinationName').textContent,nav:document.body.classList.contains('navigation-mode'),routeBtn:!document.getElementById('routeBtn').disabled})`);
ok('عرض sets destination + asks location permission',asked.dialog&&asked.dest==='موقعي التجريبي'&&!asked.nav&&asked.routeBtn,JSON.stringify(asked));
// denied
await ev(`window.__realGeo=navigator.geolocation;Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:(okCb,errCb)=>errCb({code:1,message:'denied'}),watchPosition:()=>1,clearWatch:()=>{}}});true`);
await ev(`document.getElementById('enableLocationBtn').click();true`);await sleep(900);
const denied=await ev(`({open:document.getElementById('locationDialog').open,nav:document.body.classList.contains('navigation-mode'),dest:document.getElementById('destinationName').textContent,text:document.getElementById('locationDialogText').textContent})`);
ok('denied: instructions, no trip, destination kept',denied.open&&!denied.nav&&denied.dest==='موقعي التجريبي'&&/رُفض/.test(denied.text),JSON.stringify(denied));
// granted -> route drawn + trip starts
await ev(`Object.defineProperty(navigator,'geolocation',{configurable:true,value:window.__realGeo});true`);
await ev(`document.getElementById('enableLocationBtn').click();true`);
for(let i=0;i<30;i++){if(await ev(`document.body.classList.contains('navigation-mode')`))break;await sleep(300)}
await sleep(800);
const started=await ev(`({nav:document.body.classList.contains('navigation-mode'),car:!!document.querySelector('.vehicle-marker'),blue:document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length,dest:document.getElementById('navDestination').textContent,rem:document.getElementById('navRemaining').textContent,dialog:document.getElementById('locationDialog').open})`);
ok('granted: route drawn + trip started + car',started.nav&&started.car&&started.blue>0&&started.dest==='موقعي التجريبي'&&!started.dialog,JSON.stringify(started));
await ev(`document.getElementById('navEndButton').click();true`);await sleep(800);
const cleared=await ev(`({dest:document.getElementById('destinationName').textContent,blue:document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length,navMode:document.body.classList.contains('navigation-mode'),logo:document.querySelector('.brand-mark').naturalWidth>0})`);
ok('end clears destination (logo kept)',cleared.dest==='لم تُحدد وجهة بعد'&&cleared.blue===0&&!cleared.navMode&&cleared.logo,JSON.stringify(cleared));
ws.close();chrome.kill();server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} v25 checks passed`);
process.exit(results.every(Boolean)?0:1);

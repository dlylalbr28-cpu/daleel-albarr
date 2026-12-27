// V28: search عرض / توجيه إلى go to map; توجيه asks location, draws route, starts trip.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import os from 'node:os';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p==='/')p='/index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res)});
await new Promise(r=>server.listen(18086,r));
const exe=process.env.CHROMIUM||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
const chrome=spawn(exe,['--headless','--no-sandbox','--disable-gpu','--remote-debugging-port=19227','--user-data-dir=/tmp/daleel-v28-test','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch('http://127.0.0.1:19227/json')).json();wsUrl=j[0]?.webSocketDebuggerUrl}catch{}await sleep(200)}
if(!wsUrl)throw Error('chromium CDP unavailable');
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send('Browser.grantPermissions',{origin:'http://localhost:18086',permissions:['geolocation']});
await send('Emulation.setGeolocationOverride',{latitude:27.6226,longitude:38.5393,accuracy:8});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.setItem('daleel-albarr-v2',JSON.stringify({places:[{id:'p1',name:'موقعي التجريبي',notes:'',lat:27.65,lng:38.60}],tracks:[],preparedTrips:[]}));window.__origFetch=window.fetch;window.fetch=(u,o)=>{const s=String(u);if(s.includes('nominatim')&&s.includes('/search'))return Promise.resolve(new Response(JSON.stringify([{lat:'27.65',lon:'38.60',name:'جبل حلوان',display_name:'جبل حلوان، السعودية',type:'peak',class:'natural'}]),{headers:{'Content-Type':'application/json'}}));if(s.includes('router.project-osrm.org'))return Promise.resolve(new Response(JSON.stringify({code:'Ok',routes:[{distance:8300,duration:600,geometry:{type:'LineString',coordinates:[[38.5393,27.6226],[38.57,27.635],[38.60,27.65]]},legs:[{steps:[{distance:8300,name:'طريق تجريبي',maneuver:{type:'depart'}}]}]}]}),{headers:{'Content-Type':'application/json'}}));if(s.includes('overpass'))return Promise.resolve(new Response(JSON.stringify({elements:[]}),{headers:{'Content-Type':'application/json'}}));return window.__origFetch(u,o)};`});
await send('Page.navigate',{url:'http://localhost:18086/'});await sleep(2800);
const results=[];const ok=(n,c,x='')=>{results.push(c);console.log(c?'✓':'✗',n,x);if(!c)process.exitCode=1};
ok('v28 footer',await ev(`document.querySelector('footer').textContent.includes('28.0')`));
// open menu, search جبل حلوان
await ev(`document.getElementById('menuBtn').click();true`);await sleep(600);
ok('menu open',await ev(`document.getElementById('sidebar').classList.contains('open')`));
await ev(`document.getElementById('searchInput').value='جبل حلوان';document.getElementById('searchBtn').click();true`);await sleep(1200);
ok('search result with عرض/توجيه إلى',await ev(`[...document.querySelectorAll('#searchResults .result-item')].some(r=>r.textContent.includes('جبل حلوان')&&[...r.querySelectorAll('button')].some(b=>b.textContent==='عرض')&&[...r.querySelectorAll('button')].some(b=>b.textContent==='توجيه إلى'))`));
// عرض -> goes to map, menu closed, destination set, no location dialog yet
await ev(`[...document.querySelectorAll('#searchResults .result-item button')].find(b=>b.textContent==='عرض').click();true`);await sleep(800);
const shown=await ev(`({open:document.getElementById('sidebar').classList.contains('open'),dest:document.getElementById('destinationName').textContent,title:document.getElementById('mapTitle').textContent,dialog:document.getElementById('locationDialog').open,mapTab:document.querySelector('.nav-btn.active')?.dataset.tab})`);
ok('عرض closes menu and goes to map',!shown.open&&shown.dest==='جبل حلوان'&&shown.title==='جبل حلوان'&&!shown.dialog&&shown.mapTab==='map',JSON.stringify(shown));
// reopen, توجيه إلى -> map + location prompt
await ev(`document.getElementById('menuBtn').click();true`);await sleep(600);
await ev(`[...document.querySelectorAll('#searchResults .result-item button')].find(b=>b.textContent==='توجيه إلى').click();true`);await sleep(800);
const asked=await ev(`({open:document.getElementById('sidebar').classList.contains('open'),dialog:document.getElementById('locationDialog').open,dest:document.getElementById('destinationName').textContent,nav:document.body.classList.contains('navigation-mode')})`);
ok('توجيه إلى closes menu, goes to map, asks location',!asked.open&&asked.dialog&&asked.dest==='جبل حلوان'&&!asked.nav,JSON.stringify(asked));
// denied
await ev(`window.__realGeo=navigator.geolocation;Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:(okCb,errCb)=>errCb({code:1,message:'denied'}),watchPosition:()=>1,clearWatch:()=>{}}});true`);
await ev(`document.getElementById('enableLocationBtn').click();true`);await sleep(900);
const denied=await ev(`({open:document.getElementById('locationDialog').open,nav:document.body.classList.contains('navigation-mode'),dest:document.getElementById('destinationName').textContent,menu:document.getElementById('sidebar').classList.contains('open')})`);
ok('denied: no trip, destination kept, still on map',denied.open&&!denied.nav&&denied.dest==='جبل حلوان'&&!denied.menu,JSON.stringify(denied));
// granted -> route + trip
await ev(`Object.defineProperty(navigator,'geolocation',{configurable:true,value:window.__realGeo});true`);
await ev(`document.getElementById('enableLocationBtn').click();true`);
for(let i=0;i<30;i++){if(await ev(`document.body.classList.contains('navigation-mode')`))break;await sleep(300)}
await sleep(800);
const started=await ev(`({nav:document.body.classList.contains('navigation-mode'),car:!!document.querySelector('.vehicle-marker'),blue:document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length,dest:document.getElementById('navDestination').textContent,rem:document.getElementById('navRemaining').textContent,dialog:document.getElementById('locationDialog').open,menu:document.getElementById('sidebar').classList.contains('open')})`);
ok('granted: route drawn + trip started on map',started.nav&&started.car&&started.blue>0&&started.dest==='جبل حلوان'&&!started.dialog&&!started.menu,JSON.stringify(started));
await ev(`document.getElementById('navEndButton').click();true`);await sleep(800);
ok('end clears destination',await ev(`document.getElementById('destinationName').textContent==='لم تُحدد وجهة بعد'&&document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length===0`));
// saved عرض still goes to map + asks location
await ev(`if(!document.getElementById('sidebar').classList.contains('open'))document.getElementById('menuBtn').click();true`);await sleep(600);
await ev(`[...document.querySelectorAll('#savedList .saved-item button')].find(b=>b.textContent==='عرض').click();true`);await sleep(800);
const saved=await ev(`({open:document.getElementById('sidebar').classList.contains('open'),dialog:document.getElementById('locationDialog').open,dest:document.getElementById('destinationName').textContent})`);
ok('saved عرض closes menu, goes to map, asks location',!saved.open&&saved.dialog&&saved.dest==='موقعي التجريبي',JSON.stringify(saved));
ws.close();chrome.kill();server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} v28 checks passed`);
process.exit(results.every(Boolean)?0:1);

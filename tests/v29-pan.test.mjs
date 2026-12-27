// V29: map drag/pinch during navigation pauses auto-follow; recenter resumes.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import os from 'node:os';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p==='/')p='/index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res)});
await new Promise(r=>server.listen(18087,r));
const exe=process.env.CHROMIUM||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
const chrome=spawn(exe,['--headless','--no-sandbox','--disable-gpu','--remote-debugging-port=19228','--user-data-dir=/tmp/daleel-v29-test','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch('http://127.0.0.1:19228/json')).json();wsUrl=j[0]?.webSocketDebuggerUrl}catch{}await sleep(200)}
if(!wsUrl)throw Error('chromium CDP unavailable');
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value};
const touch=async(type,pts)=>send('Input.dispatchTouchEvent',{type,touchPoints:pts.map((p,i)=>({x:p[0],y:p[1],id:i}))});
const drag=async(x1,y1,x2,y2)=>{await touch('touchStart',[[x1,y1]]);for(let i=1;i<=10;i++){await touch('touchMove',[[x1+(x2-x1)*i/10,y1+(y2-y1)*i/10]]);await sleep(40)}await touch('touchEnd',[]);await sleep(700)};
const center=()=>ev(`({lat:map.getCenter().lat,lng:map.getCenter().lng,zoom:map.getZoom()})`);
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send('Browser.grantPermissions',{origin:'http://localhost:18087',permissions:['geolocation']});
await send('Emulation.setGeolocationOverride',{latitude:27.6226,longitude:38.5393,accuracy:8});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__origFetch=window.fetch;window.fetch=(u,o)=>{const s=String(u);if(s.includes('nominatim')&&s.includes('/search'))return Promise.resolve(new Response(JSON.stringify([{lat:'27.65',lon:'38.60',name:'النملة',display_name:'النملة، السعودية',type:'locality',class:'place'}]),{headers:{'Content-Type':'application/json'}}));if(s.includes('router.project-osrm.org'))return Promise.resolve(new Response(JSON.stringify({code:'Ok',routes:[{distance:8300,duration:600,geometry:{type:'LineString',coordinates:[[38.5393,27.6226],[38.57,27.635],[38.60,27.65]]},legs:[{steps:[{distance:8300,name:'طريق تجريبي',maneuver:{type:'depart'}}]}]}]}),{headers:{'Content-Type':'application/json'}}));if(s.includes('overpass'))return Promise.resolve(new Response(JSON.stringify({elements:[]}),{headers:{'Content-Type':'application/json'}}));return window.__origFetch(u,o)};`});
await send('Page.navigate',{url:'http://localhost:18087/'});await sleep(2800);
const results=[];const ok=(n,c,x='')=>{results.push(c);console.log(c?'✓':'✗',n,x);if(!c)process.exitCode=1};
ok('v29 footer',await ev(`document.querySelector('footer').textContent.includes('29.0')`));
await ev(`document.getElementById('menuBtn').click();true`);await sleep(600);
await ev(`document.getElementById('searchInput').value='النملة';document.getElementById('searchBtn').click();true`);await sleep(1200);
await ev(`[...document.querySelectorAll('#searchResults .result-item button')].find(b=>b.textContent==='توجيه إلى').click();true`);await sleep(700);
await ev(`document.getElementById('enableLocationBtn').click();true`);
for(let i=0;i<30;i++){if(await ev(`document.body.classList.contains('navigation-mode')`))break;await sleep(300)}
await sleep(1000);
const start=await center();
ok('trip started, centered on car, recenter hidden',await ev(`document.body.classList.contains('navigation-mode')&&!!document.querySelector('.vehicle-marker')&&document.getElementById('recenterBtn').hidden`)&&Math.abs(start.lat-27.6226)<0.01,JSON.stringify(start));
// drag left/right (finger right->left pans map east) then up/down
await drag(260,420,110,420);
const afterDragX=await center();
ok('horizontal drag moves map during navigation',Math.abs(afterDragX.lng-start.lng)>0.002,JSON.stringify({start,afterDragX}));
ok('recenter button appears after drag',await ev(`!document.getElementById('recenterBtn').hidden&&document.getElementById('recenterBtn').textContent.includes('متابعة السيارة')`));
await drag(195,300,195,520);
const afterDragY=await center();
ok('vertical drag moves map during navigation',Math.abs(afterDragY.lat-afterDragX.lat)>0.002,JSON.stringify({afterDragX,afterDragY}));
// GPS moves ~600m; map must NOT yank back
await send('Emulation.setGeolocationOverride',{latitude:27.6280,longitude:38.5450,accuracy:8});
await sleep(1800);
const afterGps=await center();
ok('GPS movement does not yank map back',Math.abs(afterGps.lat-afterDragY.lat)<0.0005&&Math.abs(afterGps.lng-afterDragY.lng)<0.0005,JSON.stringify({afterDragY,afterGps}));
ok('remaining still updates while panned',await ev(`document.getElementById('navRemaining').textContent.includes('كم')`));
// recenter resumes follow
await ev(`document.getElementById('recenterBtn').click();true`);await sleep(900);
const recentered=await center();
ok('recenter returns to car and hides button',Math.abs(recentered.lat-27.6280)<0.004&&Math.abs(recentered.lng-38.5450)<0.004&&await ev(`document.getElementById('recenterBtn').hidden`),JSON.stringify(recentered));
// pinch zoom in
const z0=recentered.zoom;
await touch('touchStart',[[150,420],[240,420]]);await sleep(80);
for(let i=1;i<=8;i++){await touch('touchMove',[[150-6*i,420],[240+6*i,420]]);await sleep(50)}
await touch('touchEnd',[]);await sleep(800);
const pinched=await center();
ok('pinch zoom works during navigation',pinched.zoom>z0+0.2,JSON.stringify({z0,pinched}));
ok('recenter appears after pinch',await ev(`!document.getElementById('recenterBtn').hidden`));
// follow again: GPS move recenters when car leaves central area
await ev(`document.getElementById('recenterBtn').click();true`);await sleep(800);
await send('Emulation.setGeolocationOverride',{latitude:27.6400,longitude:38.5600,accuracy:8});
await sleep(1800);
const followed=await center();
ok('auto-follow resumes after recenter',Math.abs(followed.lat-27.6400)<0.006&&Math.abs(followed.lng-38.5600)<0.006,JSON.stringify(followed));
// end clears
await ev(`document.getElementById('navEndButton').click();true`);await sleep(800);
ok('end clears destination and hides recenter',await ev(`document.getElementById('destinationName').textContent==='لم تُحدد وجهة بعد'&&document.getElementById('recenterBtn').hidden&&!document.body.classList.contains('navigation-mode')`));
ws.close();chrome.kill();server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} v29 checks passed`);
process.exit(results.every(Boolean)?0:1);

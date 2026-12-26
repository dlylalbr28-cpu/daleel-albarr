// Focused regression: ending navigation must clear the selected destination completely.
// Run: node tests/end-clear.test.mjs  (uses headless Chromium via CDP, OSRM mocked in-page)
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import os from 'node:os';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p==='/')p='/index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res)});
await new Promise(r=>server.listen(18081,r));
const exe=process.env.CHROMIUM||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
const chrome=spawn(exe,['--headless','--no-sandbox','--disable-gpu','--remote-debugging-port=19222','--user-data-dir=/tmp/daleel-end-test','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch('http://127.0.0.1:19222/json')).json();wsUrl=j[0]?.webSocketDebuggerUrl}catch{}await sleep(200)}
if(!wsUrl)throw Error('chromium CDP unavailable');
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(m.result?.exceptionDetails)throw Error(JSON.stringify(m.result.exceptionDetails));return m.result?.result?.value};
await send('Page.enable');await send('Runtime.enable');
await send('Browser.grantPermissions',{origin:'http://localhost:18081',permissions:['geolocation']});
await send('Emulation.setGeolocationOverride',{latitude:27.6226,longitude:38.5393,accuracy:8});
await send('Page.navigate',{url:'http://localhost:18081/'});await sleep(2500);
const results=[];const ok=(n,c,x='')=>{results.push(c);console.log(c?'✓':'✗',n,x);if(!c)process.exitCode=1};
// mock OSRM route response in-page
await ev(`window.__origFetch=window.fetch;window.fetch=(u,o)=>String(u).includes('router.project-osrm.org')?Promise.resolve(new Response(JSON.stringify({code:'Ok',routes:[{distance:8300,duration:600,geometry:{type:'LineString',coordinates:[[38.5393,27.6226],[38.57,27.635],[38.60,27.65]]},legs:[{steps:[{distance:8300,name:'طريق تجريبي',maneuver:{type:'depart'}}]}]}]}),{headers:{'Content-Type':'application/json'}})):window.__origFetch(u,o);true`);
const selectAndRoute=async coords=>{
 await ev(`document.getElementById('searchInput').value=${JSON.stringify(coords)};document.getElementById('searchBtn').click();true`);await sleep(700);
 await ev(`document.getElementById('routeBtn').click();true`);
 for(let i=0;i<30;i++){if(await ev(`!document.getElementById('startNavBtn').disabled`))break;await sleep(300)}
};
await selectAndRoute('27.65, 38.60');
ok('destination selected + route drawn',await ev(`document.getElementById('destinationName').textContent!=='لم تُحدد وجهة بعد'&&document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length>0`),await ev(`document.getElementById('destinationName').textContent+' | '+document.getElementById('routeSummary').textContent`));
await ev(`document.getElementById('startNavBtn').click();true`);await sleep(600);await ev(`document.getElementById('enableLocationBtn').click();true`);await sleep(1800);
ok('navigation started',await ev(`document.body.classList.contains('navigation-mode')&&!document.getElementById('navEndButton').disabled`),await ev(`document.getElementById('navDestination').textContent+' remaining='+document.getElementById('navRemaining').textContent`));
await ev(`document.getElementById('navEndButton').click();true`);await sleep(700);
const cleared=await ev(`({dest:document.getElementById('destinationName').textContent,summary:document.getElementById('routeSummary').textContent,navDest:document.getElementById('navDestination').textContent,rem:document.getElementById('navRemaining').textContent,eta:document.getElementById('navEta').textContent,sideD:document.getElementById('navSideDistance').textContent,title:document.getElementById('mapTitle').textContent,search:document.getElementById('searchInput').value,bluePaths:document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length,markers:document.querySelectorAll('.leaflet-marker-icon').length,navMode:document.body.classList.contains('navigation-mode'),routeBtn:document.getElementById('routeBtn').disabled,startBtn:document.getElementById('startNavBtn').disabled,endBtn:document.getElementById('endNavBtn').disabled,clearBtn:document.getElementById('clearRouteBtn').disabled,saveBtn:document.getElementById('savePreparedTripBtn').disabled,lastHit:window.__lastSearchHit})`);
console.log('after end:',JSON.stringify(cleared));
ok('end clears destination name/summary',cleared.dest==='لم تُحدد وجهة بعد'&&/ابحث عن وجهة/.test(cleared.summary));
ok('end clears nav destination/remaining/ETA',cleared.navDest==='—'&&cleared.rem==='—'&&cleared.eta==='—'&&cleared.sideD==='—');
ok('end removes route line + destination marker',cleared.bluePaths===0&&cleared.markers===0);
ok('end returns to initial state/buttons',!cleared.navMode&&cleared.title==='حدد نقطة على الخريطة'&&cleared.search===''&&cleared.routeBtn&&cleared.startBtn&&cleared.endBtn&&cleared.clearBtn&&cleared.saveBtn&&cleared.lastHit===null);
await selectAndRoute('27.63, 38.55');
ok('can select + route a new destination after end',await ev(`!document.getElementById('startNavBtn').disabled&&document.querySelectorAll('.leaflet-overlay-pane path[stroke="#2585ff"]').length>0`),await ev(`document.getElementById('destinationName').textContent+' | '+document.getElementById('routeSummary').textContent`));
ws.close();chrome.kill();server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} end-clear checks passed`);
process.exit(results.every(Boolean)?0:1);

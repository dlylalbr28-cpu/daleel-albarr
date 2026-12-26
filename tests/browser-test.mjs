import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const server=http.createServer((req,res)=>{
  let p=decodeURIComponent(new URL(req.url,'http://x').pathname); if(p==='/')p='/index.html';
  const f=path.join(root,p);
  if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end('nf');return}
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});
  fs.createReadStream(f).pipe(res);
});
await new Promise(r=>server.listen(18080,r));
const results=[];const ok=(name,cond,extra='')=>{results.push([name,!!cond,extra]);console.log(cond?'✓':'✗',name,extra);if(!cond)process.exitCode=1};

const proxyUrl=process.env.https_proxy||process.env.HTTPS_PROXY;
let proxyOpt={};
if(proxyUrl){const u=new URL(proxyUrl);proxyOpt={proxy:{server:`${u.protocol}//${u.host}`,username:decodeURIComponent(u.username),password:decodeURIComponent(u.password),bypass:'localhost,127.0.0.1'}}}
const browser=await chromium.launch(proxyOpt);
const ctx=await browser.newContext({geolocation:{latitude:27.6226,longitude:38.5393,accuracy:8},permissions:['geolocation'],viewport:{width:1280,height:800}});
const page=await ctx.newPage();
const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
page.on('dialog',d=>d.accept());
/* Chromium egress is blocked in this sandbox; proxy external APIs through Node fetch
   (real upstream responses) so app logic is tested against live OSRM/Overpass/NASA. */
await ctx.route(/^https:\/\/(?!localhost)/,async route=>{
 const req=route.request();
 try{
  const h={'user-agent':'Mozilla/5.0 DaleelAlBarrTest'};if(req.headers()['content-type'])h['content-type']=req.headers()['content-type'];
  const r=await fetch(req.url(),{method:req.method(),headers:h,body:req.method()==='POST'?req.postData():undefined});
  await route.fulfill({status:r.status,contentType:r.headers.get('content-type')||'application/octet-stream',body:buf,headers:{'Access-Control-Allow-Origin':'*'}});
 }catch(e){await route.abort()}
});

await page.goto('http://localhost:18080/',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
await page.waitForTimeout(1500);
ok('site loads, Leaflet local',await page.evaluate(()=>!!window.L&&!!document.querySelector('.leaflet-pane')));
ok('service worker registered',await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return !!r}));

const ensureSidebar=async()=>{const hidden=await page.evaluate(()=>document.getElementById('appShell').classList.contains('sidebar-hidden'));if(hidden){await page.click('#menuBtn');await page.waitForTimeout(600)}};
await ensureSidebar();
/* Set destination via search coordinates + route (online OSRM) */
await page.fill('#searchInput','27.65, 38.60');
await page.click('#searchBtn');await page.waitForTimeout(800);
await page.click('#routeBtn');
await page.waitForFunction(()=>!document.getElementById('startNavBtn').disabled,{timeout:30000}).catch(()=>{});
const summary=await page.textContent('#routeSummary');
ok('online route drawn',await page.evaluate(()=>!document.getElementById('startNavBtn').disabled),summary);

/* Start navigation, simulate GPS movement along the way */
await page.click('#startNavBtn');await page.waitForTimeout(600);await page.click('#enableLocationBtn');await page.waitForTimeout(1200);
const car1=await page.evaluate(()=>{const el=document.querySelector('.vehicle-marker');return el?el.getBoundingClientRect().x+','+el.getBoundingClientRect().y:null});
const rem1=await page.textContent('#navRemaining');
ok('car marker appears',!!car1,car1+' remaining='+rem1);
await ctx.setGeolocation({latitude:27.6350,longitude:38.5650,accuracy:8});
await page.waitForTimeout(2500);
const rem2=await page.textContent('#navRemaining');const eta2=await page.textContent('#navEta');
ok('remaining distance/ETA update while moving',rem2!==rem1,`${rem1} -> ${rem2}, ETA ${eta2}`);

/* Go far off route repeatedly -> reroute */
for(const [lat,lng] of [[27.6600,38.5200],[27.6610,38.5210],[27.6620,38.5220],[27.6630,38.5230]]){
  await ctx.setGeolocation({latitude:lat,longitude:lng,accuracy:8});
  await page.waitForTimeout(1600);
}
await page.waitForTimeout(4000);
const instr=await page.textContent('#navInstruction');
const summary2=await page.textContent('#routeSummary');
ok('off-route detected + rerouted',/إعادة التوجيه|خارج المسار|المسار الأزرق الجديد/.test(instr)||/أعيد التوجيه/.test(summary2),instr+' | '+summary2);

/* Download satellite pack for a small area, then roads */
await page.evaluate(()=>{document.getElementById('exitNavView').click()});
await page.waitForTimeout(500);
/* zoom map to Tayma small area via evaluate on Leaflet map? map is const in app scope - use UI buttons: Tayma then zoom in */
await ensureSidebar();
await page.click('#taymaBtn').catch(()=>{});
for(let i=0;i<3;i++){await page.click('#zoomInBtn');await page.waitForTimeout(250)}
await page.waitForFunction(()=>/اكتمل|تعذر/.test(document.getElementById('toast').textContent),{timeout:120000}).catch(()=>{});
const satStatus=await page.textContent('#offlineCacheStatus');
ok('satellite pack downloaded to cache',/تم حفظ/.test(satStatus),satStatus);

await page.waitForFunction(()=>/تم حفظ شبكة|تعذر/.test(document.getElementById('offlineRoadStatus').textContent+document.getElementById('roadsProgressText').textContent),{timeout:150000}).catch(()=>{});
const roadStatus=await page.textContent('#offlineRoadStatus');
ok('road graph downloaded',/تم حفظ شبكة/.test(roadStatus),roadStatus);

/* Go offline: reload, GPS, offline satellite, offline route */
await ctx.unrouteAll({behavior:'ignoreErrors'}).catch(()=>{});
await ctx.setOffline(true);
await page.reload({waitUntil:'load',timeout:30000}).catch(e=>console.log('reload err',e.message));
await page.waitForTimeout(2000);
ok('site reloads offline (SW shell + local Leaflet)',await page.evaluate(()=>!!window.L&&!!document.querySelector('.leaflet-pane')));
await ctx.setGeolocation({latitude:27.6226,longitude:38.5393,accuracy:8});
await ensureSidebar();
await page.click('#locateBtn');await page.waitForTimeout(2500);
const coords=await page.textContent('#coords');
ok('GPS works offline',/27\.622/.test(coords),coords);
await page.click('#useOfflineSatBtn');await page.waitForTimeout(2500);
const tileImgs=await page.evaluate(()=>[...document.querySelectorAll('.leaflet-tile')].map(i=>({src:i.src.slice(0,80),complete:i.complete,natural:i.naturalWidth})));
ok('cached satellite tiles display offline',tileImgs.some(t=>t.natural>0),JSON.stringify(tileImgs.slice(0,3)));
/* offline route to nearby destination */
await page.fill('#searchInput','27.63, 38.55');await page.click('#searchBtn');await page.waitForTimeout(600);
await page.click('#offlineRouteBtn');
await page.waitForTimeout(3000);
const offSummary=await page.textContent('#routeSummary');
ok('offline route calculated from downloaded roads',/دون إنترنت|محفوظ/.test(offSummary)&&!/لا توجد/.test(offSummary),offSummary);

console.log('page errors:',errors.slice(0,8));
await browser.close();server.close();
const failed=results.filter(r=>!r[1]);
console.log(`\n${results.length-failed.length}/${results.length} browser checks passed`);
process.exit(failed.length?1:0);

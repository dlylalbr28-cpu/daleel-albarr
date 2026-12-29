const CACHE='daleel-albarr-shell-v33';
const SAT_CACHE='daleel-satellite-modis-v1';
const ROAD_CACHE='daleel-offline-roads-v1';
const APP_FILES=['./','./index.html','./styles.css?v=33','./nav-core.js?v=33','./app.js?v=33','./manifest.webmanifest','./places.js?v=33','./roads-data.js?v=33','./plex-ar-400.woff2','./plex-ar-700.woff2','./logo.png','./favicon.png','./apple-touch-icon.png','./icon-192.png','./icon-512.png',
 './vendor/leaflet/leaflet.css','./vendor/leaflet/leaflet.js',
 './vendor/leaflet/images/marker-icon.png','./vendor/leaflet/images/marker-icon-2x.png','./vendor/leaflet/images/marker-shadow.png',
 './vendor/leaflet/images/layers.png','./vendor/leaflet/images/layers-2x.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(APP_FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>![CACHE,SAT_CACHE,ROAD_CACHE].includes(k)).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET')return;
 if(url.hostname==='gibs.earthdata.nasa.gov'&&req.cache!=='no-store'){
  /* Satellite tiles: cache-first; store successful downloads for offline use. */
  event.respondWith(caches.open(SAT_CACHE).then(async cache=>{
   const hit=await cache.match(req);if(hit)return hit;
   const res=await fetch(req);
   if(res.ok&&res.type!=='opaque')cache.put(req,res.clone());
   return res;
  }));return;
 }
 if(url.origin!==self.location.origin)return;
 const shell=url.pathname.endsWith('/')||/\.(html|js|css)$/.test(url.pathname);
 if(shell){
  event.respondWith(fetch(req).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy));}return res;}).catch(()=>caches.match(req,{ignoreSearch:true}).then(hit=>hit||caches.match('./index.html'))));
 }else{
  event.respondWith(caches.match(req,{ignoreSearch:true}).then(hit=>hit||fetch(req).then(res=>{if(res.ok)caches.open(CACHE).then(c=>c.put(req,res.clone()));return res;})));
 }
});

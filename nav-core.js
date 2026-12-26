'use strict';
/* Pure navigation logic shared by the browser app and Node tests. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.DaleelNav=api;})(typeof self!=='undefined'?self:this,function(){
const R=6371008.8,rad=d=>d*Math.PI/180;
function haversine(a,b){const dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng),s=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(s)))}
function bearing(a,b){const y=Math.sin(rad(b.lng-a.lng))*Math.cos(rad(b.lat)),x=Math.cos(rad(a.lat))*Math.sin(rad(b.lat))-Math.sin(rad(a.lat))*Math.cos(rad(b.lat))*Math.cos(rad(b.lng-a.lng));return (Math.atan2(y,x)*180/Math.PI+360)%360}
/* Project onto a segment in a local tangent plane (accurate at navigation scale). */
function projectToSegment(p,a,b){
 const kx=rad(1)*R*Math.cos(rad(p.lat)),ky=rad(1)*R;
 const ax=(a.lng-p.lng)*kx,ay=(a.lat-p.lat)*ky,bx=(b.lng-p.lng)*kx,by=(b.lat-p.lat)*ky;
 const dx=bx-ax,dy=by-ay,len2=dx*dx+dy*dy;
 const t=len2?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len2)):0;
 const qx=ax+t*dx,qy=ay+t*dy;
 return {t,distance:Math.hypot(qx,qy),point:{lat:p.lat+qy/ky,lng:p.lng+qx/kx},segmentLength:Math.sqrt(len2)};
}
function routeProgress(coords,p){
 /* coords: GeoJSON [lng,lat][] */
 if(!coords||coords.length<2)return null;
 let best=null,travelledBefore=0,total=0;const segLens=[];
 for(let i=1;i<coords.length;i++){const a={lng:coords[i-1][0],lat:coords[i-1][1]},b={lng:coords[i][0],lat:coords[i][1]};const l=haversine(a,b);segLens.push(l);total+=l;}
 for(let i=1;i<coords.length;i++){
  const a={lng:coords[i-1][0],lat:coords[i-1][1]},b={lng:coords[i][0],lat:coords[i][1]};
  const pr=projectToSegment(p,a,b);
  const along=travelledBefore+pr.t*segLens[i-1];
  if(!best||pr.distance<best.offRouteMeters)best={segmentIndex:i-1,t:pr.t,offRouteMeters:pr.distance,snapped:pr.point,alongMeters:along,remainingMeters:Math.max(0,total-along),totalMeters:total};
  travelledBefore+=segLens[i-1];
 }
 return best;
}
function etaSeconds(remainingMeters,opts={}){
 if(!(remainingMeters>0))return 0;
 const gps=opts.speedMps,routeAvg=(opts.routeDistanceMeters>0&&opts.routeDurationSeconds>0)?opts.routeDistanceMeters/opts.routeDurationSeconds:null;
 /* Blend live speed with the route's expected average; ignore stopped/implausible GPS speed. */
 let speed=null;
 if(Number.isFinite(gps)&&gps>=2&&gps<=55)speed=routeAvg?gps*0.65+routeAvg*0.35:gps;
 else speed=routeAvg||(100/3.6);
 return remainingMeters/Math.max(3,Math.min(45,speed));
}
/* Sustained off-route detector with accuracy-aware threshold + reroute cooldown. */
function createOffRouteDetector(opts={}){
 const base=opts.baseThresholdMeters??65,needed=opts.consecutiveFixes??3,cooldown=opts.cooldownMs??30000;
 let streak=0,lastRerouteAt=-Infinity,offRoute=false;
 return {
  update({offRouteMeters,accuracy=0,now=Date.now()}){
   const threshold=Math.max(base,Math.min(180,(accuracy||0)*1.5));
   const isOff=offRouteMeters>threshold;
   streak=isOff?streak+1:0;
   if(!isOff)offRoute=false;
   let shouldReroute=false;
   if(isOff&&streak>=needed){offRoute=true;if(now-lastRerouteAt>=cooldown){shouldReroute=true;lastRerouteAt=now;streak=0;}}
   return {isOff,offRoute,threshold,streak,shouldReroute};
  },
  reset(){streak=0;offRoute=false;lastRerouteAt=-Infinity;}
 };
}
const HIGHWAY_SPEED_KMH={motorway:110,trunk:100,primary:90,secondary:80,tertiary:70,unclassified:60,residential:40,service:25,track:25,path:10};
function graphFromWays(elements,bounds){
 const nodes=new Map();let edges=0;
 const addNode=(key,lat,lng)=>{if(!nodes.has(key))nodes.set(key,{lat,lng,links:[]});return nodes.get(key)};
 for(const way of elements||[]){
  const g=way.geometry||[],ids=way.nodes||[],tags=way.tags||{};
  const speed=(HIGHWAY_SPEED_KMH[tags.highway]||50)/3.6;
  const oneway=tags.oneway==='yes'||tags.oneway==='true'||tags.oneway==='1';
  const reverseOneway=tags.oneway==='-1';
  for(let i=1;i<g.length;i++){
   const a=g[i-1],b=g[i];
   if(![a.lat,a.lon,b.lat,b.lon].every(Number.isFinite))continue;
   /* Prefer real OSM node ids so ways sharing a junction connect; fall back to rounded coords. */
   const ka=ids[i-1]!=null?'n'+ids[i-1]:a.lat.toFixed(6)+','+a.lon.toFixed(6);
   const kb=ids[i]!=null?'n'+ids[i]:b.lat.toFixed(6)+','+b.lon.toFixed(6);
   if(ka===kb)continue;
   const d=haversine({lat:a.lat,lng:a.lon},{lat:b.lat,lng:b.lon});if(!(d>0))continue;
   const na=addNode(ka,a.lat,a.lon),nb=addNode(kb,b.lat,b.lon);
   const w={to:kb,meters:d,seconds:d/speed};
   if(!reverseOneway&&!na.links.some(l=>l.to===kb&&Math.abs(l.meters-d)<0.01)){na.links.push(w);edges++;}
   if(!oneway&&!nb.links.some(l=>l.to===ka&&Math.abs(l.meters-d)<0.01)){nb.links.push({to:ka,meters:d,seconds:d/speed});edges++;}
  }
 }
 return {version:2,nodes:Object.fromEntries(nodes),edges,downloadedAt:new Date().toISOString(),bounds:bounds||null};
}
/* Grid index for nearest-node lookup without scanning the whole graph. */
function buildNodeIndex(graph,cellDeg=0.05){
 const cells=new Map();
 for(const [key,n] of Object.entries(graph.nodes)){
  const c=Math.floor(n.lat/cellDeg)+':'+Math.floor(n.lng/cellDeg);
  if(!cells.has(c))cells.set(c,[]);cells.get(c).push(key);
 }
 return {cells,cellDeg};
}
function nearestGraphNode(graph,index,p){
 if(!index||!index.cells)index=buildNodeIndex(graph);
 const {cells,cellDeg}=index,cy=Math.floor(p.lat/cellDeg),cx=Math.floor(p.lng/cellDeg);
 let best=null,bestD=Infinity;
 for(let ring=0;ring<=40;ring++){
  for(let y=cy-ring;y<=cy+ring;y++)for(let x=cx-ring;x<=cx+ring;x++){
   if(ring>0&&Math.abs(y-cy)!==ring&&Math.abs(x-cx)!==ring)continue;
   const bucket=cells.get(y+':'+x);if(!bucket)continue;
   for(const key of bucket){const n=graph.nodes[key],d=haversine(p,n);if(d<bestD){bestD=d;best=key;}}
  }
  /* Once a hit is closer than the next ring's inner edge, it is the nearest. */
  if(best&&bestD<ring*cellDeg*90000)break;
  if(ring>0&&cells.size&&ring*cellDeg>10)break;
 }
 if(!best){for(const [key,n] of Object.entries(graph.nodes)){const d=haversine(p,n);if(d<bestD){bestD=d;best=key;}}}
 return {key:best,distance:bestD};
}
function dijkstra(graph,startKey,endKey){
 if(!graph.nodes[startKey]||!graph.nodes[endKey])return null;
 const dist=new Map([[startKey,0]]),meters=new Map([[startKey,0]]),prev=new Map(),done=new Set();
 const heap=[[0,startKey]];
 const push=item=>{heap.push(item);let i=heap.length-1;while(i>0){const par=(i-1)>>1;if(heap[par][0]<=heap[i][0])break;[heap[par],heap[i]]=[heap[i],heap[par]];i=par;}};
 const pop=()=>{const top=heap[0],last=heap.pop();if(heap.length){heap[0]=last;let i=0;for(;;){let l=2*i+1,r=l+1,m=i;if(l<heap.length&&heap[l][0]<heap[m][0])m=l;if(r<heap.length&&heap[r][0]<heap[m][0])m=r;if(m===i)break;[heap[m],heap[i]]=[heap[i],heap[m]];i=m;}}return top;};
 while(heap.length){
  const [du,u]=pop();if(done.has(u))continue;done.add(u);if(u===endKey)break;
  for(const link of graph.nodes[u].links){
   const v=link.to,w=typeof link==='object'?(link.seconds??link.meters/15):link[1]/15;
   const m=typeof link==='object'?link.meters:link[1];
   if(done.has(v))continue;
   const nd=du+w;
   if(nd<(dist.get(v)??Infinity)){dist.set(v,nd);meters.set(v,(meters.get(u)||0)+m);prev.set(v,u);push([nd,v]);}
  }
 }
 if(!dist.has(endKey))return null;
 const keys=[];let cur=endKey;
 while(cur){keys.push(cur);if(cur===startKey)break;cur=prev.get(cur);}
 if(keys[keys.length-1]!==startKey)return null;
 keys.reverse();
 return {keys,seconds:dist.get(endKey),meters:meters.get(endKey),coords:keys.map(k=>[graph.nodes[k].lng,graph.nodes[k].lat])};
}
function offlineRoute(graph,index,from,to){
 const a=nearestGraphNode(graph,index,from),b=nearestGraphNode(graph,index,to);
 if(!a.key||!b.key)return {error:'empty'};
 if(a.distance>5000||b.distance>5000)return {error:'far',startSnapMeters:a.distance,endSnapMeters:b.distance};
 const path=dijkstra(graph,a.key,b.key);
 if(!path)return {error:'noroute',startSnapMeters:a.distance,endSnapMeters:b.distance};
 const coords=[[from.lng,from.lat],...path.coords,[to.lng,to.lat]];
 return {...path,coords,meters:path.meters+a.distance+b.distance,seconds:path.seconds+(a.distance+b.distance)/12,startSnapMeters:a.distance,endSnapMeters:b.distance};
}
function tileXY(lat,lon,z){const n=2**z,latRad=Math.max(-85.0511,Math.min(85.0511,lat))*Math.PI/180;return {x:Math.floor((lon+180)/360*n),y:Math.floor((1-Math.asinh(Math.tan(latRad))/Math.PI)/2*n)}}
function tilesForBounds(bounds,minZoom=4,maxZoom=9,urlFor){
 const out=[],seen=new Set();
 for(let z=minZoom;z<=maxZoom;z++){
  const a=tileXY(bounds.north,bounds.west,z),c=tileXY(bounds.south,bounds.east,z),n=2**z;
  for(let x=Math.max(0,a.x);x<=Math.min(n-1,c.x);x++)for(let y=Math.max(0,a.y);y<=Math.min(n-1,c.y);y++){
   const url=urlFor(z,x,y);if(seen.has(url))continue;seen.add(url);out.push({z,x,y,url});
  }
 }
 return out;
}
return {haversine,bearing,projectToSegment,routeProgress,etaSeconds,createOffRouteDetector,graphFromWays,buildNodeIndex,nearestGraphNode,dijkstra,offlineRoute,tileXY,tilesForBounds,HIGHWAY_SPEED_KMH};
});

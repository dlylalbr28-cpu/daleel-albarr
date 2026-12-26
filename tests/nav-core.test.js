'use strict';
const assert=require('node:assert');
const N=require('../nav-core.js');
let passed=0;const t=(name,fn)=>{fn();passed++;console.log('✓',name)};

/* Route: Tayma area, east then north (GeoJSON lng,lat) */
const route=[[38.50,27.60],[38.55,27.60],[38.60,27.60],[38.60,27.65]];
t('progress on segment (not just vertices): halfway along first segment',()=>{
 const p=N.routeProgress(route,{lat:27.60,lng:38.525});
 assert.ok(p.offRouteMeters<5,p.offRouteMeters);
 assert.ok(Math.abs(p.alongMeters-2460)<150,p.alongMeters);
 assert.ok(p.remainingMeters<p.totalMeters-2000);
});
t('remaining distance decreases as car moves',()=>{
 const a=N.routeProgress(route,{lat:27.60,lng:38.51}).remainingMeters;
 const b=N.routeProgress(route,{lat:27.60,lng:38.58}).remainingMeters;
 const c=N.routeProgress(route,{lat:27.64,lng:38.60}).remainingMeters;
 assert.ok(a>b&&b>c,`${a} ${b} ${c}`);
});
t('off-route distance measured perpendicular to segment',()=>{
 const p=N.routeProgress(route,{lat:27.603,lng:38.55}); /* ~333m north */
 assert.ok(p.offRouteMeters>280&&p.offRouteMeters<390,p.offRouteMeters);
});
t('ETA uses live speed and route average',()=>{
 const slow=N.etaSeconds(10000,{speedMps:10,routeDistanceMeters:20000,routeDurationSeconds:1000});
 const fast=N.etaSeconds(10000,{speedMps:30,routeDistanceMeters:20000,routeDurationSeconds:1000});
 assert.ok(slow>fast,`${slow} ${fast}`);
 assert.strictEqual(N.etaSeconds(0,{}),0);
});
t('off-route detector: needs 3 sustained fixes, then cooldown',()=>{
 const d=N.createOffRouteDetector({baseThresholdMeters:65,consecutiveFixes:3,cooldownMs:30000});
 assert.strictEqual(d.update({offRouteMeters:200,accuracy:10,now:0}).shouldReroute,false);
 assert.strictEqual(d.update({offRouteMeters:200,accuracy:10,now:1000}).shouldReroute,false);
 const third=d.update({offRouteMeters:200,accuracy:10,now:2000});
 assert.strictEqual(third.shouldReroute,true);assert.strictEqual(third.offRoute,true);
 /* still off route but inside cooldown: no reroute spam */
 d.update({offRouteMeters:200,accuracy:10,now:3000});d.update({offRouteMeters:200,accuracy:10,now:4000});
 assert.strictEqual(d.update({offRouteMeters:200,accuracy:10,now:5000}).shouldReroute,false);
 /* back on route clears state */
 assert.strictEqual(d.update({offRouteMeters:10,accuracy:10,now:6000}).offRoute,false);
});
t('detector threshold respects poor GPS accuracy',()=>{
 const d=N.createOffRouteDetector({});
 const r=d.update({offRouteMeters:100,accuracy:100,now:0});
 assert.strictEqual(r.isOff,false); /* threshold 150m */
});

/* Offline road graph from Overpass-like ways sharing OSM node ids */
const ways=[
 {nodes:[1,2,3],geometry:[{lat:27.60,lon:38.50},{lat:27.60,lon:38.55},{lat:27.60,lon:38.60}],tags:{highway:'primary'}},
 {nodes:[3,4,5],geometry:[{lat:27.60,lon:38.60},{lat:27.63,lon:38.60},{lat:27.65,lon:38.60}],tags:{highway:'secondary'}},
 {nodes:[2,6],geometry:[{lat:27.60,lon:38.55},{lat:27.65,lon:38.55}],tags:{highway:'track'}},
 {nodes:[6,5],geometry:[{lat:27.65,lon:38.55},{lat:27.65,lon:38.60}],tags:{highway:'track'}},
];
t('graph connects ways at shared OSM nodes',()=>{
 const g=N.graphFromWays(ways,'bbox');
 assert.strictEqual(Object.keys(g.nodes).length,6);
 assert.ok(g.nodes['n3'].links.some(l=>l.to==='n4'));
 assert.ok(g.edges>=10);
});
t('offline Dijkstra route prefers faster primary road over track shortcut',()=>{
 const g=N.graphFromWays(ways,'bbox');const idx=N.buildNodeIndex(g);
 const res=N.offlineRoute(g,idx,{lat:27.6005,lng:38.5005},{lat:27.6495,lng:38.5995});
 assert.ok(!res.error,JSON.stringify(res));
 assert.ok(res.coords.length>=5);
 assert.ok(res.meters>14000&&res.meters<17000,res.meters);
 assert.ok(res.seconds>500&&res.seconds<1100,res.seconds);
});
t('offline route errors when destination far from downloaded network',()=>{
 const g=N.graphFromWays(ways,'bbox');const idx=N.buildNodeIndex(g);
 const res=N.offlineRoute(g,idx,{lat:27.60,lng:38.50},{lat:28.50,lng:39.50});
 assert.strictEqual(res.error,'far');
});
t('oneway respected',()=>{
 const g=N.graphFromWays([{nodes:[1,2],geometry:[{lat:27.6,lon:38.5},{lat:27.6,lon:38.55}],tags:{highway:'residential',oneway:'yes'}}],'b');
 assert.ok(g.nodes['n1'].links.length===1&&g.nodes['n2'].links.length===0);
});
t('satellite tiles enumeration bounded and deduped',()=>{
 const tiles=N.tilesForBounds({north:27.9,south:27.4,west:38.3,east:38.8},4,9,(z,x,y)=>`https://gibs.earthdata.nasa.gov/${z}/${y}/${x}.jpg`);
 assert.ok(tiles.length>0&&tiles.length<2500,tiles.length);
 assert.strictEqual(new Set(tiles.map(t=>t.url)).size,tiles.length);
 assert.ok(tiles.every(t=>t.z>=4&&t.z<=9));
});
t('bearing east/north',()=>{
 assert.ok(Math.abs(N.bearing({lat:27.6,lng:38.5},{lat:27.6,lng:38.6})-90)<2);
 assert.ok(N.bearing({lat:27.6,lng:38.5},{lat:27.7,lng:38.5})<2);
});
console.log(`\n${passed} tests passed`);

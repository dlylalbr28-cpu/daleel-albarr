'use strict';
const $=id=>document.getElementById(id),KEY='daleel-albarr-v2';
const TAYMA={lat:27.6226,lng:38.5393};let data=loadData(),currentPosition=null,pendingPoint=null,recording=false,track=[],recordWatchId=null,followWatchId=null,addMode=false,currentLayer='satellite',searchMarker=null,userMarker=null,trackLine=null;
$('appShell').classList.toggle('sidebar-hidden',innerWidth>800);
const map=L.map('map',{zoomControl:false,minZoom:4,worldCopyJump:true,dragging:true,touchZoom:true,doubleClickZoom:true,scrollWheelZoom:true,zoomSnap:.25,zoomDelta:.5,wheelPxPerZoomLevel:80,inertia:true,inertiaDeceleration:2500,inertiaMaxSpeed:1800,easeLinearity:.2,bounceAtZoomLimits:false,zoomAnimation:true,markerZoomAnimation:true,fadeAnimation:false}).setView([27.3,39.5],6);map.createPane('labelsPane');map.getPane('labelsPane').style.zIndex=650;map.getPane('labelsPane').style.pointerEvents='none';L.control.zoom({position:'bottomleft'}).addTo(map);
const imagery=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,keepBuffer:3,updateWhenIdle:false,updateWhenZooming:false,attribution:'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics'});
const SAT_META_KEY='daleel-satellite-meta-v1';let satMeta=null;try{satMeta=JSON.parse(localStorage.getItem(SAT_META_KEY))}catch{}
let nasaDate=(satMeta&&satMeta.date)||new Date(Date.now()-2*86400000).toISOString().slice(0,10);
let nasaLayer=(satMeta&&satMeta.layer)||'VIIRS_NOAA20_CorrectedReflectance_TrueColor';
const nasaUrl=z=>`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${nasaLayer}/default/${nasaDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`;
const nasaOffline=L.tileLayer(nasaUrl(),{crossOrigin:true,minZoom:1,maxZoom:19,maxNativeZoom:9,keepBuffer:3,updateWhenIdle:false,updateWhenZooming:false,attribution:'NASA GIBS · '+nasaLayer+' · '+nasaDate});
const esriLabels=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,opacity:.95,pane:'labelsPane',keepBuffer:3,updateWhenIdle:false,updateWhenZooming:false,attribution:'Labels © Esri'});let labelsVisible=true;
const osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,keepBuffer:3,updateWhenIdle:false,updateWhenZooming:false,attribution:'© OpenStreetMap contributors'});
const topo=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,opacity:.48,keepBuffer:3,updateWhenIdle:false,updateWhenZooming:false,attribution:'Terrain hillshade © Esri'});
let markers=L.layerGroup().addTo(map),routeLayer=L.layerGroup().addTo(map),wildLabels=L.layerGroup().addTo(map),offlineSatelliteMode=false,wildFetchTimer=null,wildFetchController=null,wildLabelCount=0,wildFetchedBounds=null;let destination=null,routeGeometry=null,navigating=false,vehicleMarker=null,navWatchId=null,selectedMapPoint=null,routeDistanceMeters=null,routeDurationSeconds=null,rerouting=false,lastRerouteAt=0,smoothedSpeedMps=null,lastNavFix=null,vehicleAnimFrame=null,vehicleAnimFrom=null,followMode=true,mapDragging=false,suppressFollowPause=0,lastNavUiAt=0,lastNavUiPos=null;const offRouteDetector=DaleelNav.createOffRouteDetector({baseThresholdMeters:65,consecutiveFixes:3,cooldownMs:30000});imagery.addTo(map);if(labelsVisible)esriLabels.addTo(map);
function setMapSummary(name,subtitle){setText('mapTitle',name||'الوجهة المحددة');setText('mapSubtitle',subtitle||'حدد وجهة لعرض المسافة والوقت');}
function formatDistance(m){return m>=1000?(m/1000).toFixed(1)+' كم':Math.round(m)+' م'}
function drawBlueRoute(latlngs){routeLayer.clearLayers();L.polyline(latlngs,{color:'#ffffff',weight:11,opacity:.92,lineCap:'round',lineJoin:'round'}).addTo(routeLayer);L.polyline(latlngs,{color:'#2585ff',weight:7,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(routeLayer)}
function vehicleIcon(){return L.divIcon({className:'vehicle-marker-wrap',html:'<span class="vehicle-marker" aria-label="موقع المركبة"><i class="vehicle-heading">▲</i>🚙</span>',iconSize:[48,48],iconAnchor:[24,24]})}
function animateVehicle(to,heading){if(!vehicleMarker){vehicleMarker=L.marker([to.lat,to.lng],{icon:vehicleIcon(),zIndexOffset:1200,interactive:false}).addTo(map);vehicleAnimFrom={...to};return}const from=vehicleAnimFrom||{lat:vehicleMarker.getLatLng().lat,lng:vehicleMarker.getLatLng().lng};if(Math.abs(from.lat-to.lat)<1e-7&&Math.abs(from.lng-to.lng)<1e-7)return;const start=performance.now(),dur=700;if(vehicleAnimFrame)cancelAnimationFrame(vehicleAnimFrame);const step=now=>{const t=Math.min(1,(now-start)/dur),e=1-Math.pow(1-t,3);const cur={lat:from.lat+(to.lat-from.lat)*e,lng:from.lng+(to.lng-from.lng)*e};vehicleMarker.setLatLng([cur.lat,cur.lng]);vehicleAnimFrom=cur;if(t<1)vehicleAnimFrame=requestAnimationFrame(step)};vehicleAnimFrame=requestAnimationFrame(step);const el=vehicleMarker.getElement()?.querySelector('.vehicle-heading');if(el&&Number.isFinite(heading))el.style.transform=`translate(-50%,-50%) rotate(${heading}deg)`;}

/* V29: تحريك الخريطة بالإصبع أثناء الملاحة — السحب يوقف المتابعة التلقائية
   مؤقتاً حتى لا ترجع الخريطة للسيارة مع كل قراءة GPS، وزر «متابعة السيارة» يعيدها. */
const _textCache={};function setText(id,v){if(_textCache[id]===v)return;_textCache[id]=v;const e=$(id);if(e)e.textContent=v}
function updateRecenterBtn(){const b=$('recenterBtn');if(!b)return;const show=(navigating||followingTrackId)&&!followMode;b.hidden=!show;b.setAttribute('aria-hidden',String(!show))}
function pauseFollow(){if(!(navigating||followingTrackId)||!followMode)return;followMode=false;updateRecenterBtn();toast('حرّك الخريطة براحتك — اضغط «متابعة السيارة» للرجوع لموقعك')}
function resumeFollow(){followMode=true;updateRecenterBtn();if(currentPosition){suppressFollowPause++;map.panTo([currentPosition.lat,currentPosition.lng],{animate:true,duration:.5});setTimeout(()=>suppressFollowPause=Math.max(0,suppressFollowPause-1),600)}toast('رجعت متابعة السيارة')}
map.on('dragstart',()=>{mapDragging=true;pauseFollow()});
map.on('dragend',()=>{mapDragging=false});
map.on('zoomstart',()=>{if(!suppressFollowPause)pauseFollow()});
function followCar(here){if(!followMode||mapDragging)return;const pt=map.latLngToContainerPoint(here),size=map.getSize();if(pt.x<size.x*.22||pt.x>size.x*.78||pt.y<size.y*.25||pt.y>size.y*.72)map.panTo(here,{animate:true,duration:.6,easeLinearity:.25})}
function formatEta(sec){if(!Number.isFinite(sec)||sec<=0)return 'وصلت';const m=Math.max(1,Math.round(sec/60));return m>=60?`${Math.floor(m/60)} س ${m%60} د`:`${m} دقيقة`}
function loadData(){try{const x=JSON.parse(localStorage.getItem(KEY))||{};return {places:Array.isArray(x.places)?x.places:[],tracks:Array.isArray(x.tracks)?x.tracks:[],preparedTrips:Array.isArray(x.preparedTrips)?x.preparedTrips:[]}}catch{return {places:[],tracks:[],preparedTrips:[]}}}function persist(){localStorage.setItem(KEY,JSON.stringify(data));renderSaved();renderSavedTracks();renderPreparedTrips()}
function toast(s){const e=$('toast');e.textContent=s;e.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('show'),2600)}function fmt(n){return Number(n).toFixed(6)}function coord(p){return `${fmt(p.lat)}, ${fmt(p.lng)}`}

let pendingSavedTrip=false;
function goToMap(){
 if(innerWidth<=800)$('sidebar').classList.remove('open');else $('appShell').classList.add('sidebar-hidden');
 document.querySelectorAll('.nav-btn').forEach(x=>x.classList.toggle('active',x.dataset.tab==='map'));
 if(typeof updateMenuButton==='function')updateMenuButton();
 setTimeout(()=>map.invalidateSize({pan:false}),320);
}
function directToDestination(lat,lng,name){
 destination={lat:Number(lat),lng:Number(lng),name:name||'الوجهة المحددة'};selectedMapPoint={lat:destination.lat,lng:destination.lng};
 routeGeometry=null;routeDistanceMeters=null;routeDurationSeconds=null;routeLayer.clearLayers();
 $('destinationName').textContent=destination.name;$('routeBtn').disabled=false;$('clearRouteBtn').disabled=false;$('startNavBtn').disabled=true;
 $('routeSummary').textContent='تم تحديد الوجهة. افتح الموقع لرسم المسار وبدء الرحلة.';
 setMapSummary(destination.name,'جارٍ تجهيز المسار إلى هذا الموقع…');
 $('mapInstruction').textContent=`الوجهة: ${destination.name}`;
 goToMap();
 map.setView([destination.lat,destination.lng],Math.max(map.getZoom(),13));
 map.closePopup();pendingSavedTrip=true;openLocationPrompt();
}
function showSavedPlace(p){
 destination={lat:Number(p.lat),lng:Number(p.lng),name:p.name||'موقع محفوظ'};selectedMapPoint={lat:destination.lat,lng:destination.lng};
 routeGeometry=null;routeDistanceMeters=null;routeDurationSeconds=null;routeLayer.clearLayers();
 $('destinationName').textContent=destination.name;$('routeBtn').disabled=false;$('clearRouteBtn').disabled=false;$('startNavBtn').disabled=true;
 $('routeSummary').textContent='تم تحديد الوجهة من مواقعك المحفوظة. افتح الموقع لرسم المسار وبدء الرحلة.';
 setMapSummary(destination.name,'جارٍ تجهيز المسار إلى هذا الموقع…');
 $('mapInstruction').textContent=`الوجهة: ${destination.name}`;
 goToMap();
 map.setView([destination.lat,destination.lng],Math.max(map.getZoom(),13));
 markers.eachLayer(m=>{if(m.options.placeId===p.id)m.openPopup()});
 pendingSavedTrip=true;openLocationPrompt();
}
function renderSaved(){const list=$('savedList');$('savedCount').textContent=data.places.length;if(!data.places.length){list.innerHTML='<div class="empty">لا توجد مواقع محفوظة بعد.</div>';return}list.replaceChildren();data.places.forEach((p,i)=>{const row=document.createElement('div');row.className='saved-item';const dot=document.createElement('i');dot.className='pin-dot';const meta=document.createElement('div');meta.className='saved-meta';const name=document.createElement('strong');name.textContent=p.name;const small=document.createElement('small');small.textContent=coord(p);meta.append(name,small);const go=document.createElement('button');go.textContent='عرض';go.onclick=()=>showSavedPlace(p);const del=document.createElement('button');del.textContent='حذف';del.onclick=()=>{if(confirm(`حذف الموقع «${p.name}»؟`)){data.places.splice(i,1);persist();drawMarkers()}};row.append(dot,meta,go,del);list.append(row)})}
function placePopupContent(p){const box=document.createElement('div');const b=document.createElement('b');b.textContent=p.name||'الموقع المحدد';const c=document.createElement('div');c.textContent=coord(p);box.append(b,c);if(currentPosition){const km=map.distance([currentPosition.lat,currentPosition.lng],[p.lat,p.lng])/1000;const d=document.createElement('div');d.textContent=`المسافة المباشرة: ${km.toFixed(1)} كم`;const t=document.createElement('div');t.textContent=`وقت تقريبي: ${Math.max(1,Math.round(km/100*60))} دقيقة (على أساس 100 كم/ساعة)`;box.append(d,t)}if(p.notes){const n=document.createElement('p');n.textContent=p.notes;box.append(n)}return box}
function drawMarkers(){markers.clearLayers();data.places.forEach(p=>{const m=L.marker([p.lat,p.lng]).addTo(markers);m.options.placeId=p.id;m.bindPopup(()=>placePopupContent(p))})}
function updateConnection(){const on=navigator.onLine;$('connection').classList.toggle('offline',!on);$('connection').innerHTML=`<i></i>${on?'متصل بالإنترنت':'بدون إنترنت'}`}
function showPosition(pos){currentPosition={lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy,speed:pos.coords.speed,heading:pos.coords.heading,timestamp:pos.timestamp||Date.now()};setText('coords',`${coord(currentPosition)} · دقة تقريبية ${Math.round(currentPosition.accuracy)} م`);$('copyCoordsBtn').disabled=false;$('saveCurrentBtn').disabled=false;$('gpsHint').textContent='تم تحديد الموقع من GPS؛ الدقة تعتمد على الجهاز والسماء المفتوحة.';if(!userMarker)userMarker=L.circleMarker([currentPosition.lat,currentPosition.lng],{radius:9,color:'#fff',weight:2,fillColor:'#62b7e5',fillOpacity:1}).addTo(map).bindPopup('موقعك الحالي');else userMarker.setLatLng([currentPosition.lat,currentPosition.lng]);if(navigating||followingTrackId){
 const heading=Number.isFinite(pos.coords.heading)?pos.coords.heading:(lastNavFix&&DaleelNav.haversine(lastNavFix,currentPosition)>8?DaleelNav.bearing(lastNavFix,currentPosition):null);
 if(Number.isFinite(pos.coords.speed)&&pos.coords.speed>=0)smoothedSpeedMps=smoothedSpeedMps==null?pos.coords.speed:smoothedSpeedMps*0.6+pos.coords.speed*0.4;
 animateVehicle(currentPosition,heading);
 if(navigating&&routeGeometry?.coordinates?.length&&(Date.now()-lastNavUiAt>800||!lastNavUiPos||DaleelNav.haversine(lastNavUiPos,currentPosition)>20)){
  lastNavUiAt=Date.now();lastNavUiPos={...currentPosition};
  const prog=DaleelNav.routeProgress(routeGeometry.coordinates,currentPosition);
  if(prog){
   const eta=DaleelNav.etaSeconds(prog.remainingMeters,{speedMps:smoothedSpeedMps,routeDistanceMeters,routeDurationSeconds});
   setText('navRemaining',formatDistance(prog.remainingMeters));
   setText('navEta',prog.remainingMeters>45?formatEta(eta).replace(' دقيقة',' د'):'—');
   setText('navSideDistance',formatDistance(prog.remainingMeters));
   setText('navSideEta',prog.remainingMeters>45?formatEta(eta):'وصلت');
   setText('mapTitle',destination?.name||'الوجهة المحددة');
   setText('mapSubtitle',`المتبقي ${formatDistance(prog.remainingMeters)} · الوقت التقريبي ${formatEta(eta)}${navigator.onLine?'':' · دون إنترنت (GPS يعمل)'}`);
   const det=offRouteDetector.update({offRouteMeters:prog.offRouteMeters,accuracy:currentPosition.accuracy||0,now:Date.now()});
   if(prog.offRouteMeters<40&&prog.remainingMeters<45){setText('navInstruction','وصلت إلى وجهتك');setText('navRoadName',destination?.name||'انتهت الرحلة');}
   else if(rerouting){setText('navInstruction','خرجت عن المسار — جارٍ إعادة التوجيه…');setText('navRoadName',`بعيد عن الخط الأزرق ${Math.round(prog.offRouteMeters)} م`);}
   else if(det.offRoute){setText('navInstruction','أنت خارج المسار');setText('navRoadName',`بعيد عن الخط الأزرق ${Math.round(prog.offRouteMeters)} م — ستتم إعادة التوجيه تلقائياً`);}
   else if(det.isOff){setText('navInstruction','تنبيه: ابتعدت عن المسار');setText('navRoadName',`بعيد عن الخط الأزرق ${Math.round(prog.offRouteMeters)} م`);}
   else{setText('navInstruction','تابع المسار الأزرق');setText('navRoadName',`إلى ${destination?.name||'الوجهة المحددة'}`);}
   if(det.shouldReroute&&!rerouting)rerouteFromCurrent();
  }
 }
 lastNavFix={...currentPosition};
}
if(recording){const last=track[track.length-1];if(!last||map.distance([last.lat,last.lng],[currentPosition.lat,currentPosition.lng])>5){track.push({lat:currentPosition.lat,lng:currentPosition.lng,time:new Date().toISOString()});drawTrack();updateTrackInfo()}}}
function locate(){if((navigating||followingTrackId)&&currentPosition){resumeFollow();return}if(!navigator.geolocation){toast('المتصفح لا يدعم تحديد الموقع');return}$('gpsHint').textContent='جارٍ تحديد موقعك…';navigator.geolocation.getCurrentPosition(p=>{showPosition(p);map.setView([p.coords.latitude,p.coords.longitude],15);toast('تم تحديد موقعك')},e=>{const msg={1:'اسمح للمتصفح بالوصول إلى الموقع',2:'تعذر تحديد الموقع؛ جرّب مكاناً مفتوحاً',3:'انتهت مهلة تحديد الموقع'}[e.code]||'تعذر تحديد الموقع';$('gpsHint').textContent=msg;toast(msg)},{enableHighAccuracy:true,timeout:20000,maximumAge:5000})}
$('locateBtn').onclick=locate;$('mapLocateBtn').onclick=locate;$('recenterBtn').onclick=resumeFollow;$('copyCoordsBtn').onclick=()=>currentPosition&&navigator.clipboard.writeText(coord(currentPosition)).then(()=>toast('تم نسخ الإحداثيات')).catch(()=>toast('تعذر النسخ'));
function openSave(p){pendingPoint=p;$('placeName').value='';$('placeNotes').value='';$('dialogCoords').textContent=coord(p);$('saveDialog').showModal()}
$('saveForm').addEventListener('submit',e=>{e.preventDefault();const name=$('placeName').value.trim();if(!name||!pendingPoint)return;data.places.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),name,notes:$('placeNotes').value.trim(),lat:pendingPoint.lat,lng:pendingPoint.lng,createdAt:new Date().toISOString()});persist();drawMarkers();$('saveDialog').close();toast('تم حفظ الموقع')});$('saveCurrentBtn').onclick=()=>currentPosition&&openSave(currentPosition);
$('addPinBtn').onclick=()=>{addMode=!addMode;$('addPinBtn').classList.toggle('active',addMode);$('mapInstruction').textContent=addMode?'اضغط على نقطة في الخريطة لحفظها.':'تم إلغاء وضع إضافة الموقع';toast(addMode?'اختر الموقع على الخريطة':'تم إلغاء الإضافة')};
map.on('click',async e=>{if(addMode){openSave({lat:e.latlng.lat,lng:e.latlng.lng});addMode=false;$('addPinBtn').classList.remove('active');return}const point={lat:e.latlng.lat,lng:e.latlng.lng};selectedMapPoint=point;const km=currentPosition?map.distance([currentPosition.lat,currentPosition.lng],e.latlng)/1000:null;const mins=km===null?null:Math.max(1,Math.round(km/100*60));setText('mapTitle','الموقع المحدد');setText('mapSubtitle',km===null?'حدد موقعك لعرض المسافة والوقت':`المسافة المباشرة ${km.toFixed(1)} كم · الوقت التقريبي ${mins} دقيقة`);const box=document.createElement('div');const title=document.createElement('b');title.textContent='الموقع المحدد';const d=document.createElement('div');d.textContent=km===null?'حدد موقعك لمعرفة المسافة':`المسافة المباشرة: ${km.toFixed(1)} كم`;const t=document.createElement('div');t.textContent=mins===null?'الوقت يظهر بعد تحديد موقعك':`الوقت التقريبي: ${mins} دقيقة (تقدير مباشر على أساس 100 كم/ساعة)`;const go=document.createElement('button');go.textContent='تحديد كوجهة';go.style.cssText='margin-top:8px;padding:7px 10px;background:#1677f2;color:#fff;border-radius:8px';go.onclick=()=>{const picked=title.textContent||'الموقع المحدد';destination={lat:point.lat,lng:point.lng,name:picked};setText('mapTitle',picked);$('destinationName').textContent=destination.name;$('routeBtn').disabled=false;setText('mapSubtitle',selectedDistanceText(point.lat,point.lng));map.closePopup();toast('تم تحديد الوجهة؛ اضغط رسم المسار لحساب مسافة الطريق ووقته')};box.append(title,d,t,go);L.popup().setLatLng(e.latlng).setContent(box).openOn(map);if(navigator.onLine){try{const u=`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${point.lat}&lon=${point.lng}&zoom=14&accept-language=ar`;const r=await fetch(u,{headers:{Accept:'application/json'}});if(r.ok){const j=await r.json();const name=j.name||j.address?.neighbourhood||j.address?.suburb||j.address?.village||j.address?.town||j.address?.city||j.address?.county||j.address?.state||'منطقة غير مسماة في البيانات المتاحة';if(selectedMapPoint===point){setText('mapTitle',name);setText('mapSubtitle',km===null?'حدد موقعك لعرض المسافة والوقت':`يبعد ${km.toFixed(1)} كم · الوقت التقريبي ${mins} دقيقة`);title.textContent=name;}}}catch{if(selectedMapPoint===point)setText('mapTitle','موقع محدد على الخريطة')}}});
function setLayer(which){if(which==='terrain'){if(map.hasLayer(topo)){topo.remove();currentLayer='satellite';$('terrainBtn').classList.remove('active');$('terrainBtn').textContent='إظهار التضاريس';$('layerCredit').textContent='الخريطة الفضائية الأساسية · Esri'}else{topo.addTo(map);currentLayer='terrain';$('terrainBtn').classList.add('active');$('terrainBtn').textContent='إخفاء التضاريس';$('layerCredit').textContent='صور فضائية Esri مع تظليل التضاريس'}}}

// تحميل أسماء المعالم البرية المسجلة في OpenStreetMap حسب الجزء الظاهر من الخريطة.
function setLabelsVisible(v,announce=true){
 labelsVisible=!!v;try{localStorage.setItem('daleel-labels-visible',labelsVisible?'1':'0')}catch{}
 if(labelsVisible){
  if(!offlineSatelliteMode&&!map.hasLayer(esriLabels))esriLabels.addTo(map);
  if(!map.hasLayer(wildLabels))wildLabels.addTo(map);
  scheduleWildLabels();
  if(announce)toast(map.getZoom()>=8?'تم إظهار أسماء المناطق':'تم إظهار الأسماء — كبّر الخريطة لتظهر أسماء الأماكن البرية');
 }else{
  if(wildFetchController)wildFetchController.abort();
  wildLabels.clearLayers();wildLabelCount=0;
  if(map.hasLayer(esriLabels))map.removeLayer(esriLabels);
  if(map.hasLayer(wildLabels))map.removeLayer(wildLabels);
  $('layerCredit').textContent='أسماء المناطق مخفية';
  if(announce)toast('تم إخفاء أسماء المناطق');
 }
}
function scheduleWildLabels(){if(!labelsVisible)return;clearTimeout(wildFetchTimer);wildFetchTimer=setTimeout(loadWildLabels,450)}
async function loadWildLabels(){
 if(!labelsVisible)return;
 if(map.getZoom()<6){wildLabels.clearLayers();wildLabelCount=0;$('layerCredit').textContent='الأسماء ظاهرة — كبّر الخريطة لإظهار أسماء الأماكن';return}
 if(Array.isArray(window.DALEEL_PLACES)&&window.DALEEL_PLACES.length){
  const zoom=map.getZoom(),b=map.getBounds(),c=map.getCenter();
  const minZoomFor=t=>['city','town'].includes(t)?6:t==='village'?7:['hamlet','locality','suburb','neighbourhood'].includes(t)?8:9;
  const inView=window.DALEEL_PLACES.filter(p=>zoom>=minZoomFor(p.type)&&b.contains([p.lat,p.lng]));
  inView.sort((x,y)=>((x.lat-c.lat)**2+(x.lng-c.lng)**2)-((y.lat-c.lat)**2+(y.lng-c.lng)**2));
  wildLabels.clearLayers();let count=0;const seen=new Set();const placedPts=[];
  for(const p of inView){if(count>=700)break;const key=p.name+'|'+p.lat.toFixed(3)+'|'+p.lng.toFixed(3);if(seen.has(key))continue;seen.add(key);
   const pt=map.latLngToContainerPoint([p.lat,p.lng]);if(placedPts.some(q=>Math.abs(q.x-pt.x)<62&&Math.abs(q.y-pt.y)<21))continue;placedPts.push(pt);
   const kind=p.type==='peak'?'جبل':p.type==='spring'?'عين/نبع':p.type==='water_well'?'بئر':p.type==='fuel'?'محطة وقود':p.type==='hospital'?'مستشفى':['city','town','village','hamlet','locality','suburb','neighbourhood'].includes(p.type)?'منطقة/تجمع':'معلم';
   const icon=L.divIcon({className:'wild-label-icon',html:`<span>${escapeLabel(p.name)}</span>`,iconSize:null});
   const m=L.marker([p.lat,p.lng],{icon,keyboard:false,interactive:true,pane:'labelsPane',zIndexOffset:600}).addTo(wildLabels);
   m.bindPopup(`<b>${escapeLabel(p.name)}</b><br><small>${kind} · أسماء مضمّنة في الفلاش · OpenStreetMap</small>`);count++}
  wildLabelCount=count;
  $('layerCredit').textContent=count?`أسماء مضمّنة دون إنترنت: ${count} · OpenStreetMap`:'لا أسماء مضمّنة في هذا الجزء — كبّر الخريطة أو حرّكها داخل ممرات تيماء';
  return;
 }
}
function escapeLabel(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
/* overpass-api.de currently returns 406 to browser user-agents; try mirrors that accept them. */
const OVERPASS_MIRRORS=['https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass-api.de/api/interpreter'];
async function fetchOverpass(q,{timeoutMs=100000,signal}={}){
 let lastErr=null;
 for(const url of OVERPASS_MIRRORS){
  try{
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
   const onAbort=()=>ctl.abort();if(signal)signal.addEventListener('abort',onAbort,{once:true});
   const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:'data='+encodeURIComponent(q),signal:ctl.signal}).finally(()=>{clearTimeout(timer);if(signal)signal.removeEventListener('abort',onAbort)});
   if(!r.ok)throw Error('overpass '+r.status);
   return await r.json();
  }catch(e){if(signal?.aborted)throw e;lastErr=e}
 }
 throw lastErr||Error('overpass');
}
map.on('moveend zoomend',scheduleWildLabels);map.whenReady(()=>setLabelsVisible(true,false));
$('satelliteBtn').onclick=()=>{if(offlineSatelliteMode){nasaOffline.remove();offlineSatelliteMode=false}if(!map.hasLayer(imagery))imagery.addTo(map);if(labelsVisible){if(!map.hasLayer(esriLabels))esriLabels.addTo(map);if(!map.hasLayer(wildLabels))wildLabels.addTo(map);scheduleWildLabels();}$('satelliteBtn').classList.add('active');$('satelliteBtn').setAttribute('aria-pressed','true');$('layerCredit').textContent='صور الأقمار الصناعية · Esri'};$('terrainBtn').onclick=()=>setLayer('terrain');$('zoomInBtn').onclick=()=>map.zoomIn();$('zoomOutBtn').onclick=()=>map.zoomOut();
function normalizeArabic(s){return s.toLowerCase().replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[\u064B-\u065F\u0670]/g,'').trim()}
async function search(){const q=$('searchInput').value.trim();if(!q)return;const results=$('searchResults');results.replaceChildren();const nums=q.split(/[ ,،]+/).map(Number);if(nums.length>=2&&nums.every(Number.isFinite)&&Math.abs(nums[0])<=90&&Math.abs(nums[1])<=180){const h={lat:nums[0],lon:nums[1],display_name:`إحداثيات ${q}`,name:'الموقع المحدد'};window.__lastSearchHit=h;showSearchPlace(h);return}const local=data.places.filter(p=>normalizeArabic(p.name).includes(normalizeArabic(q)));if(local.length){local.forEach(p=>{const h={lat:p.lat,lon:p.lng,display_name:p.name,name:p.name};addResult(p.name,coord(p),()=>{window.__lastSearchHit=h;showSearchPlace(h)})});}if(!navigator.onLine){if(!local.length)toast('أنت دون إنترنت؛ البحث متاح في مواقعك المحفوظة فقط');return}const loading=document.createElement('div');loading.className='hint';loading.textContent='جارٍ البحث في أسماء الأماكن…';results.append(loading);try{const url='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=ar,en&countrycodes=sa&q='+encodeURIComponent(q);const response=await fetch(url,{headers:{'Accept':'application/json'}});if(!response.ok)throw Error('search failed');const hits=await response.json();loading.remove();const existing=local.map(p=>coord(p));const filtered=hits.filter(h=>!existing.includes(coord({lat:Number(h.lat),lng:Number(h.lon)})));if(!filtered.length&&!local.length){toast('لم تظهر نتيجة مؤكدة. جرّب اسماً آخر أو الإحداثيات.');return}filtered.forEach(h=>{const fn=()=>{window.__lastSearchHit=h;showSearchPlace(h)};addResult(h.name||h.display_name,h.type||h.class,fn)});}catch{loading.remove();if(!local.length)toast('تعذر البحث الآن؛ تحقق من الاتصال وحاول لاحقاً')}}
function addResult(name,detail,fn){const row=document.createElement('div');row.className='result-item';const info=document.createElement('div');const b=document.createElement('strong');b.textContent=name;const s=document.createElement('small');s.textContent=detail;info.append(b,s);const actions=document.createElement('div');actions.style.display='flex';actions.style.gap='5px';const btn=document.createElement('button');btn.textContent='عرض';btn.onclick=()=>{fn();goToMap()};const go=document.createElement('button');go.textContent='توجيه إلى';go.onclick=()=>{fn();const h=window.__lastSearchHit;if(h)directToDestination(h.lat,h.lon,h.name||h.display_name||name)};actions.append(btn,go);row.append(info,actions);$('searchResults').append(row)}
function showSearchPlace(h){const lat=Number(h.lat),lng=Number(h.lon);if(!Number.isFinite(lat)||!Number.isFinite(lng))return;goToMap();map.setView([lat,lng],14);if(searchMarker)map.removeLayer(searchMarker);const title=h.name||h.display_name||'موقع البحث';searchMarker=L.marker([lat,lng]).addTo(map).bindPopup(()=>placePopupContent({name:title,lat,lng})).openPopup();destination={lat,lng,name:title};selectedMapPoint={lat,lng};$('destinationName').textContent=title;$('routeBtn').disabled=false;setMapSummary(title,selectedDistanceText(lat,lng));$('mapInstruction').textContent=`تم تحديد الوجهة: ${title}`;}
function selectedDistanceText(lat,lng){if(!currentPosition)return `إحداثيات الوجهة: ${lat.toFixed(5)}, ${lng.toFixed(5)} · حدد موقعك لحساب المسافة والوقت`;const km=map.distance([currentPosition.lat,currentPosition.lng],[lat,lng])/1000;const mins=Math.max(1,Math.round(km/100*60));return `المسافة المباشرة: ${km.toFixed(1)} كم · الوقت التقريبي: ${mins} دقيقة`;}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('searchBtn').onclick=search;$('searchInput').addEventListener('keydown',e=>{if(e.key==='Enter')search()});
async function ensureCurrentPosition(){
 if(currentPosition)return true;
 if(!navigator.geolocation){toast('المتصفح لا يدعم تحديد الموقع');return false}
 $('routeSummary').textContent='جارٍ تحديد موقعك عبر GPS…';
 try{const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:25000,maximumAge:0}));showPosition(pos);return true}
 catch(e){$('routeSummary').textContent='تعذر تحديد موقعك. اسمح بإذن الموقع وفعّل خدمات الموقع ثم أعد المحاولة.';toast('لم نتمكن من تحديد موقعك');return false}
}

function clearSelectedDestination(){
 destination=null;pendingSavedTrip=false;selectedMapPoint=null;routeGeometry=null;routeDistanceMeters=null;routeDurationSeconds=null;rerouting=false;window.__lastSearchHit=null;
 routeLayer.clearLayers();
 if(searchMarker){map.removeLayer(searchMarker);searchMarker=null;}
 map.closePopup();
 $('destinationName').textContent='لم تُحدد وجهة بعد';
 $('routeSummary').textContent='ابحث عن وجهة ثم اختر «توجيه إلى» من النتائج.';
 $('directionsList').textContent='المسارات المعروضة تعتمد على شبكة الطرق المتاحة فقط، وليست دليلاً على صلاحية المسار الصحراوي.';
 $('navDestination').textContent='—';setText('navRemaining','—');setText('navEta','—');
 setText('navSideDistance','—');setText('navSideEta','—');
 setText('navInstruction','تابع المسار الأزرق');setText('navRoadName','الملاحة المرئية · بدون صوت');
 setText('mapTitle','حدد نقطة على الخريطة');setText('mapSubtitle','ستظهر المسافة والمدة التقديرية من موقعك');
 $('mapInstruction').textContent='استخدم البحث للعثور على معلم، أو اختر «إضافة موقع» ثم اضغط على الخريطة.';
 $('searchInput').value='';$('searchResults').replaceChildren();
 $('routeBtn').disabled=true;$('clearRouteBtn').disabled=true;$('startNavBtn').disabled=true;
 $('endNavBtn').disabled=true;$('navEndButton').disabled=true;$('savePreparedTripBtn').disabled=true;
 offRouteDetector.reset();
}
function applyRoute(coords,meters,seconds,summary,directions){
 if(!destination)return;
 routeGeometry={type:'LineString',coordinates:coords};routeDistanceMeters=meters;routeDurationSeconds=seconds;
 drawBlueRoute(coords.map(c=>[c[1],c[0]]));
 $('routeSummary').textContent=summary;
 setMapSummary(destination.name||'الوجهة المحددة',`مسافة الطريق: ${formatDistance(meters)} · الوقت المتوقع: ${formatEta(seconds)}`);
 if(directions!=null)$('directionsList').innerHTML=directions;
 $('startNavBtn').disabled=false;$('clearRouteBtn').disabled=false;$('savePreparedTripBtn').disabled=false;
 setText('navRemaining',formatDistance(meters));setText('navEta',formatEta(seconds).replace(' دقيقة',' د'));
 setText('navSideDistance',formatDistance(meters));setText('navSideEta',formatEta(seconds));
 offRouteDetector.reset();
}
async function fetchOnlineRoute(from){
 const a=`${from.lng},${from.lat}`,b=`${destination.lng},${destination.lat}`;
 const url=`https://router.project-osrm.org/route/v1/driving/${a};${b}?overview=full&geometries=geojson&steps=true`;
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),20000);
 try{
  const r=await fetch(url,{signal:ctl.signal});if(!r.ok)throw Error('route');
  const j=await r.json();if(j.code!=='Ok'||!j.routes?.length)throw Error('no route');
  const rt=j.routes[0];
  const steps=rt.legs.flatMap(l=>l.steps).filter(x=>x.distance>5).map((x,i)=>{const m=x.maneuver||{};const action=({'depart':'ابدأ السير','arrive':'وصلت إلى الوجهة','turn':'انعطف','new name':'تابع','continue':'تابع','merge':'اندماج مع الطريق','roundabout':'ادخل الدوار','rotary':'اتبع الدوار','fork':'اتبع التفرع','on ramp':'اسلك المنحدر','off ramp':'اخرج من الطريق','end of road':'عند نهاية الطريق'}[m.type]||'تابع');const modifier=({'left':'يساراً','right':'يميناً','slight left':'يساراً قليلاً','slight right':'يميناً قليلاً','sharp left':'يساراً بشدة','sharp right':'يساراً بشدة','uturn':'استدر'}[m.modifier]||'');const name=x.name?` عبر ${escapeHtml(x.name)}`:'';return `<div>${i+1}. ${action} ${modifier}${name} — ${formatDistance(x.distance)}</div>`});
  return {coords:rt.geometry.coordinates,meters:rt.distance,seconds:rt.duration,directions:steps.length?steps.join(''):'لا توجد تعليمات تفصيلية متاحة.'};
 }finally{clearTimeout(timer)}
}
async function buildRoute(){
 if(!destination){toast('حدد الوجهة أولاً');return}
 if(!await ensureCurrentPosition())return;
 $('routeBtn').disabled=true;
 try{
  if(navigator.onLine){
   $('routeSummary').textContent='جارٍ حساب مسار الطرق المتاحة…';
   try{
    const rt=await fetchOnlineRoute(currentPosition);
    applyRoute(rt.coords,rt.meters,rt.seconds,`المسافة على شبكة الطرق: ${formatDistance(rt.meters)} · الوقت التقديري: ${formatEta(rt.seconds)}. قد لا يعكس ظروف الطريق الحالية.`,rt.directions);
    map.fitBounds(L.geoJSON(routeGeometry).getBounds(),{padding:[35,35]});toast('تم رسم مسار الطرق المتاح');return;
   }catch(e){/* fall through to downloaded road graph */}
  }
  const ok=await buildOfflineRoute({quiet:false});
  if(!ok)$('routeSummary').textContent=navigator.onLine?'لم نعثر على مسار عبر الإنترنت ولا في شبكة الطرق المنزلة. نزّل بيانات طرق المنطقة من قسم «دون إنترنت» ثم أعد المحاولة. لا يعني ذلك عدم وجود مسار صحراوي.':'أنت دون إنترنت ولا توجد شبكة طرق منزلة تغطي النقطتين. نزّل بيانات الطرق مسبقاً وأنت متصل.';
 }finally{$('routeBtn').disabled=!destination}
}
async function rerouteFromCurrent(){
 if(rerouting||!navigating||!destination||!currentPosition)return false;
 if(Date.now()-lastRerouteAt<20000)return false;
 rerouting=true;lastRerouteAt=Date.now();
 setText('navInstruction','خرجت عن المسار — جارٍ إعادة التوجيه…');
 try{
  if(navigator.onLine){
   try{
    const rt=await fetchOnlineRoute(currentPosition);
    if(!navigating||!destination)return false;
    applyRoute(rt.coords,rt.meters,rt.seconds,`أعيد التوجيه من موقعك الحالي · المتبقي ${formatDistance(rt.meters)} · ${formatEta(rt.seconds)}`,rt.directions);
    setText('navInstruction','تمت إعادة التوجيه — تابع المسار الأزرق الجديد');toast('تمت إعادة التوجيه');return true;
   }catch(e){/* offline fallback below */}
  }
  const ok=await buildOfflineRoute({quiet:true,reroute:true});
  if(ok){setText('navInstruction','تمت إعادة التوجيه دون إنترنت — تابع المسار الجديد');toast('أعيد التوجيه من شبكة الطرق المنزلة');return true}
  setText('navInstruction','أنت خارج المسار — تعذرت إعادة التوجيه');
  setText('navRoadName',navigator.onLine?'خدمة الطرق غير متاحة ولا توجد شبكة منزلة تغطيك. ارجع إلى الخط الأزرق.':'دون إنترنت ولا توجد شبكة طرق منزلة تغطي موقعك. ارجع إلى الخط الأزرق.');
  toast('تعذرت إعادة التوجيه؛ ارجع إلى المسار الأزرق');return false;
 }finally{rerouting=false}
}
function renderPreparedTrips(){const box=$('preparedTripsList');if(!box)return;box.replaceChildren();if(!data.preparedTrips?.length){box.innerHTML='<div class="empty">لا توجد رحلات مجهزة دون إنترنت بعد.</div>';return}data.preparedTrips.forEach(t=>{const row=document.createElement('div');row.className='result-item';const info=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');name.textContent=t.name;meta.textContent=`${t.points.length} نقطة مسار · محفوظة على هذا الجهاز`;info.append(name,meta);const actions=document.createElement('div');actions.style.display='flex';actions.style.gap='5px';const use=document.createElement('button');use.textContent='استخدام';use.onclick=()=>{destination={lat:t.destination.lat,lng:t.destination.lng,name:t.name};routeGeometry={type:'LineString',coordinates:t.points.map(p=>[p.lng,p.lat])};routeDistanceMeters=trackDistance(t.points);routeDurationSeconds=routeDistanceMeters/100*3600;setMapSummary(t.name,`مسار محفوظ · ${formatDistance(routeDistanceMeters)} · ${Math.max(1,Math.round(routeDurationSeconds/60))} دقيقة تقريباً`);$('destinationName').textContent=t.name;drawBlueRoute(t.points.map(p=>[p.lat,p.lng]));$('routeSummary').textContent='رحلة محفوظة مسبقاً — متاحة دون إنترنت على هذا الجهاز.';$('directionsList').textContent='تم تحميل المسار المخزن محلياً. يتطلب تحديث موقعك GPS؛ لا يمكن إعادة حساب طريق بديل أو تغيير المسار دون بيانات طرق محفوظة.';$('startNavBtn').disabled=false;$('clearRouteBtn').disabled=false;$('savePreparedTripBtn').disabled=false;goToMap();map.fitBounds(L.latLngBounds(t.points.map(p=>[p.lat,p.lng])),{padding:[35,35]});toast('تم تحميل الرحلة المحفوظة')};const del=document.createElement('button');del.textContent='حذف';del.onclick=()=>{if(confirm(`حذف الرحلة «${t.name}»؟`)){data.preparedTrips=data.preparedTrips.filter(x=>x.id!==t.id);persist()}};actions.append(use,del);row.append(info,actions);box.append(row)})}
$('savePreparedTripBtn').onclick=()=>{if(!destination||!routeGeometry?.coordinates?.length){toast('ارسم المسار أولاً ثم احفظه');return}const name=prompt('اسم الوجهة أو الرحلة: ',destination.name||'رحلة محفوظة');if(!name?.trim())return;const points=routeGeometry.coordinates.map(c=>({lng:Number(c[0]),lat:Number(c[1])})).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng));if(points.length<2){toast('المسار غير صالح للحفظ');return}data.preparedTrips=data.preparedTrips||[];data.preparedTrips.unshift({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),name:name.trim(),destination:{lat:destination.lat,lng:destination.lng},points,createdAt:new Date().toISOString()});persist();toast('حُفظت الوجهة والمسار على هذا الجهاز لاستخدامهما دون إنترنت')};
$('routeBtn').onclick=buildRoute;$('clearRouteBtn').onclick=()=>{if(navigating||followingTrackId)endNavigation();else clearSelectedDestination();toast('تم مسح الوجهة والمسار')};
// Start navigation only after the user opens/enables location.
let sidebarWasHiddenBeforeNav=false;
function startNavigation(firstPos){
 if(!routeGeometry?.coordinates?.length||!destination||navigating)return;
 navigating=true;followMode=true;updateRecenterBtn();sidebarWasHiddenBeforeNav=$('appShell').classList.contains('sidebar-hidden');
 $('startNavBtn').disabled=true;$('endNavBtn').disabled=false;$('navEndButton').disabled=false;
 $('navDestination').textContent=destination.name||'الوجهة المحددة';
 setText('navInstruction','جارٍ تحديد موقعك');setText('navRoadName','اسمح للمتصفح بالوصول إلى موقعك');
 const routeKm=(routeDistanceMeters||0)/1000;const routeMin=routeDurationSeconds?Math.max(1,Math.round(routeDurationSeconds/60)):Math.max(1,Math.round(routeKm/100*60));
 setText('navRemaining',routeKm?routeKm.toFixed(1)+' كم':'—');setText('navEta',routeKm?routeMin+' د':'—');setText('navSideDistance',routeKm?routeKm.toFixed(1)+' كم':'—');setText('navSideEta',routeKm?routeMin+' دقيقة':'—');
 document.body.classList.add('navigation-mode');$('appShell').classList.add('sidebar-hidden');
 requestAnimationFrame(()=>{map.invalidateSize({pan:false});if(routeGeometry?.coordinates?.length){const c=routeGeometry.coordinates[0];suppressFollowPause++;map.setView([c[1],c[0]],Math.max(map.getZoom(),15));setTimeout(()=>suppressFollowPause=Math.max(0,suppressFollowPause-1),600);}});
 if(navWatchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(navWatchId);navWatchId=null;
 if(!navigator.geolocation){setText('navInstruction','تعذر تشغيل GPS');setText('navRoadName','المتصفح لا يدعم تحديد الموقع.');toast('GPS غير مدعوم');return}
 let firstFix=true;
 const onFix=pos=>{if(!navigating)return;showPosition(pos);const here=L.latLng(pos.coords.latitude,pos.coords.longitude);if(firstFix){firstFix=false;followMode=true;updateRecenterBtn();suppressFollowPause++;map.setView(here,Math.max(map.getZoom(),16),{animate:true});setTimeout(()=>suppressFollowPause=Math.max(0,suppressFollowPause-1),700);}else followCar(here);};
 const onError=err=>{if(!navigating)return;const msg=err.code===1?'إذن الموقع مرفوض. اسمح للموقع من إعدادات المتصفح.':err.code===2?'تعذر تحديد الموقع. فعّل خدمات الموقع في Windows.':'لم تصل قراءة GPS بعد؛ انتظر أو أعد المحاولة.';setText('navInstruction','الملاحة جاهزة، بانتظار GPS');setText('navRoadName',msg);toast(msg);};
 try{navWatchId=navigator.geolocation.watchPosition(onFix,onError,{enableHighAccuracy:true,maximumAge:0,timeout:30000});if(firstPos)onFix(firstPos);toast('بدأت الرحلة — الموقع مفتوح والسيارة تتحرك معك')}catch(e){onError({code:2})}
}

// Before starting a trip, explicitly ask the user to open/enable device location.
function openLocationPrompt(){
 if(!routeGeometry?.coordinates?.length&&!pendingSavedTrip){toast('ارسم المسار أولاً قبل بدء الرحلة');return}
 if(!destination){toast('حدد الوجهة أولاً');return}
 if(navigating)return;
 $('locationDialogText').textContent='لتحرك السيارة معك وتحديث المسافة والوقت أثناء الرحلة، يحتاج دليل البر إلى فتح موقع الجهاز (GPS) والسماح للمتصفح بالوصول إليه. اضغط الزر التالي، ثم اختر «سماح» إذا ظهر طلب المتصفح.';
 $('locationDialogHint').textContent='موقعك يُستخدم على جهازك للملاحة، ولا يحتاج GPS إلى إنترنت بعد فتحه.';
 const btn=$('enableLocationBtn');btn.disabled=false;btn.textContent='📍 فتح الموقع وبدء الرحلة';
 const dlg=$('locationDialog');if(!dlg.open)dlg.showModal();
}
async function enableLocationAndStart(){
 const btn=$('enableLocationBtn'),hint=$('locationDialogHint'),text=$('locationDialogText');
 if(!navigator.geolocation){text.textContent='هذا المتصفح لا يدعم تحديد الموقع (GPS)، فلا يمكن بدء الرحلة منه. جرّب متصفح الجوال نفسه.';return}
 if(!window.isSecureContext){text.textContent='فتح الموقع يحتاج رابطاً آمناً يبدأ بـ https. افتح الموقع من رابطه المنشور ثم حاول مجدداً.';return}
 try{
  if(navigator.permissions?.query){
   const st=await navigator.permissions.query({name:'geolocation'});
   if(st.state==='denied'){
    text.textContent='إذن الموقع مرفوض لهذا الموقع في المتصفح، فلن يظهر طلب السماح من جديد.';
    hint.textContent='افتح موقع الجوال (GPS) أولاً، ثم من إعدادات المتصفح اسمح بالموقع لهذا الموقع، وارجع واضغط «فتح الموقع وبدء الرحلة» مجدداً.';
    btn.disabled=false;btn.textContent='📍 فتح الموقع وبدء الرحلة';return;
   }
  }
 }catch{}
 btn.disabled=true;btn.textContent='جارٍ فتح الموقع…';
 hint.textContent='إذا ظهر طلب المتصفح، اختر «سماح» لفتح الموقع وبدء الرحلة.';
 try{
  const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:0,timeout:25000}));
  showPosition(pos);
  $('locationDialog').close();
  if(pendingSavedTrip){pendingSavedTrip=false;await buildRoute();if(routeGeometry?.coordinates?.length&&destination)startNavigation(pos);else toast('تم فتح الموقع وتحديد الوجهة، لكن تعذر رسم المسار');}
  else startNavigation(pos);
 }catch(e){
  btn.disabled=false;btn.textContent='📍 فتح الموقع وبدء الرحلة';
  if(e&&e.code===1){text.textContent='لم يُفتح الموقع: رُفض إذن الوصول إلى موقعك، فلم تبدأ الرحلة.';hint.textContent='افتح موقع الجوال (GPS)، واسمح بالموقع لهذا الموقع من إعدادات المتصفح، ثم اضغط الزر مجدداً.';}
  else if(e&&e.code===2){text.textContent='تعذر تحديد موقعك حالياً، فلم تبدأ الرحلة.';hint.textContent='تأكد أن موقع الجوال (GPS) مفتوح، وجرّب مكاناً مفتوحاً تحت السماء، ثم اضغط الزر مجدداً.';}
  else{text.textContent='انتهت مهلة فتح الموقع، فلم تبدأ الرحلة بعد.';hint.textContent='تأكد أن موقع الجوال (GPS) مفتوح ثم اضغط الزر مجدداً وانتظر قراءة الموقع.';}
  toast('افتح الموقع أولاً لبدء الرحلة');
 }
}
$('startNavBtn').onclick=openLocationPrompt;
$('enableLocationBtn').onclick=enableLocationAndStart;
$('locationCancelBtn').onclick=()=>{pendingSavedTrip=false;$('locationDialog').close()};
$('locationCloseBtn').onclick=()=>{pendingSavedTrip=false;$('locationDialog').close()};
const endNavigation=()=>{
 navigating=false;followMode=true;mapDragging=false;updateRecenterBtn();rerouting=false;offRouteDetector.reset();smoothedSpeedMps=null;lastNavFix=null;if(vehicleAnimFrame)cancelAnimationFrame(vehicleAnimFrame);
 if(navWatchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(navWatchId);
 navWatchId=null;
 
 if(vehicleMarker){map.removeLayer(vehicleMarker);vehicleMarker=null;}
 if(followingTrackId){followingTrackId=null;if(followWatchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(followWatchId);followWatchId=null;}
 document.body.classList.remove('navigation-mode');
 $('appShell').classList.toggle('sidebar-hidden',sidebarWasHiddenBeforeNav);
 clearSelectedDestination();
 setTimeout(()=>map.invalidateSize({pan:false}),180);toast('انتهت الرحلة وتم مسح الوجهة والمسار');
};
$('endNavBtn').onclick=endNavigation;$('navEndButton').onclick=endNavigation;
$('exitNavView').onclick=()=>{document.body.classList.remove('navigation-mode');map.invalidateSize({pan:false});toast('تم تصغير وضع الملاحة؛ التتبع مستمر حتى إنهاء الرحلة')};
let followingTrackId=null,followLine=null,followTargetMarker=null;
function trackDistance(points){let d=0;for(let i=1;i<points.length;i++)d+=map.distance([points[i-1].lat,points[i-1].lng],[points[i].lat,points[i].lng]);return d}
function renderSavedTracks(){const box=$('savedTracksList');if(!box)return;box.replaceChildren();if(!data.tracks.length){box.innerHTML='<div class="empty">لا توجد مسارات محفوظة بعد.</div>';return}data.tracks.forEach(t=>{const row=document.createElement('div');row.className='result-item';const info=document.createElement('div');const b=document.createElement('strong');b.textContent=t.name;const small=document.createElement('small');small.textContent=`${t.points.length} نقطة · ${(trackDistance(t.points)/1000).toFixed(2)} كم`;info.append(b,small);const actions=document.createElement('div');actions.style.display='flex';actions.style.gap='5px';const show=document.createElement('button');show.textContent='عرض';show.onclick=()=>showSavedTrack(t.id);const follow=document.createElement('button');follow.textContent=followingTrackId===t.id?'إيقاف':'اتبع';follow.onclick=()=>followingTrackId===t.id?stopFollowingTrack():startFollowingTrack(t.id);const del=document.createElement('button');del.textContent='حذف';del.onclick=()=>{if(confirm(`حذف المسار «${t.name}»؟`)){data.tracks=data.tracks.filter(x=>x.id!==t.id);if(followingTrackId===t.id)stopFollowingTrack();persist()}};actions.append(show,follow,del);row.append(info,actions);box.append(row)})}
function showSavedTrack(id){const t=data.tracks.find(x=>x.id===id);if(!t||t.points.length<2)return;goToMap();routeLayer.clearLayers();drawBlueRoute(t.points.map(p=>[p.lat,p.lng]));map.fitBounds(L.latLngBounds(t.points.map(p=>[p.lat,p.lng])),{padding:[35,35]});$('destinationName').textContent=t.name;$('routeSummary').textContent=`مسار محفوظ من تسجيلك · ${(trackDistance(t.points)/1000).toFixed(2)} كم`;toast('تم عرض المسار المحفوظ')}
function startFollowingTrack(id){const t=data.tracks.find(x=>x.id===id);if(!t||t.points.length<2)return;if(!navigator.geolocation){toast('GPS غير مدعوم');return}if(followWatchId!==null)navigator.geolocation.clearWatch(followWatchId);followingTrackId=id;followMode=true;updateRecenterBtn();showSavedTrack(id);followWatchId=navigator.geolocation.watchPosition(pos=>{showPosition(pos);const here={lat:pos.coords.latitude,lng:pos.coords.longitude};let best=Infinity,nearest=0;for(let i=0;i<t.points.length;i++){const d=map.distance([here.lat,here.lng],[t.points[i].lat,t.points[i].lng]);if(d<best){best=d;nearest=i}}const remaining=trackDistance(t.points.slice(nearest));$('routeSummary').textContent=`اتباع: ${t.name} · أقرب نقطة ${Math.round(best)} م · متبقٍ تقريباً ${(remaining/1000).toFixed(2)} كم`;if(best>150)toast('أنت بعيد عن خط المسار المحفوظ؛ تحقق من موقعك واتجاهك');followCar(L.latLng(here.lat,here.lng))},()=>toast('فقد إشارة GPS مؤقتاً'),{enableHighAccuracy:true,maximumAge:2000,timeout:20000});$('endNavBtn').disabled=false;$('startNavBtn').disabled=true;toast('بدأ اتباع المسار المسجل')}
function stopFollowingTrack(){followingTrackId=null;followMode=true;updateRecenterBtn();if(followWatchId!==null)navigator.geolocation.clearWatch(followWatchId);followWatchId=null;$('endNavBtn').disabled=true;$('startNavBtn').disabled=!routeGeometry;toast('تم إيقاف اتباع المسار')}
$('saveTrackBtn').onclick=()=>{if(track.length<2)return;const name=prompt('اكتب اسماً للطريق الذي سجلته:','طريق جديد');if(!name||!name.trim())return;data.tracks.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),name:name.trim(),points:track.map(p=>({...p})),createdAt:new Date().toISOString()});persist();toast('تم حفظ الطريق في مساراتي')};
function drawTrack(){if(track.length<2){if(trackLine){map.removeLayer(trackLine);trackLine=null}return}if(trackLine&&trackLine.getLatLngs().length===track.length-1){const p=track[track.length-1];trackLine.addLatLng([p.lat,p.lng]);return}if(trackLine)map.removeLayer(trackLine);trackLine=L.polyline(track.map(p=>[p.lat,p.lng]),{color:'#2585ff',weight:6,opacity:.95,lineCap:'round',lineJoin:'round'}).addTo(map)}let _trackInfoCache={len:0,d:0};function updateTrackInfo(){let{len,d}=_trackInfoCache;if(track.length<len+1){d=0;len=1}for(let i=Math.max(1,len);i<track.length;i++)d+=map.distance([track[i-1].lat,track[i-1].lng],[track[i].lat,track[i].lng]);_trackInfoCache={len:track.length,d};setText('trackInfo',`النقاط: ${track.length} · المسافة التقريبية: ${(d/1000).toFixed(2)} كم`)}
$('recordBtn').onclick=()=>{if(!navigator.geolocation){toast('GPS غير مدعوم');return}recording=true;track=[];$('recordBtn').disabled=true;$('finishBtn').disabled=false;$('recordState').textContent='يسجل الآن';$('recordState').classList.add('active');recordWatchId=navigator.geolocation.watchPosition(showPosition,()=>toast('فقد إشارة GPS مؤقتاً'),{enableHighAccuracy:true,maximumAge:2500,timeout:20000});toast('بدأ تسجيل المسار')};$('finishBtn').onclick=()=>{recording=false;if(recordWatchId!==null)navigator.geolocation.clearWatch(recordWatchId);recordWatchId=null;$('recordBtn').disabled=false;$('finishBtn').disabled=true;$('recordState').textContent='متوقف';$('recordState').classList.remove('active');$('exportTrackBtn').disabled=track.length<2;$('saveTrackBtn').disabled=track.length<2;$('clearTrackBtn').disabled=!track.length;updateTrackInfo();toast('انتهى تسجيل المسار')};$('clearTrackBtn').onclick=()=>{if(recording)return;track=[];drawTrack();$('trackInfo').textContent='لم يبدأ تسجيل أي مسار.';$('exportTrackBtn').disabled=true;$('saveTrackBtn').disabled=true;$('clearTrackBtn').disabled=true};
function download(name,content,type){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}$('exportTrackBtn').onclick=()=>{if(track.length<2)return;const pts=track.map(p=>`<trkpt lat="${p.lat}" lon="${p.lng}"><time>${p.time}</time></trkpt>`).join('');download('daleel-track.gpx',`<?xml version="1.0"?><gpx version="1.1" creator="Daleel Al Barr" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>مسار دليل البر</name><trkseg>${pts}</trkseg></trk></gpx>`,'application/gpx+xml')};$('importGpxInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const xml=new DOMParser().parseFromString(await f.text(),'application/xml');if(xml.querySelector('parsererror'))throw Error();const pts=[...xml.querySelectorAll('trkpt,rtept')].map(n=>({lat:Number(n.getAttribute('lat')),lng:Number(n.getAttribute('lon')),time:n.querySelector('time')?.textContent||new Date().toISOString()})).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180);if(pts.length<2)throw Error();const name=xml.querySelector('trk name,rte name')?.textContent?.trim()||f.name.replace(/\.gpx$/i,'');data.tracks.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),name,points:pts,createdAt:new Date().toISOString()});persist();renderSavedTracks();toast('تم استيراد مسار GPX')}catch{toast('ملف GPX غير صالح أو لا يحتوي مساراً كافياً')}e.target.value=''};$('exportDataBtn').onclick=()=>download('daleel-albarr-backup.json',JSON.stringify(data,null,2),'application/json');$('importDataInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const x=JSON.parse(await f.text());if(!Array.isArray(x.places)|| (x.tracks!==undefined&&!Array.isArray(x.tracks)) || x.places.some(p=>!p.name||!Number.isFinite(+p.lat)||!Number.isFinite(+p.lng)))throw Error();data={places:x.places,tracks:Array.isArray(x.tracks)?x.tracks:[],preparedTrips:Array.isArray(x.preparedTrips)?x.preparedTrips:[]};persist();drawMarkers();toast('تم استيراد البيانات')}catch{toast('ملف النسخة الاحتياطية غير صالح')}e.target.value=''};

// Offline road graph: downloaded from OpenStreetMap (Overpass) for the visible bounds, routed locally with Dijkstra.
const ROAD_CACHE='daleel-offline-roads-v1',ROAD_KEY=new URL('./offline-roads.json',location.href).href;
let roadGraphCache=null,roadIndexCache=null;
async function getRoadGraph(){
 if(roadGraphCache)return roadGraphCache;
 try{const c=await caches.open(ROAD_CACHE),r=await c.match(ROAD_KEY);if(!r)return null;roadGraphCache=await r.json();roadIndexCache=DaleelNav.buildNodeIndex(roadGraphCache);return roadGraphCache}catch{return null}
}
async function requestPersistentStorage(){try{if(navigator.storage?.persist)await navigator.storage.persist()}catch{}}
$('downloadRoadsBtn').onclick=async()=>{
 if(!navigator.onLine){toast('اتصل بالإنترنت لتنزيل بيانات الطرق');return}
 const b=map.getBounds(),south=b.getSouth(),west=b.getWest(),north=b.getNorth(),east=b.getEast();
 if((north-south)>2||(east-west)>2){toast('كبّر الخريطة إلى منطقة أصغر قبل تنزيل الطرق (حد أقصى درجتين تقريباً في كل اتجاه)');return}
 const q=`[out:json][timeout:90];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|track)$"](${south},${west},${north},${east});out body geom;`;
 const box=$('roadsProgress'),bar=$('roadsProgressBar'),txt=$('roadsProgressText'),btn=$('downloadRoadsBtn');
 box.hidden=false;btn.disabled=true;bar.style.width='10%';
 let lastErr=null;
 try{
  txt.textContent='جارٍ طلب شبكة الطرق من OpenStreetMap…';
  let j=null;
  try{j=await fetchOverpass(q,{timeoutMs:100000})}catch(e){lastErr=e}
  if(!j)throw lastErr||Error('server');
  bar.style.width='60%';txt.textContent='جارٍ بناء شبكة الطرق وحفظها على الجهاز…';
  if(!Array.isArray(j.elements)||!j.elements.length)throw Error('empty');
  const graph=DaleelNav.graphFromWays(j.elements,b.toBBoxString());
  const nodeCount=Object.keys(graph.nodes).length;
  if(nodeCount<2||graph.edges<1)throw Error('small');
  await requestPersistentStorage();
  const cache=await caches.open(ROAD_CACHE);
  await cache.put(ROAD_KEY,new Response(JSON.stringify(graph),{headers:{'Content-Type':'application/json'}}));
  roadGraphCache=graph;roadIndexCache=DaleelNav.buildNodeIndex(graph);
  bar.style.width='100%';
  $('offlineRoadStatus').textContent=`تم حفظ شبكة طرق: ${nodeCount.toLocaleString('ar')} عقدة و${graph.edges.toLocaleString('ar')} وصلة · ${new Date(graph.downloadedAt).toLocaleDateString('ar')}. تعمل الآن دون إنترنت داخل هذه المنطقة.`;
  txt.textContent='اكتمل تنزيل بيانات الطرق ✓';
  toast('تم تنزيل شبكة الطرق — حساب المسار دون إنترنت جاهز');
 }catch(e){
  txt.textContent='تعذر التنزيل؛ جرّب منطقة أصغر أو أعد المحاولة لاحقاً.';
  toast('لم تكتمل بيانات الطرق');
 }finally{btn.disabled=false;setTimeout(()=>{box.hidden=true},2500)}
};
async function buildOfflineRoute(opts={}){
 const g=await getRoadGraph();
 if(!g){if(!opts.quiet)toast('نزّل بيانات الطرق للمنطقة أولاً وأنت متصل');return false}
 if(!destination){toast('حدد الوجهة أولاً');return false}
 if(!currentPosition&&!await ensureCurrentPosition())return false;
 $('routeBtn').disabled=true;
 if(!opts.reroute)$('routeSummary').textContent='جارٍ البحث في شبكة الطرق المحفوظة دون إنترنت…';
 try{
  const res=DaleelNav.offlineRoute(g,roadIndexCache,currentPosition,destination);
  if(res.error)throw Error(res.error);
  applyRoute(res.coords,res.meters,res.seconds,
   `${opts.reroute?'أعيد التوجيه دون إنترنت':'مسار طرق محفوظ دون إنترنت'} · ${formatDistance(res.meters)} · ${formatEta(res.seconds)} تقريباً · أقرب شبكة: ${Math.round(res.startSnapMeters)} م من موقعك و${Math.round(res.endSnapMeters)} م من الوجهة.`,
   'مسار محسوب محلياً على شبكة الطرق المنزلة من OpenStreetMap. لا يشمل الطرق غير المسجلة أو المسارات الصحراوية، ولا يثبت صلاحية الطريق. تحقق ميدانياً.');
  if(!navigating)map.fitBounds(L.polyline(res.coords.map(x=>[x[1],x[0]])).getBounds(),{padding:[35,35]});
  if(!opts.quiet)toast('تم حساب مسار الطرق المحفوظ دون إنترنت');
  return true;
 }catch(e){
  if(!opts.quiet){$('routeSummary').textContent='لا توجد وصلة طرق محفوظة بين النقطتين ضمن البيانات المنزلة، أو أن إحدى النقطتين بعيدة عن الشبكة (أكثر من 5 كم).';toast('تعذر حساب المسار دون إنترنت')}
  return false;
 }finally{$('routeBtn').disabled=!destination}
}
$('offlineRouteBtn').onclick=()=>buildOfflineRoute();
renderPreparedTrips();
getRoadGraph().then(g=>{if(g)$('offlineRoadStatus').textContent=`شبكة طرق محفوظة على الجهاز: ${Object.keys(g.nodes).length.toLocaleString('ar')} عقدة${g.downloadedAt?' · نُزّلت '+new Date(g.downloadedAt).toLocaleDateString('ar'):''}. حساب المسار دون إنترنت جاهز داخل منطقتها.`}).catch(()=>{});

// Offline satellite imagery: NASA GIBS MODIS (coarse regional imagery, zoom 4-9), cached in Cache Storage.
const SAT_CACHE='daleel-satellite-modis-v1';
function tileURL(z,x,y){return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${nasaLayer}/default/${nasaDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`}
async function probeSatelliteSource(){
 /* Some GIBS layers stop publishing recent dates; verify a real tile before downloading a pack. */
 const layers=['VIIRS_NOAA20_CorrectedReflectance_TrueColor','MODIS_Aqua_CorrectedReflectance_TrueColor','VIIRS_SNPP_CorrectedReflectance_TrueColor','MODIS_Terra_CorrectedReflectance_TrueColor'];
 const c=map.getCenter(),t=DaleelNav.tileXY(c.lat,c.lng,9);
 for(const daysAgo of [2,3,5,8]){
  const date=new Date(Date.now()-daysAgo*86400000).toISOString().slice(0,10);
  for(const layer of layers){
   try{const r=await fetch(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${date}/GoogleMapsCompatible_Level9/9/${t.y}/${t.x}.jpg`,{mode:'cors',cache:'no-store'});if(r.ok&&r.type!=='opaque')return {layer,date};}catch{}
  }
 }
 return null;
}
function offlineTiles(){const b=map.getBounds();return DaleelNav.tilesForBounds({north:b.getNorth(),south:b.getSouth(),west:b.getWest(),east:b.getEast()},4,9,tileURL)}
async function updateOfflineStatus(){
 try{
  const c=await caches.open(SAT_CACHE),keys=await c.keys();
  $('offlineCacheStatus').textContent=keys.length?`تم حفظ ${keys.length.toLocaleString('ar')} صورة قمر صناعي على الجهاز`:'لم يتم تنزيل حزمة بعد';
  $('offlineCacheDetail').textContent=keys.length?`تاريخ الصور: ${satMeta?.date||nasaDate} · تُعرض دون اتصال من ذاكرة الجهاز.`:'حرّك الخريطة إلى المنطقة المطلوبة ثم ابدأ التنزيل.';
 }catch{$('offlineCacheStatus').textContent='التخزين المحلي غير متاح في هذا المتصفح'}
}
$('downloadSatBtn').onclick=async()=>{
 if(!('caches'in window)){toast('المتصفح لا يدعم التخزين المحلي المطلوب');return}
 if(!navigator.onLine){toast('اتصل بالإنترنت قبل تنزيل صور الأقمار');return}
 /* Always download the freshest available date and remember it, so the offline layer
    later requests exactly the tiles that were cached (not a newer date). */
 const src=await probeSatelliteSource();
 if(!src){toast('خدمة صور الأقمار NASA لا ترد حالياً؛ أعد المحاولة لاحقاً');return}
 nasaLayer=src.layer;nasaDate=src.date;nasaOffline.setUrl(nasaUrl());
 const tiles=offlineTiles();
 const MAX_TILES=2500;
 if(tiles.length>MAX_TILES){toast(`المنطقة كبيرة (${tiles.length.toLocaleString('ar')} صورة). كبّر الخريطة على منطقة أصغر ثم نزّلها على دفعات.`);return}
 const estMB=Math.max(1,Math.round(tiles.length*0.03));
 if(!confirm(`سيتم تنزيل ${tiles.length.toLocaleString('ar')} صورة فضائية (تقريباً ${estMB} ميغابايت) للمنطقة الظاهرة، مستويات 4–9. متابعة؟`))return;
 const btn=$('downloadSatBtn'),progress=$('satDownloadProgress'),bar=$('satProgressBar'),txt=$('satProgressText');
 btn.disabled=true;progress.hidden=false;bar.style.width='0%';
 let done=0,failed=0,skipped=0;
 try{
  await requestPersistentStorage();
  const cache=await caches.open(SAT_CACHE);
  for(let i=0;i<tiles.length;i+=6){
   const batch=tiles.slice(i,i+6);
   await Promise.all(batch.map(async t=>{
    try{
     if(await cache.match(t.url)){skipped++;done++;return}
     const res=await fetch(t.url,{mode:'cors',cache:'no-store'});
     if(!res.ok||res.type==='opaque')throw Error('tile unavailable');
     await cache.put(t.url,res.clone());done++;
    }catch{failed++}
   }));
   bar.style.width=`${Math.round((i+batch.length)/tiles.length*100)}%`;
   txt.textContent=`تم تنزيل ${done.toLocaleString('ar')} من ${tiles.length.toLocaleString('ar')} صورة${skipped?` (منها ${skipped.toLocaleString('ar')} محفوظة سابقاً)`:''} · تعذر ${failed.toLocaleString('ar')}`;
  }
  const b=map.getBounds();
  satMeta={date:nasaDate,layer:nasaLayer,bounds:{north:b.getNorth(),south:b.getSouth(),west:b.getWest(),east:b.getEast()},tiles:done,downloadedAt:new Date().toISOString()};
  try{localStorage.setItem(SAT_META_KEY,JSON.stringify(satMeta))}catch{}
  nasaOffline.setUrl(nasaUrl());
  await updateOfflineStatus();
  toast(failed?`اكتمل التنزيل جزئياً: ${done.toLocaleString('ar')} صورة، وتعذر ${failed.toLocaleString('ar')}`:`اكتمل تنزيل ${done.toLocaleString('ar')} صورة فضائية — جاهزة دون إنترنت`);
 }catch(e){toast('تعذر إكمال التنزيل. تحقق من الاتصال ومساحة التخزين')}
 finally{btn.disabled=false}
};
$('useOfflineSatBtn').onclick=async()=>{
 if(!('caches'in window)){toast('التخزين المحلي غير متاح');return}
 const cache=await caches.open(SAT_CACHE),keys=await cache.keys();
 if(!keys.length){toast('نزّل حزمة الأقمار أولاً');return}
 if(satMeta?.date){nasaDate=satMeta.date;if(satMeta.layer)nasaLayer=satMeta.layer;nasaOffline.setUrl(nasaUrl());}
 imagery.remove();osm.remove();topo.remove();esriLabels.remove();wildLabels.remove();
 if(!map.hasLayer(nasaOffline))nasaOffline.addTo(map);
 offlineSatelliteMode=true;
 $('satelliteBtn').classList.add('active');$('satelliteBtn').setAttribute('aria-pressed','true');
 $('layerCredit').textContent=`NASA GIBS · صور إقليمية محفوظة (${nasaDate})`;
 if(satMeta?.bounds)map.fitBounds([[satMeta.bounds.south,satMeta.bounds.west],[satMeta.bounds.north,satMeta.bounds.east]],{padding:[15,15]});
 toast(navigator.onLine?'تم عرض طبقة أقمار NASA المحفوظة':'تم تفعيل طبقة الأقمار المحفوظة دون إنترنت');
};
updateOfflineStatus();


$('mapMenuToggleBtn').onclick=()=>{const bar=document.querySelector('.map-toolbar');const collapsed=bar.classList.toggle('map-menu-collapsed');const btn=$('mapMenuToggleBtn');btn.setAttribute('aria-expanded',String(!collapsed));btn.setAttribute('aria-label',collapsed?'إظهار قائمة الخريطة':'إخفاء قائمة الخريطة');btn.title=collapsed?'إظهار قائمة الخريطة':'إخفاء قائمة الخريطة';setTimeout(()=>map.invalidateSize({pan:false}),60);};
function updateMenuButton(){const hidden=innerWidth<=800?!$('sidebar').classList.contains('open'):$('appShell').classList.contains('sidebar-hidden');$('menuBtnText').textContent=hidden?'إظهار القائمة':'إخفاء القائمة';$('menuBtn').setAttribute('aria-label',hidden?'إظهار القائمة':'إخفاء القائمة');$('menuBtn').title=hidden?'إظهار القائمة':'إخفاء القائمة';$('menuBtn').setAttribute('aria-expanded',String(!hidden));$('menuBtn').classList.toggle('menu-collapsed',hidden)}$('menuBtn').onclick=()=>{if(innerWidth<=800){$('sidebar').classList.toggle('open')}else{$('appShell').classList.toggle('sidebar-hidden');setTimeout(()=>map.invalidateSize({pan:false}),280)}updateMenuButton();setTimeout(()=>map.invalidateSize({pan:false}),300)};window.addEventListener('resize',updateMenuButton);updateMenuButton();document.querySelectorAll('.nav-btn').forEach(b=>b.onclick=()=>{document.querySelectorAll('.nav-btn').forEach(x=>x.classList.toggle('active',x===b));const target={map:'map',saved:'savedPanel',tracks:'trackPanel',offline:'offlinePanel'}[b.dataset.tab];if(innerWidth<=800){$('sidebar').classList.add('open');$(target)?.scrollIntoView({behavior:'smooth',block:'center'})}});
window.addEventListener('online',()=>{updateConnection();toast('عاد الإنترنت')});window.addEventListener('offline',()=>{updateConnection();toast(navigating?'انقطع الإنترنت — GPS والمسار المحفوظ يستمران':'أنت دون إنترنت — GPS يعمل، والخرائط المحفوظة متاحة')});updateConnection();renderSaved();renderSavedTracks();drawMarkers();map.setView([27.6226,38.5393],8);[60,300,900,2000].forEach(t=>setTimeout(()=>map.invalidateSize({pan:false}),t));scheduleWildLabels();
let deferredInstall=null;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;$('installBtn').hidden=false});$('installBtn').onclick=async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$('installBtn').hidden=true};
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(console.warn);

/* V26: تعليمات الاستخدام */
(()=>{const dlg=$('helpDialog');if(!dlg)return;const open=()=>{if(!dlg.open)dlg.showModal()};const close=()=>{if(dlg.open)dlg.close()};$('helpBtn').onclick=open;$('helpCloseBtn').onclick=close;$('helpDoneBtn').onclick=close;dlg.addEventListener('click',e=>{const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()})})();
function decodeBundledRoads(){if(window.DALEEL_ROADS)return window.DALEEL_ROADS;var bin=atob(window.DALEEL_ROADS_B64),u=new Uint8Array(bin.length),i;for(i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);var p=0;function v(){var r=0,sh=0,b;do{b=u[p++];r+=(b&127)*Math.pow(2,sh);sh+=7}while(b&128);return r}function z(){var n=v();return n%2?-(n+1)/2:n/2}var nodes=new Array(window.DALEEL_ROADS_META.count),lat=0,lng=0;for(i=0;i<nodes.length;i++){lat+=z();lng+=z();var c=v(),e=new Array(c),j;for(j=0;j<c;j++)e[j]=[i+z(),v(),v()];nodes[i]=[lat,lng,e]}window.DALEEL_ROADS_B64=null;window.DALEEL_ROADS={bundled:true,compact:1,edges:window.DALEEL_ROADS_META.edges,area:window.DALEEL_ROADS_META.area,source:'OpenStreetMap contributors (ODbL)',nodes:nodes};return window.DALEEL_ROADS}

/* ===== v32: وضع القيادة + الرجوع للبداية + الأقرب + ليلي + دقة/سرعة ===== */
(function(){
 const crumb=[];let lastFix=null,lastSpeedKmh=0,lastHeading=null,backtracking=false,driveWatchId=null;
 const DIRS=['شمال','شمال شرق','شرق','جنوب شرق','جنوب','جنوب غرب','غرب','شمال غرب'];
 const dirName=b=>DIRS[Math.round(((b%360)+360)%360/45)%8];
 function fmtDist(m){return m>=1000?(m/1000).toFixed(1)+' كم':Math.round(m)+' م'}
 function updateHud(){
  const p=currentPosition;
  $('hudSpeed').textContent=Math.round(lastSpeedKmh);
  $('hudArrow').style.transform='rotate('+(lastHeading==null?0:lastHeading)+'deg)';
  $('hudHeading').textContent=lastHeading==null?'الاتجاه —':dirName(lastHeading)+' '+Math.round(lastHeading)+'°';
  $('hudGps').textContent=p?('GPS ±'+Math.round(p.accuracy||0)+' م'):'GPS: بانتظار الموقع';
 }
 setInterval(()=>{
  const p=currentPosition;if(!p){updateHud();return}
  if(lastFix&&(p.timestamp||0)!==(lastFix.timestamp||0)){
   const dt=Math.max(1,((p.timestamp||Date.now())-(lastFix.timestamp||Date.now()))/1000);
   const d=DaleelNav.haversine(lastFix,p);
   if(Number.isFinite(p.speed)&&p.speed!=null)lastSpeedKmh=p.speed*3.6;
   else if(d>3)lastSpeedKmh=(d/dt)*3.6; else if(d<1)lastSpeedKmh=0;
   if(Number.isFinite(p.heading)&&p.heading!=null&&(lastSpeedKmh>3||d>8))lastHeading=p.heading;
   else if(d>8)lastHeading=DaleelNav.bearing(lastFix,p);
   if((navigating||recording||backtracking)&&d>10){crumb.push({lat:p.lat,lng:p.lng,time:Date.now()});if(crumb.length>5000)crumb.shift()}
   lastFix={...p};
  }else if(!lastFix){lastFix={...p};if(navigating||recording)crumb.push({lat:p.lat,lng:p.lng,time:Date.now()})}
  updateHud();
  if(backtracking&&crumb.length>1){
   let rem=0;for(let i=1;i<crumb.length;i++)rem+=DaleelNav.haversine(crumb[i-1],crumb[i]);
   setText('navRemaining',fmtDist(rem));setText('mapSubtitle','الرجوع لنقطة البداية · المتبقي على مسارك '+fmtDist(rem));
  }
 },1000);
 $('driveBtn').onclick=()=>{
  const on=document.body.classList.toggle('driving');
  $('driveHud').hidden=!on;$('driveBtn').classList.toggle('on',on);
  $('driveBtn').textContent=on?'✕ إنهاء القيادة':'🚗 وضع القيادة';
  if(on){if(navigator.geolocation&&driveWatchId===null)driveWatchId=navigator.geolocation.watchPosition(showPosition,()=>toast('فقد إشارة GPS مؤقتاً'),{enableHighAccuracy:true,maximumAge:2000,timeout:20000});if(!currentPosition)locate()}else if(driveWatchId!==null){navigator.geolocation.clearWatch(driveWatchId);driveWatchId=null}
  setTimeout(()=>map.invalidateSize({pan:false}),120);
  toast(on?'وضع القيادة: سرعة واتجاه ودقة GPS كبيرة':'انتهى وضع القيادة');
 };
 try{if(localStorage.getItem('daleel-night')==='1'){document.body.classList.add('night');$('nightBtn').classList.add('on')}}catch(e){}
 $('nightBtn').onclick=()=>{
  const on=document.body.classList.toggle('night');
  $('nightBtn').classList.toggle('on',on);
  try{localStorage.setItem('daleel-night',on?'1':'0')}catch(e){}
  toast(on?'الوضع الليلي: خريطة أخفت لقيادة الليل':'الوضع النهاري');
 };
 $('backtrackBtn').onclick=()=>{
  const src=(track&&track.length>=2)?track:crumb;
  if(!src||src.length<2){toast('ما فيه مسار مسجل بعد — ابدأ رحلة أو تسجيل مسار أولاً، وبعدها أرجعك على نفس طريقك لنقطة البداية');return}
  backtracking=true;
  const rev=[...src].reverse();
  drawBlueRoute(rev.map(p=>[p.lat,p.lng]));
  destination={lat:src[0].lat,lng:src[0].lng,name:'نقطة البداية'};
  $('destinationName').textContent='نقطة البداية (رجوع على مسارك)';
  let total=0;for(let i=1;i<src.length;i++)total+=DaleelNav.haversine(src[i-1],src[i]);
  $('routeSummary').textContent='مسار الرجوع على نفس طريقك المسجل · '+fmtDist(total)+' تقريباً';
  setMapSummary('الرجوع لنقطة البداية','المتبقي على مسارك '+fmtDist(total));
  map.fitBounds(L.latLngBounds(rev.map(p=>[p.lat,p.lng])),{padding:[40,40]});
  toast('رسمت لك طريق الرجوع على نفس مسارك لنقطة البداية');
 };
 const CATS={fuel:['fuel'],village:['village','hamlet','locality'],water_well:['water_well']};
 let nearestCat='fuel';
 function renderNearest(){
  const from=currentPosition||{lat:map.getCenter().lat,lng:map.getCenter().lng};
  const list=(window.DALEEL_PLACES||[]).filter(p=>CATS[nearestCat].includes(p.type))
   .map(p=>({...p,d:DaleelNav.haversine(from,p),b:DaleelNav.bearing(from,p)}))
   .sort((a,b)=>a.d-b.d).slice(0,5);
  const box=$('nearestList');box.innerHTML='';
  if(!list.length){box.innerHTML='<div class="empty">لا توجد بيانات لهذا النوع في الأسماء المضمّنة.</div>';return}
  if(!currentPosition){const n=document.createElement('p');n.className='hint';n.textContent='المسافات محسوبة من مركز الخريطة لأن موقعك غير محدد بعد.';box.append(n)}
  list.forEach(p=>{
   const btn=document.createElement('button');btn.className='nearest-item';btn.type='button';
   btn.innerHTML='<span class="arr" style="transform:rotate('+Math.round(p.b)+'deg)">⬆</span><span><strong></strong><small>'+fmtDist(p.d)+' · '+dirName(p.b)+' · اضغط للتوجيه</small></span>';
   btn.querySelector('strong').textContent=p.name;
   btn.onclick=()=>{$('nearestPanel').hidden=true;directToDestination(p.lat,p.lng,p.name)};
   box.append(btn);
  });
 }
 $('nearestBtn').onclick=()=>{const p=$('nearestPanel');p.hidden=!p.hidden;if(!p.hidden)renderNearest()};
 $('nearestClose').onclick=()=>{$('nearestPanel').hidden=true};
 document.querySelectorAll('.nearest-tabs button').forEach(b=>b.onclick=()=>{
  nearestCat=b.dataset.cat;
  document.querySelectorAll('.nearest-tabs button').forEach(x=>x.classList.toggle('active',x===b));
  renderNearest();
 });

 /* رسم جميع خطوط الطرق المضمّنة فوق القمر الصناعي */
 const roadsRenderer=L.canvas({padding:.4});
 let roadsLayer=L.layerGroup().addTo(map),roadGrid=null,roadsDrawn=0;
 function buildRoadGrid(nodes){roadGrid=new Map();nodes.forEach((n,i)=>{const k=Math.floor(n[0]/1e6*4)+':'+Math.floor(n[1]/1e6*4);if(!roadGrid.has(k))roadGrid.set(k,[]);roadGrid.get(k).push(i)})}
 function drawRoads(){
  const z=map.getZoom();roadsLayer.clearLayers();roadsDrawn=0;
  if(z<8)return;
  let src;try{src=decodeBundledRoads()}catch(e){return}
  if(!src||!src.nodes)return;
  if(!roadGrid)buildRoadGrid(src.nodes);
  const b=map.getBounds().pad(.15),segs=[[],[],[],[]];
  const x0=Math.floor(b.getSouth()*4),x1=Math.floor(b.getNorth()*4),y0=Math.floor(b.getWest()*4),y1=Math.floor(b.getEast()*4);
  for(let gx=x0;gx<=x1;gx++)for(let gy=y0;gy<=y1;gy++){
   const bucket=roadGrid.get(gx+':'+gy);if(!bucket)continue;
   for(const i of bucket){const n=src.nodes[i],lat=n[0]/1e6,lng=n[1]/1e6;
    for(const e of n[2]){if(e[0]<=i)continue;const m=src.nodes[e[0]];if(!m)continue;
     const kmh=e[2]>0?e[1]/e[2]*3.6:0;
     if(z<9&&kmh<65)continue; if(z<10&&kmh<32)continue;
     const cls=kmh>=75?0:kmh>=48?1:kmh>=32?2:3;
     segs[cls].push([[lat,lng],[m[0]/1e6,m[1]/1e6]]);roadsDrawn++;
    }}}
  const styles=[{color:'#ffd76a',weight:3,opacity:.95},{color:'#ffffff',weight:2,opacity:.9},{color:'#ffe9b8',weight:1.4,opacity:.85},{color:'#d8c9a3',weight:1.1,opacity:.8,dashArray:'4 4'}];
  segs.forEach((sg,i)=>{if(sg.length)L.polyline(sg,{...styles[i],renderer:roadsRenderer,interactive:false}).addTo(roadsLayer)});
  window.__daleelRoadsDrawn=roadsDrawn;
 }
 let roadTimer=null;const scheduleRoads=()=>{clearTimeout(roadTimer);roadTimer=setTimeout(drawRoads,250)};
 map.on('moveend zoomend',scheduleRoads);scheduleRoads();
 window.__daleelFeat={crumb:()=>crumb,get speed(){return lastSpeedKmh},get heading(){return lastHeading}};
})();

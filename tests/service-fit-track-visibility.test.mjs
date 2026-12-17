import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera,fitGroundPoints,DEG_M} from '../city-camera.ts';
import {schematicScaleForZoom,streetZoomForScale} from '../map-handoff.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {serviceFitGeometry,serviceFitInsets} from '../service-fit.ts';
import {trackPath,corridorMetrics,corridorHitRadius,speedPath} from '../city-track-render.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const app=read('index.tsx').toString(),renderer=read('schematic-map.ts').toString(),noop=()=>{};
// Keep production fit, pick and layer handlers, with a quiet 320px map frame and no DOM renderer.
const part=(src,a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return src.slice(start,end);};
const code=ts.transpile([
'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b)),HOME=CITY.center;',
part(renderer,'const MAP_LABEL_TOP=', 'type Feature'),
part(renderer,'function segment(','export class SchematicMap'),
'class SchematicMap{camera=new CityCamera();center=[...HOME];scale=CITY.scale;scaleMin=1700;scaleMax=370000;pitch=0;bearing=0;removed=false;',
'host={dataset:{},append(){},ownerDocument:document};cityVolumeVisibility=true;draw(){};layers=new Map();sources=sources;states=new Map();routeFitTerminals=null;headingIndex=new Map();speedParents=new Map();getLayer(id){return this.layers.get(id);}getSource(id){return sources.get(id);}',
'constructor(){const host=this.host;this.canvas=canvas;',
part(renderer,"        this.credit=document.createElement('a');","        if(ACTIVE_CITY==='new-york'){\n            parkLoad"),
part(renderer,"        this.canvas.addEventListener('wheel'","        this.canvas.addEventListener('pointerdown'"),
part(renderer,"        this.canvas.addEventListener('keydown'","        this.canvas.addEventListener('pointerup'"),
'}',part(renderer,'    private moving(){','    private observer:ResizeObserver'),
part(renderer,'    private relative(e:MouseEvent)','    private emit(event:'),
part(renderer,'    private resetView(){','    setCityBuildings(data:'),
part(renderer,'    private changeZoom(','    focusJourney():'),
part(renderer,'    private paddedFitRect(','    fitBounds('),
part(renderer,'    setLayoutProperty(','    private draw(){'),
'getCanvas(){return this.canvas;}',
'}',
'const map=new SchematicMap();let selectedLineId=layout.lines[0].id,lines={features:layout.lines},panelOpen=true,leftPanelMode="route-details",mapRidership=false;',
'for(const id of ["lines-main","lines-glow","lines-depth","lines-speed","stations-points","station-selected","station-names","stations-halo","station-queues","trains-layer","demand-bubbles","mapped-buildings"]){map.layers.set(id,{id,source:id.startsWith("lines")?id==="lines-speed"?"lines-speed":"lines":"stations",layout:{visibility:"visible"}});}',
'map.setFeatureState({source:"lines",id:selectedLineId},{selected:true});',
part(app,'function fitServiceOnMap(){','function setStarterPreview('),
part(app,'function updateRidershipVisibility(){','function addPlaybackControls('),
'globalThis.probe={map,fitServiceOnMap,handleLayerToggle,id:()=>selectedLineId};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const atlasFor=city=>JSON.parse(gunzipSync(read(city==='bangkok'?'assets/bangkok-atlas.json.gz':'assets/cities/NYC/nyc-overview.json.gz')));
const pack=JSON.parse(gunzipSync(read('assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz')));
for(const city of ['bangkok','new-york'])test(`${city}: exact selected route fit keeps hidden Tracks hidden and clears old guidance only when shown`,async()=>{
 const layout=city==='bangkok'?blueCorridorLayout():buildQProposal(pack,17,3).layout;
 const line=layout.lines[0],points=line.geometry.coordinates;
 const atlas=atlasFor(city);assert.ok(atlas.road.length>0);
 let n=0,now=0;const callbacks=new Map(),events=new Map();
 const frame={left:0,top:0,right:320,bottom:223,width:320,height:223},noInspector={left:0,top:223,right:320,bottom:550,width:320,height:327};
 const status={textContent:'',dataset:{}},toggle=checked=>({checked});
 let inspector=noInspector;
 const ctx={canvas:{clientWidth:320,clientHeight:223,getBoundingClientRect:()=>frame,addEventListener(n,f){events.set(n,f);}},
  ACTIVE_CITY:city,CITY:CITY_PROFILES[city],layout,CityCamera,fitGroundPoints,DEG_M,schematicScaleForZoom,streetZoomForScale,serviceFitGeometry,serviceFitInsets,trackPath,corridorMetrics,corridorHitRadius,speedPath,
  document:{createElement:()=>({getBoundingClientRect:()=>({left:104,top:0,right:219,bottom:20,width:115,height:20})})},localAtlas:async()=>atlas,
  routeDetailsPanel:{querySelector:k=>!k.includes('data-fit-tracks-hidden')||'fitTracksHidden' in status.dataset?status:null},leftPanelContainer:{getBoundingClientRect:()=>inspector},
  tracksToggle:toggle(true),depthToggle:toggle(false),speedToggle:toggle(false),stationsToggle:toggle(true),trainsToggle:toggle(true),demandToggle:toggle(false),buildingsToggle:toggle(true),
  cohortOverlayActive:false,trackLegend:{removeAttribute:noop,setAttribute:noop},performance:{now:()=>now},updateDataSource:noop,
  sources:new Map([['lines',{data:{features:layout.lines}}],['stations',{data:{features:layout.stations}}]]),
  window:{setTimeout(fn){callbacks.set(++n,fn);return n;},clearTimeout(i){callbacks.delete(i);}}};
 vm.runInNewContext(code,ctx);const {map,fitServiceOnMap,handleLayerToggle,id}=ctx.probe;
 await Promise.resolve();
 const anchor=map.credit;const creditInfo=[anchor.textContent,anchor.href,anchor.title];
 assert.equal(anchor.hidden,false);assert.strictEqual(map.atlas,atlas);
 const middle=points[Math.floor(points.length/2)];
 map.jumpTo({center:middle,zoom:15.9,pitch:city==='bangkok'?49:0,bearing:city==='bangkok'?150:15});
 events.get('wheel')({clientX:172,clientY:88,deltaY:-120,preventDefault(){}});
 events.get('keydown')({key:'ArrowRight',preventDefault(){}});
 now+=122;for(const f of callbacks.values())f(); assert.equal(map.motionUntil,0);
 assert.ok(points.some(p=>{const q=map.project(p);return q.x<28||q.x>264||q.y<62||q.y>175;}),'pocket view does not yet show entire route');
 // Bring a specific slice back to the map with Tracks hidden; verify actual drawing and picking restrictions.
 ctx.tracksToggle.checked=false;handleLayerToggle();fitServiceOnMap();
 assert.ok(points.every(p=>{const q=map.project(p);return q.x>=28&&q.x<=264&&q.y>=62&&q.y<=175;}),'entire real route fits');
 assert.equal(id(),line.id);assert.equal(map.states.get('lines:'+line.id).selected,true);
 for(const key of ['lines-main','lines-glow','lines-depth','lines-speed'])assert.equal(map.getLayer(key).layout.visibility,'none');
 assert.equal(map.queryRenderedFeatures(map.project(middle),{layers:['lines-main','lines-depth','lines-speed']}).length,0);
 assert.match(status.textContent,/Track lines are hidden/);
 const before=[map.getCenter(),map.getZoom(),map.getBearing(),map.getPitch()];
 ctx.tracksToggle.checked=true;handleLayerToggle();
 assert.deepEqual([map.getCenter(),map.getZoom(),map.getBearing(),map.getPitch()],before);
 assert.equal(map.getLayer('lines-main').layout.visibility,'visible');
 assert.equal(map.queryRenderedFeatures(map.project(middle),{layers:['lines-main','lines-depth','lines-speed']})[0]?.id,line.id);
 assert.strictEqual(map.credit,anchor);assert.deepEqual([anchor.textContent,anchor.href,anchor.title],creditInfo);
 assert.equal(status.textContent,'');
 // If another fit cannot fit, the unrelated failure stays in the live region.
 ctx.tracksToggle.checked=false;handleLayerToggle();fitServiceOnMap();
 assert.match(status.textContent,/Track lines are hidden/);
 inspector={...frame,top:18,height:205};fitServiceOnMap();
 assert.match(status.textContent,/Not enough map space/);
 ctx.tracksToggle.checked=true;handleLayerToggle();
 assert.match(status.textContent,/Not enough map space/);
 assert.deepEqual([map.getCenter(),map.getZoom(),map.getBearing(),map.getPitch()],before);
});

const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
const css=read('atlas-appearance.css').toString();
assert.match(css,/--atlas-flow-sheet:min\(clamp\(190px,40dvh,340px\),var\(--atlas-sheet-cap\)\)/);
assert.match(css,/--atlas-short-panel:clamp\(246px,44vw,306px\)/);
assert.match(css,/grid-template-columns:repeat\(2,44px\);row-gap:2px/);
function serviceSurface(w,h){
 const side=w>=540&&h<=500;
 const ph=Math.min(h<=500?Math.min(250,Math.max(166,h*.58)):Math.min(340,Math.max(190,h*.4)),h-160);
 const pw=side?Math.min(306,Math.max(246,w*.44)):w-16;
 const map=side?box(pw+15,0,w,h-102):box(0,0,w,h-107-ph);
 const panel=box(8,h-107-ph,8+pw,h-107);
 const two=h<=500||(w<=539&&h<=590), right=w-7, y=h>500&&two?52:57, gap=h>500&&two?2:4;
 const camera=box(right-(two?92:44),y,right,y+(two?2:4)*44+(two?1:3)*gap);
 return {map,panel,camera};
}
async function cameraFitPeer(city,layout,w,h){
 const {map:frame,panel,camera}=serviceSurface(w,h),events=new Map(),line=layout.lines[0];
 const status={textContent:'',dataset:{}},settings={visible:true,rect:camera,wide:false};
 const credit={getBoundingClientRect:()=>box(frame.left+7,57,frame.left+74.8,73.4)};
 const ctx={canvas:{clientWidth:frame.width,clientHeight:frame.height,getBoundingClientRect:()=>frame,addEventListener(n,f){events.set(n,f);}},
 ACTIVE_CITY:city,CITY:CITY_PROFILES[city],layout,CityCamera,fitGroundPoints,DEG_M,schematicScaleForZoom,streetZoomForScale,serviceFitGeometry,serviceFitInsets,trackPath,corridorMetrics,corridorHitRadius,speedPath,
 document:{createElement:()=>credit,defaultView:{matchMedia:()=>({matches:!settings.wide}),getComputedStyle:()=>({visibility:settings.visible?'visible':'hidden'})},
 getElementById:()=>({querySelector:()=>settings.rect&&{getBoundingClientRect:()=>settings.rect}})},localAtlas:async()=>atlasFor(city),
 routeDetailsPanel:{querySelector:()=>status},leftPanelContainer:{getBoundingClientRect:()=>panel},
 tracksToggle:{checked:true},depthToggle:{checked:false},speedToggle:{checked:false},stationsToggle:{checked:true},trainsToggle:{checked:true},demandToggle:{checked:false},buildingsToggle:{checked:true},
 cohortOverlayActive:false,trackLegend:{removeAttribute:noop,setAttribute:noop},performance:{now:()=>0},updateDataSource:noop,
 sources:new Map([['lines',{data:{features:layout.lines}}],['stations',{data:{features:layout.stations}}],['lines-speed',{data:{features:[{geometry:line.geometry,properties:{lineId:line.id}}]}}]]),
 window:{setTimeout:()=>0,clearTimeout:()=>0}};
 vm.runInNewContext(code,ctx);await Promise.resolve();
 const {map,fitServiceOnMap}=ctx.probe;
 const position=raw=>{const p=map.project(raw);return {x:frame.left+p.x,y:frame.top+p.y};};
 const snap=()=>[...map.center,map.scale,map.pitch,map.bearing];
 const reset=(turns,tilts=0)=>{
  map.jumpTo({center:line.geometry.coordinates[0],zoom:15.8,pitch:0,bearing:21});
  const key=(key,shiftKey=false)=>events.get('keydown')({key,shiftKey,preventDefault(){}});
  key('Home');for(let i=0;i<turns;i++)key('ArrowRight',true);for(let i=0;i<tilts;i++)key('ArrowUp',true);
  key('ArrowRight');key('ArrowRight');
 };
 const plot=()=>line.geometry.coordinates.map(position);
 const names=()=>layout.stations.map(s=>({name:s.properties.name,...position(s.geometry.coordinates)}));
 return {map,fitServiceOnMap,frame,panel,camera,status,settings,snap,reset,plot,names,ctx,line};
}
const inside=(p,r)=>p.x>=r.left&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom;
const compactFitCases=[
 ['NYC Q','new-york',()=>buildQProposal(pack,17,3).layout,320,550,5,'Atlantic Av-Barclays Ctr'],
 ['Bangkok Blue','bangkok',blueCorridorLayout,667,320,0,'BL28 Hua Lamphong'],
];
for(const [label,city,makeLayout,w,h,turns,terminal] of compactFitCases)
 test(label+' compact Service Fit keeps real fitted stops and rails out of the camera controls',async()=>{
   const f=await cameraFitPeer(city,makeLayout(),w,h);
   if(w===320)assert.equal(f.frame.height,223,'historically measured short NYC review canvas');
   f.settings.rect=null;f.reset(turns);f.fitServiceOnMap();assert.equal(f.status.textContent,'');
   const old=f.snap(),oldPlot=f.plot(),a=f.names().find(p=>p.name===terminal);
   assert.ok(inside(a,f.camera),'visible terminal in ordinary Fit actually falls behind the measured camera');
   const oldHits=oldPlot.filter(p=>inside(p,f.camera)).length;
   assert.ok(oldHits>=3,'packaged geometry under the camera');
   f.settings.rect=f.camera;f.reset(turns);f.fitServiceOnMap();
   assert.equal(f.status.textContent,'');assert.notDeepEqual(f.snap(),old);
   const moved=f.names().find(p=>p.name===terminal);
   assert.notEqual(inside(moved,f.camera),true);
   assert.ok(f.plot().every(p=>!inside(p,f.camera)&&inside(p,f.frame)));
   assert.equal(f.map.getBearing(),turns*15);assert.equal(f.map.getPitch(),0);
   assert.equal(f.map.fittedTerminalPoints(f.line.id)?.length,2);
   console.info(label,{w,h,a,moved,oldHits},f.camera);
   const expected=f.snap();
   f.reset(turns);f.fitServiceOnMap();assert.deepEqual(f.snap(),expected,'repeat chooses the same safe fit');
   for(const mode of ['hidden','wide','outside','zero','nonfinite']){
    f.settings.rect=mode==='outside'?box(f.frame.right,f.frame.top,f.frame.right+92,f.frame.top+92):
      mode==='zero'?box(f.camera.left,f.camera.top,f.camera.left,f.camera.top):mode==='nonfinite'?{...f.camera,left:NaN}:f.camera;
    f.settings.visible=mode!=='hidden';f.settings.wide=mode==='wide';
    f.reset(turns);f.fitServiceOnMap();assert.deepEqual(f.snap(),old,mode+' preserves original fit exactly');
    assert.equal(f.status.textContent,'');
   }
   f.settings.visible=true;f.settings.wide=false;f.settings.rect=f.frame;
   f.reset(turns);const current=f.snap();f.fitServiceOnMap();
   assert.match(f.status.textContent,/Not enough map space/);
   assert.deepEqual(f.snap(),current,'verified unsolvable overlap does not move the pre-fit camera');
   f.settings.rect=f.camera;
   for(const active of ['lines-depth','lines-speed']){
      for(const n of ['lines-main','lines-glow','lines-depth','lines-speed'])f.map.getLayer(n).layout.visibility=n===active?'visible':'none';
      f.reset(turns);f.fitServiceOnMap();
      assert.equal(f.status.textContent,'');assert.ok(!inside(f.names().find(p=>p.name===terminal),f.camera));
   }
   for(const n of ['lines-main','lines-glow','lines-depth','lines-speed','stations-points'])f.map.getLayer(n).layout.visibility='none';
   f.ctx.tracksToggle.checked=false;f.settings.rect=null;
   f.reset(turns);f.fitServiceOnMap();const hidden=f.snap();
   f.settings.rect=f.camera;f.reset(turns);f.fitServiceOnMap();
   assert.deepEqual(f.snap(),hidden,'no visible target under the blocker does not change fit');
   assert.match(f.status.textContent,/Track lines are hidden/);
 });
test('stock already-clear fit is bit-identical on the same short viewport',async()=>{
 const f=await cameraFitPeer('new-york',buildQProposal(pack,17,3).layout,320,550);
 f.settings.rect=null;f.reset(1);f.fitServiceOnMap();const prior=f.snap();
 assert.ok(f.plot().every(p=>!inside(p,f.camera)));
 f.settings.rect=f.camera;f.reset(1);f.fitServiceOnMap();assert.deepEqual(f.snap(),prior);
 assert.equal(f.status.textContent,'');
});

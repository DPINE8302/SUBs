import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {stationLabelTarget} from '../schematic-label-layout.ts';

const source=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const app=source('index.tsx'),renderer=source('schematic-map.ts'),css=source('index.css');
assert.ok(/#map\s*\{\s*position:\s*absolute;\s*top:\s*0;\s*bottom:\s*0;\s*width:\s*100%/.test(css));
const from=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const forms=[
 'class SchematicMap{canvas=canvas;host=host;listeners=new Map();stationLabelTargets=[];gesture=new Map();moved=false;cancel=false;orbit=false;camera=camera;pitch=0;bearing=0;scale=20000;center=viewCenter;routeFitTerminals=null;scaleMin=1700;scaleMax=370000;',
 'constructor(){this.on("click",onMapClick);this.syncCamera();',
 from(renderer,"        this.canvas.addEventListener('pointerdown'","    getCanvas(){"),
 from(renderer,'    on(event:string','    getBounds()'),
 from(renderer,'    zoomIn(){','    setCityBuildings('),
 from(renderer,'    private changeZoom(','    focusJourney():'),
 'moving(){animation.push("moving");};draw(){this.syncCamera();};getLayer(id){return id==="lines-main"?{}:null;}}',
 from(app,'function onMapClick(e: any)','// --- INITIALIZATION ---'),
 'const map=new SchematicMap();globalThis.probe=map;',
];
const code=ts.transpile(forms.join('\n'),{target:ts.ScriptTarget.ES2022});
const CITY=CITY_PROFILES.bangkok,layout=blueCorridorLayout(),first=layout.stations[0],origin=first.geometry.coordinates;
const box=(width,height,left=0,top=0)=>({left,top,right:left+width,bottom:top+height,width,height});
const portrait=box(390,740),landscape=box(667,390);
const approxPlace=(a,b)=>a&&Math.hypot((a[0]-b[0])*CITY.longitudeScale,a[1]-b[1])*DEG_M<.002;
const move=(p,x,y)=>({x:p.x+x,y:p.y+y});
function fixture(){
 const events=new Map(),log=[],animation=[],camera=new CityCamera();
 camera.update(origin,20000,CITY.longitudeScale,0,0,portrait.width,portrait.height);
 const viewCenter=camera.inverse({x:portrait.width/2,y:490});
 const ctx={RUSH_MODE:false,CITY,camera,viewCenter,stationLabelTarget,animation,HOME:CITY.center,clamp:(x,a,b)=>Math.max(a,Math.min(x,b)),mode:'set-origin',journeyOrigin:null,
 canvas:{clientWidth:portrait.width,clientHeight:portrait.height,width:portrait.width,height:portrait.height,getBoundingClientRect:()=>frame,addEventListener:(n,f)=>events.set(n,f),setPointerCapture:id=>log.push(['capture',id])},
 host:{ownerDocument:{getElementById(){return {dataset:{tool:ctx.mode}};},defaultView:{devicePixelRatio:1}}},
 setMode:m=>{ctx.mode=m;},planJourney:()=>log.push(['plan',ctx.journeyOrigin.coordinates.slice()]),
 renderJourneyPlannerPanel:()=>log.push(['render']),showPanel:open=>log.push(['inspector',open])};
 let frame=portrait;
 vm.runInNewContext(code,ctx);
 const map=ctx.probe;
 const ev=(type,p,id=3,attrs={})=>events.get(type)({type,button:0,pointerType:'touch',pointerId:id,isTrusted:true,clientX:p.x,clientY:p.y,...attrs});
 function refresh(rect=frame,ratio=ctx.host.ownerDocument.defaultView.devicePixelRatio){
  frame=rect;ctx.canvas.clientWidth=rect.width;ctx.canvas.clientHeight=rect.height;
  ctx.host.ownerDocument.defaultView.devicePixelRatio=ratio;
  ctx.canvas.width=Math.round(rect.width*ratio);ctx.canvas.height=Math.round(rect.height*ratio);
  map.resize();
 }
 const station=()=>move(map.project(origin),frame.left,frame.top);
 return {map,log,animation,ctx,events,ev,station,refresh,result:()=>ctx.journeyOrigin?.coordinates??null,
  tap(p=station(),id=3,attrs={}){ev('pointerdown',p,id,attrs);ev('pointerup',p,id,attrs);}};
}
test('a press spanning compact landscape resize leaves Journey pick armed; a fresh tap in either layout still picks Hua Lamphong',()=>{
 assert.equal(first.properties.name,'BL28 Hua Lamphong');
 const portraitTap=fixture();portraitTap.tap();
 assert.ok(approxPlace(portraitTap.result(),origin));
 const f=fixture(),initial=f.station();
 assert.equal(Math.round(initial.x),195);assert.equal(Math.round(initial.y),250);
 f.ev('pointerdown',initial);f.refresh(landscape,2);
 assert.equal(Math.round(f.station().x),334);assert.equal(Math.round(f.station().y),75);
 f.ev('pointerup',initial);
 assert.equal(f.result(),null);assert.equal(f.ctx.mode,'set-origin');assert.deepEqual(f.log,[['capture',3]]);
 f.tap();assert.ok(approxPlace(f.result(),origin));
 assert.equal(f.ctx.mode,'none');assert.equal(f.log.filter(([a])=>a==='plan').length,1);
});

test('the captured tap guard measures CSS origin/size, not DPR or insignificant layout jitter',()=>{
 const stationary=fixture(),p=stationary.station();
 stationary.ev('pointerdown',p);stationary.refresh(portrait,3);stationary.ev('pointerup',p);
 assert.ok(approxPlace(stationary.result(),origin),'device resolution alone is not a map resize');
 const jitter=fixture();jitter.ev('pointerdown',jitter.station());
 jitter.refresh(box(390.25,740.25,.25,.25),2);jitter.ev('pointerup',jitter.station());
 assert.ok(approxPlace(jitter.result(),origin),'fractional CSS jitter below half a pixel preserves the ordinary tap');
 for(const rect of [box(390,740,15,0),box(390,730),box(0,740),box(390,NaN)]){
   const f=fixture(),p=f.station();f.ev('pointerdown',p);f.refresh(rect);f.ev('pointerup',p);
   assert.equal(f.result(),null,'genuine relocation/resize or unusable bounds cannot commit a phantom point');
   assert.equal(f.ctx.mode,'set-origin');
 }
 const hiddenStart=fixture();hiddenStart.refresh(box(0,740));hiddenStart.ev('pointerdown',{x:10,y:300});
 hiddenStart.refresh(portrait);hiddenStart.ev('pointerup',hiddenStart.station());assert.equal(hiddenStart.result(),null);
});

test('cancel/lost capture, drag, pinch and keyboard stay on their existing paths independent of the tap guard',()=>{
 for(const canceled of ['pointercancel','lostpointercapture']){
   const f=fixture(),p=f.station();f.ev('pointerdown',p);f.refresh(landscape);
   f.ev(canceled,p);f.ev('pointerup',p);
   assert.equal(f.result(),null);assert.equal(f.ctx.mode,'set-origin');
   f.tap();assert.ok(approxPlace(f.result(),origin));
 }
 const drag=fixture(),a=drag.station(),center=drag.map.center.slice();
 drag.ev('pointerdown',a);drag.ev('pointermove',move(a,35,13));drag.ev('pointerup',move(a,35,13));
 assert.equal(drag.result(),null);assert.notDeepEqual([...drag.map.center],[...center]);assert.equal(drag.animation.length,1);
 const pinch=fixture(),q=pinch.station();
 pinch.ev('pointerdown',move(q,-30,0),1);pinch.ev('pointerdown',move(q,30,0),2);
 pinch.ev('pointermove',move(q,55,10),2);pinch.ev('pointerup',move(q,55,10),2);
 pinch.ev('pointerup',move(q,-30,0),1);
 assert.equal(pinch.result(),null);assert.ok(pinch.map.scale>20000);
 const camera=fixture();camera.refresh(landscape);
 let keyIntercepted=0;
 camera.events.get('keydown')({key:'ArrowRight',preventDefault:()=>keyIntercepted++});
 camera.events.get('keydown')({key:'+',preventDefault:()=>keyIntercepted++});
 assert.equal(keyIntercepted,2);assert.ok(camera.map.scale>20000);
 assert.equal(camera.result(),null);camera.tap();assert.ok(approxPlace(camera.result(),origin));
});

test('in the actual Bangkok Worker a fresh captured touch after resize preserves the 12-minute Blue Line journey',async()=>{
 const f=fixture(),p=f.station();f.ev('pointerdown',p);f.refresh(landscape);
 const [lng,lat]=f.map.unproject(p); // The old captured release used this new canvas coordinate.
 const delta=Math.hypot((lng-origin[0])*CITY.longitudeScale,lat-origin[1])*DEG_M;assert.ok(delta>1200);
 f.ev('pointerup',p);assert.equal(f.result(),null);
 f.tap();assert.ok(approxPlace(f.result(),origin));
 const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=source('simulation.worker.ts'),deps={};
 for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
 }
 const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
 const replies=new Map(),self={postMessage(m){if(m.type==='JOURNEY_PLAN_RESULT')replies.get(m.payload.request)?.(m.payload);},
    async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));}};
 vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
 const send=(type,payload)=>self.onmessage({data:{type,payload}});
 send('SET_CITY',{city:'bangkok'});send('UPDATE_NETWORK',{revision:1,...layout,persist:false});
 send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
 const destination=layout.stations.at(-1).geometry.coordinates,plan=(pt,request)=>new Promise(resolve=>{
    replies.set(request,resolve);send('PLAN_JOURNEY',{request,dispatchRevision:0,origin:pt,destination});
 });
 const [fresh,phantom]=await Promise.all([plan(f.result(),11),plan([lng,lat],12)]);
 assert.equal(fresh.route.totalTime,720);assert.equal(fresh.route.legs.length,1);assert.equal(fresh.route.legs[0].lineId,1);
 assert.equal(fresh.walkAccess[0].meters,0);assert.equal(phantom.route,undefined);
});

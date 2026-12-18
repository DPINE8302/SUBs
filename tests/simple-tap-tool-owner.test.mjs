import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {STATION_DOT_CORE_RADIUS} from '../city-track-render.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {stationLabelTarget} from '../schematic-label-layout.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';
import {normalizeProgress} from '../scenario-storage.ts';
import {editTrackDraft} from '../track-blueprint.ts';
import {captureMapView,sameHandoffCamera,streetZoomForScale} from '../map-handoff.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8'),app=read('index.tsx'),renderer=read('schematic-map.ts');
const part=(s,a,b,offset=0)=>{const i=s.indexOf(a,offset),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const keyboard=app.indexOf('    renderJourneyPlannerPanel(); // Initial render');
assert.match(read('atlas-inspector-views.css'),/\.ai-camera \{[^}]*display:grid/);
assert.match(read('atlas-inspector-views.css'),/\.atlas-console \.schematic-zoom \{ display:none/);
const code=ts.transpile([
    'let mode="none",pendingDemandTap=null,selectedStationId=null,selectedLineId=null,leftPanelMode="construction",panelOpen=false,hoveredStationId=null;',
    'let nextStationId=20,drawingLinePoints=[],draftUndo=[],draftRedo=[],moveDraftHandle=-1,journeyOrigin=null,journeyDestination=null;',
    'let simulationProgress={budget:5e9,simTime:25200},mapActions=null,modeHint={textContent:""},mapHint=null,costDisplay=null;',
    'const blueprintMemory=new BlueprintMemory(),STATION_BUILD_COST=25000000,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));',
    'const HOME=CITY.center;',part(renderer,'const RIVER:','const LABELS:'),
    'class Simple{canvas=canvas;ctx=paintContext;center=[...start];camera=new CityCamera();scale=58000;pitch=30;bearing=-20;scaleMin=1700;scaleMax=370000;',
    'gesture=new Map();listeners=new Map();stationLabelTargets=[];pickingPointer="";routeFitTerminals=null;frame=0;layers=showStationCores?[{id:"stations-points",source:"stations",layout:{visibility:"visible"}}]:[];markers=new Map();',
    'host={ownerDocument:{getElementById:()=>({dataset:{tool:mode}}),querySelector:()=>null}};constructor(){const host=this.host;this.on("click",onMapClick);',
    part(renderer,'        this.observer=new ResizeObserver(()=>this.draw());','        const ui=host.ownerDocument.getElementById'),
    part(renderer,"        this.canvas.addEventListener('pointerdown'","    onKeyboardPan?:()=>void;"),
    part(renderer,'    getCanvas(){','    getBounds(){'),
    part(renderer,'    getBounds(){','    zoomIn(){'),
    part(renderer,'    zoomIn(){','    setCityBuildings(data:'),
    part(renderer,'    private changeZoom(','    focusJourney():'),
    part(renderer,'    private draw(){','    private paintAtlas('),
    part(renderer,'    private paint(){','    private paintLabels('),
    'paintLabels(){} drawCityVolumes(){} moving(){} getLayer(id){return id==="lines-main"?{}:this.layers.find(l=>l.id===id);}',
    'getSource(){return {setData(){}};} displayedStationHeading(){} features(l){return l.source==="stations"?stations.features:[];} state(){return {};} }',
    part(app,'function turfDistance(', '// --- LOGIC ---'),
    part(app,'function payForConstruction(', 'function removePracticeSites('),
    part(app,'function practicePinsAreDecorative(', 'function togglePracticeSites('),
    'const practiceMarkers=[];',
    part(app,'function setMode(', 'function handleFinishLineClick('),
    part(app,'function onMapClick(e: any)', '// --- INITIALIZATION ---'),
    'let map=new Simple();const SchematicMap=Simple;',
    part(app,"    const cameraControls=document.createElement('div');","    trackLegend=document.createElement"),
    part(app,"    document.addEventListener('keydown', event => {",'\n}\n\nfunction setupMapLayers',keyboard),
    'globalThis.p={map,setMode,mode:()=>mode,budget:()=>simulationProgress.budget,points:()=>drawingLinePoints,',
    'toolbar:label=>cameraControls.children.find(button=>button.attrs["aria-label"]===label),useMap:next=>{map=next;},',
    'park:(points)=>blueprintMemory.suspend({points,undo:[],redo:[],moveHandle:-1}),pins:()=>[journeyOrigin,journeyDestination]};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const copy=v=>JSON.parse(JSON.stringify(v));
function fixture(city='bangkok',{width=1120,height=680,pointerType='mouse',showStationCores=false}={}){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const start=city==='bangkok'?[100.5022,13.7492]:[-73.9901,40.7362];
    const frame={left:0,top:0,width,height},mapEvents=new Map(),shortcuts=new Map(),packets=[],writes=[],plans=[],frames=[];
    let resizeObserver;const paintArcs=[];
    class El{style={};dataset={};classList={toggle(){}};attrs={};children=[];
        closest(){return null;}setAttribute(k,v){this.attrs[k]=String(v);}append(n){this.children.push(n);}
        addEventListener(n,f){mapEvents.set(n,f);}}
    const canvas=new El(),options=new El(),noop=()=>{};
    Object.assign(canvas,{clientWidth:frame.width,clientHeight:frame.height,getBoundingClientRect:()=>frame,setPointerCapture(){}});
    const stations={type:'FeatureCollection',features:layout.stations},lines={type:'FeatureCollection',features:layout.lines};
    const window={devicePixelRatio:1,setTimeout:()=>1,clearTimeout:noop};
    const ctx={Element:El,BlueprintMemory,CityCamera,CITY:CITY_PROFILES[city],ACTIVE_CITY:city,start,canvas,stations,lines,stationLabelTarget,normalizeProgress,editTrackDraft,
        captureMapView,sameHandoffCamera,streetZoomForScale,
        window,darkAtlas:()=>false,showStationCores,STATION_DOT_CORE_RADIUS,paintContext:new Proxy({arc:(...args)=>paintArcs.push(args)},{get:(self,k)=>self[k]??noop}),
        requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},ResizeObserver:class{constructor(fn){resizeObserver=fn;}observe(){}},
        CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,buildTrackBtn:new El(),buildStationBtn:new El(),deleteBtn:new El(),
        draftOptionsOpen:()=>false,showPanel:noop,setLeftPanelMode:noop,dismissInspector:noop,renderJourneyPlannerPanel:noop,planJourney:()=>plans.push(1),
        startNycConstructionSurvey:noop,inspectMapHit:()=>null,nearestBuildStation:()=>undefined,stationsToggle:{checked:true},demandToggle:{checked:false},
        updateDraftOptionsToggle:noop,updateDrawingUIState:noop,clearStationHover:noop,suppressSave:false,ordinaryResetComplete:false,manualSaveKey:()=>false,matchMedia:()=>({matches:false}),
        refreshDraftEditor:noop,updateProgressDisplay:noop,simulationWorker:{postMessage:m=>packets.push(copy(m))},updateSimulationNetwork:(...args)=>writes.push(args),
        document:{getElementById:()=>options,querySelector:()=>null,activeElement:canvas,createElement:()=>new El(),addEventListener:(n,f)=>shortcuts.set(n,f)}};
    vm.runInNewContext(code,ctx);const p=ctx.p;
    function flush(){while(frames.length)frames.shift()();}
    flush();
    const key=key=>shortcuts.get('keydown')({key,isTrusted:true,target:canvas,preventDefault(){this.defaultPrevented=true;}});
    const pointer=(type,x=frame.width/2,y=frame.height/2,pointerId=3)=>mapEvents.get(type)({type,button:0,pointerType,pointerId,clientX:x,clientY:y});
    const resize=(w,h)=>{Object.assign(frame,{width:w,height:h});Object.assign(canvas,{clientWidth:w,clientHeight:h});resizeObserver();};
    const cameraKey=(key,attrs={})=>{
        const event={key,isTrusted:true,target:canvas,preventDefault(){this.defaultPrevented=true;},...attrs};
        mapEvents.get('keydown')(event);return event.defaultPrevented;
    };
    return {p,key,cameraKey,pointer,ctx,start,canvas,stations,packets,writes,plans,resize,flush,frames,window,frame,paintArcs};
}
const expectedCharge={type:'BUILD_INFRASTRUCTURE',payload:{cost:25e6}};
// The existing paid Station action also tags the exact newly allocated ID for the same UPDATE.
const expectedPaidStationUpdate=[[true,true,undefined,false,false,undefined,20]];
function unchanged(f){
    assert.equal(f.stations.features.length,6);assert.equal(f.p.budget(),5e9);
    assert.deepEqual(f.packets,[]);assert.deepEqual(f.writes,[]);
}
function oneStation(f){
    assert.equal(f.stations.features.length,7);assert.equal(f.p.budget(),4_975_000_000);
    assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),f.start);
    assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
}

for(const city of ['bangkok','new-york'])test(`${city}: a held Inspect press cannot place a $25M stop after the actual S shortcut`,()=>{
    const f=fixture(city);f.pointer('pointerdown');f.key('s');unchanged(f);
    assert.equal(f.p.mode(),'place-station');f.pointer('pointerup');unchanged(f);
    assert.equal(f.p.mode(),'place-station');assert.equal(f.ctx.document.activeElement,f.canvas);
    f.pointer('pointerdown');f.pointer('pointerup');oneStation(f);
});

test('Stop → Escape → Stop invalidates the old press even if the final mode matches; a direct no-op reselect does not',()=>{
    const f=fixture();f.key('s');f.pointer('pointerdown');f.key('Escape');assert.equal(f.p.mode(),'none');
    f.key('s');assert.equal(f.p.mode(),'place-station');f.pointer('pointerup');unchanged(f);
    f.pointer('pointerdown');f.p.setMode('place-station');f.pointer('pointerup');oneStation(f);
});

test('an established pointer drag keeps the identical camera after a real tool change',()=>{
    const pose=f=>[...f.p.map.center,f.p.map.scale,f.p.map.pitch,f.p.map.bearing];
    const control=fixture(),changed=fixture();
    for(const f of [control,changed]){
        f.pointer('pointerdown');f.pointer('pointermove',585,347);
        assert.notDeepEqual(copy(f.p.map.center),f.start);
    }
    changed.key('s');
    for(const f of [control,changed]){f.pointer('pointermove',619,358);f.pointer('pointerup',619,358);unchanged(f);}
    assert.deepEqual(pose(changed),pose(control));assert.equal(changed.p.mode(),'place-station');
});

test('an old Journey press cannot populate the newly armed endpoint; a fresh press still does',()=>{
    const f=fixture();f.p.setMode('set-origin');f.pointer('pointerdown');f.p.setMode('set-destination');f.pointer('pointerup');
    assert.deepEqual(copy(f.p.pins()),[null,null]);assert.equal(f.p.mode(),'set-destination');assert.deepEqual(f.plans,[]);
    f.pointer('pointerdown');f.pointer('pointerup');
    assert.deepEqual(copy(f.p.pins()),[null,{type:'Point',coordinates:f.start}]);assert.deepEqual(f.plans,[1]);unchanged(f);
});

test('a failed empty Resume is a no-op, but a successful new ownership in the same tool invalidates the old tap',()=>{
    const unchangedDraft=fixture();unchangedDraft.p.setMode('draw-track');unchangedDraft.pointer('pointerdown');
    unchangedDraft.p.setMode('draw-track','resume');unchangedDraft.pointer('pointerup');
    assert.deepEqual(copy(unchangedDraft.p.points()),[unchangedDraft.start]);
    const f=fixture(),parked=[[100.50,13.74],[100.501,13.742]];
    f.p.setMode('draw-track');f.p.park(parked);f.pointer('pointerdown');f.p.setMode('draw-track','resume');f.pointer('pointerup');
    assert.deepEqual(copy(f.p.points()),parked);assert.equal(f.p.mode(),'draw-track');unchanged(f);
    f.pointer('pointerdown');f.pointer('pointerup');assert.deepEqual(copy(f.p.points()),[...parked,f.start]);unchanged(f);
});


for(const city of ['bangkok','new-york'])test(`${city}: a fresh Stop tap waits for a completed resized CSS map`,()=>{
    const f=fixture(city,{width:390,height:740,pointerType:'touch'});
    f.key('s');f.resize(667,390);
    assert.deepEqual([f.p.map.camera.cx,f.p.map.camera.cy],[195,370]);
    if(f.p.map.paintedTapViewport)assert.deepEqual(copy(f.p.map.paintedTapViewport),[390,740]);
    assert.equal(f.frames.length,1);
    f.pointer('pointerdown');f.pointer('pointerup');unchanged(f);
    assert.equal(f.p.mode(),'place-station');
    f.flush();if(f.p.map.paintedTapViewport)assert.deepEqual(copy(f.p.map.paintedTapViewport),[667,390]);
    f.pointer('pointerdown');f.pointer('pointerup');oneStation(f);
});

test('syncing the projector or completing a paint during a stale capture cannot revive it',()=>{
    const f=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
    f.key('s');f.resize(667,390);f.p.map.resize();
    assert.deepEqual([f.p.map.camera.cx,f.p.map.camera.cy],[333.5,195]);
    if(f.p.map.paintedTapViewport)assert.deepEqual(copy(f.p.map.paintedTapViewport),[390,740]);
    f.pointer('pointerdown');f.flush();f.pointer('pointerup');unchanged(f);
    f.pointer('pointerdown');f.pointer('pointerup');oneStation(f);
});

test('a pending DPR-only paint keeps a same-CSS stop tap eligible',()=>{
    const f=fixture('new-york',{width:390,height:740,pointerType:'touch'});
    f.key('s');assert.equal(f.canvas.width,390);
    f.window.devicePixelRatio=3;f.resize(390,740);
    f.pointer('pointerdown');f.pointer('pointerup');oneStation(f);
    f.flush();assert.equal(f.canvas.width,780);
    if(f.p.map.paintedTapViewport)assert.deepEqual(copy(f.p.map.paintedTapViewport),[390,740]);
});

test('pan and two-finger pinch stay live across a pending viewport paint, without placing a stop',()=>{
    const pose=f=>[...f.p.map.center,f.p.map.scale,f.p.map.pitch,f.p.map.bearing];
    for(const pinch of [false,true]){
        const pending=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
        const ready=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
        for(const f of [pending,ready]){f.key('s');f.resize(667,390);}
        ready.flush();assert.deepEqual(pose(pending),pose(ready));
        const gesture=f=>{
            f.pointer('pointerdown',310,160,3);
            if(pinch)f.pointer('pointerdown',390,180,4);
            f.pointer('pointermove',pinch?425:352,pinch?183:176,pinch?4:3);
            if(pinch)f.pointer('pointerup',425,183,4);
            f.pointer('pointerup',pinch?310:352,pinch?160:176,3);
        };
        const before=pose(pending);gesture(pending);gesture(ready);
        assert.notDeepEqual(pose(pending),before);
        if(!pinch)assert.deepEqual(pose(pending),pose(ready));
        unchanged(pending);unchanged(ready);
    }
});


test('a subpixel rect change that crosses an actual client-width boundary is checked again at release',()=>{
    const f=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
    f.key('s');f.frame.width=390.45;f.pointer('pointerdown',195,370);
    f.resize(391,740);f.frame.width=390.55;
    f.pointer('pointerup',195,370);unchanged(f);
    f.flush();f.pointer('pointerdown',195.5,370);f.pointer('pointerup',195.5,370);oneStation(f);
});


const cameraPose=map=>[...map.center,map.scale,map.pitch,map.bearing];
const tapPosition=(f,x,y)=>copy(f.p.map.unproject({x,y}));
const metroDistance=(f,a,b)=>Math.hypot((a[0]-b[0])*f.ctx.CITY.longitudeScale,a[1]-b[1])*DEG_M;

for(const [city,width,pointerType] of [['bangkok',390,'touch'],['new-york',1120,'mouse']]){
    for(const [key,options] of [['ArrowRight',{}],['ArrowUp',{shiftKey:true}],['ArrowLeft',{shiftKey:true}],['+',{}],['=',{}],['-',{}],['Home',{}]]){
        test(city+' effective '+(options.shiftKey?'Shift+':'')+key+' cannot turn a held press into a paid Stop at new map coordinates',()=>{
            const f=fixture(city,{width,height:740,pointerType}),control=fixture(city,{width,height:740,pointerType});
            const x=width*.67,y=740*.34;
            f.key('s');control.key('s');
            const before=tapPosition(f,x,y),pose=cameraPose(f.p.map);
            f.pointer('pointerdown',x,y);assert.equal(f.cameraKey(key,options),true);control.cameraKey(key,options);
            const after=tapPosition(f,x,y);
            assert.notDeepEqual(cameraPose(f.p.map),pose);assert.deepEqual(cameraPose(f.p.map),cameraPose(control.p.map));
            assert.ok(metroDistance(f,before,after)>20,'the canonical inverse at the held pixel actually changed');
            f.pointer('pointerup',x,y);
            unchanged(f);
            assert.equal(f.p.mode(),'place-station');assert.strictEqual(f.ctx.document.activeElement,f.canvas);
            f.flush();
            f.pointer('pointerdown',x,y);f.pointer('pointerup',x,y);
            assert.equal(f.stations.features.length,7);assert.equal(f.p.budget(),4_975_000_000);
            assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),after);
            assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
        });
    }
}

test('no effective keyboard movement keeps the original press valid, including repeated Home and camera clamps',()=>{
    for(const [setup,key,options,intercepted] of [
        [map=>map.setSceneView({zoomScale:370000}),'+',{},true],
        [map=>map.setSceneView({zoomScale:1700}),'-',{},true],
        [map=>map.setSceneView({pitch:59}),'ArrowUp',{shiftKey:true},true],
        [map=>map.setSceneView({pitch:0}),'ArrowDown',{shiftKey:true},true],
        [map=>map.setSceneView({center:[100.5018,13.7563],zoomScale:6300,bearing:0,pitch:0}),'Home',{},true],
        [()=>{},'Home',{ctrlKey:true},undefined],[()=>{},'ArrowLeft',{altKey:true},undefined],
        [()=>{},'+',{metaKey:true},undefined],[()=>{},'q',{},undefined],
    ]){
        const f=fixture(),x=635,y=279;f.key('s');setup(f.p.map);f.flush();
        const p=tapPosition(f,x,y);
        f.pointer('pointerdown',x,y);assert.equal(f.cameraKey(key,options),intercepted);
        f.pointer('pointerup',x,y);
        assert.ok(metroDistance(f,f.stations.features.at(-1).geometry.coordinates,p)<.001);
        assert.equal(f.stations.features.length,7);
        assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
    }
});

test('effective keyboard movement does not cancel an existing pan or two-finger pinch',()=>{
    for(const pinch of [false,true]){
        const f=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
        f.key('s');f.pointer('pointerdown',195,390,3);
        if(pinch)f.pointer('pointerdown',235,390,4);
        f.pointer('pointermove',pinch?265:211,398,pinch?4:3);
        f.cameraKey('ArrowLeft');const before=cameraPose(f.p.map);
        assert.equal(f.p.map.gesture.size,pinch?2:1);
        f.pointer('pointermove',pinch?287:239,410,pinch?4:3);
        assert.notDeepEqual(cameraPose(f.p.map),before);
        if(pinch)f.pointer('pointerup',287,410,4);
        f.pointer('pointerup',pinch?195:239,pinch?390:410,3);
        unchanged(f);assert.equal(f.p.map.gesture.size,0);
    }
});

test('the old tap does not consume the chosen Journey endpoint after a real keyboard pan',()=>{
    const f=fixture(),x=639,y=226;f.p.setMode('set-destination');
    f.pointer('pointerdown',x,y);f.cameraKey('ArrowDown');const current=tapPosition(f,x,y);
    f.pointer('pointerup',x,y);
    assert.equal(f.p.mode(),'set-destination');assert.deepEqual(copy(f.p.pins()),[null,null]);assert.deepEqual(f.plans,[]);
    f.flush();f.pointer('pointerdown',x,y);f.pointer('pointerup',x,y);
    assert.deepEqual(copy(f.p.pins()),[null,{type:'Point',coordinates:current}]);
    assert.deepEqual(f.plans,[1]);unchanged(f);
});


for(const [city,width,height,pointerType,name] of [
    ['bangkok',390,740,'touch','BL30 Sam Yot'],['new-york',1120,680,'mouse','14 St-Union Sq'],
])test(city+' fresh Stop tap cannot buy from an unpainted keyboard projection',()=>{
    for(const paintWhileHeld of [false,true]){
        const f=fixture(city,{width,height,pointerType,showStationCores:true}),map=f.p.map;
        const stop=f.stations.features.find(s=>s.properties.name===name);
        const {x,y}=map.project(stop.geometry.coordinates);
        const paintsAt=(px,py)=>f.paintArcs.some(a=>a[2]===STATION_DOT_CORE_RADIUS&&Math.hypot(a[0]-px,a[1]-py)<.000001);
        assert.ok(paintsAt(x,y),'the old completed station-points paint shows this exact real stop');
        f.key('s');f.pointer('pointerdown',x,y);f.pointer('pointerup',x,y);unchanged(f);
        assert.equal(f.p.mode(),'place-station');
        f.cameraKey('ArrowRight');assert.equal(f.frames.length,1);
        assert.deepEqual(copy(map.paintedTapViewport),[width,height]);assert.ok(paintsAt(x,y));
        const future=tapPosition(f,x,y);
        assert.ok(metroDistance(f,future,stop.geometry.coordinates)>115);
        f.pointer('pointerdown',x,y);
        if(paintWhileHeld){f.paintArcs.length=0;f.flush();}
        f.pointer('pointerup',x,y);unchanged(f);
        if(!paintWhileHeld){f.paintArcs.length=0;f.flush();}
        const actual=map.project(stop.geometry.coordinates);
        assert.ok(paintsAt(actual.x,actual.y));assert.ok(!paintsAt(x,y));
        f.pointer('pointerdown',actual.x,actual.y);f.pointer('pointerup',actual.x,actual.y);
        unchanged(f);
        f.pointer('pointerdown',x,y);f.pointer('pointerup',x,y);
        assert.equal(f.stations.features.length,7);
        assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),future);
        assert.equal(f.p.budget(),4_975_000_000);assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
    }
});

test('returning to the displayed pose before paint and a DPR-only paint keep a genuinely current fresh tap usable',()=>{
    const f=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
    f.key('s');
    const map=f.p.map,view={center:[...map.center],zoomScale:map.scale,pitch:map.pitch,bearing:map.bearing};
    f.cameraKey('ArrowRight');map.setSceneView(view);
    f.window.devicePixelRatio=2;f.resize(390,740);
    const x=237,y=327,expected=tapPosition(f,x,y);assert.equal(f.frames.length,1);
    f.pointer('pointerdown',x,y);f.pointer('pointerup',x,y);
    assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),expected);
    assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
});

test('an unpainted keyboard movement does not stop ordinary drag or pinch capture',()=>{
    for(const pinch of [false,true]){
        const f=fixture('bangkok',{width:390,height:740,pointerType:'touch'});
        f.key('s');f.cameraKey('ArrowRight');
        const before=cameraPose(f.p.map);assert.equal(f.frames.length,1);
        f.pointer('pointerdown',183,363,3);
        if(pinch)f.pointer('pointerdown',227,371,4);
        f.pointer('pointermove',pinch?270:233,386,pinch?4:3);
        assert.notDeepEqual(cameraPose(f.p.map),before);
        if(pinch)f.pointer('pointerup',270,386,4);
        f.pointer('pointerup',pinch?183:233,pinch?363:386,3);
        unchanged(f);assert.equal(f.p.map.gesture.size,0);
    }
});


const physicalCities=[
    ['bangkok',390,740,'BL30 Sam Yot'],['new-york',1120,680,'14 St-Union Sq'],
];

function physicalCameraGesture(f,w,h,kind){
    const a={x:w*.41,y:h*.41},b={x:w*.64,y:h*.45};
    const e=(type,point,id)=>f.pointer(type,point.x,point.y,id);
    const end=(point,id)=>{
        e('pointerup',point,id);e('lostpointercapture',point,id);
        unchanged(f);
    };
    e('pointerdown',a,4);
    if(kind==='pan'){
        const d={x:a.x+69,y:a.y+43};
        e('pointermove',d,4);end(d,4);
    }else{
        const d={x:a.x-8,y:a.y+13},g={x:b.x+72,y:b.y+39};
        e('pointerdown',b,8);e('pointermove',g,8);e('pointermove',d,4);
        if(kind==='pinch-last-primary'){end(g,8);end(d,4);}
        else{end(d,4);end(g,8);}
    }
    assert.equal(f.p.map.gesture.size,0);
}

for(const [city,width,height,name] of physicalCities)for(const gesture of ['pan','pinch-last-primary','pinch-last-secondary']){
    test(city+' '+gesture+' never pays on its own release or a separate tap at an old painted stop',()=>{
        for(const paintDuringFreshTap of [false,true]){
            const pointerType=gesture==='pan'&&city==='new-york'?'mouse':'touch';
            const f=fixture(city,{width,height,pointerType,showStationCores:true}),map=f.p.map;
            const stop=f.stations.features.find(s=>s.properties.name===name),old=map.project(stop.geometry.coordinates);
            const paintedAt=q=>f.paintArcs.some(a=>a[2]===STATION_DOT_CORE_RADIUS&&Math.hypot(a[0]-q.x,a[1]-q.y)<1e-6);
            const e=(type,q,id=4)=>f.pointer(type,q.x,q.y,id);
            const tap=q=>{e('pointerdown',q);e('pointerup',q);e('lostpointercapture',q);};
            assert.ok(paintedAt(old));f.key('s');tap(old);unchanged(f);
            const before=cameraPose(map);
            physicalCameraGesture(f,width,height,gesture);
            assert.notDeepEqual(cameraPose(map),before);assert.equal(f.frames.length,1);
            assert.deepEqual(copy(map.paintedTapViewport),[width,height]);assert.ok(paintedAt(old));
            const ground=tapPosition(f,old.x,old.y);
            assert.ok(metroDistance(f,ground,stop.geometry.coordinates)>85);
            e('pointerdown',old);
            if(paintDuringFreshTap){f.paintArcs.length=0;f.flush();}
            e('pointerup',old);e('lostpointercapture',old);unchanged(f);
            if(!paintDuringFreshTap){f.paintArcs.length=0;f.flush();}
            const freshCore=map.project(stop.geometry.coordinates);
            assert.ok(paintedAt(freshCore));assert.ok(!paintedAt(old));
            tap(old);
            assert.equal(f.stations.features.length,7);
            assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),ground);
            assert.equal(f.p.budget(),4_975_000_000);assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
        }
    });
}

for(const [city,width,height] of physicalCities)test(city+' retains fresh taps after roundoff-only pan or pinch returns, stationary pinch and a zoom clamp',()=>{
    for(const gesture of ['pan-return','pinch-return','pinch-stationary','pinch-at-clamp']){
        const f=fixture(city,{width,height,pointerType:'touch'}),map=f.p.map;
        f.key('s');
        if(gesture==='pinch-at-clamp')map.setSceneView({zoomScale:370000,pitch:0,bearing:0});
        f.flush();const before=cameraPose(map),p={x:width*.4,y:height*.4},q={x:width*.6,y:height*.4};
        const e=(type,pt,id)=>f.pointer(type,pt.x,pt.y,id);
        e('pointerdown',p,4);
        if(gesture==='pan-return'){
            e('pointermove',{x:p.x+66,y:p.y+37},4);e('pointermove',p,4);
        }else{
            e('pointerdown',q,8);
            const moved=gesture==='pinch-stationary'?q:{x:q.x+50,y:q.y};
            e('pointermove',moved,8);
            if(gesture==='pinch-return')e('pointermove',q,8);
            e('pointerup',gesture==='pinch-return'?q:moved,8);
        }
        e('pointerup',p,4);unchanged(f);
        const after=cameraPose(map);
        assert.ok(after.every((x,i)=>Math.abs(x-before[i])<1e-9),JSON.stringify({gesture,before,after}));
        const next={x:width*.64,y:height*.32},expected=tapPosition(f,next.x,next.y);
        f.window.devicePixelRatio=2;f.resize(width,height);
        assert.equal(f.frames.length,1);
        e('pointerdown',next,4);e('pointerup',next,4);
        assert.equal(f.stations.features.length,7,gesture);
        assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),expected);
        assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
    }
});


for(const [city,width,height] of physicalCities)test(city+' a real one-pixel net pan is not mistaken for numerical roundoff',()=>{
    const f=fixture(city,{width,height,pointerType:'touch'}),map=f.p.map;
    f.key('s');
    const a={x:width*.41,y:height*.4},tap={x:width*.66,y:height*.29};
    const e=(type,pt,id)=>f.pointer(type,pt.x,pt.y,id);
    const displayed=map.unproject(tap);
    e('pointerdown',a,4);e('pointermove',{x:a.x+66,y:a.y+37},4);
    e('pointermove',{x:a.x+1,y:a.y},4);e('pointerup',{x:a.x+1,y:a.y},4);
    unchanged(f);assert.equal(f.frames.length,1);
    const projected=map.project(displayed);
    assert.ok(Math.hypot(projected.x-tap.x,projected.y-tap.y)>.8);
    e('pointerdown',tap,4);e('pointerup',tap,4);unchanged(f);
    f.flush();const correct=tapPosition(f,tap.x,tap.y);
    e('pointerdown',tap,4);e('pointerup',tap,4);
    assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),correct);
    assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
});


function cameraButton(f,label){
    const el=f.p.toolbar(label);assert.ok(el,label);
    f.ctx.document.activeElement=el;
    el.onclick({type:'click',currentTarget:el,detail:0,isTrusted:true});
    assert.strictEqual(f.ctx.document.activeElement,el);
    return el;
}

for(const [city,width,pointerType,name] of [
    ['bangkok',390,'touch','BL01 Tha Phra'],['new-york',1120,'mouse','Bedford Av'],
])for(const label of ['Zoom in','Zoom out','Reset north','Tilt city map']){
    test(city+' visible '+label+' protects a held press and a fresh press on the previous painted camera',()=>{
        for(const pitch of label==='Tilt city map'?[0,25]:[25])
        for(const exposure of ['held before change','fresh before paint'])for(const paintDuringPress of [false,true]){
            const f=fixture(city,{width,height:740,pointerType,showStationCores:true}),map=f.p.map;
            const stop=f.stations.features.find(s=>s.properties.name===name);assert.ok(stop,name);
            const [lng,lat]=stop.geometry.coordinates;
            map.setSceneView({center:[lng-.003,lat+.0025],pitch,bearing:14,zoomScale:32000});f.flush();
            const old=map.project(stop.geometry.coordinates),before=cameraPose(map);
            assert.ok(f.paintArcs.some(a=>a[2]===STATION_DOT_CORE_RADIUS&&Math.hypot(a[0]-old.x,a[1]-old.y)<1e-6));
            const tap=p=>{f.pointer('pointerdown',p.x,p.y);f.pointer('pointerup',p.x,p.y);};
            f.key('s');tap(old);unchanged(f);
            if(exposure==='held before change')f.pointer('pointerdown',old.x,old.y);
            const button=cameraButton(f,label);assert.notDeepEqual(cameraPose(map),before);assert.equal(f.frames.length,1);
            if(label==='Tilt city map'){
                assert.equal(button.textContent,pitch===0?'2D':'3D');assert.equal(button.attrs['aria-pressed'],String(pitch===0));
            }
            if(exposure==='fresh before paint')f.pointer('pointerdown',old.x,old.y);
            const expected=map.unproject(old);
            assert.ok(metroDistance(f,expected,stop.geometry.coordinates)>12);
            if(paintDuringPress)f.flush();
            f.pointer('pointerup',old.x,old.y);unchanged(f);
            if(!paintDuringPress)f.flush();
            tap(map.project(stop.geometry.coordinates));unchanged(f);
            tap(old);assert.equal(f.stations.features.length,7);
            assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),copy(expected));
            assert.equal(f.p.budget(),4_975_000_000);assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
        }
    });
}

test('a no-op north reset or clamped visible zoom does not disarm an ordinary pending tap',()=>{
    for(const [label,setup] of [
        ['Reset north',{bearing:0}],['Zoom in',{zoomScale:370000}],['Zoom out',{zoomScale:1700}],
    ]){
        const f=fixture(),map=f.p.map,x=621,y=228;
        f.key('s');map.setSceneView(setup);f.flush();
        const expected=tapPosition(f,x,y);
        f.pointer('pointerdown',x,y);cameraButton(f,label);f.pointer('pointerup',x,y);
        assert.equal(f.stations.features.length,7);
        assert.ok(metroDistance(f,f.stations.features.at(-1).geometry.coordinates,expected)<.0001);
        assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,expectedPaidStationUpdate);
    }
});

test('the visible camera action keeps an established drag live and leaves the non-Simple renderer alone',()=>{
    const f=fixture('bangkok',{width:390,height:740,pointerType:'touch'}),map=f.p.map;
    f.key('s');f.pointer('pointerdown',163,336,6);f.pointer('pointermove',190,349,6);
    cameraButton(f,'Zoom in');const before=cameraPose(map);
    assert.equal(map.gesture.size,1);
    f.pointer('pointermove',214,357,6);f.pointer('pointerup',214,357,6);
    assert.notDeepEqual(cameraPose(map),before);unchanged(f);
    const log=[],street={zoomIn:()=>log.push('zoom in'),zoomOut:()=>log.push('zoom out'),setBearing:value=>log.push(['bearing',value]),
        getPitch:()=>0,setPitch:value=>log.push(['pitch',value]),invalidateCameraButtonTap(){throw Error('Street must not use Simple capture ownership');}};
    f.p.useMap(street);
    for(const action of ['Zoom in','Zoom out','Reset north','Tilt city map'])cameraButton(f,action);
    assert.deepEqual(log,['zoom in','zoom out',['bearing',0],['pitch',49]]);
    assert.equal(f.p.toolbar('Tilt city map').attrs['aria-pressed'],'true');
});

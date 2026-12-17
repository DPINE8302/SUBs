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

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8'),app=read('index.tsx'),renderer=read('schematic-map.ts');
const part=(s,a,b,offset=0)=>{const i=s.indexOf(a,offset),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const keyboard=app.indexOf('    renderJourneyPlannerPanel(); // Initial render');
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
    'const map=new Simple();',
    part(app,"    document.addEventListener('keydown', event => {",'\n}\n\nfunction setupMapLayers',keyboard),
    'globalThis.p={map,setMode,mode:()=>mode,budget:()=>simulationProgress.budget,points:()=>drawingLinePoints,',
    'park:(points)=>blueprintMemory.suspend({points,undo:[],redo:[],moveHandle:-1}),pins:()=>[journeyOrigin,journeyDestination]};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const copy=v=>JSON.parse(JSON.stringify(v));
function fixture(city='bangkok',{width=1120,height=680,pointerType='mouse',showStationCores=false}={}){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const start=city==='bangkok'?[100.5022,13.7492]:[-73.9901,40.7362];
    const frame={left:0,top:0,width,height},mapEvents=new Map(),shortcuts=new Map(),packets=[],writes=[],plans=[],frames=[];
    let resizeObserver;const paintArcs=[];
    class El{style={};dataset={};classList={toggle(){}};closest(){return null;}setAttribute(){};addEventListener(n,f){mapEvents.set(n,f);}}
    const canvas=new El(),options=new El(),noop=()=>{};
    Object.assign(canvas,{clientWidth:frame.width,clientHeight:frame.height,getBoundingClientRect:()=>frame,setPointerCapture(){}});
    const stations={type:'FeatureCollection',features:layout.stations},lines={type:'FeatureCollection',features:layout.lines};
    const window={devicePixelRatio:1,setTimeout:()=>1,clearTimeout:noop};
    const ctx={Element:El,BlueprintMemory,CityCamera,CITY:CITY_PROFILES[city],ACTIVE_CITY:city,start,canvas,stations,lines,stationLabelTarget,normalizeProgress,editTrackDraft,
        window,darkAtlas:()=>false,showStationCores,STATION_DOT_CORE_RADIUS,paintContext:new Proxy({arc:(...args)=>paintArcs.push(args)},{get:(self,k)=>self[k]??noop}),
        requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},ResizeObserver:class{constructor(fn){resizeObserver=fn;}observe(){}},
        CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,buildTrackBtn:new El(),buildStationBtn:new El(),deleteBtn:new El(),
        draftOptionsOpen:()=>false,showPanel:noop,setLeftPanelMode:noop,dismissInspector:noop,renderJourneyPlannerPanel:noop,planJourney:()=>plans.push(1),
        startNycConstructionSurvey:noop,inspectMapHit:()=>null,nearestBuildStation:()=>undefined,stationsToggle:{checked:true},demandToggle:{checked:false},
        updateDraftOptionsToggle:noop,updateDrawingUIState:noop,clearStationHover:noop,suppressSave:false,manualSaveKey:()=>false,matchMedia:()=>({matches:false}),
        refreshDraftEditor:noop,updateProgressDisplay:noop,simulationWorker:{postMessage:m=>packets.push(copy(m))},updateSimulationNetwork:(...args)=>writes.push(args),
        document:{getElementById:()=>options,querySelector:()=>null,activeElement:canvas,addEventListener:(n,f)=>shortcuts.set(n,f)}};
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
function unchanged(f){
    assert.equal(f.stations.features.length,6);assert.equal(f.p.budget(),5e9);
    assert.deepEqual(f.packets,[]);assert.deepEqual(f.writes,[]);
}
function oneStation(f){
    assert.equal(f.stations.features.length,7);assert.equal(f.p.budget(),4_975_000_000);
    assert.deepEqual(copy(f.stations.features.at(-1).geometry.coordinates),f.start);
    assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,[[true,true]]);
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
            assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,[[true,true]]);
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
        assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,[[true,true]]);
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
        assert.equal(f.p.budget(),4_975_000_000);assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,[[true,true]]);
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
    assert.deepEqual(f.packets,[expectedCharge]);assert.deepEqual(f.writes,[[true,true]]);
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

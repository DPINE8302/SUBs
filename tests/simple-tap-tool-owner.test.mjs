import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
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
    'class Simple{canvas=canvas;center=[...start];camera=new CityCamera();scale=58000;pitch=30;bearing=-20;',
    'gesture=new Map();listeners=new Map();stationLabelTargets=[];pickingPointer="";routeFitTerminals=null;',
    'host={ownerDocument:{getElementById:()=>({dataset:{tool:mode}})}};constructor(){this.on("click",onMapClick);',
    part(renderer,"        this.canvas.addEventListener('pointerdown'","    onKeyboardPan?:()=>void;"),
    part(renderer,'    getCanvas(){','    getBounds(){'),
    'draw(){} moving(){} getLayer(){return {};} getSource(){return {setData(){}};} }',
    part(app,'function turfDistance(', '// --- LOGIC ---'),
    part(app,'function payForConstruction(', 'function removePracticeSites('),
    part(app,'function setMode(', 'function handleFinishLineClick('),
    part(app,'function onMapClick(e: any)', '// --- INITIALIZATION ---'),
    'const map=new Simple();',
    part(app,"    document.addEventListener('keydown', event => {",'\n}\n\nfunction setupMapLayers',keyboard),
    'globalThis.p={map,setMode,mode:()=>mode,budget:()=>simulationProgress.budget,points:()=>drawingLinePoints,',
    'park:(points)=>blueprintMemory.suspend({points,undo:[],redo:[],moveHandle:-1}),pins:()=>[journeyOrigin,journeyDestination]};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const copy=v=>JSON.parse(JSON.stringify(v));
function fixture(city='bangkok'){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const start=city==='bangkok'?[100.5022,13.7492]:[-73.9901,40.7362];
    const frame={left:0,top:0,width:1120,height:680},mapEvents=new Map(),shortcuts=new Map(),packets=[],writes=[],plans=[];
    class El{style={};dataset={};classList={toggle(){}};closest(){return null;}setAttribute(){};addEventListener(n,f){mapEvents.set(n,f);}}
    const canvas=new El(),options=new El(),noop=()=>{};
    Object.assign(canvas,{clientWidth:frame.width,clientHeight:frame.height,getBoundingClientRect:()=>frame,setPointerCapture(){}});
    const stations={type:'FeatureCollection',features:layout.stations},lines={type:'FeatureCollection',features:layout.lines};
    const ctx={Element:El,BlueprintMemory,CityCamera,CITY:CITY_PROFILES[city],start,canvas,stations,lines,stationLabelTarget,normalizeProgress,editTrackDraft,
        CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,buildTrackBtn:new El(),buildStationBtn:new El(),deleteBtn:new El(),
        draftOptionsOpen:()=>false,showPanel:noop,setLeftPanelMode:noop,dismissInspector:noop,renderJourneyPlannerPanel:noop,planJourney:()=>plans.push(1),
        startNycConstructionSurvey:noop,inspectMapHit:()=>null,nearestBuildStation:()=>undefined,stationsToggle:{checked:true},demandToggle:{checked:false},
        updateDraftOptionsToggle:noop,updateDrawingUIState:noop,clearStationHover:noop,suppressSave:false,manualSaveKey:()=>false,matchMedia:()=>({matches:false}),
        refreshDraftEditor:noop,updateProgressDisplay:noop,simulationWorker:{postMessage:m=>packets.push(copy(m))},updateSimulationNetwork:(...args)=>writes.push(args),
        document:{getElementById:()=>options,querySelector:()=>null,activeElement:canvas,addEventListener:(n,f)=>shortcuts.set(n,f)}};
    vm.runInNewContext(code,ctx);const p=ctx.p;
    const key=key=>shortcuts.get('keydown')({key,isTrusted:true,target:canvas,preventDefault(){this.defaultPrevented=true;}});
    const pointer=(type,x=560,y=340)=>mapEvents.get(type)({type,button:0,pointerType:'mouse',pointerId:3,clientX:x,clientY:y});
    return {p,key,pointer,ctx,start,canvas,stations,packets,writes,plans};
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

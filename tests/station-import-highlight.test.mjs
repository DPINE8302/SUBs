import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {activeStationService} from '../station-service-context.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const mapSource=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const part=(src,start,end)=>{const a=src.indexOf(start),b=src.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,start);return src.slice(a,b);};
const source=ts.transpile([
    "let selectedStationId=null,hoveredStationId=null,selectedLineId=1,stationService=null,lines={features:[]},stations={features:[]};",
    "let nextLineId=1,nextStationId=1,leftPanelMode='station-details',panelOpen=true,simulationRevision=1;",
    "let mode='draw-track',drawingLinePoints=[[100.48,13.73],[100.49,13.74]],draftUndo=[[[100.48,13.73]]],draftRedo=[],moveDraftHandle=-1;",
    "class MapState {states=new Map();center=[100.48,13.73];canvas={style:{},listeners:new Map(),addEventListener(k,f){this.listeners.set(k,f);}};getCanvas(){return this.canvas;}getSource(){return true;}getLayer(){return true;}draw(){}project(c){return {x:(c[0]-this.center[0])*2000,y:(c[1]-this.center[1])*2000};}",
    part(mapSource,'    setFeatureState(target:', '    private features(l:Layer)'),
    "}",
    "let map=new MapState();map.setFeatureState({source:'lines',id:1},{selected:true});",
    "function showPanel(open){panelOpen=open;}",
    part(app,'function selectStationForInspection(', 'function focusStationServiceReturn('),
    part(app,'function showJourneyOnMap(', 'function onMapClick(e:'),
    part(app,"    map.getCanvas().addEventListener('pointerleave'", "    map.addLayer({\n        id: 'drawing-layer-main'"),
    part(app,'let latestImportSelection=0;', '// --- UI RENDERING'),
    "globalThis.probe={adopt(l){lines={features:l.lines};stations={features:l.stations};},selectStationForInspection,handleImportScenario,loadScenario,hover(id){const station=stations.features.find(s=>s.id===id),[lng,lat]=station.geometry.coordinates;onMapMouseMove({point:map.project([lng,lat]),lngLat:{lng,lat}});},leave(){const canvas=map.getCanvas();canvas.listeners.get('pointerleave')({currentTarget:canvas});},",
    "view(id){return {panelOpen,selectedStationId,selectedLineId,hoveredStationId,drawingLinePoints,draftUndo,draftRedo,moveDraftHandle,station:stations.features.find(f=>f.id===id)?.properties.name,",
    "highlight:!!map.state({source:'stations'},{id}).selected,hover:!!map.state({source:'stations'},{id}).hover,routeHighlight:!!map.state({source:'lines'},{id:1}).selected,center:map.center};}};",
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture(){
    let file;
    const noop=()=>{},mapUpdates=[],networkUpdates=[],context={updateDataSource:(id,d)=>mapUpdates.push({id,d}),updateSimulationNetwork:(...args)=>networkUpdates.push(args),renderRouteDetailsPanel:noop,
        matchMedia:()=>({matches:false}),SNAP_THRESHOLD:14,normalizeLayout,MAX_IMPORT_BYTES:2_000_000,
        CAREER_MODE:false,ARL_MODE:false,NYC_MODE:false,RUSH_MODE:false,suppressSave:false,
        document:{createElement(kind){assert.equal(kind,'input');return {click(){this.onchange({target:{files:[file]}});}};}},
        FileReader:class {readAsText(file){this.onload({target:{result:file.text}});}},
        activeStationService,uiContainer:{dataset:{}},draftStatus:{},costDisplay:null};
    vm.runInNewContext(source,context);
    const original=blueCorridorLayout(),stop=original.stations.find(s=>s.properties.name==='BL30 Sam Yot');
    assert.ok(stop);
    context.probe.adopt(original);
    context.probe.selectStationForInspection(stop.id);
    assert.equal(context.probe.view(stop.id).highlight,true);
    return {...context.probe,original,stop,mapUpdates,networkUpdates,importFile(layout){const text=JSON.stringify(layout);file={text,size:Buffer.byteLength(text)};context.probe.handleImportScenario();assert.equal(context.draftStatus.textContent,undefined);}};
}
test('reused station ID in a replacement layout does not highlight a relocated platform or leave the old inspector open',()=>{
    const f=fixture(),id=f.stop.id;
    f.hover(id);
    assert.equal(f.view(id).hover,true);
    assert.equal(f.view(id).hoveredStationId,id);
    const replacement=normalizeLayout({...f.original,stations:f.original.stations.map(s=>s.id!==id?s:{
        ...s,properties:{...s.properties,name:'Imported station'},geometry:{type:'Point',coordinates:[100.60,13.80]}})});
    f.loadScenario(replacement);
    const actual=f.view(id);
    assert.equal(actual.station,'Imported station');
    assert.equal(actual.selectedStationId,null);
    assert.equal(actual.highlight,false);
    assert.equal(actual.hover,false);
    assert.equal(actual.hoveredStationId,null);
    assert.deepEqual([...actual.center],[100.48,13.73]);
    assert.equal(actual.panelOpen,false);
    assert.equal(actual.selectedLineId,1);
    assert.equal(actual.routeHighlight,true);
});
test('complete replacement cannot carry an invisible removed station selection into a later ID reuse',()=>{
    const f=fixture(),id=f.stop.id;
    const without=normalizeLayout({...f.original,stations:f.original.stations.filter(s=>s.id!==id)});
    f.hover(id);
    assert.equal(f.view(id).hoveredStationId,id);
    f.loadScenario(without);
    assert.equal(f.view(id).selectedStationId,null);
    assert.equal(f.view(id).highlight,false);
    assert.equal(f.view(id).hover,false);
    assert.equal(f.view(id).hoveredStationId,null);
    assert.equal(f.view(id).panelOpen,false);
    f.loadScenario(f.original);
    assert.equal(f.view(id).highlight,false);
});
test('otherwise identical platform coordinates retain intentional station and route selection',()=>{
    const f=fixture(),id=f.stop.id;
    f.hover(id);
    f.loadScenario(normalizeLayout(f.original));
    assert.equal(f.view(id).selectedStationId,id);
    assert.equal(f.view(id).highlight,true);
    assert.equal(f.view(id).panelOpen,true);
    assert.equal(f.view(id).hoveredStationId,id);
    assert.equal(f.view(id).hover,true);
    assert.equal(f.view(id).routeHighlight,true);
});
test('leaving the desktop draw canvas clears only the transient guide and hover',()=>{
    const f=fixture(),id=f.stop.id;
    f.hover(id);
    const prior=f.view(id);
    assert.equal(prior.hoveredStationId,id);
    assert.equal(prior.hover,true);
    assert.equal(f.mapUpdates.at(-1).d.geometry.type,'LineString');
    f.leave();
    const view=f.view(id),guide=f.mapUpdates.at(-1);
    assert.equal(view.hoveredStationId,null);
    assert.equal(view.hover,false);
    assert.equal(view.selectedStationId,prior.selectedStationId);
    assert.equal(view.highlight,prior.highlight);
    assert.equal(view.routeHighlight,prior.routeHighlight);
    for(const key of ['center','drawingLinePoints','draftUndo','draftRedo','moveDraftHandle'])assert.strictEqual(view[key],prior[key]);
    assert.equal(guide.id,'drawing-guide');
    assert.equal(guide.d.features.length,0);
    assert.deepEqual(f.networkUpdates,[]);
    f.hover(id);
    assert.equal(f.view(id).hover,true,'reentering the same snap target can still highlight it');
});
test('leaving to import cannot transfer the old snap halo to a reused station ID',()=>{
    const f=fixture(),id=f.stop.id,other=f.original.stations[0];
    assert.notEqual(other.id,id);
    f.selectStationForInspection(other.id);
    f.hover(id);
    const prior=f.view(id);
    f.leave();
    const [lng,lat]=f.stop.geometry.coordinates;
    f.importFile({...f.original,stations:f.original.stations.map(s=>s.id===id?{
        ...s,properties:{...s.properties,name:'Replacement platform'},geometry:{type:'Point',coordinates:[lng+0.008,lat+0.005]},
    }:s)});
    const after=f.view(id);
    assert.equal(after.station,'Replacement platform');
    assert.equal(after.hover,false);
    assert.equal(after.hoveredStationId,null);
    assert.equal(after.selectedStationId,other.id);
    assert.equal(f.view(other.id).highlight,true);
    assert.equal(after.routeHighlight,true);
    for(const key of ['center','drawingLinePoints','draftUndo','draftRedo','moveDraftHandle'])assert.strictEqual(after[key],prior[key]);
    assert.deepEqual(f.networkUpdates,[[true,false,undefined,true]],'one accepted file replacement persists with its imported line flag');
    assert.deepEqual(f.mapUpdates.map(v=>v.id),['drawing-guide','drawing-guide','lines','stations']);
});

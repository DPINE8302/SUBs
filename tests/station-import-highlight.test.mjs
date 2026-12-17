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
    "let selectedStationId=null,selectedLineId=1,stationService=null,lines={features:[]},stations={features:[]};",
    "let nextLineId=1,nextStationId=1,leftPanelMode='station-details',panelOpen=true;",
    "class MapState {states=new Map();center=[100.48,13.73];getSource(){return true;}draw(){}",
    part(mapSource,'    setFeatureState(target:', '    private features(l:Layer)'),
    "}",
    "let map=new MapState();map.setFeatureState({source:'lines',id:1},{selected:true});",
    "function showPanel(open){panelOpen=open;}",
    part(app,'function selectStationForInspection(', 'function focusStationServiceReturn('),
    part(app,'function loadScenario(', '// --- UI RENDERING'),
    "globalThis.probe={adopt(l){lines={features:l.lines};stations={features:l.stations};},selectStationForInspection,loadScenario,hover(id){map.setFeatureState({source:'stations',id},{hover:true});},",
    "view(id){return {panelOpen,selectedStationId,selectedLineId,station:stations.features.find(f=>f.id===id)?.properties.name,",
    "highlight:!!map.state({source:'stations'},{id}).selected,hover:!!map.state({source:'stations'},{id}).hover,routeHighlight:!!map.state({source:'lines'},{id:1}).selected,center:map.center};}};",
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture(){
    const noop=()=>{},context={updateDataSource:noop,updateSimulationNetwork:noop,renderRouteDetailsPanel:noop,
        activeStationService,uiContainer:{dataset:{}},draftStatus:{}};
    vm.runInNewContext(source,context);
    const original=blueCorridorLayout(),stop=original.stations.find(s=>s.properties.name==='BL30 Sam Yot');
    assert.ok(stop);
    context.probe.adopt(original);
    context.probe.selectStationForInspection(stop.id);
    assert.equal(context.probe.view(stop.id).highlight,true);
    return {...context.probe,original,stop};
}
test('reused station ID in a replacement layout does not highlight a relocated platform or leave the old inspector open',()=>{
    const f=fixture(),id=f.stop.id;
    f.hover(id);
    const replacement=normalizeLayout({...f.original,stations:f.original.stations.map(s=>s.id!==id?s:{
        ...s,properties:{...s.properties,name:'Imported station'},geometry:{type:'Point',coordinates:[100.60,13.80]}})});
    f.loadScenario(replacement);
    const actual=f.view(id);
    assert.equal(actual.station,'Imported station');
    assert.equal(actual.selectedStationId,null);
    assert.equal(actual.highlight,false);
    assert.equal(actual.hover,true);
    assert.deepEqual([...actual.center],[100.48,13.73]);
    assert.equal(actual.panelOpen,false);
    assert.equal(actual.selectedLineId,1);
    assert.equal(actual.routeHighlight,true);
});
test('complete replacement cannot carry an invisible removed station selection into a later ID reuse',()=>{
    const f=fixture(),id=f.stop.id;
    const without=normalizeLayout({...f.original,stations:f.original.stations.filter(s=>s.id!==id)});
    f.loadScenario(without);
    assert.equal(f.view(id).selectedStationId,null);
    assert.equal(f.view(id).highlight,false);
    assert.equal(f.view(id).panelOpen,false);
    f.loadScenario(f.original);
    assert.equal(f.view(id).highlight,false);
});
test('otherwise identical platform coordinates retain intentional station and route selection',()=>{
    const f=fixture(),id=f.stop.id;
    f.loadScenario(normalizeLayout(f.original));
    assert.equal(f.view(id).selectedStationId,id);
    assert.equal(f.view(id).highlight,true);
    assert.equal(f.view(id).panelOpen,true);
    assert.equal(f.view(id).routeHighlight,true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const schematic=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return s.slice(i,j);};
const methods=part(schematic,'    setFeatureState(target:', '    private features(l:Layer)');
const update=part(app,'function paintStationQueueHalos(','function renderBlueprintMemory(');
const service=part(app,'function renderServiceQueues(','let cohortMapRequest');
const mainTick=part(app,"        } else if (type === 'TICK') {","        } else if (type === 'INCIDENT_EVENT')");
const tickGate=mainTick.match(/if \(payload\.revision !== simulationRevision\) return;/)?.[0];
const applyTick=mainTick.match(/replaceStationQueueObservation\(\{revision:payload\.revision,counts:stationQueues\}\);/)?.[0];
const redraw=part(app,'    paintStationQueueHalos({},currentStationQueues()??{});','    watchNycBuildingViewport(map);');
assert.ok(tickGate&&applyTick&&redraw);

const code=ts.transpile([
 'let simulationRevision=10,selectedLineId=1,stationQueueObservation=null,inspectorWatch="",estimateFare,pendingFareReset,catchmentDemand={stops:0,attempts:0,rail:0,source:"loading"};',
 'let panelOpen=true,leftPanelMode="route-details",sameStationInspector={at:25296,id:1,waiting:1};',
 'class MapState {states=new Map();getSource(){return true;}draw(){}',methods,'}',
 'let map=new MapState();map.setFeatureState({source:"stations",id:1},{selected:true,hover:true});',
 update,service,
 'const pane={innerHTML:"",getAttribute(){return this.signature;},setAttribute(k,v){this.signature=v;}};',
 'const container={querySelector:()=>pane},stops=[{id:1,properties:{name:"West terminal"}},{id:2,properties:{name:"East terminal"}}];',
 'function tick(payload){'+tickGate+'const {stationQueues}=payload;'+applyTick+'renderRouteDetailsPanel();}',
 'function renderRouteDetailsPanel(){renderServiceQueues(container,stops);}',
 'function view(){return {revision:simulationRevision,service:pane.innerHTML,halo:map.state({source:"stations"},{id:1}),separateInspector:sameStationInspector};}',
 'globalThis.probe={tick,view,renderRouteDetailsPanel,update:additive=>updateSimulationNetwork(true,additive),',
 'changeMap(){map=new MapState();'+redraw+'}, observeStation(p){sameStationInspector=p;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function start(){
 const noop=()=>{};
 const context={RUSH_MODE:false,NYC_MODE:false,CAREER_MODE:false,ARL_MODE:false,rushStarted:false,simulationWorker:{postMessage:noop},lines:{features:[{id:1}]},stations:{features:[{id:1},{id:2}]},
  emptyFareComparison:noop,invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,renderFirstService:noop,storeLayout:noop,
  escapeHtml:String,formatNumber:String,stationService:null};
 vm.runInNewContext(code,context);
 return context.probe;
}

test('paused topology rebuild hides obsolete Service queues and only the map queue color',()=>{
 const f=start();
 f.renderRouteDetailsPanel();
 assert.match(f.view().service,/Waiting counts update when the simulation runs/);
 assert.doesNotMatch(f.view().service,/0 waiting/);
 f.tick({revision:10,stationQueues:{1:1}});
 assert.match(f.view().service,/West terminal<\/span><span>1 waiting/);
 assert.equal(f.view().halo.queueSize,1);
 f.update(false);
 f.observeStation({at:25296,id:1,waiting:0});
 const after=f.view();
 assert.equal(after.revision,11);
 assert.match(after.service,/Waiting counts update when the simulation runs/);
 assert.doesNotMatch(after.service,/\d+ waiting/);
 assert.deepEqual({...after.halo},{selected:true,hover:true,queueSize:0});
 assert.equal(after.separateInspector.waiting,0);
 f.tick({revision:10,stationQueues:{1:100}});
 assert.doesNotMatch(f.view().service,/\d+ waiting/);
 assert.equal(f.view().halo.queueSize,0);
 f.tick({revision:11,stationQueues:{1:0,2:2}});
 assert.match(f.view().service,/West terminal<\/span><span>0 waiting/);
 assert.match(f.view().service,/East terminal<\/span><span>2 waiting/);
 assert.doesNotMatch(f.view().service,/Waiting counts update/);
 assert.equal(f.view().separateInspector.waiting,0);
});

test('a new renderer gets valid observations only; an additive topology edit awaits its own sample',()=>{
 const f=start();
 f.tick({revision:10,stationQueues:{1:4}});
 f.changeMap();
 assert.equal(f.view().halo.queueSize,4);
 f.update(true);
 assert.match(f.view().service,/Waiting counts update/);
 f.changeMap();
 assert.equal(f.view().halo.queueSize,undefined);
 f.tick({revision:11,stationQueues:{1:3}});
 assert.equal(f.view().halo.queueSize,3);
 assert.match(f.view().service,/3 waiting/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {stationServiceContext,activeStationService} from '../station-service-context.ts';
import {sandboxCrewReadout} from '../sandbox-crew-readout.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {terminalSummary,departureTiming} from '../dispatch-summary.ts';
import {createDraftWriteGuard,loadDraft,normalizeLayout} from '../scenario-storage.ts';
import {MAX_FLEET,TRAIN_CREW_PER_HOUR,INTERVAL_OPTIONS,departureInterval,estimatedHeadway,fleetSize} from '../service-fleet.ts';
import {TRAIN_PURCHASE,RUSH_COHORT,RUSH_RIDERS,RUSH_SHARE,emptyRush,rushReport,rushShareText,rushChallengeLine,rushNetworkKey,rushOpeningProgress,rushCapitalAfterBuild} from '../rush-hour.ts';
import {rushStarterLayout,previewRushSetup} from '../rush-advisor.ts';

const tempLocation=globalThis.location;
globalThis.location={search:'?city=bangkok&challenge=rush'};
const rushStorage=await import('../scenario-storage.ts?rush-service');
if(tempLocation===undefined)delete globalThis.location;else globalThis.location=tempLocation;
assert.equal(rushStorage.DRAFT_KEY,'bangkok-transit.rush.v1');

const src=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(start,end)=>{const a=src.indexOf(start),b=src.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return src.slice(a,b);};
const serviceBranch=part("        } else if (type === 'SERVICE_STATE') {","        } else if (type === 'TICK') {").split('\n').slice(1).join('\n');
const state=[
 'let simulationRevision=1,confirmedServiceRevision=-1,selectedLineId=1,routePanelSignature="",renderedServiceId=null,mapQueueSignature="",fleetChangeMessage="";',
 'let lines,stations,nextLineId,nextStationId,lastProgressSave,lastSavedTimestamp,savedMinute;',
 'let suppressSave=false,panelOpen=true,leftPanelMode="route-details",estimateFare={};',
 'let stationQueueObservation=null,stationService=null,selectedStationId=null;',
 'const serviceScheduleFeedback=createServiceScheduleFeedback();',
].join('\n');
const output=ts.transpile([state,
 part('function formatCurrency(', 'function formatTime('),
 part('function currentLayout()', 'function runManualSave()'),
 part('function payForConstruction(', 'function removePracticeSites('),
 part('function paintStationQueueHalos(', 'function renderBlueprintMemory('),
 part('function selectStationForInspection(', 'function focusStationServiceReturn('),
 part('function loadScenario(', '// --- UI RENDERING'),
 part('function setPlaying(', 'function setPlayingFromHud('),
 part('function changeFleet(', 'function recordRushResult('),
 part('function renderRush(', 'function prepareRush('),
 part('function changeInterval(', 'function updateFundingDisplay('),
 part('function renderRouteDetailsPanel(', 'let cohortMapRequest'),
 `function observeService(data){const e={data},payload=data.payload;${serviceBranch}}`,
 'globalThis.probe={observeService,setPlaying,renderRush,adopt(l){lines={features:l.lines};stations={features:l.stations};renderRouteDetailsPanel();renderRush();},observeCrew(counts,revision){serviceScheduleFeedback.observe(revision,simulationRevision);serviceCounts=counts;confirmedServiceRevision=revision;renderRouteDetailsPanel();},render:renderRouteDetailsPanel,load:loadScenario,select(id){selectedLineId=id;renderRouteDetailsPanel();},drill(){const stop=stations.features[0];stationService=stationServiceContext(stop,selectedLineId);selectedStationId=stop.id;renderRouteDetailsPanel();}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const plus='button[data-fleet="1"]',interval='select[aria-label="Departure interval"]',chooser='select[aria-label="Choose a line"]';
const coordA=[100.5018,13.7445],coordB=[100.5292,13.7324],coordC=[100.5445,13.7258];
function sample(fleet,depart,tag,ids=[1]){
 return normalizeLayout({
  stations:[coordA,coordB,coordC].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{name:tag+' '+i}})),
  lines:ids.map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:[coordA,coordB,coordC]},properties:{id,fleet,interval:depart,cost:0}}))
 });
}
function fixture({rush=false,budget=5e9,initialLayout,onPost}={}){
 const document={activeElement:null},writes=[],messages=[],errors=[],stopLabels=[],records=new Map(),noop=()=>{};
 const storage={getItem:key=>records.get(key)??null,setItem(key,raw){writes.push([key,raw]);records.set(key,raw);}};
 const draftApi=rush?rushStorage:{createDraftWriteGuard,loadDraft};
 if(initialLayout)records.set(rushStorage.DRAFT_KEY,JSON.stringify({version:2,savedAt:1000,layout:initialLayout,progress:{simTime:25200,budget}}));
 const draftWriteGuard=draftApi.createDraftWriteGuard(storage);
 const hydrated=draftWriteGuard.load();
 const setupNodes=new Map(),setupNode=key=>{
  if(!setupNodes.has(key))setupNodes.set(key,{dataset:{},querySelector:setupNode});
  return setupNodes.get(key);
 };
 const routeDetailsPanel={
  ownerDocument:document,markup:'',rebuilds:0,nodes:new Map(),
  set innerHTML(html){this.markup=html;this.rebuilds++;document.activeElement=null;this.nodes.clear();},
  contains(node){return [...this.nodes.values()].includes(node);},
  querySelector(key){
   if(key==='button[data-station-return]')key='[data-station-return]';
   if(key==='[data-station-return]'&&!this.markup.includes('data-station-return'))return null;
   if(!this.nodes.has(key))this.nodes.set(key,{hidden:false,disabled:false,open:false,dataset:{fleet:key===plus?'1':'-1'},style:{},
    textContent:'',value:'',getAttribute(k){return this[k];},setAttribute(k,v){this[k]=v;},
    after:noop,focus(options){this.focusOptions=options;document.activeElement=this;},
    matches(selector){return selector===':disabled,[hidden]'?(this.disabled||this.hidden):selector===key||(key==='[data-station-return]'&&selector==='button[data-station-return]');}});
   return this.nodes.get(key);
  },
  querySelectorAll(){return [this.querySelector('button[data-fleet="-1"]'),this.querySelector(plus)];},
 };
 const ctx={routeDetailsPanel,normalizeLayout,normalizeProgress:rushStorage.normalizeProgress,draftWriteGuard,draftStatus:{},simulationProgress:{simTime:25200,budget},
  simulationWorker:{postMessage:m=>{const packet=JSON.parse(JSON.stringify(m));messages.push(packet);onPost?.(packet);}},
  stationServiceContext,activeStationService,sandboxCrewReadout,createServiceScheduleFeedback,map:null,uiContainer:{dataset:{}},hoveredStationId:null,trainsCountDisplay:{},
  inspectorWatch:'',inspectorTelemetry:null,watchInspector:noop,renderLiveInspector:noop,
  updateDataSource:noop,refreshTrackSpeeds:noop,refreshSix:noop,renderFirstService:noop,
  invalidateTrip:noop,setSelectedLine:noop,updateRidershipVisibility:noop,renderFareComparison:noop,updateFundingDisplay:noop,updateProgressDisplay:noop,
  attachLineWorkspaces(_p,stops){stopLabels.push(stops.map(s=>s.label));},showErrorBanner:message=>errors.push(message),
  createExpress() {throw Error('unexpected express edit');},removeExpress(){throw Error('unexpected express removal');},
  requestAnimationFrame:noop,fitServiceOnMap:noop,RUSH_MODE:rush,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,
  rushStarted:false,rushState:emptyRush(),mapRidership:false,simulationRevision:1,isPlaying:false,fareReceipts:0,
  rushCard:rush?{dataset:{},querySelector:setupNode}:null,playBtn:{style:{}},pauseBtn:{style:{}},rushPlan:undefined,rushPreparedReplay:undefined,
  rushBaseline:null,rushFirstStudy:null,rushOperations:undefined,rushFinalWaiting:null,rushCompared:false,rushCapitalBudget:budget,
  TRAIN_PURCHASE,RUSH_COHORT,RUSH_RIDERS,RUSH_SHARE,rushReport,rushShareText,rushChallengeLine,rushNetworkKey,rushCapitalAfterBuild,
  previewRushSetup,rushOpeningProgress,renderArl:noop,matchMedia:()=>({matches:false}),showPanel:noop,
  connectedTrackCount:l=>Number(l.lines.length>0&&l.stations.length>=2),
  operatingSpend:0,servicePayments:0,transfersDelivered:0,stationOverhead:0,lineAccounts:{},lineRidership:{},serviceCounts:{},
  emptyLineAccount:()=>({revenue:0,support:0,movement:0,crew:0,paidTrips:0}),emptyFareComparison:()=>({}),
  sandboxModes:{rail:0,car:0,walk:0},catchmentDemand:{source:'loading'},FARE_PLANS:[],fareCents:()=>120,
  SANDBOX_SERVICE_PAYMENT:1.5,TRAIN_CREW_PER_HOUR,MAX_FLEET,INTERVAL_OPTIONS,departureInterval,estimatedHeadway,fleetSize,
  escapeHtml:String,serviceName:line=>'Line '+line.id,formatJourneyTime:String,
  turfDistance:()=>1,terminalSummary,departureTiming,manualSaveMessage:()=>'',
 };
 vm.runInNewContext(output,ctx);
 return {...ctx.probe,routeDetailsPanel,document,writes,messages,errors,stopLabels,hydrated,setupNode,stored:()=>draftApi.loadDraft(storage),node:key=>routeDetailsPanel.querySelector(key)};
}
test('a same-ID/same-vertex-count import edits the replacement service even before the worker rerenders',()=>{
 const fx=fixture(),before=sample(2,120,'Before'),after=sample(5,360,'Replacement');
 fx.adopt(before);
 fx.observeCrew({1:{active:2,retiring:0}},1);
 assert.equal(fx.node('[data-fleet-cost]').textContent,'$250');
 const oldPlus=fx.node(plus),oldInterval=fx.node(interval);
 oldPlus.focus();
 fx.node('.departure-log').open=true;
 fx.load(after);
 assert.equal(fx.routeDetailsPanel.rebuilds,2,'redraw pending topology without awaiting worker acknowledgment');
 assert.match(fx.node('[data-queues]').innerHTML,/Waiting counts update/);
 assert.equal(fx.node('[data-fleet-cost]').textContent,'—','stale same-ID crew is unavailable until a matching tick');
 fx.observeCrew({1:{active:5,retiring:0}},2);
 assert.equal(fx.node('[data-fleet-cost]').textContent,'$625');
 assert.equal(fx.document.activeElement,fx.node(plus));
 assert.equal(fx.stored().layout.lines[0].properties.fleet,5);
 oldPlus.onclick();
 assert.equal(fx.routeDetailsPanel.rebuilds,2,'live setting mutation keeps the updated controls');
 assert.equal(fx.document.activeElement,fx.node(plus));
 assert.equal(fx.node(plus).focusOptions.preventScroll,true);
 assert.equal(fx.node('.departure-log').open,true);
 assert.match(fx.stopLabels.at(-1).join(' '),/Replacement/);
 assert.notEqual(fx.node(interval),oldInterval);
 assert.equal(fx.node('[data-fleet-target]').textContent,'6');
 const newInterval=fx.node(interval);newInterval.value='180';newInterval.onchange();
 const {layout,progress}=fx.stored();
 assert.deepEqual([layout.lines[0].properties.fleet,layout.lines[0].properties.interval],[6,180]);
 assert.deepEqual([before.lines[0].properties.fleet,before.lines[0].properties.interval],[2,120],'discarded object not changed');
 assert.equal(progress.simTime,25200);assert.equal(progress.budget,5e9);
 assert.deepEqual(fx.messages.map(m=>m.type),['UPDATE_NETWORK','SET_FLEET','SET_INTERVAL']);
 assert.deepEqual(fx.messages[1].payload,{id:1,count:6});assert.deepEqual(fx.messages[2].payload,{id:1,request:1,interval:180,revision:2});
 assert.equal(fx.messages[0].payload.revision,2);
 const kept=fx.node(plus);kept.focus();fx.render();fx.render();
 assert.equal(fx.routeDetailsPanel.rebuilds,2,'ordinary re-render leaves control object intact');
 assert.equal(fx.document.activeElement,kept);
});
test('an abandoned control does not edit any line after selection changes',()=>{
 const fx=fixture();fx.adopt(sample(3,120,'Network',[1,2]));
 const oldPlus=fx.node(plus);fx.node(chooser).focus();
 fx.select(2);
 assert.equal(fx.document.activeElement,fx.node(chooser));
 oldPlus.onclick();assert.equal(fx.messages.length,0);assert.equal(fx.writes.length,0);
});

test('import invalidates the old station return without changing which service a focused route control edits',()=>{
 const fx=fixture();
 fx.adopt(sample(2,120,'Old stop'));
 fx.drill();
 assert.match(fx.routeDetailsPanel.markup,/Back to Old stop 0/);
 fx.node('[data-station-return]').focus();
 fx.load(sample(5,360,'Replacement'));
 assert.doesNotMatch(fx.routeDetailsPanel.markup,/data-station-return/);
 assert.equal(fx.document.activeElement,fx.node(chooser));
 assert.match(fx.node('[data-queues]').innerHTML,/Waiting counts update/);
 assert.match(fx.node('[data-queues]').innerHTML,/Replacement 0/);
 assert.doesNotMatch(fx.node('[data-queues]').innerHTML,/Old stop|0 waiting/);
 fx.node(plus).onclick();
 assert.equal(fx.stored().layout.lines[0].properties.fleet,6);
 assert.equal(fx.messages.at(-1).payload.count,6);
});

test('the Service desk hides previous timetable figures until the exact latest change and layout are observed',()=>{
 const fx=fixture();fx.adopt(sample(2,120,'Original',[1,2]));
 const held={active:2,retiring:0,headway:78,platformWait:32,signalHeld:2,recent:[{at:79204,stationId:1,scheduleDelaySeconds:0}],
  dispatchReliability:{onTime:1,late:0,canceled:0,pending:2,lateSeconds:0}};
 const clear={active:2,retiring:0,recent:[],dispatchReliability:{onTime:0,late:0,canceled:0,pending:0,lateSeconds:0}};
 const summary=()=>fx.node('[data-slot-summary]').textContent;
 const receive=(revision,stats,ack)=>fx.observeService({revision,payload:{1:stats,2:held},scheduleAck:ack});
 receive(1,held);
 assert.match(summary(),/2 still held/);
 assert.match(fx.node('[data-departures]').innerHTML,/22:00:04/);
 const control=fx.node(interval);control.focus();
 control.value='240';control.onchange();
 const away=fx.messages.at(-1).payload;
 assert.equal(summary(),'Updating timetable…');
 assert.equal(fx.node('[data-measured-headway]').textContent,'—');
 assert.match(fx.node('[data-departures]').innerHTML,/Updating timetable/);
 assert.doesNotMatch(fx.node('[data-departures]').innerHTML,/22:00:04/);
 fx.select(2);assert.match(summary(),/2 still held/,'the other line remains legible');
 fx.select(1);
 const returned=fx.node(interval);returned.focus();returned.value='120';returned.onchange();
 const back=fx.messages.at(-1).payload;
 receive(1,held,away);
 assert.equal(summary(),'Updating timetable…','the earlier valid ack cannot expose old data on the latest target');
 receive(1,held,{...away,interval:120});
 assert.equal(summary(),'Updating timetable…','the same numeric interval is not a command identity');
 receive(1,clear,back);
 assert.match(summary(),/0 canceled · 0 still held/);
 assert.equal(fx.document.activeElement,returned);
 fx.load(sample(3,300,'Replacement',[1,2]));
 receive(1,held,back);
 assert.equal(summary(),'Waiting for current service data.');
 assert.doesNotMatch(fx.node('[data-departures]').innerHTML,/22:00:04/);
 receive(2,clear);
 assert.match(summary(),/0 canceled · 0 still held/);
});


const mw=new URL('../simulation.worker.ts',import.meta.url);
const workerSource=readFileSync(mw,'utf8');
const workerDeps=new Map();
for(const {fileName} of ts.preProcessFile(workerSource).importedFiles){
 if(!fileName.startsWith('.'))continue;
 const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',mw);
 workerDeps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=ts.transpile(workerSource.replaceAll('import.meta.url',JSON.stringify(mw.href)),{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
function fixedRush(budget,target){
 const old=rushStarterLayout();
 old.lines[0].properties.elevation=-4;
 if(target===undefined)delete old.lines[0].properties.fleet;
 else old.lines[0].properties.fleet=target;
 delete old.lines[0].properties.interval;
 const layout=normalizeLayout(old);
 let timer;
 const results=new Map();
 const self={postMessage:m=>results.set(m.type,structuredClone(m.payload)),setInterval:f=>(timer=f,1),clearInterval:()=>{timer=undefined;}};
 vm.runInNewContext(workerCode,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>workerDeps.get(n)});
 const send=(type,payload)=>self.onmessage({data:{type,payload}});
 send('SET_CITY',{city:'bangkok'});
 send('SET_RUSH',{enabled:true});
 send('RESTORE_PROGRESS',{simTime:25200,budget});
 send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
 const fx=fixture({rush:true,budget,initialLayout:old,onPost:m=>send(m.type,m.payload)});
 fx.adopt(fx.hydrated.layout);
 fx.observeCrew(results.get('SERVICE_STATE'),1);
 return {fx,tick:()=>{timer();return results.get('TICK');},get:type=>results.get(type)};
}
const minus='button[data-fleet="-1"]';
const setupPlus='[data-rush-add]',setupInterval='[data-rush-interval]';
test('Rush Service and Setup agree one cent below and exactly at the extra train price',()=>{
 const low=fixedRush(TRAIN_PURCHASE-.01),f=low.fx;
 assert.equal(f.node('[data-fleet-target]').textContent,'4');
 assert.equal(f.node('[data-fleet-cost]').textContent,'$500');
 assert.equal(f.setupNode(setupPlus).disabled,true);
 assert.equal(f.node(plus).disabled,true);
 assert.equal(f.node(interval).disabled,false);
 assert.equal(f.setupNode(setupInterval).disabled,false);
 assert.match(f.node('[data-fleet-message]').textContent,/\$0\.01 short/);
 f.node(plus).onclick(); // Stale scripted activation should still do nothing.
 assert.deepEqual(f.messages,[]);
 assert.deepEqual(f.writes,[]);
 assert.deepEqual(f.errors,[]);
 assert.equal(f.stored().progress.budget,17999999.99);

 const exact=fixedRush(TRAIN_PURCHASE),p=exact.fx;
 assert.equal(p.setupNode(setupPlus).disabled,false);
 assert.equal(p.node(plus).disabled,false);
 p.node(plus).onclick();
 assert.deepEqual(p.messages.map(m=>m.type),['BUILD_INFRASTRUCTURE','SET_FLEET']);
 assert.equal(p.messages[0].payload.cost,18000000);
 assert.equal(p.messages[1].payload.count,5);
 assert.equal(exact.get('SERVICE_STATE')[1].active,5);
 assert.deepEqual(p.writes.map(([key])=>key),['bangkok-transit.rush.v1']);
 assert.equal(p.stored().progress.budget,0);
 assert.equal(p.stored().progress.simTime,25200);
 assert.equal(p.stored().layout.lines[0].properties.elevation,-4);
 assert.equal(p.setupNode(setupPlus).disabled,true);
 assert.equal(p.node(plus).disabled,true);
 assert.equal(p.node('[data-fleet-cost]').textContent,'$625');
});

test('paused after a real Rush tick, Service and Setup keep fleet and departure edits locked',()=>{
 const fixed=fixedRush(36000000),f=fixed.fx;
 const before=[f.node(plus),f.node(minus),f.node(interval)];
 assert.deepEqual(before.map(x=>x.disabled),[false,false,false]);
 f.setPlaying(true);
 const live=fixed.tick();
 assert.equal(live.simTime,25212);
 f.setPlaying(false);
 assert.equal(f.setupNode('[data-rush-title]').textContent,'Rush hour paused');
 assert.equal(f.setupNode(setupPlus).disabled,true);
 assert.equal(f.setupNode(setupInterval).disabled,true);
 const current=[f.node(plus),f.node(minus),f.node(interval)];
 assert.deepEqual(current,before,'same controls, no focus-changing rebuild');
 assert.deepEqual(current.map(x=>x.disabled),[true,true,true]);
 assert.match(f.node('[data-fleet-message]').textContent,/next Rush Hour setup/);
 current[0].onclick();
 current[1].onclick();
 current[2].value='360';
 current[2].onchange();
 assert.deepEqual(f.messages.map(x=>x.type),['START','PAUSE']);
 assert.deepEqual(f.errors,[]);
 assert.deepEqual(f.writes,[]);
 assert.equal(f.stored().layout.lines[0].properties.interval,0);
 assert.equal(f.stored().layout.lines[0].properties.fleet,4);
 assert.equal(fixed.get('CHECKPOINT').progress.budget,live.budget);
});


test('the Rush Service fleet cap follows the assignment, not a train still withdrawing',()=>{
 const real=fixedRush(36000000,MAX_FLEET),f=real.fx;
 assert.equal(f.node(plus).disabled,true);
 assert.equal(f.setupNode(setupPlus).disabled,true);
 f.node(minus).onclick();
 f.observeCrew(real.get('SERVICE_STATE'),1);
 assert.equal(f.node('[data-fleet-target]').textContent,'7');
 assert.equal(real.get('SERVICE_STATE')[1].active,8);
 assert.equal(real.get('SERVICE_STATE')[1].retiring,1);
 assert.equal(f.node(plus).disabled,false);
 assert.equal(f.setupNode(setupPlus).disabled,false);
 f.node(plus).onclick();
 f.observeCrew(real.get('SERVICE_STATE'),1);
 assert.deepEqual(f.messages.map(m=>m.type),['SET_FLEET','BUILD_INFRASTRUCTURE','SET_FLEET']);
 assert.equal(real.get('SERVICE_STATE')[1].active,8);
 assert.equal(real.get('SERVICE_STATE')[1].retiring,0);
 assert.equal(f.node(plus).disabled,true);
 assert.equal(f.stored().progress.budget,18000000,'preserves the existing add-train charge');
 f.setPlaying(true);
 assert.deepEqual(real.tick().trains.features.map(x=>x.properties.id),[1,2,3,4,5,6,7,8]);
});

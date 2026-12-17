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
import {MAX_FLEET,INTERVAL_OPTIONS,departureInterval,estimatedHeadway,fleetSize} from '../service-fleet.ts';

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
 part('function currentLayout()', 'function runManualSave()'),
 part('function paintStationQueueHalos(', 'function renderBlueprintMemory('),
 part('function selectStationForInspection(', 'function focusStationServiceReturn('),
 part('function loadScenario(', '// --- UI RENDERING'),
 part('function changeFleet(', 'function recordRushResult('),
 part('function changeInterval(', 'function updateFundingDisplay('),
 part('function renderRouteDetailsPanel(', 'let cohortMapRequest'),
 `function observeService(data){const e={data},payload=data.payload;${serviceBranch}}`,
 'globalThis.probe={observeService,adopt(l){lines={features:l.lines};stations={features:l.stations};renderRouteDetailsPanel();},observeCrew(counts,revision){serviceScheduleFeedback.observe(revision,simulationRevision);serviceCounts=counts;confirmedServiceRevision=revision;renderRouteDetailsPanel();},render:renderRouteDetailsPanel,load:loadScenario,select(id){selectedLineId=id;renderRouteDetailsPanel();},drill(){const stop=stations.features[0];stationService=stationServiceContext(stop,selectedLineId);selectedStationId=stop.id;renderRouteDetailsPanel();}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const plus='button[data-fleet="1"]',interval='select[aria-label="Departure interval"]',chooser='select[aria-label="Choose a line"]';
const coordA=[100.5018,13.7445],coordB=[100.5292,13.7324],coordC=[100.5445,13.7258];
function sample(fleet,depart,tag,ids=[1]){
 return normalizeLayout({
  stations:[coordA,coordB,coordC].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{name:tag+' '+i}})),
  lines:ids.map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:[coordA,coordB,coordC]},properties:{id,fleet,interval:depart,cost:0}}))
 });
}
function fixture(){
 const document={activeElement:null},writes=[],messages=[],stopLabels=[],records=new Map(),noop=()=>{};
 const storage={getItem:key=>records.get(key)??null,setItem(key,raw){writes.push([key,raw]);records.set(key,raw);}};
 const draftWriteGuard=createDraftWriteGuard(storage);draftWriteGuard.load();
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
 const ctx={routeDetailsPanel,normalizeLayout,draftWriteGuard,draftStatus:{},simulationProgress:{simTime:25200,budget:5e9},
  simulationWorker:{postMessage:m=>messages.push(JSON.parse(JSON.stringify(m)))},
  stationServiceContext,activeStationService,sandboxCrewReadout,createServiceScheduleFeedback,map:null,uiContainer:{dataset:{}},hoveredStationId:null,trainsCountDisplay:{},
  inspectorWatch:'',inspectorTelemetry:null,watchInspector:noop,renderLiveInspector:noop,
  updateDataSource:noop,refreshTrackSpeeds:noop,refreshSix:noop,renderFirstService:noop,
  invalidateTrip:noop,setSelectedLine:noop,updateRidershipVisibility:noop,renderRush:noop,renderFareComparison:noop,updateFundingDisplay:noop,
  attachLineWorkspaces(_p,stops){stopLabels.push(stops.map(s=>s.label));},showErrorBanner:noop,
  createExpress() {throw Error('unexpected express edit');},removeExpress(){throw Error('unexpected express removal');},
  requestAnimationFrame:noop,fitServiceOnMap:noop,RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,
  rushStarted:false,rushState:{done:false},mapRidership:false,simulationRevision:1,isPlaying:false,fareReceipts:0,
  operatingSpend:0,servicePayments:0,transfersDelivered:0,stationOverhead:0,lineAccounts:{},lineRidership:{},serviceCounts:{},
  emptyLineAccount:()=>({revenue:0,support:0,movement:0,crew:0,paidTrips:0}),emptyFareComparison:()=>({}),
  sandboxModes:{rail:0,car:0,walk:0},catchmentDemand:{source:'loading'},FARE_PLANS:[],fareCents:()=>120,
  SANDBOX_SERVICE_PAYMENT:1.5,TRAIN_CREW_PER_HOUR:2000,MAX_FLEET,INTERVAL_OPTIONS,departureInterval,estimatedHeadway,fleetSize,
  escapeHtml:String,serviceName:line=>'Line '+line.id,formatCurrency:String,formatBudget:String,formatLedger:String,formatNumber:String,formatJourneyTime:String,
  turfDistance:()=>1,terminalSummary,departureTiming,manualSaveMessage:()=>'',
 };
 vm.runInNewContext(output,ctx);
 return {...ctx.probe,routeDetailsPanel,document,writes,messages,stopLabels,stored:()=>loadDraft(storage),node:key=>routeDetailsPanel.querySelector(key)};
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

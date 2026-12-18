import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {indexTrackStops} from '../rail-stop-index.ts';
import {gunzipSync} from 'node:zlib';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {serviceLive} from '../atlas-inspector-views.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {connectedStopCount} from '../shared-service.ts';
import {manualSaveMessage} from '../save-shortcut.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import ts from 'typescript';
import maplibregl from 'maplibre-gl';
import {stationServiceContext,activeStationService} from '../station-service-context.ts';
import {sandboxCrewReadout} from '../sandbox-crew-readout.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {terminalSummary,departureTiming} from '../dispatch-summary.ts';
import {createDraftWriteGuard,isPersistableExpressParentId,loadDraft,normalizeLayout,MAX_IMPORT_BYTES} from '../scenario-storage.ts';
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
const pairScope=part('    type ServiceRenderScope=', '    simulationWorker.onmessage =');
const pairReset='        pairedServiceTick=undefined;';
const pairLead=part('        const previousServiceTick=pairedServiceTick;',pairReset)+pairReset+'\n';
const pairReceive=part("        } else if(type==='INSPECTOR_TELEMETRY'){","        } else if(type==='NYC_EXTENDED_UNAVAILABLE'){").split('\n').slice(1).join('\n');
const pairTickTail=part('            stationRidership = dailyStationRidership;', "        } else if (type === 'INCIDENT_EVENT')");
const state=[
 'let simulationRevision=1,confirmedServiceRevision=-1,selectedLineId=1,routePanelSignature="",servicePanelRender=0,renderedServiceId=null,mapQueueSignature="",fleetChangeMessage="";',
 'let lines,stations,nextLineId,nextStationId,lastProgressSave,lastSavedTimestamp,savedMinute;',
 'let suppressSave=false,panelOpen=true,leftPanelMode="route-details",estimateFare={},fareFleetRequest=0,pendingFareReset;',
 'let stationQueueObservation=null,stationService=null,selectedStationId=null,pendingExpressMarkerReset;',
 'const serviceScheduleFeedback=createServiceScheduleFeedback();',
].join('\n');
const output=ts.transpile([state,
 part('function formatCurrency(', 'function formatTime('),
 part('function takeExpressMarkerReset(', '// --- LOGIC ---'),
 part('function currentLayout()', 'function runManualSave()'),
 part('function payForConstruction(', 'function removePracticeSites('),
 part('function paintStationQueueHalos(', 'function renderBlueprintMemory('),
 part('function selectStationForInspection(', 'function focusStationServiceReturn('),
 part('let selectedReadyQueue:', 'function renderLiveInspector(').replace('function watchInspector(', 'function watchInspectorOnApp('),
 part('function restoreRendererContext(', 'function initializeLayers('),
 part('let latestImportSelection=', '// --- UI RENDERING'),
 part('function setSelectedLine(', 'let driveResult').replace('function setSelectedLine(', 'function selectLineOnMap('),
 part('function createExpress(', 'function removeExpress(').replace('function createExpress(', 'function addExpressFromService('),
 part('function setPlaying(', 'function setPlayingFromHud('),
 part('function changeFleet(', 'function recordRushResult('),
 part('function renderRush(', 'function prepareRush('),
 'function bindRushSetupBuy(){'+part("    rushCard.querySelector<HTMLButtonElement>('[data-rush-add]')!.onclick=","    rushCard.querySelector<HTMLSelectElement>('[data-rush-interval]')!")+'}',
 part('function changeInterval(', 'function updateFundingDisplay('),
 part('function renderRouteDetailsPanel(', 'let cohortMapRequest'),
 part('function renderLiveInspector(', 'function draftOptionsOpen('),pairScope,
 `function pairPacket(type,payload){${pairLead}if(type==='TICK'){
 if(payload.revision!==simulationRevision)return;const {simTime,budget,stationQueues,dailyStationRidership,dailyLineRidership}=payload;
 simulationProgress={...simulationProgress,simTime,budget};${pairTickTail}}else if(type==='INSPECTOR_TELEMETRY'){${pairReceive}}}`,
 `function observeService(data){const e={data},payload=data.payload;${serviceBranch}}`,
 'globalThis.probe={observeService,pairPacket,pairBegin(){isPlaying=true;},pairPause(){isPlaying=false;},pairRender:()=>servicePanelRender,pairScene(){const source={};map={getSource:id=>id==="lines"?source:null};},pairRewatch(){inspectorTelemetry=null;},handleImportScenario,bindRushSetupBuy,line(id){return lines.features.find(route=>route.id===id);},tryBuy(line){changeFleet(line,1);},watchInspectorOnApp,pairOpen(value){panelOpen=value;watchInspectorOnApp();},retireWatchWorker(){simulationWorker={postMessage(){}};},mapReplaced(replacement){map=replacement;restoreRendererContext();},selection:()=>selectedLineId,selectLineOnMap,addExpressFromService,tryExpressParent(id){addExpressFromService(lines.features.find(line=>line.id===id));},setProgress(progress){simulationProgress=progress;},observeService,observeStops(tick,inspector,revision){stationQueueObservation={revision,counts:tick.stationQueues};inspectorTelemetry=inspector;renderRouteDetailsPanel();},setPlaying,renderRush,adopt(l){lines={features:l.lines};stations={features:l.stations};renderRouteDetailsPanel();renderRush();},observeCrew(counts,revision){serviceScheduleFeedback.observe(revision,simulationRevision);serviceCounts=counts;confirmedServiceRevision=revision;renderRouteDetailsPanel();},render:renderRouteDetailsPanel,load:loadScenario,select(id){selectedLineId=id;renderRouteDetailsPanel();},drill(){const stop=stations.features[0];stationService=stationServiceContext(stop,selectedLineId);selectedStationId=stop.id;renderRouteDetailsPanel();}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const plus='button[data-fleet="1"]',interval='select[aria-label="Departure interval"]',chooser='select[aria-label="Choose a line"]';
const coordA=[100.5018,13.7445],coordB=[100.5292,13.7324],coordC=[100.5445,13.7258];
function sample(fleet,depart,tag,ids=[1]){
 return normalizeLayout({
  stations:[coordA,coordB,coordC].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{name:tag+' '+i}})),
  lines:ids.map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:[coordA,coordB,coordC]},properties:{id,fleet,interval:depart,cost:0}}))
 });
}
function fixture({rush=false,budget=5e9,initialLayout,onPost,distance=()=>1,expressControls=false,renderer}={}){
 const chooserInputs=[],reads=[];
 const document={activeElement:null,getElementById:()=>null,createElement(tag){assert.equal(tag,'input');return {click(){chooserInputs.push(this);}};}};
 const writes=[],messages=[],errors=[],stopLabels=[],records=new Map(),noop=()=>{};
 let ridership;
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
  ownerDocument:document,markup:'',rebuilds:0,nodes:new Map(),isConnected:true,missingReadout:false,
  set innerHTML(html){this.markup=html;this.rebuilds++;document.activeElement=null;for(const node of this.nodes.values())node.isConnected=false;this.nodes.clear();},
  contains(node){return [...this.nodes.values()].includes(node);},
  querySelector(key){
   if(key==='[data-observed-route]'&&(this.missingReadout||!this.markup.includes('data-observed-route')))return null;
   if(key==='button[data-station-return]')key='[data-station-return]';
   if(key==='[data-station-return]'&&!this.markup.includes('data-station-return'))return null;
   if(!this.nodes.has(key))this.nodes.set(key,{isConnected:true,hidden:false,disabled:false,open:false,dataset:{fleet:key===plus?'1':'-1'},style:{},
    textContent:'',value:'',getAttribute(k){return this[k];},setAttribute(k,v){this[k]=v;},
    after:noop,focus(options){this.focusOptions=options;document.activeElement=this;},
    matches(selector){return selector===':disabled,[hidden]'?(this.disabled||this.hidden):selector===key||(key==='[data-station-return]'&&selector==='button[data-station-return]');}});
   return this.nodes.get(key);
  },
  querySelectorAll(){return [this.querySelector('button[data-fleet="-1"]'),this.querySelector(plus)];},
 };
 const ctx={routeDetailsPanel,trains:{features:[]},indexTrackStops,normalizeLayout,isPersistableExpressParentId,MAX_IMPORT_BYTES,normalizeProgress:rushStorage.normalizeProgress,draftWriteGuard,draftStatus:{},simulationProgress:{simTime:25200,budget},
  simulationWorker:{postMessage:m=>{const packet=JSON.parse(JSON.stringify(m));messages.push(packet);onPost?.(packet);}},
  stationServiceContext,activeStationService,sandboxCrewReadout,createServiceScheduleFeedback,map:renderer??(expressControls?{getLayer:()=>true,getSource:()=>true,setFeatureState:noop}:null),uiContainer:{dataset:{}},hoveredStationId:null,trainsCountDisplay:{},
  inspectorWatch:'',inspectorTelemetry:null,watchInspector(){if(renderer)ctx.probe.watchInspectorOnApp();},serviceLive,atlasLabels:{station:String},mode:'none',pendingMapView:null,stationRidership:null,
  pendingRetainedFare:undefined,pendingImportedLineRidership:undefined,pendingFittedService:null,
  document,FileReader:class{readAsText(blob){reads.push(()=>this.onload({target:{result:blob.text}}));}},
  updateDataSource(id,data){if(id==="station-ridership-labels")ridership=data;},refreshTrackSpeeds:noop,refreshSix:noop,renderFirstService:noop,
  invalidateTrip:noop,setSelectedLine(id){if(expressControls)ctx.probe.selectLineOnMap(id);},updateRidershipVisibility:noop,renderFareComparison:noop,updateFundingDisplay:noop,updateProgressDisplay:noop,
  attachLineWorkspaces(_p,stops){stopLabels.push(Array.from(stops,s=>s.label));},showErrorBanner:message=>errors.push(message),
  createExpress(line){assert.equal(expressControls,true,'unexpected express edit');ctx.probe.addExpressFromService(line);},removeExpress(){throw Error('unexpected express removal');},
  requestAnimationFrame:noop,fitServiceOnMap:noop,RUSH_MODE:rush,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,
  rushStarted:false,rushState:emptyRush(),mapRidership:false,simulationRevision:1,isPlaying:false,fareReceipts:0,
  rushCard:rush?{dataset:{},querySelector:setupNode}:null,playBtn:{style:{}},pauseBtn:{style:{}},rushPlan:undefined,rushPreparedReplay:undefined,
  rushBaseline:null,rushFirstStudy:null,rushOperations:undefined,rushFinalWaiting:null,rushCompared:false,rushCapitalBudget:budget,
  TRAIN_PURCHASE,RUSH_COHORT,RUSH_RIDERS,RUSH_SHARE,rushReport,rushShareText,rushChallengeLine,rushNetworkKey,rushCapitalAfterBuild,
  previewRushSetup,rushOpeningProgress,renderArl:noop,matchMedia:()=>({matches:false}),showPanel:noop,
  connectedStopCount,
  connectedTrackCount:l=>Number(l.lines.length>0&&l.stations.length>=2),
  operatingSpend:0,servicePayments:0,transfersDelivered:0,stationOverhead:0,lineAccounts:{},lineRidership:{},serviceCounts:{},
  emptyLineAccount:()=>({revenue:0,support:0,movement:0,crew:0,paidTrips:0}),emptyFareComparison:()=>({}),
  sandboxModes:{rail:0,car:0,walk:0},catchmentDemand:{source:'loading'},FARE_PLANS:[],fareCents:()=>120,
  SANDBOX_SERVICE_PAYMENT:1.5,TRAIN_CREW_PER_HOUR,MAX_FLEET,INTERVAL_OPTIONS,departureInterval,estimatedHeadway,fleetSize,
  escapeHtml:String,serviceName:line=>'Line '+line.id,formatJourneyTime:String,
  turfDistance:distance,terminalSummary,departureTiming,manualSaveMessage,
 };
 vm.runInNewContext(output,ctx);
 return {...ctx.probe,routeDetailsPanel,document,writes,messages,errors,stopLabels,hydrated,setupNode,
  chooseFile(layout){const text=JSON.stringify(layout);ctx.probe.handleImportScenario();chooserInputs.at(-1).onchange({target:{files:[{text,size:Buffer.byteLength(text)}]}});reads.at(-1)();},
  status:()=>ctx.draftStatus.textContent,lastRidership:()=>ridership,stored:()=>draftApi.loadDraft(storage),node:key=>routeDetailsPanel.querySelector(key)};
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
 assert.deepEqual(fx.messages[1].payload,{id:1,count:6,revision:2,request:1});assert.deepEqual(fx.messages[2].payload,{id:1,request:1,interval:180,revision:2});
 assert.equal(fx.messages[0].payload.revision,2);
 const kept=fx.node(plus);kept.focus();fx.render();fx.render();
 assert.equal(fx.routeDetailsPanel.rebuilds,2,'ordinary re-render leaves control object intact');
 assert.equal(fx.document.activeElement,kept);
});
const distanceCode=ts.transpile(part('function turfDistance(', 'function updateDataSource('),{target:ts.ScriptTarget.ES2022});
const realDistance=vm.runInNewContext(distanceCode+'\nturfDistance');
for(const [city,build] of [['Bangkok',blueCorridorLayout],['New York',()=>{
 const l=nycCorridorLayout(),six=nycSixLayout(7,2);
 return {stations:[...l.stations,...six.stations],lines:[...l.lines,...six.lines]};
}]]){
 test(city+' Service computes length only for a currently connected Auto service',()=>{
  let calls=0;
  const fx=fixture({distance(a,b){calls++;return realDistance(a,b);}}),
   layout=normalizeLayout(build()),line=layout.lines[0],path=line.geometry.coordinates,
   fixed=line.properties.interval,headway=()=>fx.node('[data-headway]').textContent;
  const expected=()=>`Auto · ${estimatedHeadway(path.reduce((sum,p,i)=>i?sum+realDistance(path[i-1],p):0,0),
   layout.stations.filter(s=>path.some(p=>p[0]===s.geometry.coordinates[0]&&p[1]===s.geometry.coordinates[1])).length,
   line.properties.fleet)}`;
  fx.adopt(layout);
  const picker=fx.node(interval);picker.focus();
  fx.observeCrew({1:{active:line.properties.fleet,retiring:0}},1);
  assert.equal(calls,0);assert.equal(headway(),String(fixed));
  assert.equal(fx.document.activeElement,picker);

  picker.value='0';picker.onchange();
  assert.equal(calls,path.length-1);assert.equal(headway(),expected());
  assert.equal(fx.document.activeElement,picker);
  // These changes deliberately keep both the same layout revision and owner.
  const prior=headway();line.properties.fleet++;line.properties.trackCount='quad';
  fx.render();assert.equal(calls,2*(path.length-1));assert.equal(headway(),expected());
  assert.notEqual(headway(),prior);
  const edited=path.findIndex(p=>!layout.stations.some(s=>p[0]===s.geometry.coordinates[0]&&p[1]===s.geometry.coordinates[1]));
  assert.ok(edited>=0);path[edited]=[path[edited][0]+.008,path[edited][1]];
  fx.render();assert.equal(calls,3*(path.length-1));assert.equal(headway(),expected());
  assert.equal(fx.document.activeElement,picker);

  calls=0;
  for(const station of layout.stations)station.geometry.coordinates=[0,0];
  fx.render();assert.equal(calls,0);assert.equal(headway(),'—');
  const replacement=normalizeLayout(build());replacement.stations[0].properties.name='Restored platform';
  fx.load(replacement);assert.equal(calls,0);assert.equal(headway(),String(fixed));
  assert.equal(fx.document.activeElement,fx.node(interval));
  assert.ok(fx.stopLabels.at(-1).includes('Restored platform'));
  if(city==='New York'){
   fx.select(2);assert.equal(headway(),String(replacement.lines[1].properties.interval));assert.equal(calls,0);
  }
  fx.select(null);assert.equal(calls,0);
 });
}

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
test('a real imported Line 0 stays playable but cannot add an express that would reopen as local',async()=>{
 const blue=blueCorridorLayout(),other=arlCorridorLayout();
 blue.lines[0].id=blue.lines[0].properties.id=0;
 for(const s of other.stations){s.id+=6;s.properties.id=s.id;}
 const incoming={lines:[blue.lines[0],other.lines[0]],stations:[...blue.stations,...other.stations]};
 let timer,ready,seed=627;
 const packets=new Map(),packaged=new Promise(resolve=>ready=resolve),math=Object.create(Math);
 math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
 const worker={self:{setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
  postMessage(m){packets.set(m.type,structuredClone(m));if(m.type==='PLACEMAP_DATA')ready();},
  async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));}},
  Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>workerDeps.get(n)};
 vm.runInNewContext(workerCode,worker);
 const send=(type,payload)=>worker.self.onmessage({data:{type,payload:structuredClone(payload)}});
 send('SET_CITY',{city:'bangkok'});send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
 send('GET_DEMAND_GRID');await packaged;
 const fx=fixture({expressControls:true,onPost:m=>send(m.type,m.payload)});
 fx.adopt({lines:[],stations:[]});fx.chooseFile(incoming);
 assert.equal(fx.status(),'Layout, balance, and clock saved on this device.');
 assert.deepEqual(fx.stored().layout.lines.map(l=>l.id),[0,1]);
 const read=selector=>fx.node(selector);
 read(chooser).value='0';read(chooser).onchange();
 const action='button[data-express-action]',zero=read(action);
 assert.equal(zero.disabled,true);
 assert.match(fx.routeDetailsPanel.markup,/data-express-action aria-describedby="express-add-context">Add express service/);
 assert.match(fx.routeDetailsPanel.markup,/data-service-pattern id="express-add-context"/);
 assert.equal(read('[data-service-pattern]').textContent,'Local · Express can’t be saved on Line 0.');
 fx.setPlaying(true);for(let i=0;i<60;i++)timer();
 const live=packets.get('TICK').payload;
 assert.equal(live.simTime,25920);assert.equal(live.services[0].active,4);
 assert.ok(live.totalRidership>0);assert.ok(live.services[0].recent.length>0);
 const prior={posts:fx.messages.length,writes:fx.writes.length,timer};
 zero.onclick();fx.tryExpressParent(0);
 assert.equal(timer,prior.timer,'the disabled action and direct boundary do not Pause active service');
 assert.equal(fx.messages.length,prior.posts);assert.equal(fx.writes.length,prior.writes);
 assert.deepEqual(fx.stored().layout.lines.map(l=>l.id),[0,1]);

 fx.setPlaying(false);
 const progress=packets.get('CHECKPOINT').payload.progress;
 fx.setProgress(progress);
 read(chooser).value='1';read(chooser).onchange();
 zero.onclick();
 assert.equal(fx.messages.at(-1).type,'PAUSE','a stale zero-line button cannot edit the selected positive service');
 const valid=read(action);assert.equal(valid.disabled,false);
 assert.doesNotMatch(read('[data-service-pattern]').textContent,/can’t be saved/);
 valid.onclick();
 assert.equal(fx.messages.at(-1).type,'UPDATE_NETWORK');
 assert.deepEqual(fx.messages.at(-1).payload.lines.map(l=>[l.id,l.properties.sharedWith??null]),[[0,null],[1,null],[2,1]]);
 const saved=fx.stored();
 assert.deepEqual(saved.layout.lines.map(l=>[l.id,l.properties.sharedWith??null]),[[0,null],[1,null],[2,1]]);
 assert.equal(saved.progress.simTime,progress.simTime);assert.equal(saved.progress.budget,progress.budget);
 assert.deepEqual(Array.from([0,1,2],id=>packets.get('SERVICE_STATE').payload[id].active),[4,4,2]);
 assert.equal(timer,undefined,'valid paused Add still does not Run');
 assert.match(fx.routeDetailsPanel.markup,/>Remove express service</);
 assert.match(read('[data-service-pattern]').textContent,/Nonstop .* shares Line 1 rails/);
});
test('paid Rush Add on Line 0 refuses without changing the exact available capital',()=>{
 const layout=rushStarterLayout();
 layout.lines[0].id=layout.lines[0].properties.id=0;
 const budget=2*TRAIN_PURCHASE;
 const fx=fixture({rush:true,budget,initialLayout:layout,expressControls:true});
 fx.adopt(fx.hydrated.layout);
 const picker=fx.node(chooser);
 picker.value='0';picker.onchange();
 const button=fx.node('button[data-express-action]');
 assert.equal(button.disabled,true);
 assert.match(fx.routeDetailsPanel.markup,/data-express-action aria-describedby="express-add-context">Add express · \$36M/);
 assert.equal(fx.node('[data-service-pattern]').textContent,'Local · Express can’t be saved on Line 0.');
 button.onclick();fx.tryExpressParent(0);
 assert.deepEqual(fx.messages,[],'a disabled paid action never pauses, charges, or replaces Worker data');
 assert.deepEqual(fx.writes,[]);
 assert.equal(fx.stored().progress.budget,budget);
 assert.deepEqual(fx.stored().layout.lines.map(l=>l.id),[0]);
});
const simpleSource=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const startFeatureState=simpleSource.indexOf('    setFeatureState(target:');
const endFeatureState=simpleSource.indexOf('    private state(',startFeatureState);
assert.ok(startFeatureState>=0&&endFeatureState>startFeatureState);
const SimpleSelectionMap=vm.runInNewContext(ts.transpile(
 `class Adapter{states=new Map();normalRailRevision=0;ready=true;draw(){}getLayer(){return this.ready;}getSource(){return true;}${simpleSource.slice(startFeatureState,endFeatureState)}}
Adapter`,
 {target:ts.ScriptTarget.ES2022}));
function streetSelectionMap(){
 const values=new Map(),style=Object.create(maplibregl.Style.prototype);
 const cache=source=>({getSource:()=>({type:'geojson'}),setFeatureState(_layer,id,state){
    const key=source+':'+id;values.set(key,{...values.get(key),...state});
 }});
 style._checkLoaded=()=>{};
 style.sourceCaches={lines:cache('lines'),stations:cache('stations')};
 return {style,ready:true,getLayer(){return this.ready;},getSource(){return true;},_update(){return this;},
    setFeatureState:maplibregl.Map.prototype.setFeatureState,getFeatureState:({source,id})=>values.get(source+':'+id)??{}};
}
for(const [name,make] of [['Simple',()=>new SimpleSelectionMap()],['Street',streetSelectionMap]]){
 test(name+' selects imported Line 0 without keeping an absent route or transferring hover',()=>{
    let telemetry;
    const self={postMessage(m){if(m.type==='INSPECTOR_TELEMETRY')telemetry=structuredClone(m.payload);}};
    vm.runInNewContext(workerCode,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>workerDeps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
    send('SET_CITY',{city:'bangkok'});send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
    const initial=make(),fx=fixture({renderer:initial,expressControls:true,onPost:m=>send(m.type,m.payload)});
    const layout=(line,id)=>{line.lines[0].id=line.lines[0].properties.id=id;return line;};
    const select=id=>{const control=fx.node(chooser);control.value=id===null?'':String(id);control.onchange();};
    const feature=(map,id,source='lines')=>map.getFeatureState({source,id});
    const shown=()=>fx.routeDetailsPanel.markup.match(/aria-label="Choose a line">([\s\S]*?)<\/select>/)?.[1]??'';
    fx.adopt({lines:[],stations:[]});
    const blue=layout(blueCorridorLayout(),0),coldOther=layout(arlCorridorLayout(),3);
    fx.chooseFile(blue);
    initial.ready=false;select(0);assert.equal(fx.selection(),null);
    initial.ready=true;select(0);
    assert.equal(fx.selection(),0);assert.equal(telemetry.line.id,0);
    assert.equal(feature(initial,0).selected,true);
    assert.match(shown(),/<option value="0" selected>/);
    const oldStop=blue.stations[0].id,other=make();
    initial.setFeatureState({source:'stations',id:oldStop},{hover:true});
    fx.mapReplaced(other);
    assert.equal(feature(other,0).selected,true);
    assert.equal(feature(other,oldStop,'stations').hover,undefined,'transient pointer hover is not re-created on another renderer');
    fx.chooseFile(structuredClone(blue));
    assert.equal(fx.selection(),0);assert.equal(telemetry.line.id,0);
    assert.equal(feature(other,0).selected,true,'a continuous same ID is the existing selected service');

    fx.chooseFile(coldOther);
    assert.equal(fx.selection(),null);assert.equal(telemetry.line,null);
    assert.equal(feature(other,0).selected,false);
    assert.doesNotMatch(shown(),/ selected/);
    const reused=layout(arlCorridorLayout(),0);fx.chooseFile(reused);
    assert.equal(fx.selection(),null);assert.equal(telemetry.line,null);
    assert.equal(feature(other,0).selected,false,'an unrelated replacement cannot inherit an absent selection');
    assert.doesNotMatch(shown(),/ selected/);
    assert.deepEqual(fx.stored().layout,normalizeLayout(reused));

    const two=normalizeLayout({lines:[reused.lines[0],blueCorridorLayout().lines[0]],
      stations:[...reused.stations,...blue.stations.map(s=>({...s,id:s.id+8,properties:{...s.properties,id:s.id+8}}))]});
    fx.chooseFile(two);
    const writes=fx.writes.length;
    select(1);assert.equal(telemetry.line.id,1);assert.equal(feature(other,1).selected,true);
    select(0);assert.equal(telemetry.line.id,0);assert.equal(feature(other,1).selected,false);assert.equal(feature(other,0).selected,true);
    select(null);assert.equal(telemetry.line,null);assert.equal(feature(other,0).selected,false);
    assert.equal(fx.writes.length,writes,'selection does not write settings or budget');
 });
}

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
 return {fx,send,tick:()=>{timer();return results.get('TICK');},get:type=>results.get(type)};
}
const minus='button[data-fleet="-1"]';
const setupPlus='[data-rush-add]',setupInterval='[data-rush-interval]';
test('Rush Setup never buys a train without two attached stops on its current line',()=>{
 assert.match(src,/id="rush-buy-help" data-rush-buy-help[^>]*>[^<]+<\/small><button[^>]+data-rush-add[^>]+aria-describedby="rush-buy-help"/);
 for(const variant of ['one stop','one attached among two','unserved primary with healthy peer','two attached']){
  const budget=4*TRAIN_PURCHASE,{fx,send,tick,get}=fixedRush(budget,1);
  const previous=fx.line(1);
  const source=rushStarterLayout(),eligible=variant==='two attached';
  source.stations=source.stations.slice(0,variant==='one stop'?1:2);
  if(variant==='one attached among two')source.stations[1].geometry.coordinates=[100.57,13.69];
  if(variant==='unserved primary with healthy peer'){
   source.stations.forEach((s,i)=>{s.geometry.coordinates=[100.57+i*.02,13.69+i*.02];});
   const peer=structuredClone(source.lines[0]);peer.id=peer.properties.id=2;
   peer.geometry.coordinates=source.stations.map(s=>s.geometry.coordinates);
   source.lines.push(peer);
  }
  fx.chooseFile(source);
  fx.bindRushSetupBuy();
  const current=fx.line(1),control=fx.setupNode(setupPlus);
  assert.notEqual(current,previous,'replacement has the same ID but not the old line object');
  assert.equal(control.disabled,!eligible);
  assert.equal(fx.node(plus).disabled,!eligible,'existing Service and Setup agree for this line');
  assert.equal(fx.setupNode('[data-rush-buy-help]').textContent,eligible?'Fleet · $18M per extra train':
      'Connect two stations on this line to buy a train.');
  assert.equal(get('SERVICE_STATE')[1].active,eligible?1:0);
  if(variant==='unserved primary with healthy peer')assert.equal(get('SERVICE_STATE')[2].active,1);
  const writes=fx.writes.length,posts=fx.messages.length;
  const before=fx.stored();
  fx.tryBuy(previous);
  assert.equal(fx.messages.length,posts,'an obsolete object with the same line ID cannot be charged');
  assert.equal(fx.writes.length,writes);
  control.onclick(); // Exercise the current bound controller even when the native button is disabled.
  if(eligible){
   assert.deepEqual(fx.messages.slice(posts).map(v=>v.type),['BUILD_INFRASTRUCTURE','SET_FLEET']);
   assert.equal(fx.messages[posts].payload.cost,TRAIN_PURCHASE);
   assert.equal(fx.writes.length,writes+1);
   assert.equal(fx.stored().progress.budget,budget-TRAIN_PURCHASE);
   assert.equal(fx.stored().layout.lines[0].properties.fleet,2);
   assert.equal(get('SERVICE_STATE')[1].active,2);
   fx.setPlaying(true);const first=tick();
   assert.equal(first.simTime,25212);assert.equal(first.trains.features.length,2);
   assert.equal(fx.setupNode(setupPlus).disabled,true);
  }else{
   fx.tryBuy(current);
   assert.equal(fx.messages.length,posts);
   assert.equal(fx.writes.length,writes);
   assert.deepEqual(fx.stored(),before);
   send('PAUSE');const checkpoint=get('CHECKPOINT');
   assert.equal(checkpoint.progress.budget,budget);assert.equal(checkpoint.progress.simTime,25200);
   assert.equal(get('SERVICE_STATE')[1].active,0);
  }
 }
});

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
test('Service pattern, queues and ridership use the same exact Blue stop as the Worker after legacy import', {timeout:16000},async()=>{
 const stock=blueCorridorLayout();
 const run=async(layout,expectId)=>{
  let timer,ready,seed=627;
  const packaged=new Promise(resolve=>ready=resolve),packets=new Map(),math=Object.create(Math);
  math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const self={setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
   postMessage({type,payload}){packets.set(type,structuredClone(payload));if(type==='PLACEMAP_DATA')ready();},
   async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));}};
  // Read indexed stops only in the fixture; the Worker and route/session data are otherwise unchanged.
  const source=workerCode.replace(/\}\)\(\);\s*$/, 'globalThis.stopIds=id=>simLines[id].stationDistances.map(stop=>stop.id);})();');
  assert.notEqual(source,workerCode);
  const worker={self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>workerDeps.get(n)};
  vm.runInNewContext(source,worker);
  const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
  send('SET_CITY',{city:'bangkok'});send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
  send('GET_DEMAND_GRID');await packaged;
  const fx=fixture({onPost:m=>send(m.type,m.payload)});
  fx.adopt(stock);
  // The same scenario adoption used after successfully parsing layout JSON.
  const incoming=normalizeLayout(JSON.parse(JSON.stringify(layout)));
  fx.load(incoming);const revision=fx.messages.at(-1).payload.revision;
  send('WATCH_INSPECTOR',{lineId:1});send('START');
  for(let i=0;i<130;i++)timer();
  send('PAUSE');
  assert.equal(timer,undefined);
  const tick=packets.get('TICK'),observed=packets.get('INSPECTOR_TELEMETRY');
  assert.equal(tick.simTime,26760);
  assert.equal(observed.revision,revision);
  fx.observeStops(tick,observed,revision);
  const ids=[...worker.stopIds(1)],stopById=id=>incoming.stations.find(s=>s.properties.id===id);
  assert.equal(ids[1],expectId);
  assert.deepEqual(fx.stopLabels.at(-1),ids.map(id=>stopById(id).properties.name));
  const queues=fx.node('[data-queues]').innerHTML;
  for(const id of ids){
   const waiting=new Intl.NumberFormat('en-US').format(tick.stationQueues[id]??0);
   assert.ok(queues.includes('<span>'+stopById(id).properties.name+'</span><span>'+waiting+' waiting</span>'));
  }
  fx.node('[data-map-ridership]').onclick();
  const marker=fx.lastRidership().features.find(f=>f.geometry.coordinates.join(',')===stock.stations[1].geometry.coordinates.join(','));
  const observedStop=observed.line.byStation[String(expectId)];
  assert.ok(observedStop&&observedStop.boarded>0);
  assert.equal(marker.properties.riders,observedStop.boarded+observedStop.alighted);
  assert.doesNotMatch(queues,/Legacy second platform/);
  // Selecting an Express reads the same Worker terminal anchors, not the array's last station record.
  if(incoming.lines.some(s=>s.id===2)){
   const express=[...worker.stopIds(2)];assert.equal(express.length,2);
   send('WATCH_INSPECTOR',{lineId:2});fx.select(2);
   fx.observeStops(tick,packets.get('INSPECTOR_TELEMETRY'),revision);
   assert.deepEqual(fx.stopLabels.at(-1),express.map(id=>stopById(id).properties.name));
   assert.doesNotMatch(fx.node('[data-queues]').innerHTML,/Legacy second platform|BL29/);
  }
  assert.deepEqual(fx.messages.map(m=>m.type),['UPDATE_NETWORK']);
  assert.equal(fx.writes.length,1,'only the existing load saves, rendering has no writes');
  assert.deepEqual(fx.stored().layout,incoming);
  return {waiting:tick.stationQueues[expectId],boarded:observedStop.boarded,alighted:observedStop.alighted,
   fares:tick.fareReceipts,complete:tick.totalRidership,raw:fx.stored().layout.stations.map(s=>s.id)};
 };
 const dupe=(source,id=97)=>({...structuredClone(source),id,properties:{...source.properties,id,name:'Legacy second platform'}});
 const near=dupe(stock.stations[1],98);near.geometry.coordinates[0]+=2e-5;
 const interior=dupe(stock.stations[1]);
 const baseline=await run(stock,2);
 const appended=await run({...stock,stations:[...stock.stations,interior,near]},2);
 const prepended=await run({...stock,stations:[interior,near,...stock.stations]},2);
 const metrics=({raw,...x})=>x;
 assert.deepEqual(metrics(appended),metrics(baseline));
 assert.deepEqual(metrics(prepended),metrics(baseline));
 assert.notDeepEqual(appended.raw,prepended.raw,'serialized import order was not rewritten');
 const terminal=dupe(stock.stations.at(-1)),line=stock.lines[0];
 const express={...line,id:2,properties:{...line.properties,id:2,sharedWith:line.id,fleet:2,interval:0,cost:0,color:'#C44E25'}};
 await run({...stock,lines:[express,...stock.lines],stations:[...stock.stations,terminal]},2);
});

async function oneLiveService(city,layout){
 let timer,ready,seed=627;const frames=[];
 const loaded=new Promise(done=>ready=done),math=Object.create(Math);
 math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
 const self={setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
    postMessage(message){
        if(message.type==='PLACEMAP_DATA'||message.type==='NYC_DATA_STATE'&&message.payload.state==='ready')ready();
        if(message.type==='TICK'||message.type==='INSPECTOR_TELEMETRY')frames.push(structuredClone(message));
    },
    async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));}};
 vm.runInNewContext(workerCode,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>workerDeps.get(n)});
 const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
 send('SET_CITY',{city});send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
 send('UPDATE_NETWORK',{...layout,revision:1,persist:false});send('GET_DEMAND_GRID');await loaded;
 send('WATCH_INSPECTOR',{lineId:1});send('START');for(let i=0;i<67;i++)timer();
 const initial=frames.at(-1).payload;frames.length=0;
 for(let i=0;i<4;i++)timer();
 send('PAUSE');
 assert.deepEqual(frames.map(m=>m.type),Array.from({length:4},()=>['TICK','INSPECTOR_TELEMETRY']).flat());
 return {initial,frames,send};
}
for(const [city,mappedLayout] of [['bangkok',blueCorridorLayout],['new-york',nycCorridorLayout]]){
 test(city+' only an already painted, still-owned Service TICK can pair with its actual next telemetry', {timeout:12000},async()=>{
  const layout=mappedLayout(),live=await oneLiveService(city,layout);
  const start=()=>{
   const f=fixture();f.adopt(structuredClone(layout));f.pairScene();f.pairBegin();
   const button=f.node(plus);button.focus();
   const before=f.pairRender();f.pairPacket('INSPECTOR_TELEMETRY',live.initial);
   assert.equal(f.pairRender(),before+1,'no already-rendered TICK for first observation');
   return {f,button};
  };
  const active=start(), pairedImages=[];
  const oracle=start();oracle.f.pairPacket('UNRELATED',null);
  for(let i=0;i<live.frames.length;i+=2){
   const [tick,inspector]=live.frames.slice(i,i+2).map(m=>m.payload);
   const node='[data-observed-route]';
   active.f.pairPacket('TICK',tick);
   const current=active.f.pairRender();
   active.f.pairPacket('INSPECTOR_TELEMETRY',inspector);
   assert.equal(active.f.pairRender(),current,'only the live readout updated');
   oracle.f.pairPacket('TICK',tick);oracle.f.pairPacket('UNRELATED',null);oracle.f.pairPacket('INSPECTOR_TELEMETRY',inspector);
   for(const label of [node,'[data-queues]','[data-departures]','[data-headway]','[data-slot-summary]','[data-fleet-target]']){
    assert.equal(active.f.node(label).innerHTML,oracle.f.node(label).innerHTML,label);
    assert.equal(active.f.node(label).textContent,oracle.f.node(label).textContent,label);
   }
   assert.equal(active.f.document.activeElement,active.button);
   pairedImages.push(active.f.node(node).innerHTML);
  }
  assert.ok(new Set(pairedImages).size>1,'real changing train activity remains live');

  const [tick,obs]=live.frames.slice(0,2).map(m=>m.payload);
  const ordinary=(interrupt,reply=obs)=>{
   const {f}=start();f.pairPacket('TICK',tick);interrupt(f);
   const before=f.pairRender();f.pairPacket('INSPECTOR_TELEMETRY',reply);
   assert.equal(f.pairRender(),before+1);
   return f;
  };
  const edited=ordinary(f=>{const n=f.node(interval);n.focus();n.value='0';n.onchange();});
  assert.match(edited.node('[data-headway]').textContent,/^Auto/);
  assert.equal(edited.node('[data-slot-summary]').textContent,'Updating timetable…');
  assert.equal(edited.document.activeElement,edited.node(interval));
  ordinary(f=>f.node(plus).onclick()); // actual rapid fleet edit, same game clock
  ordinary(f=>f.pairScene()); // retired renderer and line source
  ordinary(f=>f.pairRewatch()); // foreground reopened or a different watch
  ordinary(f=>f.pairPause());
  ordinary(f=>{f.routeDetailsPanel.missingReadout=true;}); // target detached
  ordinary(f=>f.node('[data-map-ridership]').onclick());
  ordinary(()=>{}, {...obs,at:obs.at+12});
  ordinary(()=>{}, {...obs,line:{...obs.line,id:999}});
  const failed=start().f;failed.routeDetailsPanel.missingReadout=true;failed.pairPacket('TICK',tick);
  failed.routeDetailsPanel.missingReadout=false;const known=failed.pairRender();
  failed.pairPacket('INSPECTOR_TELEMETRY',obs);assert.equal(failed.pairRender(),known+1,'failed TICK readout cannot authorize skipping');
  const stale=start().f;stale.pairPacket('TICK',tick);const rev=stale.pairRender();
  stale.pairPacket('INSPECTOR_TELEMETRY',{...obs,revision:0});assert.equal(stale.pairRender(),rev);
  stale.pairPacket('INSPECTOR_TELEMETRY',obs);assert.equal(stale.pairRender(),rev+1,'first unmatched reply consumed the one-shot');
 });
}


test('a built local beyond the persisted ID range stays playable but refuses Express, while the inclusive maximum still round-trips',()=>{
    const layout=sample(4,240,'Boundary control');
    const above=10_000_001,maximum=10_000_000;
    const outside=structuredClone(layout);
    outside.lines[0].id=outside.lines[0].properties.id=above; // In-memory ID immediately after a real Finish.
    const fx=fixture({expressControls:true});
    fx.adopt(outside);fx.select(above);
    const control='button[data-express-action]',caption='[data-service-pattern]';
    assert.equal(fx.node(control).disabled,true);
    assert.match(fx.routeDetailsPanel.markup,/data-express-action aria-describedby="express-add-context"/);
    assert.match(fx.node(caption).textContent,/outside the range for saved express services/);
    fx.setPlaying(true);
    const messages=fx.messages.slice();
    fx.node(control).onclick();fx.tryExpressParent(above);
    assert.deepEqual(fx.messages,messages,'no new Pause or UPDATE_NETWORK for an unpersistable parent');
    assert.deepEqual(fx.writes,[]);
    assert.equal(outside.lines.length,1);

    const valid=structuredClone(layout);
    valid.lines[0].id=valid.lines[0].properties.id=maximum;
    const inside=fixture({expressControls:true});
    inside.adopt({lines:[],stations:[]});inside.chooseFile(valid);inside.select(maximum);
    assert.equal(inside.node(control).disabled,false);
    inside.node(control).onclick();
    const reopened=inside.stored();
    assert.equal(reopened.layout.lines.length,2);
    assert.equal(reopened.layout.lines[0].id,maximum);
    assert.equal(reopened.layout.lines[1].properties.sharedWith,maximum);
    assert.deepEqual(reopened.layout.lines[1].geometry,reopened.layout.lines[0].geometry);
    assert.equal(reopened.progress.budget,5e9);
});

test('only a matching selected-Service queue sample can paint the distinct ready row',()=>{
 const f=fixture();f.adopt(sample(3,120,'Shared platform',[1,2]));f.watchInspectorOnApp();
 const key='[data-service-ready]',q=()=>f.node(key).textContent;
 assert.match(f.routeDetailsPanel.markup,/>Ready for this service</);
 assert.match(f.routeDetailsPanel.markup,/>Station queues · all services</);
 const receive=(revision,at,id,readyForService,station=null)=>{
   const line={id,byStation:{},trains:[],...(readyForService===undefined?{}:{readyForService})};
   f.pairPacket('INSPECTOR_TELEMETRY',{revision,at,day:1,line,station});
 };
 const at=25200;
 assert.equal(q(),'—');
 receive(0,at,1,11);receive(1,at,2,22);receive(1,at-12,1,33);
 assert.equal(q(),'—');
 receive(1,at,1,74);assert.equal(q(),'74');
 receive(1,at,2,19);assert.equal(q(),'74','another line cannot replace an exact current owned count');
 receive(1,at,1,19,{id:1});assert.equal(q(),'74','a station-and-line packet cannot own the selected-only result');
 f.pairOpen(false);receive(1,at,1,27);f.pairOpen(true);f.render();
 assert.equal(q(),'—','a packet delivered while closed is not an observed Service result');
 receive(1,at,1,74);assert.equal(q(),'74');
 f.setProgress({simTime:at+12,budget:5e9});f.render();assert.equal(q(),'—');
 receive(1,at+12,1,0);assert.equal(q(),'0','only a completed measurement can show zero');
 receive(1,at+12,1,undefined);assert.equal(q(),'—','a watch without a complete result is unknown');
 receive(1,at+12,1,16_385);assert.equal(q(),'—');
 receive(1,at+12,1,74);
 f.select(2);assert.equal(q(),'—');
 receive(1,at+12,2,19);assert.equal(q(),'19');
 f.load(sample(3,120,'Replaced physical line',[1,2]));
 receive(1,at+12,2,74);assert.equal(q(),'—');
 f.retireWatchWorker();receive(2,at+12,2,74);assert.equal(q(),'—','the retired Worker cannot paint this row');
 const rush=fixture({rush:true});rush.adopt(sample(3,120,'Challenge'));
 assert.doesNotMatch(rush.routeDetailsPanel.markup,/Ready for this service|Station queues · all services/);
});

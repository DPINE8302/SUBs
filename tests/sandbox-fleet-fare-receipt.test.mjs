import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
const url=n=>new URL('../'+n,import.meta.url);
const {default:ts}=await import('typescript');
const {nycCorridorLayout,nycSixLayout}=await import(url('nyc-corridor.ts'));
const {blueCorridorLayout}=await import(url('blue-corridor.ts'));
const {FARE_PLANS,emptyFareComparison}=await import(url('fare-policy.ts'));
const {fleetSize,MAX_FLEET,departureInterval}=await import(url('service-fleet.ts'));
const {connectedStopCount}=await import(url('shared-service.ts'));
const {createServiceScheduleFeedback}=await import(url('service-schedule-feedback.ts'));
const appSource=readFileSync(url('index.tsx'),'utf8'),workerSource=readFileSync(url('simulation.worker.ts'),'utf8');
const replace=(src,a,b)=>{assert.ok(src.includes(a),a);return src.replace(a,b);};
const audit=`self.audit=()=>({clock:simTime,budget,running:simulationInterval!==null,comparison:fareComparison,fleets:Object.values(simLines).map(l=>[l.id,l.targetFleet]),trainIds:trains.map(t=>t.id)});`;
function workerScript(src){return new vm.Script(ts.transpile(replace(src,'function sendCheckpoint(',audit+'\nfunction sendCheckpoint(').replaceAll('import.meta.url',JSON.stringify(url('simulation.worker.ts').href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{filename:'fleet-ack-worker-shadow.js'});}
const worker=workerScript(workerSource),deps=new Map(),bytes=new Map();
for(const {fileName:name} of ts.preProcessFile(workerSource).importedFiles){
 if(!name.startsWith('.'))continue;
 const p=url(name.endsWith('.json')?name:name+'.ts');
 deps.set(name,await import(p.href,p.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const app=appSource;
const service=app.slice(app.indexOf("        } else if (type === 'SERVICE_STATE') {"),app.indexOf("        } else if (type === 'TICK') {")).split('\n').slice(1).join('\n');
const tickStart=app.indexOf('if(payload.fareComparison'),tickEnd=app.indexOf('const transferText=',tickStart);
assert.ok(tickStart>=0&&tickEnd>tickStart);
const fareTick=app.slice(tickStart,tickEnd);assert.ok(fareTick.includes('pendingFareReset'));
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['clearTrainsFromCurrentServiceSnapshot','changeFleet','changeInterval','renderFareComparison','formatLedger','formatNumber','updateSimulationNetwork'];
const appScript=new vm.Script(ts.transpile(names.map(n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast)).concat([
`function observeService(data){const owner=simulationWorker,e={data},payload=data.payload;${service}}`,
`function observeFare(payload){if(payload.revision!==simulationRevision)return;${fareTick}}`,
]).join('\n'),{target:ts.ScriptTarget.ES2022}),{filename:'fleet-ack-app-shadow.js'});
async function runWorker(nyc,{career=false}={}){
 let timer,settle,seed=627;
 const ready=new Promise(resolve=>settle=resolve),events=[];
 const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const self={
  setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
  postMessage(m){events.push(structuredClone(m));if((nyc&&m.type==='NYC_DATA_STATE'&&m.payload.extended)||(!nyc&&m.type==='PLACEMAP_DATA'))settle();},
  async fetch(u){assert.equal(u.protocol,'file:');assert.match(u.pathname,/(?:nyc-(?:l-6-|corridor-)?(?:job-pairs-2024|ground-alternatives)|bangkok-(?:real-places|walk))\.json\.gz$/);if(!bytes.has(u.href))bytes.set(u.href,gunzipSync(readFileSync(u)));const b=bytes.get(u.href);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};},
 };
 worker.runInNewContext({self,Math:math,TextDecoder,Response,Blob,URL,DecompressionStream,exports:{},require:n=>deps.get(n)});
 const send=(type,payload)=>self.onmessage({data:{type,payload}});
 const board=nyc?nycCorridorLayout():blueCorridorLayout();if(nyc){const six=nycSixLayout(7,2);board.stations.push(...six.stations);board.lines.push(...six.lines);}
 if(career)send('SET_CAREER');send('SET_CITY',{city:nyc?'new-york':'bangkok'});send('RESTORE_PROGRESS',{simTime:25200,budget:career?3e9:5e9,fareCents:60});
 send('UPDATE_NETWORK',{...board,revision:1,persist:false});send('GET_DEMAND_GRID');await ready;
 const last=type=>events.findLast(m=>m.type===type);
 const advance=n=>{for(let i=0;i<n;i++)timer();return last('TICK').payload;};
 return {send,advance,last,events,board,audit:()=>structuredClone(self.audit())};
}
function makeApp(game,nyc,before){
 const commands=[],saves=[],focus={},nodes=new Map(),no=()=>{};
 const node=s=>{if(!nodes.has(s))nodes.set(s,{textContent:'',querySelector:part=>node(s+part)});return nodes.get(s);};
 const container={querySelector:node},schedule=createServiceScheduleFeedback();
 const c={trains:{features:[]},FARE_PLANS,emptyFareComparison,fleetSize,MAX_FLEET,departureInterval,connectedStopCount,CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,NYC_MODE:nyc,nycDemandState:'ready',rushState:{done:false},rushStarted:false,
  simulationRevision:1,fareFleetRequest:0,pendingFareReset:undefined,pendingRetainedFare:undefined,estimateFare:before.fareComparison,serviceScheduleFeedback:schedule,serviceCounts:before.services,trainsCountDisplay:{},
  simulationWorker:{postMessage(m){commands.push(structuredClone(m));game.send(m.type,m.payload);}},
  takeExpressMarkerReset:()=>false,simulationProgress:{simTime:before.simTime,budget:before.budget},routeDetailsPanel:container,stationService:null,leftPanelMode:'route-details',panelOpen:true,
  showErrorBanner:no,storeLayout:()=>saves.push(1),invalidateTrip:no,renderRush:no,renderRouteDetailsPanel:()=>c.renderFareComparison(container),fleetChangeMessage:'',
  lines:{features:game.board.lines},stations:{features:game.board.stations},catchmentDemand:before.catchmentDemand??{source:'ready'},replaceStationQueueObservation:no,
  selectedLineId:game.board.lines.at(-1).id,refreshTrackSpeeds:no,refreshSix:no,inspectorWatch:'',watchInspector:no,renderFirstService:no,stationServiceStop:()=>null,
  document:{activeElement:focus}};
 appScript.runInNewContext(c);c.renderRouteDetailsPanel();
 return {c,commands,saves,checkEmpty(){c.renderRouteDetailsPanel();assert.equal(node('[data-fare-samples]').textContent,'Run trains to compare prices on the same modeled trips.');for(const {cents} of FARE_PLANS)assert.equal(node('[data-fare-option="'+cents+'"]td').textContent,'—');}};
}
for(const nyc of [true,false])test((nyc?'NYC':'Bangkok')+' Sandbox exact fleet receipts fence a queued pre-Pause fare sample through ABA',async()=>{
 const g=await runWorker(nyc),legacy=await runWorker(nyc);g.send('START');legacy.send('START');
 const before=g.advance(109),other=legacy.advance(109),line=g.board.lines.at(-1),count=line.properties.fleet;assert.deepEqual(before,other);
 const a=makeApp(g,nyc,before),oldService=g.last('SERVICE_STATE');
 const heldTick=g.advance(1);assert.deepEqual(heldTick,legacy.advance(1));g.send('PAUSE');legacy.send('PAUSE');
 a.c.changeFleet(line,0);a.c.changeFleet({...line,properties:{...line.properties}},1);a.c.changeFleet(line,20);
 a.c.selectedLineId=null;a.c.changeFleet(line,1);a.c.selectedLineId=line.id;
 assert.equal(a.commands.length,0);assert.equal(a.c.estimateFare.samples,before.fareComparison.samples);
 a.c.changeFleet(line,1);a.c.changeFleet(line,-1);
 const [ack1,ack2]=g.events.filter(x=>x.fleetAck);assert.deepEqual(a.commands.map(x=>x.payload),[{id:line.id,count:count+1,revision:1,request:1},{id:line.id,count,revision:1,request:2}]);
 legacy.send('SET_FLEET',{id:line.id,count:count+1});legacy.send('SET_FLEET',{id:line.id,count});
 a.c.observeService(oldService);a.c.observeFare(heldTick);a.checkEmpty();
 a.c.observeService(ack1);a.c.observeFare(heldTick);a.checkEmpty();
 for(const packet of [{...ack2,revision:0},{...ack2,fleetAck:{...ack2.fleetAck,id:999}},{...ack2,fleetAck:{...ack2.fleetAck,count:count+1}}]){a.c.observeService(packet);a.checkEmpty();assert.equal(a.c.pendingFareReset.request,2);}
 a.c.observeService(ack2);a.checkEmpty();assert.equal(a.c.pendingFareReset,undefined);
 const snapshot=g.audit(),n=g.events.length;
 for(const p of [{id:line.id,count:count+1,request:1,revision:1},{id:line.id,count:count+1,request:3,revision:0},{id:line.id,count,request:3,revision:1},{id:line.id,count:13,request:3,revision:1},{id:line.id,count:count+1,request:3}])g.send('SET_FLEET',p);
 assert.deepEqual(g.audit(),snapshot);assert.equal(g.events.length,n);assert.deepEqual(snapshot,legacy.audit());
 assert.equal(snapshot.clock,26520);assert.equal(snapshot.budget,heldTick.budget);assert.equal(snapshot.running,false);assert.equal(snapshot.comparison.samples,0);
 g.send('START');legacy.send('START');const next=g.advance(3);assert.deepEqual(next,legacy.advance(3));
 // Optional acknowledgement is the only Worker message difference. The world and finance streams match.
 assert.deepEqual(g.events.map(({fleetAck,...event})=>event),legacy.events);
 a.c.observeFare(next);a.c.observeService(ack2);assert.equal(a.c.estimateFare.samples,next.fareComparison.samples);
 a.c.changeFleet(line,1);assert.equal(a.c.pendingFareReset.request,3);a.c.updateSimulationNetwork(false);assert.equal(a.c.pendingFareReset,undefined);a.c.observeFare(heldTick);a.checkEmpty();
 assert.ok(next.fareComparison.samples>0);assert.equal(a.saves.length,3);
});

test('Career and challenges retain the legacy wire but cannot accept Sandbox fleet stamps',async()=>{
 for(const mode of ['career','rush','arl']){
    const c=await runWorker(true,{career:mode==='career'});
    if(mode!=='career')c.send(mode==='rush'?'SET_RUSH':'SET_ARL',{enabled:true});
    const old=c.audit(),n=c.events.length;
    c.send('SET_FLEET',{id:1,count:4,revision:1,request:1});
    assert.deepEqual(c.audit(),old);assert.equal(c.events.length,n);
    c.send('SET_FLEET',{id:1,count:4});
    assert.equal(c.audit().fleets[0][1],4);assert.equal(c.last('SERVICE_STATE').fleetAck,undefined);
 }
});


for(const nyc of [true,false])for(const latest of ['interval','fleet'])test(
    (nyc?'NYC':'Bangkok')+' fares wait for the newest '+latest+' receipt across mixed ABA edits',async()=>{
    const g=await runWorker(nyc),line=g.board.lines.at(-1),initial=line.properties.interval;
    g.send('START');const before=g.advance(109),a=makeApp(g,nyc,before);
    const held=g.advance(1);g.send('PAUSE');assert.ok(held.fareComparison.samples>1000);
    const operate=(kind,reverse)=>kind==='fleet'?a.c.changeFleet(line,reverse?-1:1):a.c.changeInterval(line,reverse?initial:360);
    const first=latest==='fleet'?'interval':'fleet';
    operate(first,false);operate(latest,false);operate(first,true);operate(latest,true);
    assert.equal(a.commands.length,4);assert.equal(a.saves.length,4);
    assert.equal(a.c.pendingFareReset.kind,latest);assert.equal(a.c.pendingFareReset.request,2);
    const reports=g.events.filter(m=>m.fleetAck||m.scheduleAck);assert.equal(reports.length,4);
    for(const message of reports.slice(0,-1)){
        a.c.observeService(message);a.c.observeFare(held);a.checkEmpty();assert.equal(a.c.pendingFareReset.kind,latest);
    }
    const pending=a.c.pendingFareReset,winner=reports.at(-1);
    a.c.changeInterval(line,initial);assert.equal(a.c.pendingFareReset,pending,'an unchanged schedule cannot claim the fare window');
    const wrongKind=latest==='fleet'?{scheduleAck:{id:line.id,request:2,interval:initial}}:{fleetAck:{id:line.id,request:2,count:line.properties.fleet}};
    a.c.observeService({type:'SERVICE_STATE',revision:1,payload:winner.payload,...wrongKind});
    a.c.observeFare(held);a.checkEmpty();assert.equal(a.c.pendingFareReset,pending);
    a.c.observeService(winner);a.checkEmpty();assert.equal(a.c.pendingFareReset,undefined);
    assert.equal(g.audit().clock,26520);assert.equal(g.audit().budget,held.budget);assert.equal(g.audit().comparison.samples,0);
    assert.equal(g.audit().running,false);
    g.send('START');const next=g.advance(1);a.c.observeFare(next);
    assert.equal(a.c.estimateFare.samples,next.fareComparison.samples);assert.ok(next.fareComparison.samples>0);
});

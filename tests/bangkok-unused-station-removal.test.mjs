import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {emptyFareComparison,FARE_PLANS} from '../fare-policy.ts';
import {connectedStopCount} from '../shared-service.ts';
import {MAX_FLEET,departureInterval,fleetSize} from '../service-fleet.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';

const previous={location:globalThis.location,window:globalThis.window};
globalThis.location={search:'?city=bangkok&map=simple'};
globalThis.window={location:globalThis.location,localStorage:{getItem:()=> 'bangkok',setItem(){}}};
const {blueCorridorLayout}=await import('../blue-corridor.ts');
const {normalizeLayout,normalizeProgress,saveDraft,createDraftWriteGuard,DRAFT_KEY}=await import('../scenario-storage.ts');
for(const [key,value] of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
assert.equal(DRAFT_KEY,'subway-builder.layout.v1');

const root=new URL('../',import.meta.url),workerUrl=new URL('simulation.worker.ts',root),deps=new Map(),assets=new Map();
const raw=readFileSync(workerUrl,'utf8'),probe='function sendCheckpoint(';
assert.ok(raw.includes(probe));
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const file=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps.set(fileName,await import(file.href,file.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const observe=`self.audit=()=>({revision,clock:simTime,budget,plannerEpoch,stamp:removalStamp?.revision??null,
    riders:Object.values(allPassengers).map(p=>p.id),trains:trains.map(t=>[t.id,t.distanceAlongLine,t.direction,t.passengers.map(p=>p.id)]),
    queues:Object.fromEntries(Object.entries(stationQueues).map(([id,items])=>[id,items.map(p=>p.id)])),services:serviceSnapshot(),fareComparison,
    grid:DEMAND_GRID?.features.length??0,stationHistory:dailyStationRidership,fares:Object.values(allPassengers).map(p=>p.quotedFareCents).sort((a,b)=>a-b),
    catchment:{stops:places?placedAccess.length:localCatchments.length,attempts:catchmentAttempts,rail:catchmentRail,source:placesState}
    });`;
const engine=new vm.Script(ts.transpile(raw.replace(probe,observe+'\n'+probe).replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const names=['takeExpressMarkerReset','clearTrainsFromCurrentServiceSnapshot','onMapClick','removableMapHit','updateSimulationNetwork','payForConstruction','storeLayout','turfDistance',
    'changeFleet','changeInterval','applyCatchmentObservation','syncBangkokDemandSource','renderSandboxFareSaveFailure'];
const src=readFileSync(new URL('index.tsx',root),'utf8');
const app=ts.createSourceFile('index.tsx',src,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const branch=(start,end)=>{
    const lo=src.indexOf(start)+start.length,hi=src.indexOf(end,lo);
    assert.ok(lo>=start.length&&hi>lo);return src.slice(lo,hi);
};
const service=branch("} else if (type === 'SERVICE_STATE') {","} else if (type === 'TICK') {");
// Exercise the actual Service readout writer, with only its mounted text cell modeled.
const setAccountText='    const setAccountText='+branch('    const setAccountText=',"    setAccountText('[data-station-overhead]'");
const localDemandRender=branch('        renderFareComparison(container);','        const total=sandboxModes.');
const catchmentTick=branch('            if(payload.sandboxModes)sandboxModes=payload.sandboxModes;', '            if(NYC_MODE&&!CAREER_MODE');
const fareTick=branch('            // Earlier same-revision ticks can still be queued when service is paused.',
    "            const transferText=");
const controller=new vm.Script(ts.transpile([
    ...names.map(n=>app.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(app)),
    'function observeService(data,owner=simulationWorker){const e={data},{payload}=data;'+service+'}',
    'function renderRouteDetailsPanel(){const container=routeDetailsPanel;'+setAccountText+localDemandRender+'}',
    'function observeFareTick(payload){if(payload.revision!==simulationRevision)return;'+catchmentTick+fareTick+'}'
].join('\n'),{target:ts.ScriptTarget.ES2022}));
const ORPHAN=[100.5323,13.7643],noop=()=>{},flush=()=>new Promise(resolve=>setImmediate(resolve));
function game({shared=false,stub=false,protectedMode,failPlaces=false}={}){
    const layout=blueCorridorLayout();
    if(shared){
        layout.lines[0].properties.interval=120;
        const line=structuredClone(layout.lines[0]);line.id=3;Object.assign(line.properties,{id:3,sharedWith:1,cost:0,color:'#C44E25',fleet:2,interval:120});
        layout.lines.push(line);
    }
    if(stub){
        const source=layout.lines[0],id=77;
        layout.lines.push({...source,id,properties:{...source.properties,id},geometry:{type:'LineString',coordinates:[ORPHAN,[ORPHAN[0]+.001,ORPHAN[1]]]}});
    }
    if(protectedMode)layout.stations.push({type:'Feature',id:7,geometry:{type:'Point',coordinates:ORPHAN},
        properties:{id:7,name:'Station 7',cost:25e6}});
    const initial=normalizeLayout(layout),bank={simTime:25200,budget:5e9,fareCents:60};
    const records=new Map([['other-draft','keep']]),writes=[],commands=[],packets=[],pending=new Map(),fetches=[];
    const storage={getItem:k=>records.get(k)??null,setItem(k,v){records.set(k,v);writes.push(k);}};
    saveDraft(storage,initial,bank,1000);writes.length=0;const guard=createDraftWriteGuard(storage);guard.load();
    let timer,hit,seed=627;
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},postMessage:m=>packets.push(structuredClone(m)),
        fetch(file){
            assert.equal(file.protocol,'file:');
            const name=file.pathname.split('/').at(-1);fetches.push(name);
            return new Promise(resolve=>pending.set(name,()=>{
                if(failPlaces&&name==='bangkok-real-places.json.gz'){resolve({ok:false});return;}
                if(!assets.has(name))assets.set(name,gunzipSync(readFileSync(file)));
                const b=assets.get(name);resolve({ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
            }));
        }};
    engine.runInNewContext({self,Math:math,TextDecoder,Response,Blob,URL,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}}),packet=type=>packets.findLast(m=>m.type===type);
    const readout={textContent:''};
    const view={pendingExpressMarkerReset:undefined,trains:{features:[]},NYC_MODE:false,catchmentDemand:{source:'loading'},pendingRetainedCatchment:undefined,ordinaryResetComplete:false,
        routeDetailsPanel:{querySelector:n=>n==='[data-local-demand]'?readout:null},
        RUSH_MODE:false,rushStarted:false,ARL_MODE:false,CAREER_MODE:false,pendingCareerStop:undefined,pendingCareerTrack:undefined,mode:'none',leftPanelMode:'construction',panelOpen:true,
        STATION_BUILD_COST:25e6,tracksToggle:{checked:true},stationsToggle:{checked:true},modeHint:{},mapHint:{dataset:{}},
        lines:{features:initial.lines},stations:{features:initial.stations},nextStationId:initial.stations.length+1,simulationRevision:1,pendingFareReset:undefined,
        map:{getLayer:n=>['lines-main','stations-points'].includes(n),queryRenderedFeatures:()=>[{source:'stations',properties:{id:hit}}]},
        draftWriteGuard:guard,draftStatus:{},lastSavedTimestamp:1000,lastProgressSave:0,savedMinute:420,suppressSave:false,
        simulationProgress:{...bank},simulationWorker:{postMessage(m){commands.push(structuredClone(m));send(m.type,m.payload);}},
        selectedLineId:null,stationService:null,emptyFareComparison,normalizeProgress,FARE_PLANS,
        nycDemandState:'ready',estimateFare:emptyFareComparison(),pendingRetainedFare:undefined,
        serviceScheduleFeedback:createServiceScheduleFeedback(),trainsCountDisplay:{},serviceCounts:{},fleetChangeMessage:'',
        fareFleetRequest:0,rushState:{done:false},connectedStopCount,MAX_FLEET,departureInterval,fleetSize,
        formatNumber:n=>n.toLocaleString('en-US'),formatLedger:n=>'$'+n.toFixed(2),formatCurrency:n=>'$'+n,
        updateProgressDisplay:noop,updateDrawingUIState:noop,updateDataSource:noop,replaceStationQueueObservation:noop,invalidateTrip:noop,
        refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,renderFirstService:noop,renderRush:noop};
    controller.runInNewContext(view);
    send('SET_CITY',{city:'bangkok'});
    if(protectedMode)send(...protectedMode);
    else send('RESTORE_PROGRESS',bank);
    send('UPDATE_NETWORK',{...initial,revision:1,persist:false});send('GET_DEMAND_GRID');
    const position=coords=>({point:{x:0,y:0},lngLat:{lng:coords[0],lat:coords[1]}});
    return {send,packet,packets,commands,writes,records,view,fetches,readout,audit:()=>structuredClone(self.audit()),running:()=>Boolean(timer),
        async load(matches=()=>true){for(const [k,release] of pending)if(matches(k)){pending.delete(k);release();}await flush();if(packet('PLACEMAP_DATA'))view.syncBangkokDemandSource('ready');},
        start(){send('START');},pause(){send('PAUSE');},
        tick(n=1){for(let i=0;i<n;i++)timer();const result=packet('TICK').payload;view.simulationProgress=normalizeProgress(result);return result;},
        place(coords=ORPHAN){view.mode='place-station';view.onMapClick(position(coords));view.mode='none';return view.stations.features.at(-1).id;},
        remove(id){hit=id;view.mode='delete';view.onMapClick(position(view.stations.features.find(s=>s.id===id).geometry.coordinates));view.mode='none';},
        payload(id){return structuredClone({lines:view.lines.features,stations:view.stations.features.filter(s=>s.id!==id),
            revision:view.simulationRevision+1,persist:true,additive:false,removedStation:id});},
    };
}
function compared(result,id){
    const {budget,operatingSpend,stationOverhead,revision,stationQueues,...same}=result;
    const queues={...stationQueues};delete queues[id];return {...same,stationQueues:queues};
}


const near=({view})=>{
    const [x,y]=view.stations.features[2].geometry.coordinates;
    return [x+.000048,y+.000036];
};
const watch=(g,id,lineId)=>g.send('WATCH_INSPECTOR',{stationId:id,lineId});
for(const shared of [false,true])test((shared?'Shared Blue, timed and held':'Blue only')+' retains real riders and mounted demand after ordinary detached removal',async()=>{
    const g=game({shared}),quiet=game({shared});await g.load();await quiet.load();
    assert.deepEqual(g.fetches.sort(),['bangkok-real-places.json.gz','bangkok-walk.json.gz']);
    const coords=shared?near(g):ORPHAN;
    const id=g.place(coords);assert.equal(quiet.place(coords),id);
    const seen=shared?120:113;
    g.start();quiet.start();const previous=g.tick(seen);assert.deepEqual(previous,quiet.tick(seen));
    g.pause();quiet.pause();g.view.leftPanelMode='route-details';
    g.view.observeFareTick(previous);g.view.renderRouteDetailsPanel();
    const note=g.readout.textContent;
    const before=g.audit();assert.equal(before.clock,shared?26640:26556);
    assert.equal(before.riders.length,shared?649:474);assert.deepEqual(before.queues[id],[]);
    if(shared)assert.equal(before.services[3].signalHeld,1);
    assert.equal(note,shared?'1,367 of 6,071 trips near 5 served stops chose rail.':'1,107 of 5,726 trips near 5 served stops chose rail.');
    watch(g,3,shared?3:1);const watched=g.packet('INSPECTOR_TELEMETRY').payload;
    const reads=g.fetches.length;g.commands.length=0;g.writes.length=0;g.remove(id);
    const receipt=g.packet('SERVICE_STATE');const queues={...before.queues};delete queues[id];
    assert.equal(g.readout.textContent,'Build near mapped homes and destinations to attract riders.');
    assert.deepEqual(g.audit(),{...before,revision:3,stamp:3,plannerEpoch:before.plannerEpoch+1,queues});
    assert.deepEqual(g.commands.map(p=>p.type),['UPDATE_NETWORK']);
    assert.equal(g.commands[0].payload.removedStation,id);
    assert.deepEqual(receipt.retainedFareComparison,{stationId:id,comparison:previous.fareComparison,catchmentDemand:previous.catchmentDemand});
    assert.equal(g.packet('CHECKPOINT').payload.progress.budget,before.budget);
    assert.equal(g.packet('CHECKPOINT').payload.progress.simTime,before.clock);
    assert.deepEqual(g.writes,[DRAFT_KEY]);assert.equal(g.records.get('other-draft'),'keep');
    assert.equal(JSON.parse(g.records.get(DRAFT_KEY)).layout.stations.some(s=>s.id===id),false);
    assert.equal(g.running(),false);assert.equal(g.fetches.length,reads);
    watch(g,3,shared?3:1);assert.deepEqual(g.packet('INSPECTOR_TELEMETRY').payload,{...watched,revision:3});

    g.view.observeService(receipt,{});assert.notEqual(g.readout.textContent,note,'retired Worker');
    assert.equal(g.view.estimateFare.samples,0,'neither observation belongs to a retired Worker');
    g.view.observeService({...receipt,revision:2});assert.notEqual(g.readout.textContent,note,'prior topology');
    g.view.observeService({...receipt,retainedFareComparison:{...receipt.retainedFareComparison,stationId:id+1}});
    assert.notEqual(g.readout.textContent,note,'wrong station');
    g.view.observeService({...receipt,retainedFareComparison:{...receipt.retainedFareComparison,catchmentDemand:{...previous.catchmentDemand,source:'unavailable'}}});
    assert.notEqual(g.readout.textContent,note,'prior place source');
    g.view.observeService(receipt);assert.equal(g.readout.textContent,note);
    assert.deepEqual(structuredClone(g.view.estimateFare),previous.fareComparison);
    g.start();quiet.start();
    for(let i=1;i<=24;i++){
        const actual=g.tick(),control=quiet.tick();
        assert.deepEqual(compared(actual,id),compared(control,id));
        assert.ok(Math.abs(actual.budget-control.budget-i*50*12/3600)<.0005);
        if(i===1){
            g.view.observeFareTick(actual);g.view.renderRouteDetailsPanel();
            const current=g.readout.textContent;
            assert.notEqual(current,note);
            g.view.observeService(receipt);assert.equal(g.readout.textContent,current,'never rewind a newer same-revision TICK');
        }
    }
});

test('same-revision cadence resets its fare observations without discarding the owned mapped catchment',async()=>{
    const g=game({shared:true});await g.load();
    const id=g.place(near(g));g.start();g.tick(120);
    g.send('SET_FARE',{cents:240});
    const previous=g.tick(15);g.pause();
    assert.ok(g.audit().fares.includes(60)&&g.audit().fares.includes(240));
    g.view.leftPanelMode='route-details';g.view.observeFareTick(previous);
    const before=g.audit();g.remove(id);const receipt=g.packet('SERVICE_STATE');
    assert.deepEqual(g.audit().fares,before.fares);
    const owned=g.view.lines.features[0];
    g.view.selectedLineId=owned.id;g.view.changeInterval(owned,180);
    const cadence=g.packet('SERVICE_STATE');assert.equal(cadence.scheduleAck.interval,180);
    assert.equal(cadence.revision,receipt.revision);assert.equal(g.audit().fareComparison.samples,0);
    g.view.observeService(receipt);g.view.observeService(cadence);
    assert.deepEqual(structuredClone(g.view.catchmentDemand),previous.catchmentDemand);
    assert.equal(g.view.estimateFare.samples,0);
    assert.equal(g.audit().riders.length,before.riders.length);
    assert.equal(g.audit().clock,before.clock);assert.equal(g.running(),false);
});

test('a mounted receipt cannot replace a newer TICK even when it was never consumed',async()=>{
    const g=game();await g.load();const id=g.place();g.start();const previous=g.tick(113);g.pause();
    g.view.leftPanelMode='route-details';g.view.observeFareTick(previous);g.remove(id);
    const receipt=g.packet('SERVICE_STATE');g.start();const latest=g.tick();g.pause();
    g.view.observeFareTick(latest);g.view.renderRouteDetailsPanel();const old=g.readout.textContent;
    g.view.observeService(receipt);assert.equal(g.readout.textContent,old);
    assert.deepEqual(structuredClone(g.view.catchmentDemand),latest.catchmentDemand);
});

test('an active, former, or even one-call compiled platform is not safely unused',async()=>{
    for(const kind of ['active','previously joined','one-call stub']){
        const g=game({stub:kind==='one-call stub'});await g.load();
        const id=kind==='one-call stub'?g.place():3;
        const anchor=g.view.stations.features.find(s=>s.id===id).geometry.coordinates;
        g.start();g.tick(80);
        if(kind==='previously joined'){
            assert.ok(g.audit().stationHistory[id]>0);
            const line=g.view.lines.features[0];
            line.geometry.coordinates=line.geometry.coordinates.filter(([x,y])=>x!==anchor[0]||y!==anchor[1]);
            g.view.updateSimulationNetwork(true,false);g.tick(55);
        }
        if(kind==='one-call stub')assert.equal(g.audit().services[77].active,0);
        const before=g.audit();assert.ok(before.riders.length>0);g.pause();g.remove(id);
        assert.equal(g.audit().riders.length,0,kind);assert.equal(g.audit().clock,before.clock,kind);
        assert.equal(g.audit().budget,before.budget,kind);
        assert.ok(!Object.hasOwn(g.packet('SERVICE_STATE'),'retainedFareComparison'),kind);
    }
});

test('true prior schedule, modified raw data, and skipped owner revision keep the ordinary rebuild',async()=>{
    for(const variant of ['interval','shape','owner','import']){
        const g=game();await g.load();const id=g.place();g.start();g.tick(80);g.pause();
        assert.ok(g.audit().riders.length>0);
        const payload=g.payload(id);
        if(variant==='interval')g.send('SET_INTERVAL',{id:1,interval:360,revision:g.audit().revision,request:1});
        if(variant==='shape')payload.lines[0].properties.color='#000000';
        if(variant==='owner')payload.revision++;
        if(variant==='import'){
            // Actual production file import never marks a target station as explicitly removed.
            g.view.stations.features=g.view.stations.features.filter(s=>s.id!==id);
            g.view.updateSimulationNetwork(true,false,undefined,true);
            assert.ok(!Object.hasOwn(g.commands.at(-1).payload,'removedStation'));
        }else g.send('UPDATE_NETWORK',payload);
        assert.ok(!Object.hasOwn(g.packet('SERVICE_STATE'),'retainedFareComparison'),variant);
        assert.equal(g.audit().riders.length,0,variant);
    }
});


test('protected Bangkok scenarios never publish the unused-stop Sandbox receipt',async()=>{
    for(const [command,value] of [['SET_CAREER',undefined],['SET_ARL',{enabled:true}],['SET_RUSH',{enabled:true}]]){
        const g=game({protectedMode:[command,value]});await g.load();
        assert.equal(g.audit().stamp,null,command);
        g.send('UPDATE_NETWORK',g.payload(7));
        assert.equal(g.audit().stamp,null,command);
        assert.ok(!Object.hasOwn(g.packet('SERVICE_STATE'),'retainedFareComparison'),command);
    }
    const g=game();await g.load();const id=g.place();
    g.view.CAREER_MODE=true;g.remove(id);
    assert.ok(!Object.hasOwn(g.commands.at(-1).payload,'removedStation'),'protected app does not mark a Sandbox removal');
});

test('a real mapped pack arriving after the removal prevents an older loading observation from reappearing',async()=>{
    const g=game();const id=g.place();
    g.view.leftPanelMode='route-details';g.remove(id);
    const receipt=g.packet('SERVICE_STATE');
    assert.equal(receipt.retainedFareComparison.catchmentDemand.source,'loading');
    assert.equal(g.readout.textContent,'Loading mapped buildings and walks…');
    await g.load();
    assert.equal(g.view.catchmentDemand.source,'ready');
    const ready=g.readout.textContent;
    g.view.observeService(receipt);
    assert.equal(g.readout.textContent,ready);assert.equal(g.view.catchmentDemand.source,'ready');
    assert.equal(g.running(),false);
});

test('a real paid but unserved Stop retains current Bangkok fare and mapped samples with a genuine live hold',async()=>{
    const g=game({shared:true}),quiet=game({shared:true});await g.load();await quiet.load();
    g.start();quiet.start();const original=g.tick(120);assert.deepEqual(original,quiet.tick(120));
    g.pause();quiet.pause();
    g.view.leftPanelMode='route-details';g.view.observeFareTick(original);g.view.renderRouteDetailsPanel();
    const note=g.readout.textContent,before=g.audit(),cost=25e6,p=g.packets.length;
    const origin=near(g),destination=g.view.stations.features[5].geometry.coordinates;
    g.send('PLAN_JOURNEY',{origin,destination,request:21,dispatchRevision:7});
    const id=g.place(origin),receipt=g.packet('SERVICE_STATE'),after=g.audit();
    assert.deepEqual(g.commands.map(({type})=>type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
    assert.deepEqual(g.commands[0].payload,{cost});
    assert.equal(g.commands[1].payload.addedStation,id);
    assert.deepEqual(g.packets.slice(p).map(f=>f.type),['SERVICE_STATE','CHECKPOINT']);
    assert.equal(after.budget,before.budget-cost);assert.equal(after.clock,before.clock);assert.equal(g.running(),false);
    assert.equal(before.riders.length,649);assert.deepEqual(after.riders,before.riders);assert.deepEqual(after.trains,before.trains);
    assert.equal(after.services[3].signalHeld,1);assert.deepEqual(after.queues[id],[]);
    assert.deepEqual(g.writes,[DRAFT_KEY]);assert.equal(g.records.get('other-draft'),'keep');
    assert.deepEqual(receipt.retainedFareComparison,{stationId:id,addition:true,comparison:original.fareComparison,catchmentDemand:original.catchmentDemand});
    assert.notEqual(g.readout.textContent,note);
    g.view.observeService({...receipt,retainedFareComparison:{...receipt.retainedFareComparison,addition:undefined}});
    assert.notEqual(g.readout.textContent,note,'a removal receipt does not own a paid placement');
    g.view.observeService(receipt,{});assert.notEqual(g.readout.textContent,note,'retired Worker');
    g.view.observeService(receipt);assert.equal(g.readout.textContent,note);
    await flush();
    assert.deepEqual(g.packet('JOURNEY_PLAN_RESULT').payload,{request:21,dispatchRevision:7,stale:true,reason:'The network changed. Plan this trip again.'});
    g.send('PLAN_JOURNEY',{origin,destination,request:22,dispatchRevision:8});
    quiet.send('PLAN_JOURNEY',{origin,destination,request:22,dispatchRevision:8});
    await flush();
    assert.ok(g.packet('JOURNEY_PLAN_RESULT').payload.route.legs.length);
    assert.deepEqual(g.packet('JOURNEY_PLAN_RESULT').payload,quiet.packet('JOURNEY_PLAN_RESULT').payload);
    g.send('GET_DEMAND_DETAILS',{coords:origin});
    assert.ok(g.packet('DEMAND_DETAILS_RESULT').payload.nearbyStations.some(s=>s.id===id&&s.distance===0));
    g.start();quiet.start();
    for(let i=1;i<=60;i++){
        const current=g.tick(),control=quiet.tick();
        assert.deepEqual(compared(current,id),compared(control,id));
        assert.ok(Math.abs(current.budget-control.budget+cost+i*50*12/3600)<.001);
    }
    assert.deepEqual(g.fetches,quiet.fetches);
});

test('paid Stop estimate retention fails closed on authored anchors, stale topology, and unavailable demand',async()=>{
    for(const variant of ['compiled vertex','true prior cadence','raw shape','unmarked','unavailable demand']){
        const g=game({shared:true,failPlaces:variant==='unavailable demand'});await g.load();
        g.start();const prior=g.tick(120);g.pause();
        const existing=g.view.stations.features.map(s=>s.geometry.coordinates);
        const track=g.view.lines.features[0].geometry.coordinates;
        const vertex=track.find((p,i)=>i>=Math.floor(track.length/3)&&existing.every(q=>Math.hypot(q[0]-p[0],q[1]-p[1])>=.00012));
        assert.ok(vertex);
        if(variant==='true prior cadence')g.send('SET_INTERVAL',{id:1,interval:180,revision:g.audit().revision,request:1});
        if(variant==='raw shape'||variant==='unmarked'){
            const post=g.view.simulationWorker.postMessage;
            g.view.simulationWorker.postMessage=message=>{
                if(message.type==='UPDATE_NETWORK'){
                    if(variant==='raw shape')message.payload.lines[0].properties.color='#123456';
                    else delete message.payload.addedStation;
                }
                post(message);
            };
        }
        const before=g.audit();g.place(variant==='compiled vertex'?vertex:ORPHAN);
        assert.equal(g.audit().budget,before.budget-25e6,variant);
        assert.ok(!Object.hasOwn(g.packet('SERVICE_STATE'),'retainedFareComparison'),variant);
        if(variant==='compiled vertex'){
            assert.equal(before.riders.length,649);
            assert.equal(g.audit().riders.length,0);assert.notEqual(g.audit().trains[0][0],before.trains[0][0]);
        }
        if(variant==='unavailable demand'){
            assert.deepEqual(prior.catchmentDemand,{stops:6,attempts:0,rail:0,source:'unavailable'});
            assert.equal(prior.fareComparison.samples,0);
        }
    }
});

test('ordinary cap, nearby duplicate and insufficient funds do not send a paid-add retention hint or charge',async()=>{
    for(const variant of ['cap','duplicate','funds']){
        const g=game();await g.load();
        if(variant==='cap')g.view.stations.features=Array(1000-g.view.lines.features.length).fill(g.view.stations.features[0]);
        if(variant==='funds')g.view.simulationProgress.budget=25e6-1;
        const before=g.audit();g.place(variant==='duplicate'?g.view.stations.features[0].geometry.coordinates:ORPHAN);
        assert.deepEqual(g.commands,[],variant);
        assert.deepEqual(g.writes,[],variant);
        assert.deepEqual(g.audit(),before,variant);
    }
});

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
globalThis.location={search:'?city=new-york&map=simple'};
globalThis.window={location:globalThis.location,localStorage:{getItem:()=> 'new-york',setItem(){}}};
const {nycCorridorLayout,nycSixLayout}=await import('../nyc-corridor.ts');
const {normalizeLayout,normalizeProgress,saveDraft,createDraftWriteGuard,DRAFT_KEY}=await import('../scenario-storage.ts');
for(const [key,value] of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
assert.equal(DRAFT_KEY,'metro-atlas.new-york.sandbox.v1');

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
    grid:DEMAND_GRID?.features.length??0});`;
const engine=new vm.Script(ts.transpile(raw.replace(probe,observe+'\n'+probe).replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const names=['clearTrainsFromCurrentServiceSnapshot','onMapClick','removableMapHit','updateSimulationNetwork','payForConstruction','storeLayout','turfDistance',
    'changeFleet','changeInterval','renderFareComparison'];
const src=readFileSync(new URL('index.tsx',root),'utf8');
const app=ts.createSourceFile('index.tsx',src,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const branch=(start,end)=>{
    const lo=src.indexOf(start)+start.length,hi=src.indexOf(end,lo);
    assert.ok(lo>=start.length&&hi>lo);return src.slice(lo,hi);
};
const service=branch("} else if (type === 'SERVICE_STATE') {","} else if (type === 'TICK') {");
const fareTick=branch('            // Earlier same-revision ticks can still be queued when service is paused.',
    "            const transferText=");
const controller=new vm.Script(ts.transpile([
    ...names.map(n=>app.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(app)),
    'function observeService(data,owner=simulationWorker){const e={data},{payload}=data;'+service+'}',
    'function observeFareTick(payload){if(payload.revision!==simulationRevision)return;'+fareTick+'}'
].join('\n'),{target:ts.ScriptTarget.ES2022}));
const ORPHAN=[-73.92,40.77],ALSO=[-73.89,40.78],noop=()=>{},flush=()=>new Promise(resolve=>setImmediate(resolve));
function game({shared=false}={}){
    const layout=nycCorridorLayout();
    if(shared){
        layout.lines[0].properties.interval=120;
        const six=nycSixLayout(7,2);layout.stations.push(...six.stations);layout.lines.push(...six.lines);
        const line=structuredClone(layout.lines[0]);line.id=3;Object.assign(line.properties,{id:3,sharedWith:1,cost:0,color:'#C44E25',fleet:2,interval:120});
        layout.lines.push(line);
    }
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
                if(!assets.has(name))assets.set(name,gunzipSync(readFileSync(file)));
                const b=assets.get(name);resolve({ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
            }));
        }};
    engine.runInNewContext({self,Math:math,TextDecoder,Response,Blob,URL,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}}),packet=type=>packets.findLast(m=>m.type===type);
    const view={trains:{features:[]},NYC_MODE:true,RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,pendingCareerStop:undefined,pendingCareerTrack:undefined,mode:'none',leftPanelMode:'construction',panelOpen:true,
        STATION_BUILD_COST:25e6,tracksToggle:{checked:true},stationsToggle:{checked:true},modeHint:{},mapHint:{dataset:{}},
        lines:{features:initial.lines},stations:{features:initial.stations},nextStationId:initial.stations.length+1,simulationRevision:1,pendingFareReset:undefined,
        map:{getLayer:n=>['lines-main','stations-points'].includes(n),queryRenderedFeatures:()=>[{source:'stations',properties:{id:hit}}]},
        draftWriteGuard:guard,draftStatus:{},lastSavedTimestamp:1000,lastProgressSave:0,savedMinute:420,suppressSave:false,
        simulationProgress:{...bank},simulationWorker:{postMessage(m){commands.push(structuredClone(m));send(m.type,m.payload);}},
        takeExpressMarkerReset:()=>false,selectedLineId:null,stationService:null,emptyFareComparison,normalizeProgress,FARE_PLANS,
        nycDemandState:'ready',estimateFare:emptyFareComparison(),pendingRetainedFare:undefined,ordinaryResetComplete:false,
        serviceScheduleFeedback:createServiceScheduleFeedback(),trainsCountDisplay:{},serviceCounts:{},fleetChangeMessage:'',
        fareFleetRequest:0,rushState:{done:false},connectedStopCount,MAX_FLEET,departureInterval,fleetSize,
        formatNumber:n=>n.toLocaleString('en-US'),formatLedger:n=>'$'+n.toFixed(2),
        updateProgressDisplay:noop,updateDrawingUIState:noop,updateDataSource:noop,replaceStationQueueObservation:noop,invalidateTrip:noop,
        refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,renderFirstService:noop,renderRouteDetailsPanel:noop,renderRush:noop};
    controller.runInNewContext(view);
    send('SET_CITY',{city:'new-york'});send('RESTORE_PROGRESS',bank);send('UPDATE_NETWORK',{...initial,revision:1,persist:false});send('GET_DEMAND_GRID');
    const position=coords=>({point:{x:0,y:0},lngLat:{lng:coords[0],lat:coords[1]}});
    return {send,packet,packets,commands,writes,records,view,fetches,audit:()=>structuredClone(self.audit()),running:()=>Boolean(timer),
        async load(matches=()=>true){for(const [k,release] of pending)if(matches(k)){pending.delete(k);release();}await flush();},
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
for(const shared of [false,true])test((shared?'shared L + express and 6':'local L')+' keeps current riders and slots when the map removes one truly unused station',async()=>{
    const g=game({shared}),quiet=game({shared});await g.load();await quiet.load();
    const id=g.place();assert.equal(quiet.place(),id);
    const seen=shared?50:113;
    g.start();quiet.start();assert.deepEqual(g.tick(seen),quiet.tick(seen));
    const before=g.audit();assert.equal(before.riders.length,shared?391:204);assert.deepEqual(before.queues[id],[]);
    assert.equal(before.stamp,2);if(shared)assert.ok(before.services[3].signalHeld>0,'the shared express has a real live hold');
    const origin=g.view.stations.features[0].geometry.coordinates,destination=g.view.stations.features[5].geometry.coordinates;
    g.send('PLAN_JOURNEY',{origin,destination,request:51,dispatchRevision:7});
    g.commands.length=0;g.writes.length=0;g.remove(id);
    const after=g.audit(),queues={...before.queues};delete queues[id];
    assert.deepEqual(after,{...before,revision:3,stamp:3,plannerEpoch:before.plannerEpoch+1,queues});
    assert.deepEqual(g.commands.map(({type})=>type),['UPDATE_NETWORK']);
    assert.equal(g.commands[0].payload.removedStation,id);
    assert.equal(g.packet('CHECKPOINT').payload.progress.budget,before.budget);
    assert.equal(g.packet('CHECKPOINT').payload.progress.simTime,before.clock);
    assert.deepEqual(g.writes,[DRAFT_KEY]);assert.equal(g.records.get('other-draft'),'keep');
    assert.equal(JSON.parse(g.records.get(DRAFT_KEY)).layout.stations.some(s=>s.id===id),false);assert.ok(g.running());
    await g.load(n=>n.includes('walk'));assert.deepEqual(g.packet('JOURNEY_PLAN_RESULT').payload,
        {request:51,dispatchRevision:7,stale:true,reason:'The network changed. Plan this trip again.'});
    g.send('PLAN_JOURNEY',{origin,destination,request:52,dispatchRevision:8});await flush();
    assert.ok(g.packet('JOURNEY_PLAN_RESULT').payload.route.legs.length);
    for(let i=1;i<=80;i++){
        const next=g.tick(),control=quiet.tick();assert.deepEqual(compared(next,id),compared(control,id));
        const expected=i*50*12/3600;
        assert.ok(Math.abs(next.budget-control.budget-expected)<0.0003);
        assert.ok(Math.abs(control.stationOverhead-next.stationOverhead-expected)<1e-8);
    }
});

test('changed metadata/order, missing stamp, and genuinely accepted fleet or interval edits keep the legacy rebuild',async()=>{
    for(const [name,alter] of [
        ['cost',(_g,p)=>p.lines[0].properties.cost++],['colour',(_g,p)=>p.lines[0].properties.color='#000000'],
        ['station cost',(_g,p)=>p.stations[0].properties.cost++],['station order',(_g,p)=>p.stations.reverse()],
        ['line order',(_g,p)=>p.lines.reverse()],['required field',(_g,p)=>delete p.lines[0].properties.color],
        ['revision gap',(_g,p)=>p.revision++],['unmarked',(_g,p)=>delete p.removedStation],
        ['accepted fleet',(g)=>g.send('SET_FLEET',{id:1,count:4,revision:2,request:1})],
        ['accepted interval',(g)=>g.send('SET_INTERVAL',{id:1,interval:240,revision:2,request:1})],
        ['same-clock restore',(g)=>g.send('RESTORE_PROGRESS',{simTime:g.audit().clock,budget:g.audit().budget,fareCents:60})],
    ]){
        const g=game({shared:true});await g.load();const id=g.place();g.start();g.tick(20);g.pause();
        assert.ok(g.audit().riders.length>0,name);const payload=g.payload(id);alter(g,payload);g.send('UPDATE_NETWORK',payload);
        assert.equal(g.audit().riders.length,0,name);assert.equal(g.running(),false,name);
        assert.ok(!Object.hasOwn(g.packet('SERVICE_STATE'),'retainedFareComparison'),name);
    }
});

test('stale or no-op fleet commands do not block a permitted paused two-station cleanup during a late pack',async()=>{
    const g=game({shared:true});await g.load(n=>!n.includes('l-6'));
    const a=g.place(),b=g.place(ALSO);g.start();g.tick(53);g.pause();
    const before=g.audit();assert.ok(before.riders.length>0);assert.equal(before.stamp,3);
    g.send('SET_FLEET',{id:1,count:4,revision:2,request:1});
    g.send('SET_FLEET',{id:1,count:3,revision:3,request:2});
    assert.equal(g.audit().stamp,3);
    g.remove(a);g.remove(b);
    const after=g.audit(),queues={...before.queues};delete queues[a];delete queues[b];
    assert.deepEqual(after,{...before,stamp:5,revision:5,plannerEpoch:before.plannerEpoch+2,queues});
    const prior=g.packet('TICK'),reads=g.fetches.length;await g.load();
    assert.equal(g.packet('TICK'),prior);assert.equal(g.packet('NYC_DATA_STATE').payload.jobs,306779);
    assert.equal(g.fetches.length,reads);assert.equal(g.running(),false);
    g.start();assert.equal(g.tick().revision,5);
});


test('no raw baseline, a real platform and protected NYC do not get the unused-station path',async()=>{
    const a=game();await a.load();const id=a.place();
    delete a.view.lines.features[0].properties.color;a.view.updateSimulationNetwork(false);
    assert.equal(a.audit().stamp,null,'unsupported raw shape cannot seed a preservation comparison');
    a.start();a.tick(32);assert.ok(a.audit().riders.length>0);a.pause();a.remove(id);assert.equal(a.audit().riders.length,0);
    const b=game();await b.load();b.start();b.tick(40);assert.ok(b.audit().riders.length>0);b.pause();
    b.remove(3);assert.equal(b.commands.at(-1).payload.removedStation,3);assert.equal(b.audit().riders.length,0);
    const c=game();await c.load();const reserved=c.place();c.view.CAREER_MODE=true;
    c.remove(reserved);assert.ok(!Object.hasOwn(c.commands.at(-1).payload,'removedStation'),'protected app does not send the hint');
});


function fareTable(view){
    const caption={};const rows=new Map(FARE_PLANS.map(({cents})=>[cents,[{},{}]]));
    const panel={querySelector(selector){
        if(selector==='[data-fare-samples]')return caption;
        const cells=rows.get(Number(selector.match(/\d+/)?.[0]));assert.ok(cells,selector);
        return {querySelector:key=>cells[key==='td'?0:1]};
    }};
    return ()=>{
        view.renderFareComparison(panel);
        return {caption:caption.textContent,rows:[...rows.values()].map(pair=>pair.map(cell=>cell.textContent))};
    };
}
async function pricedOrphan(){
    const gameWithOrphan=game({shared:true});await gameWithOrphan.load();
    const id=gameWithOrphan.place();
    gameWithOrphan.start();const tick=gameWithOrphan.tick(50);gameWithOrphan.pause();
    gameWithOrphan.view.observeFareTick(tick);
    const read=fareTable(gameWithOrphan.view),before=read();
    assert.equal(tick.simTime,25800);assert.equal(tick.fareComparison.samples,2625);
    assert.match(before.caption,/^2,625 modeled trip attempts/);
    assert.deepEqual(before.rows,[['15.0%','$9.01'],['13.2%','$15.86'],['10.2%','$24.41']]);
    return {g:gameWithOrphan,id,tick,read,before};
}
test('a genuine preserved NYC comparison returns to Service while paused only on its exact removal receipt',async()=>{
    const {g,id,tick,read,before}=await pricedOrphan();
    const oldService=g.packet('SERVICE_STATE'),beforeRemove=g.audit(),packetCount=g.packets.length;
    g.remove(id);
    assert.match(read().caption,/^Run trains to compare/,'do not immediately inherit app estimates across a layout edit');
    assert.deepEqual(g.packets.slice(packetCount).map(({type})=>type),['SERVICE_STATE','CHECKPOINT']);
    const receipt=g.packet('SERVICE_STATE');
    assert.deepEqual(receipt.retainedFareComparison,{stationId:id,comparison:tick.fareComparison});
    assert.equal(g.audit().riders.length,beforeRemove.riders.length);
    assert.deepEqual(g.audit().fareComparison,tick.fareComparison);
    for(const frame of [oldService,{...receipt,revision:receipt.revision-1},
        {...receipt,retainedFareComparison:{...receipt.retainedFareComparison,stationId:id+1}}]){
        g.view.observeService(frame);assert.match(read().caption,/^Run trains to compare/);
    }
    g.view.observeService(receipt);assert.deepEqual(read(),before);
    assert.equal(g.running(),false);assert.equal(g.audit().clock,25800);assert.equal(g.audit().budget,beforeRemove.budget);
    g.start();const next=g.tick();g.view.observeFareTick(next);
    assert.match(read().caption,/^2,678 modeled trip attempts/);
    g.view.observeService(receipt);assert.match(read().caption,/^2,678 modeled trip attempts/,'an already used receipt cannot rewind the current table');
});
test('ordinary active platform removal really starts over without a retained-fare packet',async()=>{
    const {g,read}=await pricedOrphan();
    const before=g.audit(),p=g.packets.length;g.remove(3);
    const after=g.audit();assert.equal(before.riders.length,391);assert.equal(after.riders.length,0);
    assert.equal(after.clock,before.clock);assert.equal(after.budget,before.budget);assert.equal(after.fareComparison.samples,0);
    const receipt=g.packet('SERVICE_STATE');assert.ok(!Object.hasOwn(receipt,'retainedFareComparison'));
    assert.deepEqual(g.packets.slice(p).map(({type})=>type),['DEMAND_GRID_DATA','NYC_DATA_STATE','SERVICE_STATE','CHECKPOINT']);
    g.view.observeService(receipt);assert.match(read().caption,/^Run trains to compare/);
    g.start();g.view.observeFareTick(g.tick());assert.match(read().caption,/^20 modeled trip attempts/);
});
test('later real fleet, timetable or topology edits cannot rehydrate a comparison from an older removal',async()=>{
    for(const edit of ['fleet','interval','topology']){
        const {g,id,read}=await pricedOrphan();
        g.remove(id);const removal=g.packet('SERVICE_STATE');
        const owned=g.view.lines.features[0];g.view.selectedLineId=owned.id;
        if(edit==='fleet')g.view.changeFleet(owned,1);
        if(edit==='interval')g.view.changeInterval(owned,240);
        if(edit==='topology')g.remove(3);
        const later=g.packet('SERVICE_STATE');assert.notEqual(removal,later,edit);
        if(edit!=='topology')assert.equal(later.revision,removal.revision,edit);
        assert.ok(!Object.hasOwn(later,'retainedFareComparison'),edit);
        assert.equal(g.audit().fareComparison.samples,0,edit);
        g.view.observeService(removal);assert.match(read().caption,/^Run trains to compare/,edit);
        g.view.observeService(later);assert.match(read().caption,/^Run trains to compare/,edit);
        assert.equal(g.audit().clock,25800,edit);assert.equal(g.running(),false,edit);
        g.start();g.view.observeFareTick(g.tick());
        assert.match(read().caption,edit==='topology'?/^20 modeled trip attempts/:/^53 modeled trip attempts/,edit);
    }
});

test('a genuine paid unserved NYC Stop keeps earned comparison samples without adding mapped catchment or requests',async()=>{
    const g=game({shared:true}),quiet=game({shared:true});await g.load();await quiet.load();
    g.start();quiet.start();const beforeTick=g.tick(50);assert.deepEqual(beforeTick,quiet.tick(50));
    g.pause();quiet.pause();g.view.observeFareTick(beforeTick);const before=g.audit(),read=fareTable(g.view),shown=read();
    const [x,y]=g.view.stations.features[2].geometry.coordinates,near=[x+.000048,y+.000036];
    const id=g.place(near),receipt=g.packet('SERVICE_STATE');
    assert.deepEqual(g.commands.map(p=>p.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
    assert.deepEqual(g.commands[0].payload,{cost:25e6});
    assert.equal(g.commands[1].payload.addedStation,id);
    assert.equal(g.audit().budget,before.budget-25e6);assert.equal(g.audit().clock,before.clock);
    assert.deepEqual(g.audit().trains,before.trains);assert.deepEqual(g.audit().riders,before.riders);
    assert.deepEqual(receipt.retainedFareComparison,{stationId:id,comparison:beforeTick.fareComparison,addition:true});
    assert.match(read().caption,/^Run trains to compare/);
    g.view.observeService(receipt,{});assert.match(read().caption,/^Run trains to compare/);
    g.view.observeService(receipt);assert.deepEqual(read(),shown);
    g.start();quiet.start();
    for(let i=1;i<=35;i++){
        const actual=g.tick(),withoutNewStation=quiet.tick();
        assert.deepEqual(compared(actual,id),compared(withoutNewStation,id));
        assert.ok(Math.abs(actual.budget-withoutNewStation.budget+25e6+i*50*12/3600)<.001);
    }
    assert.deepEqual(g.fetches,quiet.fetches);
});

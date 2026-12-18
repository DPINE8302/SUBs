import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {normalizeLayout} from '../scenario-storage.ts';

const url=new URL('../simulation.worker.ts',import.meta.url),src=readFileSync(url,'utf8'),deps={},packed=new Map();
for(const {fileName:name} of ts.preProcessFile(src).importedFiles){
    if(!name.startsWith('.'))continue;
    const path=new URL(name.endsWith('.json')?name:name+'.ts',url);
    deps[name]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const exposure=`self.closingRead=()=>({at:simTime,bank:budget,spend:operatingSpend,paid:fareReceipts,active:Object.keys(allPassengers).map(Number),
    trains:trains.map(t=>({id:t.id,line:t.lineId,position:t.distanceAlongLine,state:t.state,dir:t.direction,pax:t.passengers.map(p=>p.id),
        full:t.passengers.length===t.capacity,denied:t.visitDenied??0,ready:t.state==='dwelling'&&t.dwellTimeRemaining<=12&&!t.terminalBoardingDeferred,
        stop:t.currentStationIndex<0?null:simLines[t.lineId].stationDistances[t.currentStationIndex].id,
        terminal:t.currentStationIndex>=0&&terminalIndex(t,simLines[t.lineId])!==-1})),
    queues:Object.fromEntries(Object.entries(stationQueues).map(([id,q])=>[id,q.map(p=>({id:p.id,ready:p.readyAt}))]))});
self.visitNow=(station,id)=>inspector.events(station).find(e=>e.kind==='departure'&&e.at===simTime&&e.trainId===id);
self.clearPadding=at=>{stationQueues[at]=stationQueues[at].filter(r=>{
    if(r.id<100_000_000)return true;
    delete allPassengers[r.id];return false;
});};
self.padVisit=(at,limit,rider,other)=>{
    const q=stationQueues[at],stamp=simTime+TICK_SECONDS,original=q.find(p=>p.id===rider)??q[0];
    if(rider!==undefined)q.find(p=>p.id===rider).readyAt=stamp;
    if(other!==undefined)q.find(p=>p.id===other).readyAt=stamp+.0001;
    while(q.length<limit){
        const id=100_000_000+q.length,p={...original,id,readyAt:stamp+7200};
        q.push(p);allPassengers[id]=p;
    }
    return {count:q.length,deadline:stamp};
};`;
const code=new vm.Script(ts.transpile(src.replace('function updateTrains()',exposure+'function updateTrains()')
    .replace('optionalQueueReads+=queued;','optionalQueueReads+=queued;self.closeProbe(simTime,t.id,stop,queued,optionalQueueReads,t.visitDenied??0);')
    .replace('fareReceipts+=fare;','fareReceipts+=fare;self.fareProbe(p.id,fare,simTime);')
    .replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));

async function boot(city,{mode='auto',crowd=false}={}){
    const layout=mode==='arl'?arlCorridorLayout():mode==='rush'?rushStarterLayout():city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const line=layout.lines[0];Object.assign(line.properties,{fleet:crowd?1:4,interval:mode==='timed'?120:0});
    if(mode==='shared')layout.lines.push({...line,id:2,properties:{...line.properties,id:2,sharedWith:1,interval:120,fleet:2,cost:0,color:'#C44E25'}});
    if(crowd)for(let id=2;id<=11;id++)layout.lines.push({...line,id,properties:{...line.properties,id,cost:0}});
    const rates=new Map(),optional=[];
    let timer,seed=627,ready,last,service;
    const load=new Promise(resolve=>ready=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='PLACEMAP_DATA'||m.type==='NYC_DATA_STATE'&&m.payload.state==='ready')ready();
        if(m.type==='SERVICE_STATE')service=structuredClone(m);
        if(m.type==='TICK')last=structuredClone(m.payload);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},fetch:async file=>{
        assert.equal(file.protocol,'file:');
        if(!packed.has(file.href))packed.set(file.href,gunzipSync(readFileSync(file)));
        return new Response(packed.get(file.href));
    },closeProbe(at,train,stop,raw,total,deniedBefore){optional.push({at,train,stop,raw,total,deniedBefore});},
      fareProbe(id,fare,at){const parts=rates.get(id)??[];parts.push({fare,at});rates.set(id,parts);}};
    code.runInNewContext({self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const post=(type,payload)=>self.onmessage({data:{type,payload}});
    if(mode==='career')post('SET_CAREER');
    post('SET_CITY',{city});
    if(mode==='arl'||mode==='rush')post('SET_'+mode.toUpperCase(),{enabled:true});
    post('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    post('UPDATE_NETWORK',{...normalizeLayout(layout),revision:1,persist:false});post('GET_DEMAND_GRID');await load;
    return {post,optional,rates,read:()=>structuredClone(self.closingRead()),acks:()=>service,
        departure:(stop,train)=>structuredClone(self.visitNow(stop,train)),pad:(stop,cap,a,b)=>structuredClone(self.padVisit(stop,cap,a,b)),
        clearPadding:stop=>self.clearPadding(stop),
        step(){assert.equal(typeof timer,'function');timer();return last;}};
}
const cases=[
    {city:'bangkok',stop:1,train:4,id:444,afterId:449,leave:25872,atPay:26172,load:200,extra:8,denied:19},
    {city:'new-york',stop:6,train:1,id:41,afterId:1,leave:25608,atPay:25920,load:3,extra:1,denied:0},
];
function unique(w,frame){
    const state=w.read(),membership=Object.values(state.queues).flat().map(p=>p.id).concat(state.trains.flatMap(t=>t.pax));
    assert.equal(new Set(membership).size,membership.length);
    assert.deepEqual(membership.sort((a,b)=>a-b),state.active.sort((a,b)=>a-b));
    assert.ok([...w.rates.values()].every(parts=>parts.length===1),'a completed rider never pays again');
    const near=(a,b)=>assert.ok(Math.abs(a-b)<.001);
    near(frame.fareReceipts,Object.values(frame.lineAccounts).reduce((sum,line)=>sum+line.revenue,0));
    near(frame.operatingSpend,Object.values(frame.lineAccounts).reduce((sum,line)=>sum+line.crew+line.movement,0)+frame.stationOverhead);
}
for(const c of cases)test(c.city+' genuine late-ready rider fills a spare seat at departure, then pays once',async()=>{
    const w=await boot(c.city);w.post('START');let f;
    do{
        f=w.step();unique(w,f);
        if(f.simTime===c.leave-12){
            const p=w.read().queues[c.stop].find(p=>p.id===c.id);
            assert.ok(p&&p.ready<=c.leave);
        }
        if(f.simTime===c.leave){
            const state=w.read(),t=state.trains.find(t=>t.id===c.train);
            assert.equal(t.state,'moving');assert.ok(t.pax.includes(c.id));assert.equal(t.pax.length,c.load);
            assert.equal(t.dir,c.city==='bangkok'?1:-1);
            assert.equal(w.departure(c.stop,c.train).denied,c.denied);
            assert.equal(w.departure(c.stop,c.train).boarded,c.load,'actual departure includes the complete visit count');
            assert.equal(w.rates.has(c.id),false,'boarding is not a fare receipt');
            const sample=w.optional.find(p=>p.at===c.leave&&p.train===c.train);
            assert.ok(sample&&sample.deniedBefore===0&&sample.stop===c.stop);
        }
    }while(f.simTime<28200);
    assert.deepEqual(w.rates.get(c.id),[{fare:.6,at:c.atPay}]);
    assert.equal(f.totalRidership,c.city==='bangkok'?2059:372);
    assert.ok(w.optional.some(p=>p.raw>0));
});
test('raw visit threshold is inclusive; readiness at close boards, one fraction later does not',async()=>{
    for(const c of cases)for(const cap of [2048,2049]){
        const w=await boot(c.city);w.post('START');let f;
        do f=w.step();while(f.simTime<c.leave-12);
        assert.deepEqual(w.pad(c.stop,cap,c.id,c.afterId),{count:cap,deadline:c.leave});
        f=w.step();
        const state=w.read(),t=state.trains.find(t=>t.id===c.train);
        assert.equal(t.state,'moving','over-limit optional work does not stop the existing departure');
        assert.equal(t.pax.includes(c.id),cap===2048);
        assert.ok(state.queues[c.stop].some(p=>p.id===c.afterId),'not yet ready is not boarded');
        const sample=w.optional.find(p=>p.at===c.leave&&p.train===c.train);
        assert.equal(sample?.raw,cap===2048?2048:undefined);
        assert.equal(w.departure(c.stop,c.train).load,cap===2048?c.load:c.load-c.extra);
        assert.equal(w.departure(c.stop,c.train).denied,cap===2048&&c.city==='bangkok'?18:0);
        unique(w,f);
        if(cap===2049){
            w.clearPadding(c.stop);
            let found=false;
            for(let i=0;i<120&&!found;i++){
                f=w.step();found=w.read().trains.some(t=>t.pax.includes(c.id))||w.rates.has(c.id);
            }
            assert.ok(found,'a rider skipped by the optional bound remains available for a real later departure');
            unique(w,f);
        }
    }
});
test('existing booked rider retains their quoted fare when a new fare is applied before close',async()=>{
    for(const c of cases){
        const w=await boot(c.city);w.post('START');let f;
        do f=w.step();while(f.simTime<c.leave-12);
        assert.ok(w.read().queues[c.stop].some(p=>p.id===c.id));
        w.post('SET_FARE',{cents:240});
        f=w.step();assert.equal(f.simTime,c.leave);
        assert.ok(w.read().trains.find(t=>t.id===c.train).pax.includes(c.id));
        assert.equal(w.rates.has(c.id),false);
        do f=w.step();while(f.simTime<28200);
        assert.deepEqual(w.rates.get(c.id),[{fare:.6,at:c.atPay}]);
        assert.ok([...w.rates.values()].some(p=>p[0]?.fare===2.4),'new modeled bookings pay the new fare');
        unique(w,f);
    }
});
test('one real tick admits at most 16,384 optional queue reads across simultaneous independent departures',async()=>{
    const w=await boot('bangkok',{crowd:true});w.post('START');
    let g,side;
    for(let i=0;i<220;i++){
        w.step();const state=w.read(),slots=new Map();
        for(const t of state.trains){
            if(!t.ready||!t.terminal||t.full||t.denied)continue;
            const cohort=slots.get(t.stop)??[];
            cohort.push(t);slots.set(t.stop,cohort);
        }
        const found=[...slots].find(([,ts])=>ts.length>8);
        if(found){[side,g]=found;break;}
    }
    assert.ok(g,'found a genuine many-line wave of simultaneous Auto departures without fake train state');
    const padded=w.pad(side,2048);
    assert.equal(padded.count,2048);
    w.step();const state=w.read(),walk=w.optional.filter(p=>p.at===padded.deadline&&p.stop===side);
    assert.deepEqual(walk.map(x=>x.total),[2048,4096,6144,8192,10240,12288,14336,16384]);
    assert.deepEqual(walk.map(x=>x.train),g.slice(0,8).map(t=>t.id),'stable true current train order');
    for(const t of g){
        assert.equal(state.trains.find(r=>r.id===t.id).state,'moving');
        assert.ok(w.departure(side,t.id), 'over-budget optional exchange never cancels the actual release');
    }
});
test('ordinary Auto↔Timed switching keeps real poses and prior bookings before the next tick',async()=>{
    for(const c of cases){
        const w=await boot(c.city);w.post('START');let f;
        do f=w.step();while(f.simTime<26160);
        w.post('PAUSE');const former=w.read();
        w.post('SET_INTERVAL',{id:1,interval:120,revision:1,request:1});
        assert.deepEqual(w.acks().scheduleAck,{id:1,interval:120,request:1});assert.deepEqual(w.read(),former);
        const fresh=w.optional.length;w.post('START');
        for(let i=0;i<25;i++)f=w.step();
        assert.equal(w.optional.length,fresh,'ordinary timed interval does not do the optional second exchange');
        w.post('PAUSE');const now=w.read();
        w.post('SET_INTERVAL',{id:1,interval:0,revision:1,request:2});
        assert.deepEqual(w.acks().scheduleAck,{id:1,interval:0,request:2});assert.deepEqual(w.read(),now);
        w.post('START');assert.deepEqual(w.read(),now);
        for(let i=0;i<60;i++)f=w.step();
        assert.ok(w.optional.length>fresh);unique(w,f);
    }
});
test('standalone timed, shared, Career and challenges preserve the exact old Worker streams',async()=>{
    const controls=[
        ['bangkok','timed','ef8e76579ecc8f5a40a13f093d3abe83b423fa02c1d136fa9d920c854c51c283'],
        ['new-york','timed','0a8b5f9dd1b0891c4e696e8a65046913a31b2be75d0c8b0d88e2a5327dfc35ae'],
        ['bangkok','shared','1235892ee623f33a8c00db2c44b9ee67951af92be861782b2cdeed2bfc7722a9'],
        ['new-york','shared','b0914fb6a976548d4687bba893f0627d351538d050e294022e76097723f3c66f'],
        ['bangkok','career','1949fc07e0545c050ebeb91070f1f9014dfbc0096197341b0ff8d89e2da9e53b'],
        ['new-york','career','01361ed4a4c38eb9a5679e6f232f8543b00cbb1006b2f4567d5a81c7ca4c62ad'],
        ['bangkok','arl','be940dc3e9f784cc4aef6ab12b00878bc831b8664454dacdc04369bf4ff550fa'],
        ['bangkok','rush','24dbf82ff1f58e70c1709f28273630d5a4b70fcd7775ef9336d337a32bf30cbc'],
    ];
    for(const [city,mode,expected] of controls){
        const w=await boot(city,{mode}),hash=createHash('sha256');w.post('START');
        for(let i=0;i<85;i++)hash.update(JSON.stringify(w.step()));
        assert.equal(w.optional.length,0);
        assert.equal(hash.digest('hex'),expected,city+' '+mode);
    }
});

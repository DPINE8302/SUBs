import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {normalizeLayout} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {serviceLive} from '../atlas-inspector-views.ts';

const url=new URL('../simulation.worker.ts',import.meta.url),src=readFileSync(url,'utf8'),deps={},assets=new Map();
for(const {fileName:name} of ts.preProcessFile(src).importedFiles){
    if(!name.startsWith('.'))continue;
    const path=new URL(name.endsWith('.json')?name:name+'.ts',url);
    deps[name]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const debug=`self.actualTrains=()=>trains.map(t=>({id:t.id,position:t.distanceAlongLine,dir:t.direction,state:t.state,
    retiring:t.retiring,pax:t.passengers.map(p=>p.id)}));self.upcomingAtStop=id=>upcomingAt(simStations[id],true);`;
const code=new vm.Script(ts.transpile(src.replace('function updateNetwork(',debug+'function updateNetwork(')
    .replace('fareReceipts+=fare;','fareReceipts+=fare;self.ticket(p.id,fare,simTime);')
    .replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
async function fixture(city,mode='sandbox'){
    let timer,seed=627,ready,observation,service,tick;
    const pack=new Promise(resolve=>ready=resolve),tickets=new Map(),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='PLACEMAP_DATA'||m.type==='NYC_DATA_STATE'&&m.payload.state==='ready')ready();
        if(m.type==='INSPECTOR_TELEMETRY')observation=structuredClone(m.payload);
        if(m.type==='SERVICE_STATE')service=structuredClone(m);
        if(m.type==='TICK')tick=structuredClone(m.payload);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
    ticket(id,price,at){const fare=tickets.get(id)??[];fare.push({price,at});tickets.set(id,fare);},
    fetch:async path=>{
        assert.equal(path.protocol,'file:');
        if(!assets.has(path.href))assets.set(path.href,gunzipSync(readFileSync(path)));
        return new Response(assets.get(path.href));
    }};
    code.runInNewContext({self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const raw=mode==='arl'?arlCorridorLayout(4,120):mode==='rush'?rushStarterLayout():city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    Object.assign(raw.lines[0].properties,{interval:120,fleet:4});
    const layout=normalizeLayout(raw),send=(type,payload)=>self.onmessage({data:{type,payload}});
    if(mode==='career')send('SET_CAREER');send('SET_CITY',{city});
    if(mode==='rush'||mode==='arl')send('SET_'+mode.toUpperCase(),{enabled:true});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});send('GET_DEMAND_GRID');await pack;send('START');
    const read=()=>structuredClone(self.actualTrains());
    return {layout,send,read,upcoming:id=>structuredClone(self.upcomingAtStop(id).upcoming),tickets,
        card:()=>observation,presence:()=>service.payload[1],ack:()=>service.fleetAck,step(){timer();return tick;}};
}
const markup=(line,owned)=>{const node={dataset:{},innerHTML:''};serviceLive(node,line,{station:String},false,true,owned);return node.innerHTML;};
const strip=line=>({...line,trains:line.trains.map(({withdrawing,...train})=>train)});
for(const city of ['bangkok','new-york'])test(city+' only the actual departing consist is marked; its booked riders still pay once',async()=>{
    const w=await fixture(city);let before;
    for(let i=0;i<180;i++){
        before=w.step();
        if(i>60&&w.read().at(-1)?.state==='moving'&&w.read().at(-1).pax.length>=2)break;
    }
    assert.equal(before.simTime,city==='bangkok'?26040:26400);
    const physical=w.read(),target=physical.find(t=>t.id===4),original=target.pax;
    assert.equal(original.length,city==='bangkok'?54:20);
    const stop=w.layout.stations.find(s=>w.upcoming(s.id).some(p=>p.trainId===4));
    assert.ok(stop,'this train normally has a real pickup estimate');
    w.send('PAUSE');w.send('WATCH_INSPECTOR',{lineId:1});
    const old=w.card().line,normal=markup(old,true);
    const fleet=(count,request)=>w.send('SET_FLEET',{id:1,count,request,revision:1});
    fleet(3,1);
    assert.deepEqual(w.ack(),{id:1,count:3,request:1});
    assert.deepEqual(strip(w.card().line),old,'only a true per-train status changed on this clock');
    assert.deepEqual(w.card().line.trains.filter(t=>t.withdrawing).map(t=>t.id),[4]);
    assert.ok(w.card().line.trains.filter(t=>t.id!==4).every(t=>!Object.hasOwn(t,'withdrawing')));
    const marked=markup(w.card().line,true);
    assert.equal(marked.replace(' · Withdrawing · no new boarding',''),normal);
    assert.equal(markup(w.card().line,false),normal,'an unowned render retains the original row');
    assert.deepEqual(w.read().map(({retiring,...t})=>t),physical.map(({retiring,...t})=>t));
    assert.deepEqual([w.presence().active,w.presence().retiring],[4,1]);
    w.send('WATCH_INSPECTOR',{stationId:stop.id,lineId:1});
    const {readyForService,...normalDiagnostic}=old;
    assert.deepEqual(w.card().line,normalDiagnostic,'combined diagnostic Watch does not own selected-only fields');
    assert.ok(!w.card().station.upcoming.some(p=>p.trainId===4),'withdrawal excludes this train as an existing pickup behavior');
    w.send('WATCH_INSPECTOR',{});assert.equal(w.card().line,null);
    w.send('WATCH_INSPECTOR',{lineId:1});
    assert.equal(markup(w.card().line,true),marked);
    fleet(4,2);assert.deepEqual(w.card().line,old);
    assert.deepEqual(w.read(),physical,'reversing withdrawal retains the same train, riders and pose');
    fleet(3,3);assert.equal(markup(w.card().line,true),marked);
    w.send('START');let prior=before,exit;
    for(let i=0;i<100;i++){
        const f=w.step(),active=w.read().find(t=>t.id===4);
        if(!active){exit=f;break;}
        assert.ok(active.pax.every(id=>original.includes(id)),'the withdrawing train never takes a new rider');
        prior=f;
    }
    assert.equal(exit.simTime,city==='bangkok'?26520:26784);
    assert.deepEqual(w.card().line.trains.map(t=>t.id),[1,2,3]);
    assert.ok(original.every(id=>w.tickets.get(id)?.length===1&&w.tickets.get(id)[0].price===.6));
    const next=w.step();assert.ok(Math.abs(exit.lineAccounts[1].crew-prior.lineAccounts[1].crew-500/300)<1e-7);
    assert.ok(Math.abs(next.lineAccounts[1].crew-exit.lineAccounts[1].crew-375/300)<1e-7);
});
test('existing Career and historical or score modes add no withdrawing row flag',async()=>{
    for(const [city,mode] of [['bangkok','career'],['new-york','career'],['bangkok','arl'],['bangkok','rush']]){
        const w=await fixture(city,mode);for(let i=0;i<60;i++)w.step();
        w.send('PAUSE');w.send('WATCH_INSPECTOR',{lineId:1});
        w.send('SET_FLEET',{id:1,count:3});
        assert.ok(w.read().some(t=>t.retiring),'the legacy Worker really retained a withdrawing train');
        assert.ok(w.card().line.trains.every(t=>!Object.hasOwn(t,'withdrawing')));
        assert.doesNotMatch(markup(w.card().line,true),/Withdrawing/);
    }
});

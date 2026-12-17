import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {rushStarterLayout} from '../rush-advisor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {fundingEarned,normalizeFunding} from '../city-funding.ts';
import {terminalSummary} from '../dispatch-summary.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const observe='self.auditWindow=()=>({trains:trains.map(t=>[t.id,t.passengers.map(p=>p.id)]),'+
    'queues:Object.entries(stationQueues).map(([k,q])=>[k,q.map(p=>p.id)]),cash:[simTime,budget,fareReceipts,servicePayments,operatingSpend]});';
const code=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href))
    .replace('function updateNetwork(',observe+'function updateNetwork('),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});

function fixture(){
    let seed=627,step,latest,ack;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){if(m.type==='TICK')latest=structuredClone(m.payload);
        if(m.type==='SERVICE_STATE')ack=structuredClone(m);
    },setInterval(f){step=f;return 1;},clearInterval(){step=undefined;}};
    vm.runInNewContext(code,{self,Math:math,URL,TextDecoder,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const board=rushStarterLayout(),local=board.lines[0];
    Object.assign(local.properties,{fleet:2,interval:240});
    const express=structuredClone(local);express.id=express.properties.id=2;
    Object.assign(express.properties,{fleet:4,interval:180,sharedWith:1});
    board.lines.push(express);
    send('SET_CITY',{city:'bangkok'});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
    send('UPDATE_NETWORK',{...normalizeLayout(board),revision:11});
    send('GET_DEMAND_GRID');
    send('START');
    return {send,tick:()=>{step();return latest;},tickSnapshot:()=>latest,
        audit:()=>structuredClone(self.auditWindow()),ack:()=>ack};
}

const close=(a,b,tolerance=.00001)=>assert.ok(Math.abs(a-b)<tolerance,`${a} differs from ${b}`);

test('editing while paused with holds reports a new departure window, not a rider or cash reset',()=>{
    const edit=fixture(),control=fixture();
    let start;
    for(let i=0;i<60;i++){start=edit.tick();control.tick();}
    assert.equal(start.simTime,25920);
    assert.equal(start.totalRidership,99);
    assert.equal(start.lineAccounts[2].paidTrips,72);
    close(start.lineAccounts[2].revenue,86.4);
    assert.deepEqual(start.services[2].dispatchReliability,{onTime:6,late:0,canceled:0,lateSeconds:0,pending:2});
    for(const w of [edit,control])w.send('PAUSE');
    const before=edit.audit();
    assert.equal(before.trains.reduce((n,[id,riders])=>n+(id>=3?riders.length:0),0),123);
    edit.send('SET_INTERVAL',{id:2,interval:300,revision:11,request:1});
    const ack=edit.ack();
    assert.deepEqual(ack.scheduleAck,{id:2,interval:300,request:1});
    assert.deepEqual(edit.audit(),before,'the edit stopped old slots without removing passengers or giving/charging money');
    assert.deepEqual(edit.tickSnapshot(),start,'a paused command is not an elapsed simulation tick');
    assert.deepEqual(ack.payload[1],start.services[1],'same peer Service report');
    assert.deepEqual(ack.payload[2].dispatchReliability,{onTime:0,late:0,canceled:0,lateSeconds:0,pending:0});
    assert.equal(terminalSummary(300,ack.payload[2].missed,ack.payload[2].dispatchReliability),
        'Terminal departures under this timetable: 0 on time · 0 released late · 0 canceled · 0 still held.');

    for(const w of [edit,control])w.send('START');
    let changed,unchanged;
    for(let i=0;i<100;i++){changed=edit.tick();unchanged=control.tick();}
    assert.deepEqual([changed.totalRidership,unchanged.totalRidership],[922,1205]);
    assert.deepEqual([changed.services[2].dispatchReliability.onTime,unchanged.services[2].dispatchReliability.onTime],[6,16]);
    for(const end of [changed,unchanged]){
        const accounts=Object.values(end.lineAccounts);
        close(accounts.reduce((n,l)=>n+l.revenue,0),end.fareReceipts);
        close(accounts.reduce((n,l)=>n+l.support,0),end.servicePayments);
        close(accounts.reduce((n,l)=>n+l.movement+l.crew,end.stationOverhead),end.operatingSpend);
        const grants=fundingEarned(normalizeFunding(end.funding))-fundingEarned(normalizeFunding(start.funding));
        const operating=(end.fareReceipts-start.fareReceipts)+(end.servicePayments-start.servicePayments)-(end.operatingSpend-start.operatingSpend);
        close(end.budget-start.budget,operating+grants,.001);
    }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const code=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const a=[100.5304,13.7443],b=[100.5409,13.7502],mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
const base={stations:coords.map((p,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates:p},properties:{id:i+1,name:'S'+(i+1)}})),
    lines:[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},properties:{id,interval:120,fleet:2,...(id===2?{sharedWith:1}:{})}}))};

function sandboxOffPeak(){
    let seed=627,callback,lastTick;
    const snapshots=[],math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='TICK')lastTick=structuredClone(m.payload);
        if(m.type==='SERVICE_STATE')snapshots.push(structuredClone(m));
    },setInterval(f){callback=f;return 1;},clearInterval(){callback=undefined;}};
    vm.runInNewContext(code,{self,Math:math,URL,TextDecoder,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const tick=()=>{callback();return lastTick;};
    send('SET_CITY',{city:'bangkok'});
    send('RESTORE_PROGRESS',{simTime:79204,budget:5e9});
    send('UPDATE_NETWORK',{...structuredClone(base),revision:7});
    send('GET_DEMAND_GRID');
    send('START');
    for(let n=0;n<11;n++)tick();
    send('PAUSE');
    return {send,tick,snapshots,last:()=>lastTick};
}

test('off-peak schedule ack carries an exact request and does not change the actual dispatch rules',()=>{
    const change=sandboxOffPeak(),control=sandboxOffPeak();
    const before=change.last();
    assert.equal(before.simTime,79336);
    assert.equal(before.services[2].dispatchReliability.pending,2);
    assert.equal(before.services[2].dispatchReliability.canceled,0);
    assert.equal(before.services[2].missed,2,'legacy missed count includes still-held slots');
    const initial=change.snapshots.at(-1);
    assert.equal(initial.revision,7);
    assert.ok(!initial.scheduleAck);
    change.send('SET_INTERVAL',{id:2,interval:240,request:1,revision:7});
    const accepted=change.snapshots.at(-1);
    assert.equal(accepted.revision,7);
    assert.deepEqual(accepted.scheduleAck,{id:2,request:1,interval:240});
    assert.deepEqual(accepted.payload[1],before.services[1],'the peer local schedule and completed outcomes are untouched');
    assert.equal(accepted.payload[2].dispatchReliability.pending,0);
    assert.equal(accepted.payload[2].dispatchReliability.canceled,0);
    assert.equal(accepted.payload[2].recent.length,0);
    for(const w of [change,control])w.send('START');
    let oldFirst,newFirst;
    for(let n=0;n<20;n++){
        const old=control.tick(),next=change.tick();
        oldFirst??=old.services[2].recent[0];
        newFirst??=next.services[2].recent[0];
    }
    assert.deepEqual([oldFirst.scheduledAt,oldFirst.at],[79324,79360]);
    assert.deepEqual([newFirst.scheduledAt,newFirst.at],[79444,79444]);
});

test('latest acknowledgement cannot be superseded by a previous interval, ordinary tick, or same-ID replacement',()=>{
    const w=sandboxOffPeak(),feedback=createServiceScheduleFeedback();
    assert.equal(feedback.observe(7,7),true);
    const away=feedback.begin(7,2,240);
    const back=feedback.begin(7,2,120);
    assert.equal(feedback.state(7,2),'schedule-pending');
    assert.equal(feedback.state(7,1),'current');
    w.send('SET_INTERVAL',away);
    const stale=w.snapshots.at(-1);
    w.send('SET_INTERVAL',back);
    const exact=w.snapshots.at(-1);
    assert.equal(feedback.observe(stale.revision,7,stale.scheduleAck),true);
    assert.equal(feedback.observe(7,7),true);
    assert.equal(feedback.observe(7,7,{id:2,interval:120,request:away.request}),true);
    assert.equal(feedback.state(7,2),'schedule-pending');
    assert.equal(feedback.observe(exact.revision,7,exact.scheduleAck),true);
    assert.equal(feedback.state(7,2),'current');
    assert.equal(exact.payload[2].dispatchReliability.pending,0);
    assert.equal(exact.payload[2].dispatchReliability.canceled,0);
    assert.equal(exact.payload[2].recent.length,0);

    const inFlight=feedback.begin(7,2,240),newBoard=structuredClone(base);
    newBoard.lines[1].properties.interval=300;
    w.send('UPDATE_NETWORK',{...newBoard,revision:8});
    const replacement=w.snapshots.at(-1);
    assert.equal(replacement.revision,8);
    assert.equal(feedback.state(8,2),'layout-pending');
    assert.equal(feedback.observe(7,8,exact.scheduleAck),false);
    w.send('SET_INTERVAL',inFlight);
    assert.equal(w.snapshots.at(-1),replacement,'obsolete same-ID command cannot touch the replacement');
    assert.equal(feedback.observe(replacement.revision,8,replacement.scheduleAck),true);
    assert.equal(feedback.state(8,2),'current');
    w.send('SET_INTERVAL',{id:2,interval:120});
    const legacy=w.snapshots.at(-1);
    assert.equal(legacy.revision,8);
    assert.equal(legacy.scheduleAck,undefined,'legacy callers still work without minting acknowledgements');
});

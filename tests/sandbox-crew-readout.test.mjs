import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {normalizeLayout} from '../scenario-storage.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {sandboxCrewReadout} from '../sandbox-crew-readout.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const code=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});

function sandboxFixture(){
    let seed=627,timer,last,service;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='TICK')last=structuredClone(m.payload);
        if(m.type==='SERVICE_STATE')service=structuredClone(m.payload);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    vm.runInNewContext(code,{self,Math:math,URL,TextDecoder,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const board=rushStarterLayout(),base=board.lines[0];
    Object.assign(base.properties,{fleet:2,interval:240});
    const express=structuredClone(base);express.id=express.properties.id=2;
    Object.assign(express.properties,{fleet:4,interval:180,sharedWith:1});
    board.lines.push(express);
    send('SET_CITY',{city:'bangkok'});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
    send('UPDATE_NETWORK',{...normalizeLayout(board),revision:1});
    send('GET_DEMAND_GRID');
    send('START');
    return {send,latestService:()=>service,step:()=>{timer();return last;}};
}

test('Sandbox distinguishes planned crew reductions from actual billed withdrawal on a shared express',()=>{
    const op=sandboxFixture(),before=Array.from({length:30},()=>op.step()).at(-1);
    assert.equal(before.simTime,25560);
    assert.equal(before.trains.features.find(t=>t.properties.id===6).properties.loadFactor,23/200);
    op.send('SET_FLEET',{id:2,count:3});
    const pending=op.latestService()[2];
    assert.equal(pending.active,4);
    assert.equal(pending.retiring,1);
    assert.deepEqual(sandboxCrewReadout(1,1,pending),{
        rate:'$500',message:'Withdrawing trains finish carrying riders and still count toward crew costs until they leave at a terminal.',
    });
    const next=op.step();
    assert.ok(Math.abs((next.lineAccounts[2].crew-before.lineAccounts[2].crew)*3600/12-500)<1e-8);
    assert.equal(next.services[2].retiring,1);
    assert.equal(sandboxCrewReadout(2,1,pending).rate,'—','stale counts do not masquerade as the new layout');
    assert.equal(sandboxCrewReadout(1,1,undefined).rate,'—','missing counts are not zero trains');
    assert.equal(sandboxCrewReadout(1,1,{active:0,retiring:0}).rate,'$0','a confirmed zero really is zero');
    let settled;
    for(let remaining=100;remaining>0;remaining--){const v=op.step();if(v.services[2].retiring===0){settled=v;break;}}
    assert.ok(settled);
    assert.equal(settled.simTime,25800);
    assert.equal(settled.services[2].active,3);
    assert.ok(!settled.trains.features.some(t=>t.properties.id===6));
    const after=op.step();
    assert.ok(Math.abs((after.lineAccounts[2].crew-settled.lineAccounts[2].crew)*3600/12-375)<1e-8);
    assert.deepEqual(sandboxCrewReadout(1,1,after.services[2]),{rate:'$375',message:''});
    assert.equal(sandboxCrewReadout(1,1,after.services[1]).rate,'$250','local crew is counted separately');
});

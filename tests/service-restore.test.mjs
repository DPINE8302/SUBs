import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {loadDraft,saveDraft} from '../scenario-storage.ts';

const source=new URL('../simulation.worker.ts',import.meta.url);
const script=readFileSync(source,'utf8');
const imports=new Map();
for(const {fileName} of ts.preProcessFile(script).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',source);
    imports.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const compiled=ts.transpile(script.replaceAll('import.meta.url',JSON.stringify(source.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
});

async function openNewWorker(progress,network,seed=627){
    let rng=seed,callback,settle;
    const latest=new Map(),math=Object.create(Math);
    math.random=()=>((rng=(Math.imul(1664525,rng)+1013904223)>>>0)/4294967296);
    const demand=new Promise(resolve=>settle=resolve);
    const packs=new Set(['nyc-ground-alternatives.json.gz','nyc-corridor-job-pairs-2024.json.gz']);
    const self={
        postMessage(message){
            latest.set(message.type,message.payload);
            if(message.type==='NYC_DATA_STATE')settle(message.payload);
        },
        setInterval(fn){callback=fn;return 1;},
        clearInterval(){callback=undefined;},
        async fetch(url){
            assert.ok(packs.has(url.pathname.split('/').at(-1)),'only packaged test city data may be read');
            return new Response(readFileSync(url));
        }
    };
    vm.runInNewContext(compiled,{exports:{},require:name=>imports.get(name),self,URL,Math:math,Response,Blob,TextDecoder,DecompressionStream});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'new-york'});
    send('GET_DEMAND_GRID');
    const ready=await demand;
    assert.deepEqual({...ready},{state:'ready',jobs:124492,extended:false});
    send('RESTORE_PROGRESS',progress);
    send('UPDATE_NETWORK',{...network,revision:2,persist:false});
    return {send,tick:()=>callback(),checkpoint:()=>latest.get('CHECKPOINT').progress,latest:type=>latest.get(type)};
}

test('the mapped NYC L restores its debt and clock into a fresh worker and earns fares again',async()=>{
    const network=nycCorridorLayout();
    const first=await openNewWorker({simTime:25200,budget:-2_674_120.75},network);
    first.send('START');
    for(let i=0;i<100;i++)first.tick();
    const previous=first.latest('TICK');assert.ok(previous.totalRidership>0);assert.ok(previous.budget<0);
    first.send('PAUSE');
    const checkpoint=first.checkpoint();
    const records=new Map();
    const store={getItem:key=>records.get(key)??null,setItem:(key,value)=>records.set(key,value)};
    saveDraft(store,network,checkpoint,123456);
    const saved=loadDraft(store);
    assert.deepEqual(saved.layout,network);assert.equal(saved.progress.budget,checkpoint.budget);
    assert.equal(saved.progress.simTime,26400);
    const resumed=await openNewWorker(saved.progress,saved.layout);
    const restored=resumed.checkpoint();
    assert.equal(restored.budget,checkpoint.budget,'reload must not clear debt or charge construction twice');
    assert.equal(restored.simTime,checkpoint.simTime,'clock remains paused until Run');
    assert.equal(resumed.latest('SERVICE_STATE')[1].active,3);
    resumed.send('START');resumed.tick();
    const firstTick=resumed.latest('TICK');assert.equal(firstTick.simTime,checkpoint.simTime+12);
    assert.equal(firstTick.totalRidership,0,'prior trips and trains are not carried in this checkpoint format');
    assert.equal(Object.keys(firstTick.stationQueues).length,6);
    for(let i=1;i<200;i++)resumed.tick();
    const continued=resumed.latest('TICK');
    assert.equal(continued.simTime,28800);assert.ok(continued.totalRidership>=10);assert.ok(continued.fareReceipts>0);
    assert.equal(continued.nycDemand.mappedAlternatives,true);
    console.log(JSON.stringify({stops:network.stations.length,vertices:network.lines[0].geometry.coordinates.length,
        pausedAt:checkpoint.simTime,debtBeforeAndAfterRestore:restored.budget,
        arrivalsBefore:previous.totalRidership,arrivalsNewSession:continued.totalRidership,
        newFareReceipts:Math.round(continued.fareReceipts*100)/100,endedAt:continued.simTime}));
});

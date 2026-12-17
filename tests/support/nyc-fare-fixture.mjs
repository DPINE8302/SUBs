import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout,nycSixLayout} from '../../nyc-corridor.ts';

const url=new URL('../../simulation.worker.ts',import.meta.url),raw=readFileSync(url,'utf8'),deps=new Map(),assets=new Map();
for(const {fileName:n} of ts.preProcessFile(raw).importedFiles){
    if(!n.startsWith('.'))continue;
    const u=new URL(n.endsWith('.json')?n:n+'.ts',url);
    deps.set(n,await import(u.href,u.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
export function compileNycFareWorker(source=raw){
    return new vm.Script(ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(url.href)),
        {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
}
const active=compileNycFareWorker();
export async function nycFareTrial({config='base',career=false,offline=false,observeScoring=false,script=active}={}){
    const extended=config==='extended',pack=extended?306779:124492;
    let timer,settle,seed=627,scored=0,withRail=0,latest;
    const ready=new Promise(resolve=>settle=resolve),events=[],checkpoints={};
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={
        setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
        postMessage(m){
            const copy=structuredClone(m);events.push(copy);
            if(m.type==='TICK')latest=copy.payload;
            if(m.type==='NYC_DATA_STATE'&&(m.payload.jobs===pack||m.payload.state==='unavailable'))settle(copy.payload);
        },
        async fetch(u){
            assert.equal(u.protocol,'file:');assert.match(u.pathname,/nyc-(?:l-6-|corridor-)?(?:job-pairs-2024|ground-alternatives)\.json\.gz$/);
            if(offline)return {ok:false};
            if(!assets.has(u.href))assets.set(u.href,gunzipSync(readFileSync(u)));
            const bytes=assets.get(u.href);
            return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
        },
    };
    const require=n=>{
        const exports=deps.get(n);
        if(!observeScoring||n!=='./sandbox-demand')return exports;
        return {...exports,sandboxMode(...args){scored++;if(args[2]?.legs.length)withRail++;return exports.sandboxMode(...args);}};
    };
    script.runInNewContext({self,Math:math,TextDecoder,Response,Blob,URL,DecompressionStream,exports:{},require});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const network=nycCorridorLayout();
    if(extended){const six=nycSixLayout(7,2);network.stations.push(...six.stations);network.lines.push(...six.lines);}
    if(career)send('SET_CAREER');
    send('SET_CITY',{city:'new-york'});
    send('RESTORE_PROGRESS',{simTime:25400,budget:career?3e9:5e9,fareCents:extended?60:120});
    send('UPDATE_NETWORK',{...network,revision:1,persist:false});
    send('GET_DEMAND_GRID');
    const state=await ready;
    assert.equal(state.state,offline?'unavailable':'ready');
    send('START');
    const cpu=process.cpuUsage(),start=performance.now(),ticks=extended?150:135;
    for(let n=1;n<=ticks;n++){
        timer();
        if(n===1||n===50||n===75||n===90||n===91)checkpoints[n]=latest;
        if(n===(extended?75:50)){
            send('PAUSE');send('SET_FARE',{cents:240});send('START');
        }
        if(!extended&&n===90){
            send('PAUSE');send('SET_INTERVAL',{id:1,interval:0,request:1,revision:1});send('START');
        }
    }
    const wall=performance.now()-start,{user,system}=process.cpuUsage(cpu);
    send('PAUSE');
    return {events,final:latest,checkpoints,state,scoring:{scored,withRail},cost:{wall,cpu:(user+system)/1e3},ticks};
}

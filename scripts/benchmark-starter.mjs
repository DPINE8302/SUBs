import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {readOperatingWindow,projectOperations} from '../operating-lab.ts';
const wp=new URL('../simulation.worker.ts',import.meta.url),code=readFileSync(wp,'utf8');
const deps={};
for(const {fileName} of ts.preProcessFile(code).importedFiles){if(!fileName.startsWith('.'))continue;
 const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',wp);const mod=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
 deps[fileName]=mod;
}
const js=ts.transpile(code.replaceAll('import.meta.url',JSON.stringify(wp.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const coords=[[100.5018,13.7445],[100.5292,13.7324],[100.5445,13.7258]];
export async function captureRun({fleet=2,layout='through',fare=120,seed=627,hour=0,ticks=300,interval=0,career=false}={}){
 let rng=seed, tick, last, readyOK,packsLoaded;
 const math=Object.create(Math);math.random=()=>((rng=(Math.imul(1664525,rng)+1013904223)>>>0)/4294967296);
 const ready=new Promise(resolve=>readyOK=resolve);
 const self={postMessage:(m)=>{if(m.type==='PLACEMAP_DATA'){packsLoaded=m.payload.footprints.length;readyOK();}if(m.type==='TICK')last=m.payload;},setInterval:(f)=>(tick=f,1),clearInterval:()=>{},fetch:async url=>new Response(gunzipSync(readFileSync(url)))};
 vm.runInNewContext(js,{URL,Math:math,self,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
 const send=(type,payload)=>self.onmessage({data:{type,payload}});
 if(career)send('SET_CAREER');
 send('GET_DEMAND_GRID');
 await Promise.race([ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Packaged real map data never loaded')),12000).unref())]);
 const points=coords.map((coordinates,i)=>({id:i+1,type:'Feature',geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Demo '+i}}));
 const segments=layout==='none'?[]:layout==='through'?[coords]:[coords.slice(0,2),coords.slice(1,3)];
 const lines=segments.map((coordinates,i)=>({id:i+1,type:'Feature',geometry:{type:'LineString',coordinates},properties:{id:i+1,color:'#444',fleet,interval}}));
 send('UPDATE_NETWORK',{lines,stations:points,revision:1});
 send('RESTORE_PROGRESS',{simTime:3600*hour,budget:career?3e9:5e9,fareCents:fare});
 send('START');let first=0;
 for(let i=0;i<ticks;i++){tick();if(last.totalRidership&&!first)first=i+1;}
 const t=last;
 const w=readOperatingWindow({simTime:3600*hour,totalRidership:0,fareReceipts:0,servicePayments:0,operatingSpend:0,stationOverhead:0},t);
 return {sampledFootprints:packsLoaded,window:w,representative365:career?null:projectOperations(w,365),layout,fleet:segments.length*fleet,hour,fare:career?300:fare,ticks,first,transfers:t.transfersDelivered,arrivals:t.totalRidership,ticket:t.fareReceipts,support:t.servicePayments,opex:t.operatingSpend,net:t.fareReceipts+t.servicePayments-t.operatingSpend,grants:t.funding,budget:t.budget};
}
if(process.argv[1]===new URL(import.meta.url).pathname){
 const rows=[];
 for(const hour of [0,7])for(const [layout,fleet] of [['none',0],['split',2],['split',4],['split',8],['through',3]]) {
   const r=await captureRun({layout,fleet,hour});rows.push({hour,layout,trains:r.fleet,arrivals:r.arrivals,firstFareSec:r.first*12,
       fares:r.window.fareCents/100,contracts:r.window.contractCents/100,costs:r.window.costCents/100,
       net:r.window.operatingNetCents/100,projectedNet365:r.representative365.operations/100});
 }
 console.table(rows);
}

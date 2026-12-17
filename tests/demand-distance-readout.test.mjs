import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url), raw=readFileSync(workerUrl,'utf8'), deps={};
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=app.indexOf('function renderDemandDetailsPanel('), end=app.indexOf('function formatJourneyTime(',start);
assert.ok(start>=0&&end>start);
const render=ts.transpile(app.slice(start,end),{target:ts.ScriptTarget.ES2022});
test('Bangkok demand shows geometric proximity, never an invented walk duration',{timeout:10000},async()=>{
    const pending=new Map(), layout=blueCorridorLayout();
    const self={postMessage(m){pending.get(m.type)?.(m.payload);},
        async fetch(u){assert.equal(u.protocol,'file:');return new Response(gunzipSync(readFileSync(u)));}};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const request=(type,result,payload)=>new Promise(resolve=>{pending.set(result,resolve);send(type,payload);});
    send('SET_CITY',{city:'bangkok'});send('UPDATE_NETWORK',{revision:1,...layout,persist:false});
    const panel={innerHTML:''};
    const ctx={demandDetailsPanel:panel,NYC_MODE:false,escapeHtml:String,formatNumber:String,
        WALK_SPEED_MPS:1.4,formatTime:n=>Math.round(n/60)+'m',POPULATION_YEAR:2024,BMA_POPULATION_SOURCE:'https://example.invalid/'};
    vm.runInNewContext(render,ctx);
    const destination=[100.494692,13.7443341];
    for(const [i,[origin,expected,distance,actualWalk]] of [
        [[100.491,13.743],'0.43',425.476,2853.222],
        [[100.495,13.743],'0.15',152.030,176.022],
        [[100.494,13.743],'0.17',166.111,null],
    ].entries()){
        const details=await request('GET_DEMAND_DETAILS','DEMAND_DETAILS_RESULT',{coords:origin});
        const stop=details.nearbyStations.find(s=>s.name==='BL31 Sanam Chai');assert.ok(stop);
        assert.ok(Math.abs(stop.distance-distance)<0.001);
        const {walk}=await request('PLAN_FULL_WALK','FULL_WALK_RESULT',{origin,destination,request:i+1});
        if(actualWalk===null)assert.equal(walk.state,'disconnected');
        else {assert.equal(walk.state,'routed');assert.ok(Math.abs(walk.meters-actualWalk)<0.001);}
        ctx.renderDemandDetailsPanel(details);
        const labels=[...panel.innerHTML.matchAll(/<span>🚉 ([^<]+)<\/span>\s*<span>([^<]+)<\/span>/g)];
        assert.deepEqual(labels.map(m=>m[1]),Array.from(details.nearbyStations,s=>s.name));
        assert.equal(labels.find(m=>m[1]===stop.name)?.[2],expected+' km straight-line');
        assert.doesNotMatch(panel.innerHTML,/\d+m walk/);
    }
});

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
test('Bangkok demand labels baseline scores and geometric proximity, never a forecast or walk duration',{timeout:10000},async()=>{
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

    await request('GET_DEMAND_GRID','PLACEMAP_DATA');
    const sample=[100.482798,13.757865];
    const ready=await request('GET_DEMAND_DETAILS','DEMAND_DETAILS_RESULT',{coords:sample,sampleCoords:sample});
    assert.deepEqual(Array.from(ready.hourlyDistribution),[6,6,22,62,83,46,40,55,92,68,31,9]);
    ctx.renderDemandDetailsPanel(ready);
    const populated=panel.innerHTML;
    assert.match(populated,/Baseline demand only\. These scores are not trip counts or live service forecasts\./);
    assert.match(populated,/<h3>Bangkok Noi<\/h3>/);
    assert.match(populated,/Mapped road: .*Arun Ammarin/);
    assert.match(populated,/BMA statistics, table 3-1/);
    assert.match(populated,/Baseline demand score<\/span><strong>520<\/strong>/);
    assert.match(populated,/First peak window starts<\/span><strong>16:00<\/strong>/);
    assert.match(populated,/<h4>Relative demand by time of day<\/h4>/);
    assert.deepEqual([...populated.matchAll(/class="bar-wrapper" title="(\d\d):00"/g)].map(m=>m[1]),
        ['00','02','04','06','08','10','12','14','16','18','20','22']);
    assert.doesNotMatch(populated,/Modeled departures|Modeled trips per day/);

    ctx.renderDemandDetailsPanel({...ready,hourlyDistribution:[0,0,1,1,2,0,0,0,2,0,0,0]});
    assert.match(panel.innerHTML,/First peak window starts<\/span><strong>08:00<\/strong>/);

    const outside=[101,14];
    const zero=await request('GET_DEMAND_DETAILS','DEMAND_DETAILS_RESULT',{coords:outside,sampleCoords:outside});
    assert.deepEqual(Array.from(zero.hourlyDistribution),Array(12).fill(0));
    ctx.renderDemandDetailsPanel(zero);
    assert.match(panel.innerHTML,/<h3>Demand point<\/h3>/);
    assert.match(panel.innerHTML,/No BMA district population for this point\./);
    assert.match(panel.innerHTML,/Tap a demand circle for estimated local trips\./);
    assert.doesNotMatch(panel.innerHTML,/Baseline demand score|First peak window starts|Relative demand by time of day/);
});

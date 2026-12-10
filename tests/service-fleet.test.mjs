import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as service from '../service-fleet.ts';
import * as routing from '../transit-routing.ts';
import {normalizeLayout} from '../scenario-storage.ts';
const a=[100.5304,13.7443],b=[100.5409,13.7502];
const stations=[a,b].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Stop '+i}}));
const lines=[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:[a,b]},properties:{id:1}}];
const workerSrc=ts.transpile(readFileSync(new URL('../simulation.worker.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function harness() {
    const messages=[];
    let tick;
    const self={postMessage:msg=>messages.push(msg),setInterval:fn=>(tick=fn,1),clearInterval:()=>{tick=null}};
    vm.runInNewContext(workerSrc,{self,exports:{},require:(name)=>name.includes("transit-routing")?routing:service});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const last=(type)=>messages.findLast(m=>m.type===type)?.payload;
    send('UPDATE_NETWORK',{lines,stations,revision:1});
    return {send,last,tick:()=>tick()};
}
test('a route fleet defaults for old saves and persists valid dispatch sizes',()=>{
    assert.equal(normalizeLayout({lines,stations}).lines[0].properties.fleet,4);
    const line={...lines[0],properties:{...lines[0].properties,fleet:7}};
    assert.equal(normalizeLayout({lines:[line],stations}).lines[0].properties.fleet,7);
    assert.equal(service.fleetSize(1e8),4);
    assert.ok(service.estimatedHeadway(2000,2,6)<service.estimatedHeadway(2000,2,3));
});
test('worker dispatch and terminal withdrawal update actual fleet without resetting time',()=>{
    const w=harness();
    assert.equal(w.last('SERVICE_STATE')[1].active,4);
    w.send('START');w.tick();
    const firstTime=w.last('TICK').simTime;
    w.send('SET_FLEET',{id:1,count:6});
    assert.equal(w.last('SERVICE_STATE')[1].active,6);
    w.tick();
    assert.equal(w.last('TICK').trains.features.length,6);
    w.send('SET_FLEET',{id:1,count:2});
    assert.equal(w.last('SERVICE_STATE')[1].retiring,4);
    for(let i=0;i<60;i++)w.tick();
    assert.equal(w.last('TICK').trains.features.length,2);
    assert.ok(w.last('TICK').simTime>firstTime);
});
test('six dispatched trains charge more than four in the same sim tick',()=>{
    const x=harness(),y=harness();
    y.send('SET_FLEET',{id:1,count:6});
    for(const w of [x,y]){w.send('START');w.tick();}
    assert.ok(x.last('TICK').budget-y.last('TICK').budget>=2*service.TRAIN_CREW_PER_HOUR*12/3600);
});

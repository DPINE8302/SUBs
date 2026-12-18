import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {renderCohortInspector} from '../atlas-inspector-views.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const file=name=>new URL('../'+name,import.meta.url);
const app=readFileSync(file('index.tsx'),'utf8');
const a=app.indexOf('let cohortRequest=0;'),b=app.indexOf('function renderDemandDetailsPanel(',a);
assert.ok(a>=0&&b>a);
assert.match(app, /else if\(type==='NYC_COHORT_RESULT'\)\{\s*receiveNycCohort\(payload\);/);
const viewSource=ts.transpile(app.slice(a,b)+'\nglobalThis.controller={requestCohort,receiveNycCohort};',{
    target:ts.ScriptTarget.ES2022
});
const url=file('simulation.worker.ts'),worker=readFileSync(url,'utf8'),dependencies={};
for(const {fileName} of ts.preProcessFile(worker).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const dep=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',url);
    dependencies[fileName]=await import(dep.href,dep.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const workerSource=ts.transpile(worker.replaceAll('import.meta.url',JSON.stringify(url.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
});

test('a mounted Census estimate shows the Worker clock that evaluated its unchanged model', {timeout:10000},async()=>{
    const ready=Promise.withResolvers(),wire=[],packets=new Map();
    let timer,seed=627;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},postMessage(m){
        packets.set(m.type,structuredClone(m.payload));
        if(m.scheduleAck)packets.set('scheduleAck',structuredClone(m.scheduleAck));
        if(m.type==='NYC_DATA_STATE'&&m.payload.state==='ready')ready.resolve(m.payload);
    },async fetch(source){assert.equal(source.protocol,'file:');return new Response(readFileSync(source));}};
    vm.runInNewContext(workerSource,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>dependencies[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const result=()=>packets.get('NYC_COHORT_RESULT');
    const brooklyn=[-73.9433572,40.7123628];
    const layout=nycCorridorLayout();
    send('SET_CITY',{city:'new-york'});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    send('GET_NYC_COHORT',{coords:brooklyn,request:51});
    const early=result();
    assert.deepEqual(early,{request:51,cohort:null},'no clock is invented before base demand exists');
    send('GET_DEMAND_GRID');
    assert.equal((await ready.promise).jobs,124492);
    assert.equal(packets.get('DEMAND_GRID_DATA').features.length,151);
    send('SET_INTERVAL',{id:1,interval:480,request:1,revision:1});
    assert.deepEqual(packets.get('scheduleAck'),{id:1,request:1,interval:480});
    send('START');
    const nodes=new Map(),overlays=[];
    const pane={innerHTML:'',querySelector(s){
        if(s==='[data-cohort-mode=car]')return {click(){overlays.push('car');}};
        if(!nodes.has(s))nodes.set(s,{});
        return nodes.get(s);
    },querySelectorAll:()=>[]};
    const ctx={simulationRevision:1,NYC_MODE:true,panelOpen:true,leftPanelMode:'demand-details',
        simulationProgress:{simTime:25200},renderCohortInspector,drawCohortOverlay(){},eraseCohortOverlay(){},
        demandDetailsPanel:pane,simulationWorker:{postMessage(m){const wireItem=structuredClone(m);wire.push(wireItem);send(m.type,m.payload);}}};
    vm.runInNewContext(viewSource,ctx);
    const {requestCohort,receiveNycCohort}=ctx.controller;
    const move=n=>{for(let i=0;i<n;i++)timer();ctx.simulationProgress=packets.get('TICK');};
    const clock=/data-cohort-as-of>Estimate as of ([\d:]+) \(game time\)\./;
    const renderedAt=()=>pane.innerHTML.match(clock)?.[1];
    requestCohort(brooklyn);
    const old=result();
    assert.deepEqual([old.request,old.revision,old.plannedAt],[1,1,25200]);
    assert.deepEqual([old.cohort.home.id,old.cohort.work.id,old.cohort.jobs],['36047049500','36061010100',31]);
    assert.equal(old.cohort.modeled.percentages.rail.toFixed(1),'22.6');
    assert.equal(Math.round(old.cohort.railSeconds/60),45);
    move(10);
    assert.equal(ctx.simulationProgress.simTime,25320);
    assert.equal(wire.length,1,'clock movement does not refresh the estimate');
    receiveNycCohort(old);
    assert.equal(renderedAt(),'07:00:00','a delayed current-request receipt keeps the actual evaluation clock');
    assert.match(pane.innerHTML,/<span>Transit estimate<\/span><strong>45 min/);
    assert.match(pane.innerHTML,/Projection for this estimate’s network and fares, not surveyed mode shares/);
    assert.doesNotMatch(pane.innerHTML,/Projection under the current network and fares/);

    requestCohort(brooklyn);
    const fresh=result();
    assert.deepEqual([fresh.request,fresh.revision,fresh.plannedAt],[2,1,25320]);
    assert.equal(fresh.cohort.modeled.percentages.rail.toFixed(1),'12.9');
    assert.equal(Math.round(fresh.cohort.railSeconds/60),51);
    for(const field of ['home','work','jobs','origin','destination','driveMeters','driveSeconds'])
        assert.deepEqual(fresh.cohort[field],old.cohort[field],field);
    receiveNycCohort(fresh);
    assert.equal(renderedAt(),'07:02:00');
    assert.match(pane.innerHTML,/<span>Transit estimate<\/span><strong>51 min/);
    const freshHtml=pane.innerHTML;
    move(3);
    assert.equal(pane.innerHTML,freshHtml);
    assert.equal(wire.length,2);
    assert.deepEqual(overlays,['car','car'],'keep the ordinary existing overlay behavior once per acceptance');
    receiveNycCohort(old);
    receiveNycCohort({...fresh,revision:2});
    ctx.leftPanelMode='construction';receiveNycCohort(fresh);ctx.leftPanelMode='demand-details';
    ctx.panelOpen=false;receiveNycCohort(fresh);ctx.panelOpen=true;
    ctx.NYC_MODE=false;receiveNycCohort(fresh);ctx.NYC_MODE=true;
    send('PAUSE');
    send('UPDATE_NETWORK',{...layout,revision:2,persist:false});
    ctx.simulationRevision=2;receiveNycCohort(fresh);
    assert.equal(pane.innerHTML,freshHtml,'foreign request, view, city and topology never repaint the pane');
    assert.equal(overlays.length,2);

    requestCohort(brooklyn);
    const current=result();
    assert.equal(current.revision,2);
    const {revision,plannedAt,...legacy}=current;
    receiveNycCohort({...legacy,plannedAt});
    assert.equal(renderedAt(),undefined,'legacy results are not dated even if an uncorrelated clock is present');
    assert.match(pane.innerHTML,/Projection under the current network and fares/);
    assert.match(pane.innerHTML,/<h3>Commute details<\/h3>/);
    receiveNycCohort({...early,request:current.request});
    assert.equal(renderedAt(),undefined);
    assert.match(pane.innerHTML,/Select a New York Census demand point/);
});

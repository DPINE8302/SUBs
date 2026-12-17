import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {CORRIDOR, RUSH_COHORT, RUSH_BUDGET,RUSH_START,RUSH_END,TRAIN_PURCHASE, finishedRun,
    rushCapitalAfterBuild,rushOpeningProgress,rushObservedOperations,rushReport,rushDifference,rushShareText,tripFor} from '../rush-hour.ts';
import {SIMULATION_STEP_SECONDS} from '../simulation-clock.ts';

const worker=new URL('../simulation.worker.ts',import.meta.url);
const source=readFileSync(worker,'utf8');
const deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const file=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',worker);
    deps[fileName]=await import(file.href,file.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const code=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(worker.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
});
const coords=CORRIDOR.map(s=>s.coords);
const stations=CORRIDOR.map(s=>({id:s.id,type:'Feature',geometry:{type:'Point',coordinates:s.coords},properties:{id:s.id,name:s.name,cost:0}}));
function workerFixture(){
    let tick,last,doneTick;
    // Rush Hour must not depend on ambient stochastic demand or incidents.
    const math=Object.create(Math);math.random=()=>{throw Error('Unexpected random draw in Rush Hour');};
    const self={postMessage(m){if(m.type==='TICK')last=m.payload;},
        setInterval(f){tick=f;return 1;},clearInterval(){doneTick=true;}};
    vm.runInNewContext(code,{URL,Math:math,self,TextDecoder,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    return (fleet,interval,opening,pauseAt=0)=>{
        doneTick=false;
        const lines=[{id:1,type:'Feature',geometry:{type:'LineString',coordinates:coords},
            properties:{id:1,fleet,interval,cost:0,color:'#007b6b'}}];
        send('SET_RUSH',{enabled:true});send('RESTORE_PROGRESS',rushOpeningProgress(opening));
        send('UPDATE_NETWORK',{lines,stations,revision:1,persist:false});
        send('START');
        for(let n=0;n<(RUSH_END-RUSH_START)/SIMULATION_STEP_SECONDS;n++){
            if(n===pauseAt&&pauseAt){send('PAUSE');doneTick=false;send('START');}
            tick();
        }
        assert.equal(last.simTime,RUSH_END);assert.equal(doneTick,true);
        const score={...last.rush};assert.equal(score.rail+score.car+score.walk,RUSH_COHORT);
        const plan={fleet,interval,opening};
        const saved=finishedRun(score,plan);
        assert.ok(saved);
        return {score,budget:last.budget,saved,review:rushReport(score,last.budget),
            operations:rushObservedOperations(interval,last.services[1].missed,last.fareReceipts,last.operatingSpend)};
    };
}
test('retry resets the same worker, clock, costs and 500 trips; pausing does not change the result',()=>{
    const capture=workerFixture(),opening=rushCapitalAfterBuild(RUSH_BUDGET,TRAIN_PURCHASE);
    const first=capture(2,360,opening),replay=capture(2,360,opening,30);
    assert.equal(opening,54_000_000);
    assert.notEqual(first.budget,opening,'finished cash is not the next opening budget');
    assert.deepEqual(replay,first);
    assert.deepEqual(rushDifference(first.saved,replay.saved),{arrivals:0,railPoints:0,avoidedCarTrips:0});
});
test('different plans yield interpretable actual-worker choices and outcomes, with the same cohort',()=>{
    const capture=workerFixture();
    const starter=capture(1,360,RUSH_BUDGET);
    const shorter=capture(1,180,RUSH_BUDGET);
    const extra=capture(2,360,rushCapitalAfterBuild(RUSH_BUDGET,TRAIN_PURCHASE));
    console.log(JSON.stringify({starter,shorter,extra}));
    assert.equal(shorter.score.arrived,starter.score.arrived,'one train cannot serve more riders merely by asking for shorter slots');
    assert.equal(shorter.score.rail,starter.score.rail);
    assert.equal(starter.score.passed,false);
    assert.equal(extra.score.passed,true);
    assert.ok(extra.score.arrived>starter.score.arrived);
    assert.equal(starter.operations.scheduled,10);
    assert.equal(extra.operations.scheduled,10);
    assert.ok(starter.operations.missed>extra.operations.missed);
    assert.notEqual(starter.operations.netCents,0);
    assert.equal(starter.operations.netCents,starter.operations.fareCents-starter.operations.costCents);
    assert.ok(Math.abs((starter.budget-RUSH_BUDGET)*100-starter.operations.netCents)<1);
    assert.equal(starter.review.passed,starter.score.passed);
    assert.equal(extra.review.passed,extra.score.passed);
    assert.deepEqual(tripFor(0),tripFor(0));
    assert.notEqual(tripFor(0).salt,tripFor(1).salt);
});
test('rounded percentages never turn a missed target into a displayed pass; negative cash is independent',()=>{
    const input={rail:299,car:188,walk:13,arrived:210,done:true,passed:false};
    assert.equal(rushShareText(input),'59.8%');
    assert.deepEqual(rushReport(input,10).checks,{arrivals:true,railShare:false,budget:true});
    const negative=rushReport({...input,rail:300,car:187},-.04);
    assert.deepEqual(negative.checks,{arrivals:true,railShare:true,budget:false});
    assert.equal(negative.passed,false);
    assert.equal(rushShareText({...input,rail:0,car:0,walk:0}),'—');
    assert.equal(finishedRun({...input,rail:300}),null);
    assert.equal(finishedRun(input,{fleet:99,interval:NaN,opening:-1}).plan,undefined);
    assert.equal(rushCapitalAfterBuild(1400,-2),1400);
    assert.deepEqual(rushOpeningProgress(5_000_000),{simTime:RUSH_START,budget:5_000_000});
});

test('debrief only attributes a result to one changed setting when setup evidence supports it',async()=>{
    const {rushNetworkKey,rushComparison}=await import('../rush-hour.ts');
    const capture=workerFixture(),before=capture(1,360,RUSH_BUDGET),after=capture(2,360,RUSH_BUDGET-TRAIN_PURCHASE);
    const workyard={stations,lines:[{id:1,geometry:{coordinates:coords},properties:{fleet:1,interval:360}}]};
    const network=rushNetworkKey(workyard);
    const next=structuredClone(workyard);next.lines[0].properties.fleet=2;
    assert.equal(rushNetworkKey(next),network);
    const a=finishedRun(before.score,{...before.saved.plan,network},before.operations);
    const b=finishedRun(after.score,{...after.saved.plan,network},after.operations);
    assert.deepEqual(finishedRun(JSON.parse(JSON.stringify(a))),a,'local baseline survives persistence without inventing derived totals');
    const compare=rushComparison(a,b);
    assert.equal(compare.kind,'fleet');assert.equal(compare.first.served,5);assert.equal(compare.current.served,10);
    assert.equal(rushComparison(before.saved,b).kind,'unknown');
    assert.equal(rushComparison(a,a).kind,'repeat');
    assert.equal(rushComparison(a,{...a,plan:{...a.plan,interval:180}}).kind,'slots');
    assert.equal(rushComparison(a,{...b,plan:{...b.plan,interval:180}}).kind,'mixed');
    assert.equal(rushComparison(a,{...b,plan:{...b.plan,opening:100}}).kind,'mixed');
    next.lines[0].geometry.coordinates[1]=[100.55,13.722];
    assert.notEqual(rushNetworkKey(next),network);
    assert.equal(rushComparison(a,{...b,plan:{...b.plan,network:rushNetworkKey(next)}}).kind,'network');
    assert.ok(!finishedRun({...a,operations:{...a.operations,costCents:-1}}).operations);
});

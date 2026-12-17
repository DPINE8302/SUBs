import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {CORRIDOR, RUSH_COHORT, RUSH_BUDGET,RUSH_START,RUSH_END,TRAIN_PURCHASE, finishedRun,
    rushCapitalAfterBuild,rushOpeningProgress,rushObservedOperations,rushReport,rushDifference,rushShareText,rushNetworkKey,tripFor} from '../rush-hour.ts';
import {SIMULATION_STEP_SECONDS} from '../simulation-clock.ts';
import {adviseRush,rushStarterLayout,previewRushSetup,RUSH_TRIALS,rushStudyMatched} from '../rush-advisor.ts';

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

test('all displayed trial numbers match current worker, and advice respects remaining cash and one-change experiment',()=>{
    const capture=workerFixture();
    const network=rushNetworkKey(rushStarterLayout());
    const observe=(fleet,interval,opening)=>{
        const v=capture(fleet,interval,opening);
        const plan={fleet,interval,opening,network};
        return {v,plan,coach:adviseRush(v.score,plan,v.operations)};
    };
    // Exactly the data shown in the comparison leaflet, not a separately inferred prediction.
    for(const t of RUSH_TRIALS){
        const {v}=observe(t.fleet,t.interval,RUSH_BUDGET-(t.fleet-1)*TRAIN_PURCHASE);
        assert.deepEqual({arrived:v.score.arrived,rail:v.score.rail,
            served:v.operations.served,scheduled:v.operations.scheduled,netCents:v.operations.netCents},
        {arrived:t.arrived,rail:t.rail,served:t.served,scheduled:t.scheduled,netCents:t.netCents});
    }
    const little=observe(1,360,TRAIN_PURCHASE+170.76);
    assert.equal(little.coach.kind,'reserve');assert.equal(little.coach.deficitCents,1);
    assert.equal(observe(1,360,TRAIN_PURCHASE+170.765).coach.kind,'reserve');
    const can=observe(1,360,TRAIN_PURCHASE+170.78);
    assert.equal(can.coach.kind,'fleet');assert.equal(can.coach.recommended.closingCents,1);
    assert.equal(can.coach.recommended.capital,18_000_000);
    assert.equal(can.coach.recommended.trial.fleet,2);assert.equal(can.coach.recommended.trial.interval,360);
    const more=observe(2,180,RUSH_BUDGET-TRAIN_PURCHASE);
    assert.equal(more.coach.kind,'economy');assert.equal(more.coach.recommended.trial.fleet,2);
    assert.equal(more.coach.recommended.trial.interval,360);assert.equal(more.coach.recommended.capital,0);
    assert.equal(more.coach.recommended.trial.netCents-more.v.operations.netCents,2008);
    assert.equal(observe(2,360,RUSH_BUDGET-TRAIN_PURCHASE).coach.kind,'efficient');
    assert.equal(adviseRush({...more.v.score,arrived:more.v.score.arrived-1},more.plan,more.v.operations).kind,'unverified');
    assert.equal(adviseRush(more.v.score,{...more.plan,network:'v1-unmatched'},more.v.operations).kind,'unverified');
    assert.equal(adviseRush(more.v.score,more.plan,{...more.v.operations,netCents:0}).kind,'unverified');
});

test('first-run card changes with the operator’s choice but distinguishes requested slots from arrivals',()=>{
    const capture=workerFixture(),network=rushNetworkKey(rushStarterLayout());
    const original={fleet:1,interval:360,opening:RUSH_BUDGET,network};
    const initial=previewRushSetup(original),shorter=previewRushSetup({...original,interval:180});
    assert.equal(initial.clearsTargets,false);
    assert.equal(initial.trial.served,5);assert.equal(initial.trial.scheduled,10);
    assert.equal(shorter.trial.served,6);assert.equal(shorter.trial.scheduled,22);
    assert.equal(initial.trial.arrived,shorter.trial.arrived);
    assert.equal(initial.alternative.fleet,1);assert.equal(initial.capital,0);
    assert.equal(shorter.alternative.fleet,2);assert.equal(shorter.capital,TRAIN_PURCHASE);
    assert.equal(shorter.alternativeClosingCents,(RUSH_BUDGET-TRAIN_PURCHASE)*100-19085);
    const purchased=previewRushSetup({...original,fleet:2,opening:RUSH_BUDGET-TRAIN_PURCHASE});
    assert.equal(purchased.clearsTargets,true);
    assert.equal(purchased.closingCents,5_399_982_923,'do not subtract an existing train purchase again');
    assert.equal(previewRushSetup({...original,fleet:2,opening:0}).clearsTargets,false);
    assert.equal(previewRushSetup({...original,interval:120}),null);
    assert.equal(previewRushSetup({...original,network:'edited'}),null);
    const outcome=capture(1,180,RUSH_BUDGET);
    assert.equal(rushStudyMatched(shorter,outcome.score,outcome.operations,outcome.budget),true);
    assert.equal(rushStudyMatched(initial,outcome.score,outcome.operations,outcome.budget),false,'same arrivals are not proof of the same trial');
    assert.equal(rushStudyMatched(shorter,{...outcome.score,done:false},outcome.operations,outcome.budget),false);
});

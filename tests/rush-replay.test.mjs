import test from 'node:test';
import assert from 'node:assert/strict';
import {CORRIDOR, RUSH_COHORT, RUSH_BUDGET,RUSH_START,RUSH_END,TRAIN_PURCHASE, finishedRun,
    rushCapitalAfterBuild,rushOpeningProgress,rushObservedOperations,rushReport,rushDifference,rushShareText,rushNetworkKey,tripFor} from '../rush-hour.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';
import {runRushSweep,bentRushLayout,twoStopRushLayout} from '../scripts/benchmark-rush-boundary.mjs';
import {adviseRush,rushStarterLayout,previewRushSetup,RUSH_TRIALS,BEST_STARTER_RUSH_TRIAL,rushStudyMatched} from '../rush-advisor.ts';

const coords=CORRIDOR.map(s=>s.coords);
const stations=rushStarterLayout().stations;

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
    assert.equal(rushComparison({...before.saved,plan:{...before.saved.plan,network:undefined}},b).kind,'unknown');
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
    assert.equal(more.coach.recommended.trial.interval,300);assert.equal(more.coach.recommended.capital,0);
    assert.equal(more.coach.recommended.trial.netCents-more.v.operations.netCents,12860);
    assert.equal(observe(2,300,RUSH_BUDGET-TRAIN_PURCHASE).coach.kind,'efficient');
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

test('best closing cash comes from the full default sweep, never from imported geometry or unfunded reserve',()=>{
    const {rows,passes,cheapest}=runRushSweep(),trial=BEST_STARTER_RUSH_TRIAL;
    assert.equal(rows.length,40);
    assert.ok(!rows.some(row=>row.fleet===1&&row.passed));
    assert.ok(!rows.some(row=>row.fleet===5&&row.passed),'four paid upgrades leave no operating reserve');
    assert.equal(cheapest.fleet,trial.fleet);assert.equal(cheapest.interval,trial.interval);
    assert.equal(cheapest.arrivals,448);assert.equal(cheapest.rail,448);
    assert.equal(cheapest.netCents,-6225);assert.equal(cheapest.closingCents,5_399_993_774);
    assert.ok(passes[0].closingCents>passes[1].closingCents);
    const capture=workerFixture(),edit=bentRushLayout(),opening=RUSH_BUDGET-TRAIN_PURCHASE;
    const edited=capture(2,300,opening,0,edit);
    assert.equal(edited.score.arrived,425);assert.equal(edited.operations.netCents,-7356);assert.equal(edited.score.passed,true);
    assert.equal(previewRushSetup(edited.saved.plan),null);
    assert.deepEqual(adviseRush(edited.score,edited.saved.plan,edited.operations),{kind:'unverified',reason:'layout'});
    const twoStop=capture(2,300,opening,0,twoStopRushLayout());
    assert.equal(twoStop.score.arrived,425);assert.equal(twoStop.operations.served,14);
    assert.equal(twoStop.operations.netCents,-18658);assert.equal(twoStop.score.passed,true);
    assert.deepEqual(adviseRush(twoStop.score,twoStop.saved.plan,twoStop.operations),{kind:'unverified',reason:'layout'});
    assert.equal(previewRushSetup(twoStop.saved.plan),null);
    const funded=capture(2,300,opening),broke=capture(2,300,0);
    assert.equal(funded.score.arrived,broke.score.arrived);
    assert.deepEqual(broke.review.checks,{arrivals:true,railShare:true,budget:false});
    assert.equal(adviseRush(broke.score,broke.saved.plan,broke.operations).kind,'reserve');
    const price=capture(1,300,TRAIN_PURCHASE-1);
    assert.equal(adviseRush(price.score,price.saved.plan,price.operations).priceShortCents,100);
    const reserve=capture(1,300,TRAIN_PURCHASE+60);
    const advice=adviseRush(reserve.score,reserve.saved.plan,reserve.operations);
    assert.equal(advice.priceShortCents,0);assert.equal(advice.deficitCents,226);
});

test('coverage trace explains the measured edit, but no other setup or aggregate gets attributed',async()=>{
    const {benchmarkRushCoverage}=await import('../scripts/benchmark-rush-coverage.mjs');
    const {RUSH_COVERAGE_CASE,matchedRushCoverage}=await import('../rush-coverage.ts');
    const measured=benchmarkRushCoverage();
    assert.deepEqual(measured.report,RUSH_COVERAGE_CASE);
    assert.equal(measured.switched,23);
    assert.equal(measured.retainedRailPaths,23,'less convenient access is not no rail path');
    assert.equal(measured.otherModeSwitches,0);
    assert.ok(measured.exactAccessSeconds>1610&&measured.exactAccessSeconds<1611);
    assert.deepEqual(matchedRushCoverage(measured.first,measured.current),RUSH_COVERAGE_CASE);
    assert.equal(matchedRushCoverage(measured.first,measured.first),null);
    assert.equal(matchedRushCoverage(measured.current,measured.first),null);
    assert.equal(matchedRushCoverage(measured.first,{...measured.current,plan:{...measured.current.plan,opening:0}}),null);
    assert.equal(matchedRushCoverage(measured.first,{...measured.current,operations:undefined}),null);
    assert.equal(matchedRushCoverage(measured.first,{...measured.current,arrived:426}),null);
    assert.equal(matchedRushCoverage(measured.first,{...measured.current,plan:{...measured.current.plan,network:'v1-unrelated'}}),null);
    const failed=workerFixture()(2,600,RUSH_BUDGET-TRAIN_PURCHASE,0,twoStopRushLayout());
    assert.equal(failed.score.arrived,63);
    assert.deepEqual(failed.review.checks,{arrivals:false,railShare:false,budget:true});
    assert.equal(matchedRushCoverage(measured.first,finishedRun(failed.score,failed.saved.plan,failed.operations)),null);

});

test('Rush recovery separates frequency from coverage when every requested slot ran but a ridership goal failed',async()=>{
    const {RUSH_FREQUENCY_RECOVERY,rushFrequencyRecovery,rushFrequencyMessage}=await import('../rush-recovery.ts');
    const run=workerFixture({captureChoices:true}),opening=RUSH_BUDGET-TRAIN_PURCHASE;
    const summarize=r=>({arrived:r.score.arrived,rail:r.score.rail,car:r.score.car,walk:r.score.walk,
        scheduled:r.operations.scheduled,served:r.operations.served,netCents:r.operations.netCents});
    for(const item of RUSH_FREQUENCY_RECOVERY){
        const layout=item.corridor==='original'?rushStarterLayout():twoStopRushLayout();
        const fail=run(2,item.interval,opening,0,layout),pass=run(2,360,opening,0,layout),p=fail.saved.plan;
        assert.deepEqual(summarize(fail),item.failed);
        assert.deepEqual(summarize(pass),item.replay);
        assert.deepEqual(fail.review.checks,{arrivals:item.interval===480,railShare:false,budget:true});
        assert.deepEqual(pass.review.checks,{arrivals:true,railShare:true,budget:true});
        assert.deepEqual({...p,interval:360},pass.saved.plan);
        assert.deepEqual(fail.choices.map(x=>[x.index,x.salt,x.railPath]),pass.choices.map(x=>[x.index,x.salt,x.railPath]),
            'each of the same 500 trips retained the exact same rail path or lacks one in both runs');
        const selected=rushFrequencyRecovery(fail.score,p,fail.operations,fail.budget);
        assert.equal(selected,item);
        const copy=rushFrequencyMessage(selected);
        assert.match(copy,new RegExp(`All ${item.failed.served} requested departures ran`));
        assert.match(copy,item.interval===480?/arrival goal was met, but 50.8% chose rail/:/Only (0|63) arrived on time/);
        assert.ok(copy.includes('Choose Set up another run, then Every 6 min under Terminal departures.'));
        assert.equal(copy.includes('River interchange still removed'),item.corridor==='without-river');
        assert.equal(rushFrequencyRecovery(pass.score,pass.saved.plan,pass.operations,pass.budget),null);
        assert.equal(rushFrequencyRecovery({...fail.score,done:false},p,fail.operations,fail.budget),null);
        assert.equal(rushFrequencyRecovery(fail.score,{...p,opening:0},fail.operations,fail.budget),null);
        assert.equal(rushFrequencyRecovery(fail.score,{...p,network:'v1-unrelated'},fail.operations,fail.budget),null);
        assert.equal(rushFrequencyRecovery(fail.score,p,{...fail.operations,served:0},fail.budget),null);
        assert.equal(rushFrequencyRecovery(fail.score,p,fail.operations,-1),null);
    }
    const edited=run(2,480,opening,0,twoStopRushLayout());
    assert.equal(edited.score.passed,true,'the eight-minute setting is not universally bad');
    assert.equal(rushFrequencyRecovery(edited.score,edited.saved.plan,edited.operations,edited.budget),null);
});

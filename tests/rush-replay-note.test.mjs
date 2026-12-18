import test from 'node:test';
import assert from 'node:assert/strict';
import {preparedRushReplayNote} from '../rush-replay-note.ts';
import {adviseRush} from '../rush-advisor.ts';
import {twoStopRushLayout} from '../rush-coverage.ts';
import {finishedRun,rushComparison,RUSH_BUDGET,TRAIN_PURCHASE} from '../rush-hour.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

const snapshot=outcome=>finishedRun(outcome.score,outcome.saved.plan,outcome.operations);

test('editing the prepared trip does not keep a false ready message, and the tested choice stays recoverable',()=>{
    const run=workerFixture(),baseline=run(1,360,RUSH_BUDGET);
    const next=adviseRush(baseline.score,baseline.saved.plan,baseline.operations);
    assert.equal(next.kind,'fleet');
    const ready=run(2,360,RUSH_BUDGET-TRAIN_PURCHASE),edited=run(2,600,RUSH_BUDGET-TRAIN_PURCHASE);
    const prepared={kind:next.kind,plan:ready.saved.plan};
    assert.equal(baseline.score.arrived,147);
    assert.equal(ready.score.arrived,440);
    assert.equal(ready.score.passed,true);
    assert.deepEqual([edited.score.arrived,edited.score.rail,edited.score.passed],[0,0,false]);
    assert.equal(rushComparison(snapshot(baseline),snapshot(ready)).kind,'fleet');
    assert.equal(rushComparison(snapshot(baseline),snapshot(edited)).kind,'mixed');
    assert.match(preparedRushReplayNote(prepared,ready.saved.plan),/Train purchased.*2 trains · Every 6 min/);
    const hint=preparedRushReplayNote(prepared,edited.saved.plan);
    assert.match(hint,/changed to Every 10 min/);
    assert.match(hint,/set Terminal departures to Every 6 min/);
    const restored={...edited.saved.plan,interval:360};
    assert.equal(preparedRushReplayNote(prepared,restored),preparedRushReplayNote(prepared,ready.saved.plan));
    assert.equal(run(restored.fleet,restored.interval,restored.opening).score.arrived,440);
    const noRiver=run(2,360,RUSH_BUDGET-TRAIN_PURCHASE,0,twoStopRushLayout());
    assert.equal(noRiver.score.arrived,425);
    assert.equal(rushComparison(snapshot(baseline),snapshot(noRiver)).kind,'network');
    for(const plan of [undefined,{...restored,opening:restored.opening-TRAIN_PURCHASE},
        {...restored,fleet:3},noRiver.saved.plan]){
        const status=preparedRushReplayNote(prepared,plan);
        assert.match(status,/no longer matches the tested replay/);
        assert.doesNotMatch(status,/Train purchased|To restore/);
    }
});

test('changing fleet or funds after preparing the tested timetable does not imply the five-minute plan still qualifies',()=>{
    const run=workerFixture(),opening=RUSH_BUDGET-TRAIN_PURCHASE;
    const original=run(2,180,opening);
    const advice=adviseRush(original.score,original.saved.plan,original.operations);
    assert.equal(advice.kind,'economy');
    const ready=run(2,300,opening);
    const prepared={kind:advice.kind,plan:ready.saved.plan};
    assert.match(preparedRushReplayNote(prepared,ready.saved.plan),/Tested replay ready: 2 trains · Every 5 min/);
    assert.doesNotMatch(preparedRushReplayNote(prepared,ready.saved.plan),/purchased/);
    const afterBuy=run(3,300,opening-TRAIN_PURCHASE);
    assert.match(preparedRushReplayNote(prepared,afterBuy.saved.plan),/no longer matches/);
    assert.equal(rushComparison(snapshot(original),snapshot(afterBuy)).kind,'mixed');
});

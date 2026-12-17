import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyRush,rushEmptyReserveGap,rushOpeningProgress,rushCapitalAfterBuild,RUSH_BUDGET,RUSH_START,TRAIN_PURCHASE} from '../rush-hour.ts';
import {adviseRush} from '../rush-advisor.ts';
import {INTERVAL_OPTIONS} from '../service-fleet.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

test('ordinary manual purchases can leave zero opening cash; reset and retry have different meanings',()=>{
    const run=workerFixture(),opening=[1,2,3,4].reduce(balance=>rushCapitalAfterBuild(balance,TRAIN_PURCHASE),RUSH_BUDGET);
    assert.equal(opening,0);
    const first=run(5,360,opening);
    assert.deepEqual(first.review.checks,{arrivals:true,railShare:true,budget:false});
    assert.equal(first.score.arrived,440);
    assert.equal(adviseRush(first.score,first.saved.plan,first.operations).kind,'unverified');
    assert.equal(Math.round(rushEmptyReserveGap(first.score,first.saved.plan,first.budget)*100),38952);
    assert.deepEqual(rushOpeningProgress(first.saved.plan.opening),{simTime:RUSH_START,budget:0});
    const repeat=run(5,360,first.saved.plan.opening);
    assert.deepEqual(repeat,first);
    assert.ok(INTERVAL_OPTIONS.every(interval=>run(5,interval,opening).budget<0));
    const reset=run(1,360,RUSH_BUDGET);
    assert.equal(reset.review.checks.budget,true);
    assert.equal(reset.saved.plan.opening,RUSH_BUDGET);
    assert.equal(rushEmptyReserveGap(reset.score,reset.saved.plan,reset.budget),null);

    const misses=run(5,600,opening);
    assert.deepEqual(misses.review.checks,{arrivals:false,railShare:false,budget:false});
    assert.equal(rushEmptyReserveGap(misses.score,misses.saved.plan,misses.budget),null);
    assert.equal(rushEmptyReserveGap(emptyRush(),first.saved.plan,first.budget),null);
    assert.equal(rushEmptyReserveGap(first.score,{...first.saved.plan,opening:10},first.budget),null);
    assert.equal(rushEmptyReserveGap(first.score,undefined,first.budget),null);
});

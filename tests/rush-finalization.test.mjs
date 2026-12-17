import test from 'node:test';
import assert from 'node:assert/strict';
import {RUSH_BUDGET,RUSH_END,TRAIN_PURCHASE,emptyRush,rushResultArrived} from '../rush-hour.ts';
import {adviseRush,rushStarterLayout} from '../rush-advisor.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

test('a late local Pause does not discard the final Rush result; Sandbox inputs cannot bias a replay',()=>{
    const run=workerFixture({captureChoices:true}),opening=RUSH_BUDGET-TRAIN_PURCHASE;
    const first=run(2,180,opening);
    const replay=run(2,180,opening,174,rushStarterLayout(),{
        beforeRush:[['SET_RUSH',{enabled:false}],['SET_FARE',{cents:60}],['GET_DEMAND_GRID',{}]],
        restoredFields:{fareCents:240,funding:{arrivals:999,transfers:999},simTime:RUSH_END},
        whilePaused:[['SET_FARE',{cents:240}]],
    });
    assert.deepEqual(replay,first,'same actual choices, arrivals, budget and slot ledger after the last-tick resume');
    let frontScore={...replay.score,done:false};
    // The worker emitted its real 07:35 result. The main-thread Pause click
    // can run before the queued message: the old UI gate skipped recording.
    const isPlaying=false;
    assert.equal(replay.score.done&&isPlaying,false);
    const process=next=>{const capture=rushResultArrived(true,frontScore,next);frontScore=next;return capture;};
    assert.equal(process(frontScore),false);
    assert.equal(process(replay.score),true);
    assert.equal(process(replay.score),false,'duplicated final delivery cannot consume the first-run comparison twice');
    assert.equal(rushResultArrived(false,emptyRush(),replay.score),false,'setup reset is not a live attempt');
    assert.equal(adviseRush(replay.score,replay.saved.plan,replay.operations).kind,'economy');
});

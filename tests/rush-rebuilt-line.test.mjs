import test from 'node:test';
import assert from 'node:assert/strict';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';
import {adviseRush,previewRushSetup,rushStarterLayout} from '../rush-advisor.ts';
import {twoStopRushLayout} from '../rush-coverage.ts';
import {finishedRun,RUSH_START,rushChallengeLine,rushComparison,rushNetworkKey,rushOpeningProgress} from '../rush-hour.ts';

const finished=(run,lineId)=>finishedRun(run.score,{...run.saved.plan,lineId},run.operations);

test('a sole rebuilt line retains its own slots and controlled replay, without acquiring starter advice',()=>{
    const board=twoStopRushLayout(),line=board.lines[0];
    line.id=line.properties.id=2;
    line.properties.fleet=2;
    line.properties.interval=360;
    assert.equal(rushChallengeLine(board.lines),line);
    const edited=structuredClone(board);
    edited.lines[0].properties.interval=480;
    assert.equal(rushNetworkKey(board),rushNetworkKey(edited));
    const run=workerFixture({captureChoices:true}),first=run(2,360,28e6,0,board),next=run(2,480,28e6,0,edited);
    assert.ok(first.score.passed&&next.score.passed);
    assert.deepEqual([first.score.arrived,first.score.rail,first.operations.served,first.operations.scheduled,first.operations.netCents],
        [425,425,10,10,-13628]);
    assert.deepEqual([next.score.arrived,next.score.rail,next.operations.served,next.operations.scheduled,next.operations.netCents],
        [316,316,8,8,-16789]);
    assert.deepEqual(first.choices.map(({index,from,to,salt})=>[index,from,to,salt]),next.choices.map(({index,from,to,salt})=>[index,from,to,salt]));
    assert.deepEqual(rushOpeningProgress(first.saved.plan.opening),{simTime:RUSH_START,budget:28e6});
    const stored=JSON.parse(JSON.stringify(finished(first,2)));
    assert.equal(stored.plan.lineId,undefined,'live line id does not change the persisted plan schema');
    assert.deepEqual(finishedRun(stored),stored);
    const comparison=rushComparison(finishedRun(stored),finished(next,2));
    assert.equal(comparison.kind,'slots');
    assert.equal(comparison.first.served,10);
    assert.equal(comparison.current.served,8);
    assert.equal(previewRushSetup(next.saved.plan),null);
    assert.deepEqual(adviseRush(next.score,next.saved.plan,next.operations),{kind:'unverified',reason:'layout'});
});

test('starter identity and saved evidence are stable, but multiple replacement lines are not silently assigned',()=>{
    const starter=rushStarterLayout();
    assert.equal(rushNetworkKey(starter),'v1-beabb4d58f5a81c3','legacy starter fingerprint and calibration remain intact');
    const run=workerFixture()(2,360,54e6,0,starter);
    const earlier=finishedRun(JSON.parse(JSON.stringify(finishedRun(run.score,run.saved.plan,run.operations))));
    assert.equal(rushComparison(earlier,finished(run,1)).kind,'repeat');
    assert.equal(adviseRush(run.score,earlier.plan,earlier.operations).kind,'economy');
    const a=structuredClone(starter.lines[0]),b=structuredClone(starter.lines[0]);
    a.id=a.properties.id=2;b.id=b.properties.id=3;
    assert.equal(rushChallengeLine([]),undefined);
    assert.equal(rushChallengeLine([a,b]),undefined);
    assert.equal(rushChallengeLine([b,starter.lines[0],a]),starter.lines[0]);
    const multi={...starter,lines:[a,b]};
    const before=rushNetworkKey(multi);multi.lines[1].properties.interval=480;
    assert.notEqual(rushNetworkKey(multi),before,'do not erase untracked service changes from a multi-line fingerprint');
});

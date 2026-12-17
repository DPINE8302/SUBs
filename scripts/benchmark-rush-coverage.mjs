// Observe calls to the real worker's planner. The observer delegates to the
// original trip generator and mode-choice function and never changes returns.
import assert from 'node:assert/strict';
import {CORRIDOR, RUSH_BUDGET, RUSH_COHORT, TRAIN_PURCHASE, finishedRun} from '../rush-hour.ts';
import {twoStopRushLayout} from '../rush-coverage.ts';
import {workerFixture} from './rush-worker-fixture.mjs';

export function benchmarkRushCoverage(){
    const run=workerFixture({captureChoices:true}),opening=RUSH_BUDGET-TRAIN_PURCHASE;
    const original=run(2,300,opening),noRiver=run(2,300,opening,0,twoStopRushLayout());
    const directions={toSathon:{changed:0,total:0},fromSathon:{changed:0,total:0}};
    const switched=[],unchanged={otherTrips:0,modeSwitches:0,linkedRailPaths:0};
    const at=(xy,index)=>xy.every((n,j)=>n===CORRIDOR[index].coords[j]);
    assert.equal(original.choices.length,RUSH_COHORT);assert.equal(noRiver.choices.length,RUSH_COHORT);
    for(let i=0;i<RUSH_COHORT;i++){
        const before=original.choices[i],after=noRiver.choices[i];
        assert.equal(before.index,i);assert.equal(after.index,i);
        assert.deepEqual([before.from,before.to,before.salt],[after.from,after.to,after.salt]);
        if(at(before.from,1)&&at(before.to,2))directions.toSathon.total++;
        else if(at(before.from,2)&&at(before.to,1))directions.fromSathon.total++;
        else {unchanged.otherTrips++;if(before.mode!==after.mode)unchanged.modeSwitches++;continue;}
        if(before.mode===after.mode)continue;
        assert.equal(before.mode,'rail');assert.equal(after.mode,'car');
        if(at(before.from,1)){
            directions.toSathon.changed++;
            assert.deepEqual(before.railPath,[[2,3]]);assert.deepEqual(after.railPath,[[1,3]]);
        }else{
            directions.fromSathon.changed++;
            assert.deepEqual(before.railPath,[[3,2]]);assert.deepEqual(after.railPath,[[3,1]]);
        }
        if(after.railPath.length)unchanged.linkedRailPaths++;
        switched.push(after.access-before.access);
    }
    assert.ok(switched.length>0);
    assert.ok(switched.every(n=>Math.abs(n-switched[0])<.001),'report a single duration only if all switched sample routes match');
    const observe=r=>({arrived:r.score.arrived,rail:r.score.rail,car:r.score.car,walk:r.score.walk,
        scheduled:r.operations.scheduled,served:r.operations.served,netCents:r.operations.netCents});
    const report={...directions,extraAccessMinutes:Math.round(switched[0]/60),otherTrips:unchanged.otherTrips,
        original:observe(original),noRiver:observe(noRiver)};
    return {report,switched:switched.length,otherModeSwitches:unchanged.modeSwitches,retainedRailPaths:unchanged.linkedRailPaths,
        exactAccessSeconds:switched[0],first:finishedRun(original.score,original.saved.plan,original.operations),
        current:finishedRun(noRiver.score,noRiver.saved.plan,noRiver.operations)};
}
if(process.argv[1]===new URL(import.meta.url).pathname){
    const {report,switched,otherModeSwitches,retainedRailPaths,exactAccessSeconds}=benchmarkRushCoverage();
    console.log(JSON.stringify({report,switched,otherModeSwitches,retainedRailPaths,exactAccessSeconds},null,2));
}

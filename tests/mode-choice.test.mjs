import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sandboxMode} from '../sandbox-demand.ts';
import {finishedRun,rushDifference} from '../rush-hour.ts';

test('short walks win, driving wins when rail is unavailable, better rail competes',()=>{
    const fast={legs:[{}],rideTime:180,waitTime:25,transferTime:0,totalTime:205};
    const slow={...fast,waitTime:420,totalTime:600};
    assert.equal(sandboxMode(160,60,null,.45,8),'walk');
    assert.equal(sandboxMode(4500,120,null,.45,8),'car');
    assert.equal(sandboxMode(4500,70,fast,.45,8),'rail');
    assert.equal(sandboxMode(4500,70,slow,.45,8),'car');
});
test('run comparison measures actual score and rejects partial or invalid snapshots',()=>{
    assert.equal(finishedRun({rail:100,car:40,walk:20,arrived:88}),null);
    assert.equal(finishedRun({rail:148,car:322,walk:30,arrived:149}),null);
    const first=finishedRun({rail:148,car:322,walk:30,arrived:120});
    const next=finishedRun({rail:450,car:20,walk:30,arrived:450});
    assert.deepEqual(rushDifference(first,next),{arrivals:330,railPoints:60.4,avoidedCarTrips:302});
});

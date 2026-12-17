import test from 'node:test';
import assert from 'node:assert/strict';
import { serviceObjective, connectedTrackCount, firstDispatchStep } from '../first-service.ts';

const a=[100.5304,13.7443], b=[100.5409,13.7502], c=[100.551,13.761];
const station = coordinates => ({geometry:{coordinates}});
const track = (...coordinates) => ({geometry:{coordinates}});
const empty = {stations:[],lines:[]};
test('empty track or a mere passing line cannot unlock first service', () => {
    assert.equal(serviceObjective(empty, 0, false).stage, 'stations');
    const network={stations:[station(a),station(b)],lines:[track(a,c)]};
    assert.equal(connectedTrackCount(network),0);
    assert.equal(serviceObjective(network, 0, false).stage, 'track');
});
test('the first service clear depends on completed journeys, not opening Run', () => {
    const network={stations:[station(a),station(b)],lines:[track(a,b)]};
    assert.equal(serviceObjective(network, 0, false).title, 'Run your first line');
    assert.equal(serviceObjective(network, 9, true).stage, 'service');
    assert.equal(serviceObjective(network, 10, true).stage, 'commuter');
    assert.equal(serviceObjective(network, 50, true).stage, 'complete');
});

test('dispatch recommends real construction, operation and inspection actions', () => {
    const network={stations:[station(a),station(b)],lines:[track(a,b)]};
    assert.equal(firstDispatchStep(serviceObjective(empty, 0, false),false).action,'stop');
    assert.equal(firstDispatchStep(serviceObjective({...network,lines:[]}, 0, false),false).action,'track');
    assert.equal(firstDispatchStep(serviceObjective(network, 0, false),false).action,'run');
    assert.equal(firstDispatchStep(serviceObjective(network, 2, true),true).action,'pause');
    assert.equal(firstDispatchStep(serviceObjective(network, 10, true),true).status,'First service complete');
    assert.equal(firstDispatchStep(serviceObjective(network, 50, false),false).action,'inspect');
});
test('the progress indicator never jumps backwards at the first-service milestone', () => {
    const network={stations:[station(a),station(b)],lines:[track(a,b)]};
    const values=[0,1,9,10,11,49,50].map(riders=>serviceObjective(network,riders,true).percent);
    assert.deepEqual(values,[50,52,68,70,70,99,100]);
});

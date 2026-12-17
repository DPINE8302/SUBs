import test from 'node:test';
import assert from 'node:assert/strict';
import {planReply,timingExplanation} from '../journey-freshness.ts';

test('out-of-order plans never overwrite accepted same-clock edits',()=>{
 const expected={request:44,dispatchRevision:5};
 assert.equal(planReply({request:43,dispatchRevision:4},expected),'ignore');
 assert.equal(planReply({request:44,dispatchRevision:4},expected),'ignore');
 assert.equal(planReply({request:43},expected),'ignore');
 assert.equal(planReply({request:44,dispatchRevision:5},expected),'apply');
 assert.equal(planReply({request:44},expected),'apply');
 assert.equal(planReply({request:44,dispatchRevision:5,stale:true},expected),'refresh');
});
test('mixed service never promises a full timetable',()=>{
 assert.match(timingExplanation('finite-timetable'),/Every rail leg.*forecast/);
 assert.match(timingExplanation('mixed-estimate'),/others use service-frequency estimates/);
 assert.match(timingExplanation('nominal-estimate'),/not a scheduled boarding time/);
 assert.equal(timingExplanation(undefined),null);
});

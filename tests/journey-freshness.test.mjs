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

test('age updates without claiming a virtual or real train departed',async()=>{
 const {elapsedEstimate}=await import('../journey-freshness.ts');
 assert.equal(elapsedEstimate(384,12,384),'');
 assert.match(elapsedEstimate(396,12,384),/estimated boarding time has passed/);
 assert.doesNotMatch(elapsedEstimate(396,12,384),/train has left|guaranteed/);
 assert.equal(elapsedEstimate(611,12,undefined),'');
 assert.match(elapsedEstimate(612,12,undefined),/ten game minutes/);
 assert.equal(elapsedEstimate(70,120,300),'');
 assert.equal(elapsedEstimate(600,undefined,undefined),'');
});

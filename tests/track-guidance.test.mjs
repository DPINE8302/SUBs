import test from 'node:test';
import assert from 'node:assert/strict';
import {trackGuidance} from '../track-guidance.ts';
const good={points:2,waterBlocked:false,surveyPending:false,overBudget:false,ready:true};
test('water, pending survey and budget cannot advertise an available Finish',()=>{
 for(const f of ['waterBlocked','surveyPending','overBudget'])assert.notEqual(trackGuidance({...good,[f]:true,ready:false}).reason,'ready');
 assert.match(trackGuidance({...good,waterBlocked:true,ready:false}).instructions,/Bored tunnel/);
 assert.match(trackGuidance({...good,overBudget:true,ready:false}).instructions,/balance/);
 assert.match(trackGuidance({...good,surveyPending:true,ready:false}).instructions,/keep drawing or editing.*Finish needs a current quote/);
 assert.match(trackGuidance(good).instructions,/Finish to build/);
});
test('geometry feedback wins over incorrect numerical quote labels',()=>{
 const state=trackGuidance({...good,geometryIssue:'A turn is too sharp.',waterBlocked:true,ready:false});
 assert.equal(state.priceLabel,'Alignment needs edits');
 assert.equal(state.instructions,'A turn is too sharp. Use Undo or edit a handle.');
});

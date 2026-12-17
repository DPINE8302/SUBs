import test from 'node:test';
import assert from 'node:assert/strict';
import {terminalSummary,departureTiming} from '../dispatch-summary.ts';

test('absent packet falls back, and automatic service does not claim slots',()=>{
 assert.equal(terminalSummary(0,12,{onTime:0,late:2,canceled:5,pending:4,lateSeconds:14}), 'Auto release at terminals; no reserved slots.');
 assert.equal(terminalSummary(120,9,undefined),'Terminal departures under this timetable: 9 slots not dispatched on time.');
});
test('counts actually held slots separately from canceled and later releases',()=>{
 assert.equal(terminalSummary(120,9,{onTime:5,late:2,canceled:1,pending:4,lateSeconds:14}),'Terminal departures under this timetable: 5 on time · 2 released late · 1 canceled · 4 still held.');
 assert.equal(departureTiming(undefined),'');
 assert.equal(departureTiming(0),'On-time release');
 assert.equal(departureTiming(77),'Released 1m 17s late');
});

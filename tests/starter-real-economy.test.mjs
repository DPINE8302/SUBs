import test from 'node:test';
import assert from 'node:assert/strict';
import {STARTER_LOCAL_TRAINS} from '../operating-lab.ts';
import {captureRun} from '../scripts/benchmark-starter.mjs';
test('real packaged Bangkok demand: the starter serves paying journeys promptly; oversupply and idle stations are not rewarded',async()=>{
 const [idle,starter,over]=await Promise.all([captureRun({layout:'none',fleet:0}),captureRun({layout:'split',fleet:STARTER_LOCAL_TRAINS}),captureRun({layout:'split',fleet:8})]);
 assert.ok(starter.sampledFootprints>5000,'must load actual OSM, not the synthetic fallback');
 assert.equal(idle.window.journeys,0);assert.equal(idle.window.operatingNetCents,-15000);
 assert.ok(starter.first*12<=600);assert.ok(starter.window.journeys>=500);
 assert.ok(starter.window.operatingNetCents>0);assert.ok(starter.window.fareboxRecovery<1);
 assert.ok(over.window.journeys>=starter.window.journeys);assert.ok(over.window.operatingNetCents<0);
 assert.equal(starter.window.fareCents,starter.window.journeys*120);
 assert.equal(starter.window.contractCents,starter.window.journeys*240);
 assert.equal(starter.window.costCents,starter.window.stationCents+starter.window.trainCents);
});

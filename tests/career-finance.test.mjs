import test from 'node:test';
import assert from 'node:assert/strict';
import {careerFareCents,careerSaveKey,openCareerClock,restoreCareerClock,settleCareer} from '../career-finance.ts';
const line=[{id:'1',active:2,physicalMeters:1500},{id:'2',active:1,physicalMeters:0}];
test('365 fare per completed ticket, no fake subsidy; 900s train billing and 300s cost calendar',()=>{
 assert.equal(careerFareCents(300),109500);
 const s1=settleCareer(openCareerClock(0),299,line,1);assert.equal(s1.totalCents,0);
 const s2=settleCareer(s1.clock,300,line,1);assert.equal(s2.trainCents.size,0);assert.equal(s2.stationCents,416);assert.equal(s2.trackCents.get('1'),520);assert.ok(!s2.trackCents.has('2'));
 const hour=settleCareer(openCareerClock(0),3600,line,1);
 assert.equal(hour.trainCents.get('1'),12500*2*365);assert.equal(hour.trainCents.get('2'),12500*365);
 assert.equal(hour.stationCents,5000);assert.equal(hour.trackCents.get('1'),6250);
 assert.equal(hour.totalCents,13_698_750);
});
test('charges reconcile across read/save/resume without rounding drift, repeats, or retroactive fleet billing',()=>{
 let clock=openCareerClock(0),cents=0;
 for(let to=12;to<=86400;to+=12){const r=settleCareer(clock,to,line,1);cents+=r.totalCents;clock=to===43212?restoreCareerClock(JSON.parse(JSON.stringify(r.clock)),to):r.clock;}
 assert.equal(cents,settleCareer(openCareerClock(0),86400,line,1).totalCents);
 assert.equal(settleCareer(clock,86400,line,1).totalCents,0);assert.equal(settleCareer(clock,86388,line,1).totalCents,0);
 const partial=settleCareer(openCareerClock(0),450,line,1);
 const withdrawn=settleCareer(partial.clock,900,[],0);
 assert.equal(withdrawn.trainCents.get('1'),Math.floor(2*12500*365/8));assert.equal(withdrawn.trainCents.get('2'),Math.floor(12500*365/8));
});
test('city data and ruleset saves cannot collide; malformed, mismatched or duplicate credits are refused',()=>{
 assert.notEqual(careerSaveKey('new-york'),careerSaveKey('bangkok'));
 assert.throws(()=>careerSaveKey('New York/../../'),RangeError);
 assert.throws(()=>careerFareCents(NaN),RangeError);
 assert.deepEqual(restoreCareerClock({at:0,stations:0,fleet:[['1',123],['1',123]],track:[]},0),openCareerClock(0));
 assert.deepEqual(restoreCareerClock({at:99,stations:94,fleet:[],track:[]},12),openCareerClock(12));
 assert.throws(()=>settleCareer(openCareerClock(0),300,[...line,...line],0),RangeError);
});
test('real packaged peak: authoritative career bank includes fare once per finished trip, pays no grants and can fund expansion',async()=>{
 const {captureRun}=await import('../scripts/benchmark-starter.mjs');
 const r=await captureRun({hour:7,layout:'split',fleet:2,career:true});
 assert.equal(r.fare,300);assert.ok(r.sampledFootprints>5000);
 assert.ok(r.arrivals>0&&r.transfers>0);
 assert.equal(r.ticket,1095*r.arrivals);assert.equal(r.support,0);assert.equal(r.grants,undefined);
 assert.ok(r.net>0);assert.ok(Math.abs(r.budget-(3e9+r.net))<0.005);
});

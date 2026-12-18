import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createWaterSurvey,waterQuote,settleWaterBlueprint} from '../water-survey.ts';
import {prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {trackGuidance} from '../track-guidance.ts';
const pack=city=>JSON.parse(readFileSync(new URL('../assets/cities/'+city+'/water.json',import.meta.url)));
const ring=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const water=createWaterSurvey({meta:{bbox:[0,0,.001,.001],originE6:[0,0]},polygons:[
  [ring(100,100,500,500),ring(280,220,40,110)], [ring(500,100,200,500)], [ring(860,100,50,500)]
]});
const latlon=(...p)=>p.map(([x,y])=>[x/1e6,y/1e6]);
test('positive-length interior only: island holes, overlapping polygons, disjoint crossings, direction',()=>{
  const a=latlon([0,300],[1000,300]),s=water(a),rev=water(a.toReversed());
  assert.equal(s.coverage,'inside');assert.equal(s.spans.length,3);
  assert.ok(Math.abs(s.wetMeters/s.routeMeters-.61)<1e-9);assert.ok(Math.abs(s.wetMeters-rev.wetMeters)<1e-7);
  for(const [v,w] of s.spans){assert.ok(w>v);assert.ok(v>=0&&w<=s.routeMeters);}
});
test('shoreline tangent and a touch at one vertex are not water crossings',()=>{
  assert.equal(water(latlon([50,100],[940,100])).wetMeters,0);
  assert.equal(water(latlon([0,200],[100,100],[0,0])).wetMeters,0);
});
test('covered/unknown lengths conserved, no extrapolation outside bounds; duplicate positions safe',()=>{
  const s=water(latlon([-100,350],[100,350],[100,350],[700,350],[1200,350]));
  assert.equal(s.coverage,'partial');assert.equal(s.spans.length,2);
  assert.ok(Math.abs(s.coveredMeters/s.routeMeters-1000/1300)<1e-6);
  assert.ok(Math.abs(s.wetMeters/s.routeMeters-650/1300)<1e-6);
  assert.equal(water(latlon([-1000,-50],[-100,-50])).coverage,'outside');
  assert.equal(water(latlon([300,300],[300,300])).coverage,'unavailable');
  assert.equal(water([[Infinity,0],[0,0]]).coverage,'unavailable');
});
test('real NYC OTI shoreline: independent GEOS cross-check across East River and entirely in Manhattan',()=>{
  const run=createWaterSurvey(pack('NYC'));
  const east=run([[-74.003,40.713],[-73.991,40.701]]);
  assert.ok(Math.abs(east.wetMeters-559.682572)<.1);
  assert.equal(east.coverage,'inside');assert.equal(east.spans.length,1);assert.ok(Math.abs(east.routeMeters-1674.39456)<.02);
  assert.equal(run([[-74.011,40.714],[-74.01,40.717]]).wetMeters,0);
  assert.equal(run([[100.49,13.744],[100.505,13.744]]).coverage,'outside');
});
test('Bangkok OSM fixture uses identical algorithm; intersects the actual Chao Phraya shoreline',()=>{
  const s=createWaterSurvey(pack('BKK'))([[100.49,13.744],[100.505,13.744]]);
  assert.equal(s.coverage,'inside');assert.ok(Math.abs(s.wetMeters-209.990437)<.1);
});
test('apply premium only to mapped wet distance; surface blocked, raised and bored options allowed',()=>{
  const s=createWaterSurvey(pack('NYC'))([[-74.003,40.713],[-73.991,40.701]]);
  const grade=waterQuote(s,'cut-and-cover',0,5000),via=waterQuote(s,'viaduct',12,5000);
  const shallow=waterQuote(s,'tbm',-12,5000),deep=waterQuote(s,'tbm',-24,5000);
  assert.ok(grade.blocked);assert.equal(via.blocked,false);assert.equal(via.surcharge,4197619);
  assert.equal(shallow.waterFactor,1.5);assert.equal(deep.waterFactor,1.44444);
  assert.equal(waterQuote(s,'viaduct',0,5000).blocked,true);
  assert.equal(waterQuote(undefined,'cut-and-cover',0,1000).completeArea,false);
  assert.ok(shallow.surcharge>deep.surcharge);assert.equal(via.unknownMeters,0);
});

test('only civil distance receives water premiums; no build/debit for blocked grades or double charge for buildings',()=>{
  const w=createWaterSurvey(pack('NYC'))([[-74.003,40.713],[-73.991,40.701]]);
  const base=w.routeMeters*5000, buildings=320000;
  assert.equal(settleWaterBlueprint(w,'cut-and-cover',0,base,buildings).total,null);
  const preview=settleWaterBlueprint(w,'viaduct',12,base,buildings);
  assert.equal(preview.total,Math.round(base)+buildings+4197619);
  assert.deepEqual(settleWaterBlueprint(w,'viaduct',12,base,buildings),preview);
  const unknown=settleWaterBlueprint(undefined,'viaduct',12,base,buildings);
  assert.equal(unknown.total,Math.round(base)+buildings);assert.equal(unknown.coverage,'unavailable');
  assert.throws(()=>createWaterSurvey({meta:{bbox:[0,0,1,1],originE6:[0,0]},polygons:[]}));
  assert.throws(()=>settleWaterBlueprint(w,'viaduct',12,base,-1));
});


test('mapped Bangkok crossing: the blocked-level guidance lists all existing ways to quote it',()=>{
  const alignment=prepareTrackAlignment([[100.49,13.744],[100.505,13.744]]);
  const wet=createWaterSurvey(pack('BKK'))(alignment.coordinates);
  assert.equal(wet.coverage,'inside');
  assert.ok(Math.abs(wet.wetMeters-209.990437)<.1);
  const at=(method,elevation)=>reviewTrackBlueprint(alignment,{method,elevation,tracks:'single'},'unavailable',wet);
  const blocked=at('cut-and-cover',0);
  assert.equal(blocked.breakdown.total,null);
  assert.equal(blocked.ready,false);
  assert.equal(at('viaduct',0).ready,false);
  assert.equal(at('tbm',0).ready,false);
  const guidance=trackGuidance({points:2,waterBlocked:blocked.quote.crossing.blocked,surveyPending:false,overBudget:false,ready:blocked.ready});
  assert.equal(guidance.priceLabel,'Water crossing blocked');
  assert.match(guidance.instructions,/blocked at this elevation/);
  assert.match(guidance.instructions,/In Options, lower Cut & Cover below 0 m, choose Bored tunnel, or raise Viaduct above 0 m/);
  for(const [method,elevation,total] of [['cut-and-cover',-1,10710771],['tbm',-12,24842324],['viaduct',12,21673700]]){
    const q=at(method,elevation);
    assert.equal(q.ready,true);
    assert.equal(q.breakdown.total,total);
  }
});

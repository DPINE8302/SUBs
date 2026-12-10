import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { createBuildingSurvey } from '../building-survey.ts';

const bbox = [100.49, 13.73, 100.51, 13.75];
const ll = (x,y) => [100.5 + x/(111195*.97138), 13.74 + y/111195];
const rect = (x1,y1,x2,y2) => [ll(x1,y1), ll(x2,y1), ll(x2,y2), ll(x1,y2), ll(x1,y1)];
const line = (...xs) => xs.map(x => ll(x,0));
const cutRate = 90, viaductRate = 30;
const pricing = {
  cutAndCover:{gameUnitsPerExposedFootprint:cutRate},
  viaduct:{gameUnitsPerExposedFootprint:viaductRate},
};

test('counts distinct modeled corridor exposure vs exact intersection; no surface impact along deep bore', () => {
  const surf = createBuildingSurvey([rect(-3,-2,5,4), rect(-2,10,2,15), rect(-2,19,2,23)],bbox);
  const e = surf.survey(line(-100,100),pricing);
  assert.equal(e.coverage,'within-bounds');
  assert.equal(e.sourceSampled,true);
  assert.equal(e.exactFootprintsCrossed,1);
  assert.equal(e.methods.cutAndCover.footprintsExposed,2);
  assert.equal(e.methods.viaduct.footprintsExposed,1);
  assert.equal(e.methods.cutAndCover.modeledExtraCapitalCost,2*cutRate);
  assert.equal(e.methods.viaduct.modeledExtraCapitalCost,viaductRate);
  assert.equal(e.methods.deepBore.footprintsExposed,0);
  assert.equal(e.methods.deepBore.modeledExtraCapitalCost,0);
});
test('single building hit is invariant to line segmentation, winding, duplicate footprints and backtracking', () => {
  const original = rect(-8,-7,5,4);
  const duplicate = [...original.slice(2,-1), ...original.slice(0,3)].reverse();
  const surf = createBuildingSurvey([original, duplicate],bbox);
  assert.equal(surf.indexedFootprints,1);
  const a = surf.survey(line(-100,100),pricing);
  const b = surf.survey(line(-100,-5,0,2,0,70,100),pricing);
  assert.equal(a.exactFootprintsCrossed,b.exactFootprintsCrossed);
  assert.deepEqual(a.methods,b.methods);
  assert.equal(b.exactFootprintsCrossed,1);
});
test('handles containment, concavity, tangency and collinear overlap', () => {
  const lShape = [ll(0,0),ll(15,0),ll(15,3),ll(3,3),ll(3,15),ll(0,15),ll(0,0)];
  const surf = createBuildingSurvey([lShape],bbox);
  assert.equal(surf.survey([ll(1,1),ll(2,1)]).exactFootprintsCrossed,1);
  assert.equal(surf.survey([ll(7,8),ll(12,8)]).exactFootprintsCrossed,0);
  assert.equal(surf.survey([ll(-5,15),ll(0,15)]).exactFootprintsCrossed,1);
  assert.equal(surf.survey([ll(0,0),ll(14,0)]).exactFootprintsCrossed,1);
});
test('bounds clipping and corridor edge omissions are surfaced, and partial/outside have no price', () => {
  const a = createBuildingSurvey([rect(-10,-10,4,4)],bbox);
  const crossing = a.survey(line(-2000,2000),pricing);
  assert.equal(crossing.coverage,'partial');
  assert.ok(crossing.surveyedCenterlineMeters < crossing.routeLengthMeters);
  assert.equal(crossing.exactFootprintsCrossed,1);
  assert.equal(crossing.methods.cutAndCover.modeledExtraCapitalCost,null);
  const outside = a.survey(line(1400,2000),pricing);
  assert.equal(outside.coverage,'outside');
  assert.equal(outside.surveyedCenterlineMeters,0);
  assert.equal(outside.methods.viaduct.modeledExtraCapitalCost,null);
  const edge = a.survey([ll(-1070,-2),ll(-1070,2)],pricing);
  assert.equal(edge.coverage,'within-bounds');
  assert.equal(edge.methods.cutAndCover.coverage,'partial');
  assert.equal(edge.methods.viaduct.coverage,'within-bounds');
});
test('rejects unsupported/open footprints and does not bridge malformed segments or guess missing prices', () => {
  const a = createBuildingSurvey([rect(-2000,-1,-2,1), rect(-1,-1,1,1).slice(0,-1), rect(-10,-10,4,4)],bbox);
  assert.equal(a.indexedFootprints,1);
  assert.equal(a.survey([ll(-4,4),[NaN,13.74],ll(1,4)],pricing).coverage,'unavailable');
  assert.equal(a.survey(line(0,0),pricing).coverage,'unavailable');
  assert.equal(a.survey(line(0,50)).methods.cutAndCover.modeledExtraCapitalCost,null);
  assert.equal(a.survey(line(150,500),pricing).methods.cutAndCover.modeledExtraCapitalCost,null);
  assert.equal(createBuildingSurvey([],bbox).survey(line(0,50),pricing).coverage,'unavailable');
  assert.equal(createBuildingSurvey([],bbox,{sourceSampled:false}).survey(line(0,50),pricing).methods.cutAndCover.modeledExtraCapitalCost,0);
});
test('surveys real OSM Rama IV Road geometry against the shipped Bangkok sample', () => {
  const { footprints, meta, roads } = JSON.parse(gunzipSync(readFileSync(
    new URL('../assets/bangkok-real-places.json.gz',import.meta.url)
  )));
  const buildingSurvey = createBuildingSurvey(footprints,meta.bbox);
  const ramaIV = roads.filter(([name]) => name === 'Rama IV Road').map(x=>x[1]);
  const route = ramaIV.find(geometry => {
    const s = buildingSurvey.survey(geometry);
    return s.routeLengthMeters > 900 && s.methods.cutAndCover.coverage === 'within-bounds' &&
      s.methods.cutAndCover.footprintsExposed >= 4 && s.methods.viaduct.footprintsExposed === 0;
  });
  assert.ok(route, 'interior Rama IV example present in the pinned OSM snapshot');
  assert.ok(route.length > 10);
  const e = buildingSurvey.survey(route,pricing);
  assert.ok(e.indexedFootprints > 6000);
  assert.equal(e.coverage,'within-bounds');
  assert.ok(e.routeLengthMeters > 400);
  assert.ok(e.methods.cutAndCover.footprintsExposed > e.methods.viaduct.footprintsExposed);
  assert.ok(e.methods.cutAndCover.footprintsExposed >= e.exactFootprintsCrossed);
  assert.equal(e.methods.cutAndCover.modeledExtraCapitalCost,cutRate*e.methods.cutAndCover.footprintsExposed);
  console.log('Rama IV OSM sample:', JSON.stringify(e));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTrackAlignment,editTrackDraft,reviewTrackBlueprint} from '../track-blueprint.ts';
import {createBuildingSurvey} from '../building-survey.ts';
import {quoteTrack,surveyCaption} from '../construction-quote.ts';
const lat=40.73,lon=-73.99,mDeg=6371000*Math.PI/180;
const ll=(x,y)=>[lon+x/(mDeg*Math.cos(lat*Math.PI/180)),lat+y/mDeg];
const bbox=[...ll(-1000,-1000),...ll(1000,1000)];
const rect=(a,b,c,d)=>[ll(a,b),ll(c,b),ll(c,d),ll(a,d),ll(a,b)];
const line=(x1,x2,y=0)=>[ll(x1,y),ll(x2,y)];
const feature=(id,geom,props={})=>({type:'Feature',id,properties:props,geometry:geom});
const settings={method:'cut-and-cover',elevation:-5,tracks:'parallel'};
const review=(points,features,policy=settings,budget)=>{const a=prepareTrackAlignment(points);
 return reviewTrackBlueprint(a,policy,createBuildingSurvey(features,bbox).survey(a.coordinates),undefined,budget);};

test('rounded track represents its own radius, geometry speed, geodesic distance, and costs',()=>{
 const points=[ll(0,0),ll(300,0),ll(300,300)],a=prepareTrackAlignment(points,{maxTangentMeters:100});
 assert.equal(a.problems.length,0);assert.equal(a.curves.length,1);const c=a.curves[0];
 assert.ok(Math.abs(c.radiusMeters-100)<.01);assert.ok(Math.abs(c.speedKph-36)<.01);
 assert.ok(Math.abs((c.toMeters-c.fromMeters)-Math.PI*50)<.2);assert.ok(Math.abs(a.meters-(400+Math.PI*50))<.2);
 assert.deepEqual(a.coordinates[0],points[0]);assert.deepEqual(a.coordinates.at(-1),points.at(-1));
 assert.ok(a.coordinates.length>10&&!a.coordinates.some(p=>p[0]===points[1][0]&&p[1]===points[1][1]));
 const back=prepareTrackAlignment([...points].reverse(),{maxTangentMeters:100});
 assert.ok(Math.abs(back.meters-a.meters)<1e-5);
 const q=reviewTrackBlueprint(a,settings,'unavailable');
 assert.equal(q.quote.civil,quoteTrack(a.meters,'cut-and-cover',-5,'parallel','unavailable').civil);
 assert.ok(q.ready);assert.equal(q.cover.requiredDepthMeters,null);
});

test('shape editor holds station coordinates exact, preserves original, rejects U-turns, duplicate handles and over-limit geometry',()=>{
 const p=[ll(0,0),ll(300,0),ll(300,300)];const original=structuredClone(p);
 const locked=prepareTrackAlignment(p,{pinnedStationAnchors:[p[1]]});
 assert.deepEqual(locked.coordinates,p);assert.equal(locked.curves.length,0);assert.match(locked.notes[0],/not assessed/);
 const moved=editTrackDraft(p,{kind:'move',index:1,point:ll(400,0)});
 const inserted=editTrackDraft(moved,{kind:'insert',index:1,point:ll(200,0)});
 assert.deepEqual(editTrackDraft(inserted,{kind:'remove',index:1}),moved);
 assert.deepEqual(editTrackDraft(editTrackDraft(p,{kind:'append',point:ll(600,0)}),{kind:'undo'}),p);
 assert.deepEqual(editTrackDraft(inserted,{kind:'clear'}),[]);assert.deepEqual(p,original);
 assert.throws(()=>editTrackDraft(p,{kind:'move',index:8,point:ll(0,0)}));
 const turn=prepareTrackAlignment([p[0],p[1],p[0]]);assert.match(turn.problems[0],/doubles back/);
 assert.equal(reviewTrackBlueprint(turn,settings,'unavailable').ready,false);
 assert.match(prepareTrackAlignment([p[0],p[0]]).problems[0],/same location/);
 assert.match(prepareTrackAlignment(Array.from({length:501},(_,i)=>ll(i,0))).problems[0],/500/);
 const many=prepareTrackAlignment(Array.from({length:300},(_,i)=>ll(i*2,10*(i%2))));assert.match(many.problems[0],/500/);
 assert.deepEqual(many.coordinates,[]);
});

test('per-building footprint costs reconcile once per source even with duplicate components and courtyard geometry',()=>{
 const hollow=feature('court',{type:'Polygon',coordinates:[rect(-80,-80,80,80),rect(-40,-40,40,40)]});
 const grouped=feature('two wings',{type:'MultiPolygon',coordinates:[[rect(-170,-2,-142,2)],[rect(145,-3,165,3)]]});
 const patch=feature('roof',{type:'Polygon',coordinates:[rect(177,10,182,15)]},{heightM:56,heightSource:'reported'});
 const data=[hollow,grouped,structuredClone(grouped),patch];
 assert.equal(review(line(-10,10),data).conflicts.length,0); // along courtyard + 16m clearance
 const q=review(line(-200,200),data);assert.equal(q.conflicts.length,3);
 assert.equal(q.conflicts.filter(x=>x.direct).length,2);assert.equal(q.conflicts.find(h=>h.id==='court').holes.length,1);
 assert.equal(q.conflicts.reduce((s,c)=>s+c.fee,0),360000);assert.equal(q.breakdown.buildings,360000);
 assert.equal(q.breakdown.total,q.breakdown.civil+q.breakdown.buildings+q.breakdown.water);
 const noFunds=review(line(-200,200),data,settings,q.breakdown.total-1);assert.equal(noFunds.ready,false);
 assert.equal(noFunds.breakdown.total,q.breakdown.total);assert.match(noFunds.reasons.join(),/budget/);
 assert.equal(review(line(-200,200),data,settings,q.breakdown.total).ready,true);
 const bore=review(line(-200,200),data,{...settings,method:'tbm',elevation:-15});assert.equal(bore.breakdown.buildings,0);assert.equal(bore.conflicts.length,2);
});

test('separate coverage islands do not convert their intervening gap to surveyed empty land',()=>{
 const f=feature('right',{type:'Polygon',coordinates:[rect(490,-4,510,4)]});
 const boxes=[[...ll(-990,-999),...ll(-200,999)],[...ll(200,-999),...ll(990,999)]];
 const g=createBuildingSurvey([f],bbox,{coverageBoxes:[boxes[0],...boxes]});
 const across=g.survey(line(-800,800));assert.equal(across.coverage,'partial');
 assert.ok(Math.abs(across.surveyedCenterlineMeters-1200)<1);assert.equal(across.exactFootprintsCrossed,1);
 const gap=g.survey(line(-100,100));assert.equal(gap.coverage,'outside');assert.equal(gap.hits.length,0);
});

test('actual Financial District footprint shows source height and location, never implies foundation or land price',()=>{
 // NYC OTI official building dataset (5zhs-2jue), ID 190678; original project-pack resolution.
 const nyc=feature('nyc-oti-190678',{type:'Polygon',coordinates:[[[-74.011887,40.704895],[-74.01189,40.704746],[-74.012091,40.70474],[-74.012076,40.704905],[-74.011887,40.704895]]]},{heightM:72.7,groundElevationM:3,heightSource:'nyc-roof',minTunnelDepthM:null});
 const a=prepareTrackAlignment([[-74.0123,40.70482],[-74.0116,40.70482]]);
 const s=createBuildingSurvey([nyc],[-74.015,40.70,-74.01,40.71]).survey(a.coordinates);
 const q=reviewTrackBlueprint(a,{method:'viaduct',elevation:12,tracks:'parallel'},s);
 assert.equal(q.conflicts.length,1);const [c]=q.conflicts;
 assert.equal(c.id,'nyc-oti-190678');assert.equal(c.direct,true);assert.equal(c.heightMeters,72.7);
 assert.match(surveyCaption(q.quote),/NYC municipal/);assert.doesNotMatch(surveyCaption(q.quote),/OSM/);
 assert.equal(c.clearance,'rail-at-or-below-reported-roof');assert.equal(c.fee,60000);
 assert.equal(q.cover.requiredDepthMeters,null);assert.equal(q.cover.minimumsKnownFor,0);
 assert.equal(reviewTrackBlueprint(a,{...settings,method:'tbm',elevation:-15},s).conflicts[0].clearance,'unknown');
});
test('explicit minimum-depth data and underwater rules have separate evidence and gates',()=>{
 const f=feature('documented-test-depth',{type:'Polygon',coordinates:[rect(2,-4,20,8)]},{minTunnelDepthM:12});
 const a=prepareTrackAlignment(line(-20,90)),s=createBuildingSurvey([f],bbox).survey(a.coordinates);
 assert.equal(reviewTrackBlueprint(a,{...settings,method:'tbm',elevation:-11},s).ready,false);
 assert.equal(reviewTrackBlueprint(a,{...settings,method:'tbm',elevation:-12},s).ready,true);
 const wet={coverage:'inside',routeMeters:a.meters,coveredMeters:a.meters,wetMeters:20,spans:[[10,30]]};
 assert.equal(reviewTrackBlueprint(a,{...settings,elevation:0},s,wet).breakdown.total,null);
 assert.equal(reviewTrackBlueprint(a,settings,'pending',wet).ready,false);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createBuildingSurvey} from '../building-survey.ts';
import {quoteTrack,surveyCaption,SITE_RATES} from '../construction-quote.ts';
import {surveyClient} from '../construction-survey-client.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {prepareTrackAlignment} from '../track-blueprint.ts';

const {meta,footprints,roads}=JSON.parse(gunzipSync(readFileSync(new URL('../assets/bangkok-real-places.json.gz',import.meta.url))));
const geo=createBuildingSurvey(footprints,meta.bbox);
const trace=roads.filter(([n])=>n==='Rama IV Road').map(p=>p[1]).find(p=>{
    const r=geo.survey(p);
    return r.routeLengthMeters>950&&r.routeLengthMeters<960&&r.methods.cutAndCover.footprintsExposed===4;
});
test('real Rama IV corridor: method, exact prices and saved line costs agree',()=>{
    assert.ok(trace);
    const s=geo.survey(trace);
    assert.equal(s.exactFootprintsCrossed,0);
    const cut=quoteTrack(s.routeLengthMeters,'cut-and-cover',0,'single',s);
    const via=quoteTrack(s.routeLengthMeters,'viaduct',12,'single',s);
    const bore=quoteTrack(s.routeLengthMeters,'tbm',-12,'single',s);
    assert.equal(cut.count,4);assert.equal(cut.mappedMitigation,4*SITE_RATES['cut-and-cover']);assert.equal(cut.total,cut.civil+480000);
    assert.equal(via.count,0);assert.equal(via.total,via.civil);
    assert.equal(bore.count,0);assert.match(surveyCaption(bore),/portals excluded/);
    assert.equal(quoteTrack(s.routeLengthMeters,'cut-and-cover',0,'parallel',s).civil,Math.round(s.routeLengthMeters*5000*1.9));
    const imported=normalizeLayout({stations:[],lines:[{id:1,type:'Feature',geometry:{type:'LineString',coordinates:trace},properties:{cost:cut.total}}]});
    assert.equal(imported.lines[0].properties.cost,cut.total);
});
test('crossing survey boundary never removes a previously priced mitigation; outside is unknown, not clear',()=>{
    const s=geo.survey(trace), beyond=geo.survey([...trace,[meta.bbox[2]+.005,trace.at(-1)[1]]]);
    const before=quoteTrack(s.routeLengthMeters,'cut-and-cover',0,'single',s);
    const after=quoteTrack(beyond.routeLengthMeters,'cut-and-cover',0,'single',beyond);
    assert.equal(after.coverage,'partial');
    assert.ok(after.mappedMitigation>=before.mappedMitigation);
    assert.match(surveyCaption(after),/Partial OSM coverage/);
    const outside=geo.survey([[100.7,13.7],[100.71,13.71]]);
    const q=quoteTrack(outside.routeLengthMeters,'viaduct',12,'single',outside);
    assert.equal(q.civil,q.total);assert.equal(surveyCaption(q),'Outside the footprint map. Building impacts are unknown and not priced.');
    assert.ok(q.canFinish);
});
test('failed survey still permits a labeled base quote, pending does not permit spending',()=>{
    assert.equal(quoteTrack(100,'cut-and-cover',0,'single','pending').canFinish,false);
    assert.equal(quoteTrack(0,'viaduct',12,'single','unavailable').canFinish,false);
    const q=quoteTrack(100,'tbm',-12,'single','unavailable');
    assert.equal(q.total,1440000);assert.equal(q.count,null);assert.equal(q.canFinish,true);
    assert.match(surveyCaption(q),/unavailable.*unknown/);
    assert.throws(()=>quoteTrack(NaN,'tbm',-12,'single','unavailable'));
});
test('missing footprints exclude building impacts without implying a known water charge was excluded',()=>{
    const points=[[-74.009,40.705],[-73.948,40.704]],a=prepareTrackAlignment(points);
    const water=createWaterSurvey(JSON.parse(readFileSync(new URL('../assets/cities/NYC/water.json',import.meta.url))));
    const q=quoteTrack(a.meters,'viaduct',5,'quad','unavailable',water(a.coordinates));
    assert.equal(q.mappedMitigation,0);
    assert.equal(q.crossing.surcharge,58101260);
    assert.equal(q.total,215611663);
    assert.ok(q.canFinish);
    assert.equal(surveyCaption(q),'Footprint data unavailable. Building impacts are unknown and not priced.');
    const bore=quoteTrack(a.meters,'tbm',-24,'quad','unavailable',water(a.coordinates));
    assert.ok(bore.crossing.surcharge>0);
    assert.match(surveyCaption(bore),/Building impacts are unknown and not priced\. Shafts and portals excluded\./);
    assert.equal(surveyCaption(quoteTrack(a.meters,'viaduct',5,'quad','pending',water(a.coordinates))),'Surveying the placed alignment…');
});

test('coalesces survey requests; stale, canceled, and failed results never charge a new blueprint',()=>{
    let updates=0;const posts=[],c=surveyClient(()=>updates++),a=[[1,1],[2,2]],b=[...a,[3,3]],d=[...b,[4,4]];
    c.bind(m=>posts.push(m));c.set(a);assert.equal(posts.length,0);c.ready();
    const rev1=posts[0].revision;
    c.set(b);c.set(d);assert.equal(posts.length,1);
    c.receive(rev1,{tag:'stale'});assert.equal(c.get(),'pending');assert.equal(posts.length,2);
    assert.deepEqual(posts.at(-1).points,d);
    c.receive(rev1,{tag:'stale'});assert.equal(posts.length,2);
    c.receive(posts[1].revision,{tag:'latest'});assert.deepEqual(c.get(),{tag:'latest'});
    c.set([...d]);assert.equal(posts.length,2);
    c.set([]);assert.equal(c.get(),'pending');
    c.set(a);const stale=posts.at(-1).revision;
    c.fail();c.receive(stale,{tag:'stale'});assert.equal(c.get(),'unavailable');
    assert.ok(updates>=3);
});

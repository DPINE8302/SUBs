import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSecondEdition,SECOND_EDITION_KEY,INITIAL_PROGRESS} from '../scenario-storage.ts';
const a=[100.5304,13.7443], b=[100.5409,13.7502];
const set=features=>({type:'FeatureCollection',features});
const network={stations:set([a,b].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{name:i ? 'East' : 'West'}}))),lines:set([{type:'Feature',id:1,geometry:{type:'LineString',coordinates:[a,b]},properties:{buildMethod:'viaduct',elevation:12,trackCount:'parallel'}}])};
const asStorage=(record)=>({getItem:key=>key===SECOND_EDITION_KEY?JSON.stringify(record):null});
test('both existing saves remain untouched and an elevated line keeps exact connectivity, level, budget and clock',()=>{
    const record={version:2,network,checkpoint:{elapsed:86400,budget:4193575250}};
    const store=asStorage(record), original=store.getItem(SECOND_EDITION_KEY);
    const converted=readSecondEdition(store);
    assert.deepEqual(converted.progress,{simTime:86400,budget:4193575250});
    assert.equal(converted.layout.lines[0].properties.buildMethod,'viaduct');
    assert.equal(converted.layout.lines[0].properties.elevation,12);
    assert.deepEqual(converted.layout.lines[0].geometry.coordinates,converted.layout.stations.map(s=>s.geometry.coordinates));
    assert.equal(store.getItem(SECOND_EDITION_KEY),original);
});
test('v1 layout transfers without a clock and incompatible drafts are rejected',()=>{
    assert.deepEqual(readSecondEdition(asStorage({version:1,network})).progress,INITIAL_PROGRESS);
    assert.throws(()=>readSecondEdition(asStorage({version:5,network})),/not supported/);
});

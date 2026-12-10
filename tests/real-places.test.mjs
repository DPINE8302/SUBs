import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {WalkGraph} from '../walk-routing.ts';
import {prepareBuildingCatchments,sampleBuildingTrip} from '../real-places.ts';
const json=name=>JSON.parse(gunzipSync(readFileSync(new URL('../assets/'+name,import.meta.url))));

test('local rider choices use mapped properties and physically connected OSM walks',()=>{
    const p=json('bangkok-real-places.json.gz');
    const g=new WalkGraph(json('bangkok-walk.json.gz'));
    const stops=[[100.487,13.742],[100.503,13.742],[100.526,13.736]].map((coords,i)=>({id:i+1,coords}));
    const groups=prepareBuildingCatchments(p,g,stops);
    const sample=sampleBuildingTrip(groups,()=>.34);
    assert.ok(sample);
    assert.notEqual(sample.fromId,sample.toId);
    assert.ok(p.homes.some(h=>h[0]===sample.from[0]&&h[1]===sample.from[1]));
    assert.ok(p.destinations.some(d=>d[0]===sample.to[0]&&d[1]===sample.to[1]));
    const entrance=stops[sample.fromId-1].coords,exit=stops[sample.toId-1].coords;
    const first=g.plan(entrance,[sample.from],true)[0],last=g.plan(exit,[sample.to])[0];
    assert.equal(first.state,'routed');assert.equal(last.state,'routed');
    assert.equal(first.meters,sample.walkIn);assert.equal(last.meters,sample.walkOut);
    assert.equal(sampleBuildingTrip(prepareBuildingCatchments(p,g,[{id:1,coords:[100.7,13.82]}]),()=>.5),null);
});

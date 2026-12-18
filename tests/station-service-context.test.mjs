import test from 'node:test';
import assert from 'node:assert/strict';
import {activeStationService,stationServiceContext} from '../station-service-context.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';

const {stations:lStops}=nycCorridorLayout(),{stations:sixStops}=nycSixLayout(lStops.length+1,2);
const l=lStops.find(s=>s.properties.name==='14 St-Union Sq');
const six=sixStops.find(s=>s.properties.name==='14 St-Union Sq (6)');
const stops=[...lStops,...sixStops];

test('service drill-down keeps the exact mapped Union Square platform, not the nearby transfer',()=>{
    assert.ok(l&&six&&l.id!==six.id);
    const ctx=stationServiceContext(six,2);
    assert.equal(activeStationService(ctx,stops,six.id,2),six);
    assert.equal(activeStationService(ctx,stops,l.id,2),null);
    assert.equal(activeStationService(ctx,stops,six.id,1),null);
    assert.equal(activeStationService(ctx,stops,six.id,null),null);
    assert.equal(activeStationService(stationServiceContext(l,1),stops,l.id,1),l);
});

test('removed, replaced, and moved stops cannot restore a stale map selection',()=>{
    const moved=structuredClone(six),ctx=stationServiceContext(moved,2);
    assert.equal(activeStationService(ctx,[moved],moved.id,2),moved);
    assert.equal(activeStationService(ctx,[l],moved.id,2),null);
    assert.equal(activeStationService(ctx,[l,structuredClone(moved)],moved.id,2),null);
    moved.geometry.coordinates[0]+=.0001;
    assert.equal(activeStationService(ctx,[l,moved],moved.id,2),null);
    assert.equal(activeStationService(null,[l,moved],moved.id,2),null);
});

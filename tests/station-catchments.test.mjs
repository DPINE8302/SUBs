import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStationCatchments,sampleCatchmentTrip} from '../station-catchments.ts';

test('served catchment cells follow real Bangkok district coverage without multiplying overlapping stations',()=>{
 const west={id:1,coords:[100.463,13.741]}, east={id:2,coords:[100.518,13.742]};
 const groups=buildStationCatchments([west,east,{...west,id:3},{id:'outside',coords:[100.201,13.70]}]);
 assert.deepEqual(groups.map(g=>g.id),[1,2]);
 const cells=groups.flatMap(g=>g.cells.map(c=>c.coords.join(',')));
 assert.equal(cells.length,new Set(cells).size);
 assert.equal(sampleCatchmentTrip(groups.slice(0,1),()=>.5),null);
 const p=sampleCatchmentTrip(groups,()=>.25);
 assert.ok(Math.abs(p[0][0]-p[1][0])>.04);
});

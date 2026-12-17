import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {buildNycDemand} from '../nyc-demand.ts';
import {indexNycSampleEndpoints,nycSampleAccessUpperBound} from '../nyc-first-service-access.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {MAX_ACCESS_METERS} from '../transit-routing.ts';

const arc=(a,b)=>{
    const r=Math.PI/180,dx=(a[0]-b[0])*r,dy=(a[1]-b[1])*r;
    return 12742000*Math.asin(Math.sqrt(Math.sin(dy/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dx/2)**2));
};
const wrap=positions=>positions.map((coords,id)=>({id,coords}));
const sample=(grid,stops,distance=arc)=>nycSampleAccessUpperBound(grid,stops,distance,MAX_ACCESS_METERS);
const remote=[[-73.890,40.750],[-73.879,40.754]];
const l=nycCorridorLayout(),six=nycSixLayout(7,2);
const tracks=[l.stations[0].geometry.coordinates,l.stations.at(-1).geometry.coordinates];
for(const name of ['nyc-corridor-job-pairs-2024','nyc-l-6-job-pairs-2024'])test(name+' proves only the negative access bounds on the active surveyed endpoints',()=>{
    const data=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/'+name+'.json.gz',import.meta.url))));
    const demand=buildNycDemand(data),grid=indexNycSampleEndpoints(demand.sampleEndpoints);
    assert.equal(demand.sampleEndpoints.length,name.includes('l-6')?215:151);
    assert.equal(sample(grid,wrap(remote)),0);
    assert.equal(sample(grid,wrap([tracks[0],remote[1]])),1);
    assert.equal(sample(grid,wrap(tracks)),undefined);
    assert.equal(sample(grid,wrap([...l.stations,...six.stations].map(stop=>stop.geometry.coordinates))),undefined);
});
test('an accepted workplace-only tract still participates in the access bound',()=>{
    const demand=buildNycDemand({meta:{primaryJobs:1,year:2024},
        tracts:[['36061000000',-74,40.74],['36081000001',-73.89,40.75]],jobs:[[0,1,1]]});
    assert.equal(demand.homes.length,1);assert.equal(demand.sampleEndpoints.length,2);
    const grid=indexNycSampleEndpoints(demand.sampleEndpoints);
    assert.equal(sample(grid,wrap([remote[0],[-73.888,40.751]])),undefined);
});
test('exact cutoff across grid boundaries, insufficient and uncertain input stay distinct',()=>{
    const point=[-74.01,40.74],grid=indexNycSampleEndpoints([point]);
    const deg=(180/Math.PI)/6371000;
    for(const sign of [1,-1])for(const m of [1799.999,1800.001]){
        const stops=wrap([[point[0],point[1]+sign*deg*m],remote[0]]);
        assert.equal(sample(grid,stops),m<1800?1:0);
    }
    assert.equal(sample(grid,wrap([point])),undefined);
    assert.equal(sample(undefined,wrap(remote)),undefined);
    assert.equal(sample(grid,wrap([point,[NaN,40.74]])),undefined);
    assert.equal(sample(grid,wrap(Array.from({length:1001},()=>remote[0]))),undefined);
    assert.equal(sample(indexNycSampleEndpoints(Array.from({length:501},()=>point)),wrap(remote)),undefined);
    assert.equal(nycSampleAccessUpperBound(grid,wrap(remote),arc,1850),undefined);
});
test('a dense miss spends only its fixed calculation budget and returns unknown',()=>{
    const points=Array.from({length:500},(_,i)=>[-74,40.74+(i%25)*.000001]);
    const stops=wrap(Array.from({length:1000},(_,i)=>[-74.028,40.74+(i%25)*.000001]));
    let calls=0;
    assert.equal(sample(indexNycSampleEndpoints(points),stops,(...p)=>{calls++;return arc(...p);}),undefined);
    assert.equal(calls,8192);
});

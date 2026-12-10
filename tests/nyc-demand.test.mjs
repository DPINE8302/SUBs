import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {test} from 'node:test';
import {buildNycDemand,nycTripIntake} from '../nyc-demand.ts';
const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-corridor-job-pairs-2024.json.gz',import.meta.url))));
test('actual Census MTA corridor job pairs reconcile and evening directions reverse',()=>{
 const c=buildNycDemand(pack);
 assert.equal(c.total,124492);assert.equal(pack.tracts.length,151);
 assert.equal(c.homes.reduce((n,p)=>n+p[2],0),c.total);
 for(let i=0;i<128;i++){
    const [a,b]=c.draw(i/128,8);
    assert.deepEqual(c.draw(i/128,17).slice(0,2),[b,a]);
 }
 assert.ok(Array.from({length:256},(_,i)=>c.draw(i/256,8)[2]).some(t=>t===9));
 assert.ok(Array.from({length:256},(_,i)=>c.draw(i/256,3)[2]).some(t=>t===2.25));
 assert.equal(nycTripIntake(3,12,c.total),0);
 assert.ok(nycTripIntake(8,12,c.total)>nycTripIntake(7,12,c.total));
 assert.ok(nycTripIntake(17,12,c.total)>0);
});

test('NYC starter source has six MTA stations and regular weekday corridor demand is not rail ridership',async()=>{
 const {nycCorridorLayout,NYC_CORRIDOR_COST}=await import('../nyc-corridor.ts');
 const {selectedCity,CITY_SANDBOX_NYC}=await import('../city-profile.ts');
 const {SANDBOX_DRAFT_KEY,resetGameProgress}=await import('../scenario-storage.ts');
 const data=JSON.parse(readFileSync(new URL('../assets/cities/NYC/nyc-l-14st-bedford.json',import.meta.url)));
 assert.equal(data.scheduledTrips.length,46);
 assert.deepEqual(nycCorridorLayout().stations.map(s=>s.properties.name),['8 Av','6 Av','14 St-Union Sq','3 Av','1 Av','Bedford Av']);
 assert.equal(nycCorridorLayout().lines[0].geometry.coordinates.length,22);
 assert.equal(nycCorridorLayout().stations.reduce((n,s)=>n+s.properties.cost,0)+nycCorridorLayout().lines[0].properties.cost,NYC_CORRIDOR_COST);
 assert.equal(selectedCity('?city=new-york'),'new-york');
 assert.equal(selectedCity('?city=new-york&challenge=arl2018'),'bangkok');
 assert.notEqual(CITY_SANDBOX_NYC,SANDBOX_DRAFT_KEY);
 const db=new Map();resetGameProgress({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)},100);
 assert.equal(JSON.parse(db.get(CITY_SANDBOX_NYC)).progress.simTime,25200);
 assert.equal(JSON.parse(db.get(SANDBOX_DRAFT_KEY)).progress.simTime,0);
});

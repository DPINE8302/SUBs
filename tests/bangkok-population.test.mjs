import test from 'node:test';
import assert from 'node:assert/strict';
import {bangkokDistricts,BMA_REGISTERED_THAI_TOTAL,districtAt,sandboxPopulationGrid} from '../bangkok-population.ts';

test('official district geometry joins each of 50 published counts exactly once',()=>{
    const districts=bangkokDistricts();
    assert.equal(districts.length,50);
    assert.equal(new Set(districts.map(d=>d.code)).size,50);
    assert.equal(districts.reduce((n,d)=>n+d.registeredThai,0),BMA_REGISTERED_THAI_TOTAL);
    assert.equal(districts.find(d=>d.name==='Pathum Wan').registeredThai,35_657);
    assert.equal(districts.find(d=>d.name==='Khlong Sam Wa').registeredThai,214_312);
});
test('maps central Bangkok landmarks to their actual district and excludes locations outside Bangkok',()=>{
    assert.equal(districtAt([100.531,13.739]).name,'Pathum Wan');
    assert.equal(districtAt([100.4927,13.7500]).name,'Phra Nakhon');
    assert.equal(districtAt([100.501,14.1]),null);
});
test('model sampling has no out-of-district cells and matches district density order',()=>{
    const grid=sandboxPopulationGrid();
    assert.ok(grid.length>300);
    const sum=grid.reduce((n,c)=>n+c.weight,0);
    assert.ok(Math.abs(sum-27629)<220);
    const density=c=>{const d=districtAt(c.coords);assert.ok(d);return d.registeredThai/d.areaKm2;};
    const ordered=[...grid].sort((a,b)=>density(a)-density(b));
    assert.ok(ordered.at(-1).weight>ordered[0].weight*2);
    for(let i=1;i<ordered.length;i++)assert.ok(ordered[i].weight>=ordered[i-1].weight);
});

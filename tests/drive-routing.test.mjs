import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {test} from 'node:test';
import {DriveGraph} from '../drive-routing.ts';

const points=[100.500,13.740,100.501,13.740,100.502,13.740,100.501,13.741,100.502,13.741];
const meta={format:1,bounds:[100.49,13.73,100.51,13.75]};
function make(turns=[]){return new DriveGraph([meta,points.map(p=>Math.round(p*1e5)),[
    0,1,11,50,0,1,2,12,50,0,1,3,13,40,40,3,4,14,30,30,4,2,15,30,30
],turns]);}
const origin=points.slice(0,2),end=points.slice(4,6);
test('one-way road is directional and outside coverage is not routed',()=>{
    const g=make();
    assert.equal(g.plan(origin,end).coords.length,3);
    assert.equal(g.plan(end,origin).state,'disconnected');
    assert.equal(g.plan([100,13],end).state,'uncovered');
});
test('mapped prohibited or mandatory turns change route; other approach is not incorrectly prohibited',()=>{
    for(const turns of [[1,11,12,0],[1,11,13,1]]){
        const g=make(turns);assert.equal(g.plan(origin,end).coords.length,5);
        assert.equal(g.plan(points.slice(2,4),end).coords.length,2);
    }
});
test('real Bangkok pack is attributed, constrained and routes farther than straight across the river',()=>{
    const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/bangkok-drive.json.gz',import.meta.url))));
    assert.equal(pack[0].vertices,62805);assert.equal(pack[0].turnRules,727);
    assert.equal(pack[0].sha256,'bced586c2d5a9270b6673a6d0619809664c87dbb7e058c3eb23b77e996ae4367');
    const g=new DriveGraph(pack),result=g.plan([100.48708,13.7468],[100.501,13.7489]);
    console.log('Bangkok river route',result.state,result.meters,result.seconds);
    assert.equal(result.state,'routed');assert.ok(result.meters>1550&&result.meters<8000);assert.ok(result.coords.length>20);
});

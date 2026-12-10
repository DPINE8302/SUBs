import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {WalkGraph,localMeters} from '../walk-routing.ts';

test('topology never connects geometric crossings or ignores one-way walk tags',()=>{
    const pts=[10050000,1374000,10050100,1374000,10050050,1373950,10050050,1374050];
    const g=new WalkGraph([{bounds:[100.49,13.73,100.51,13.75]},pts,[0,1,1,2,3,3]]);
    const west=[100.5,13.74],east=[100.501,13.74],north=[100.5005,13.7405];
    assert.equal(g.plan(west,[east])[0].state,'routed');
    assert.equal(g.plan(east,[west])[0].state,'disconnected');
    assert.equal(g.plan(west,[north])[0].state,'disconnected');
    assert.equal(g.plan([100.1,13.74],[east])[0].state,'uncovered');
    assert.equal(g.plan(east,[west],true)[0].state,'routed');
});

test('the shipped Bangkok graph follows mapped nodes across the Chao Phraya instead of beelining',()=>{
    const data=JSON.parse(gunzipSync(readFileSync(new URL('../assets/bangkok-walk.json.gz',import.meta.url))));
    assert.equal(data[1].length/2,62152);
    const g=new WalkGraph(data);
    const a=[100.495,13.739],b=[100.503,13.739];
    const [path]=g.plan(a,[b]);
    assert.equal(path.state,'routed');
    assert.ok(path.coords.length>15);
    assert.ok(path.meters>localMeters(a,b)*1.2);
    assert.ok(path.meters<1600);
    assert.ok(path.coords.every(p=>p.every(Number.isFinite)));
    assert.equal(g.plan([100.452,13.79],[b])[0].state,'uncovered');
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terminalBlocks,occupiesOutbound,decideSignals} from '../terminal-signals.ts';
const [west,east]=terminalBlocks(1,{id:'A',distance:30},{id:'B',distance:1030});
const req=(train,pattern,block=west.block,since=120)=>({train,pattern,block,since});
test('local and express at the same shared throat never release simultaneously; opposite independent end can release',()=>{
  const rs=[req(9,2),req(8,1),req(7,2,east.block)];
  const actual=decideSignals(rs,new Set(),new Map());
  assert.deepEqual(actual,decideSignals(rs.slice().reverse(),new Set(),new Map()));
  assert.deepEqual(actual.filter(v=>v.green).map(v=>v.train),[7,8]);
  assert.equal(actual.find(v=>v.train===9).reason,'competing');
  assert.deepEqual(decideSignals(rs,new Set([west.block]),new Map()).filter(v=>v.green).map(v=>v.train),[7]);
});
test('same station on independent infrastructure does not accidentally become a shared terminal',()=>{
  const [other]=terminalBlocks('separate',{id:'A',distance:30},{id:'F',distance:1030});
  assert.notEqual(other.block,west.block);
  const grants=decideSignals([req(1,1),req(2,2,other.block)],new Set(),new Map());
  assert.ok(grants.every(g=>g.green));
});
test('actual train movement clears the signal: slow or dwelling interior train holds it until tail clearance, staged stock does not',()=>{
  const pos=(distance,dir=1,staged=false)=>({distance,dir,staged});
  assert.equal(occupiesOutbound(west,pos(30)),true);
  assert.equal(occupiesOutbound(west,pos(249)),true);
  assert.equal(occupiesOutbound(west,pos(250)),false);
  assert.equal(occupiesOutbound(west,pos(30,-1)),false);
  assert.equal(occupiesOutbound(west,pos(30,1,true)),false);
  assert.equal(occupiesOutbound(east,pos(811,-1)),true);
  assert.equal(occupiesOutbound(east,pos(810,-1)),false);
  assert.equal(terminalBlocks(1,{id:1,distance:0},{id:2,distance:75})[0].clearance,75);
});
test('earliest waiting train wins, tied services rotate even when arrays are reversed',()=>{
  const last=new Map([[west.block,1]]);
  const obs=decideSignals([req(1,1),req(2,2)],new Set(),last);
  assert.equal(obs.find(x=>x.green).train,2);
  const aged=decideSignals([req(2,2),req(4,1,west.block,108)],new Set(),last);
  assert.equal(aged.find(x=>x.green).train,4);
});
test('bounded deterministic throughput with a stalled leader and aged late departures',()=>{
  const last=new Map(), staged=[req(1,1),req(2,2),req(3,1,west.block,180),req(4,2,west.block,180)];
  const releases=[];let previous=0;
  for(let tick=120;tick<=360;tick+=12){
    // Nose cleared at t+36 in this fixture, except train 1 stalls an extra 72s.
    const out=tick<previous?new Set([west.block]):new Set();
    for(const g of decideSignals(staged.filter(r=>r.since<=tick&&!releases.some(x=>x[0]===r.train)),out,last)){
      if(!g.green)continue;
      releases.push([g.train,tick]);previous=tick+(g.train===1?108:36);
      last.set(g.block,staged.find(r=>r.train===g.train).pattern);
    }
  }
  assert.deepEqual(releases,[[1,120],[2,228],[3,264],[4,300]]);
});

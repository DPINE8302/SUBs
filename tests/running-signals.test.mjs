import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runningAuthorities,protectedSpeed} from '../running-signals.ts';
const unit=(id,track,direction,distance)=>({id,track,direction,distance});
test('no lateral/proximity coupling; shared direction, including reverse, uses nearest actual predecessor',()=>{
   const cars=[unit(1,1,1,900),unit(2,1,1,735),unit(3,1,1,490),unit(4,1,-1,830),unit(5,1,-1,550),unit(6,6,1,735)];
   const expected=runningAuthorities(cars,100);
   assert.deepEqual([...expected.entries()].sort(),[ [2,{leader:1,available:40}],[3,{leader:2,available:120}],[4,{leader:5,available:155}] ]);
   assert.deepEqual([...runningAuthorities(cars.toReversed(),100)].sort(),[...expected].sort());
});
test('under coarse ticks and emergency stop, the follower cannot pass or enter the rear clearance; once leader moves, it releases',()=>{
    let x=0,v=22.22;const leader=550,margin=125;let max=0;
    for(let tick=0;tick<90;tick++){
        const allowed=leader-x-margin;
        v=protectedSpeed(Math.min(22.22,v+.8*12),allowed,12,.8);
        assert.ok(v*12+v*v/1.6<=Math.max(0,allowed)+1e-8);
        x+=v*12;max=Math.max(max,x);
        assert.ok(leader-x>=margin-1e-8);
    }
    assert.equal(v,0);assert.ok(leader-max<margin+.02);
    assert.ok(protectedSpeed(9.6,leader+200-x-margin,12,.8)>7);
});

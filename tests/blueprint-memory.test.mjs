import test from 'node:test';
import assert from 'node:assert/strict';
import {BlueprintMemory} from '../blueprint-memory.ts';
const A=[100.54,13.74],B=[100.56,13.75],C=[100.59,13.75];
test('session-only suspension keeps points, undo, redo and selected handle independent of edits',()=>{
 const initial={points:[A.slice(),B.slice()],undo:[[A.slice()]],redo:[[A.slice(),B.slice(),C.slice()]],moveHandle:1};
 const expected=structuredClone(initial);
 const memory=new BlueprintMemory();
 assert.equal(memory.suspend(initial),true);
 initial.points[0][0]=0;initial.undo[0].push(B);initial.redo=[];
 assert.deepEqual(memory.summary,{points:2,canUndo:true,canRedo:true});
 assert.deepEqual(memory.resume(),expected);
 assert.equal(memory.summary,null);assert.equal(memory.resume(),undefined);
});
test('an empty draft has no resume action, but zero points with redo can still be paused',()=>{
 const memory=new BlueprintMemory();
 assert.equal(memory.suspend({points:[],undo:[],redo:[],moveHandle:99}),false);
 assert.equal(memory.summary,null);
 assert.equal(memory.suspend({points:[],undo:[],redo:[[A]],moveHandle:99}),true);
 assert.equal(memory.summary.canRedo,true);
 assert.equal(memory.resume().moveHandle,-1);
});
test('a deliberate discard removes the entire suspended draft without leaving a history',()=>{
 const memory=new BlueprintMemory();
 memory.suspend({points:[A,B],undo:[[A]],redo:[],moveHandle:0});
 memory.discard();assert.equal(memory.resume(),undefined);
});

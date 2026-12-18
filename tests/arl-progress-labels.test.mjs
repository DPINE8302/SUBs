import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {emptyArlScore} from '../arl-cohort.ts';

const text=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',text,ts.ScriptTarget.Latest,true);
const source=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='renderArl')?.getText();
assert.ok(source);
const replay=ts.transpile(source+'\nrenderArl();',{target:ts.ScriptTarget.ES2022});
function draw(arlState,isPlaying=false){
 const nodes=new Map();
 const querySelector=selector=>{
  if(!nodes.has(selector))nodes.set(selector,{});
  return nodes.get(selector);
 };
 const playBtn={disabled:false};
 vm.runInNewContext(replay,{arlCard:{querySelector},arlState,isPlaying,playBtn,formatNumber:n=>n.toLocaleString('en-US')});
 assert.equal(playBtn.disabled,arlState.done);
 const read=key=>querySelector('[data-arl-'+key+']').textContent;
 return {stage:read('stage'),action:read('run'),released:read('released'),arrived:read('arrived')};
}
test('historical replay distinguishes fresh, running, paused-after-release and completed labels',()=>{
 const empty=emptyArlScore(),inProgress={...empty,released:2823,arrived:566,waiting:810,onboard:1447};
 assert.deepEqual(draw(empty),{stage:'READY',action:'Run observed morning',released:'0',arrived:'0'});
 assert.deepEqual(draw(empty,true),{stage:'RUNNING',action:'Pause replay',released:'0',arrived:'0'});
 assert.deepEqual(draw(inProgress,true),{stage:'RUNNING',action:'Pause replay',released:'2,823',arrived:'566'});
 assert.deepEqual(draw(inProgress),{stage:'Paused',action:'Resume observed morning',released:'2,823',arrived:'566'});
 for(const stillPlaying of [false,true]){
  const done=draw({...inProgress,released:5647,arrived:3200,done:true},stillPlaying);
  assert.deepEqual(done,{stage:'REPLAY COMPLETE',action:'Replay same morning',released:'5,647',arrived:'3,200'});
 }
});

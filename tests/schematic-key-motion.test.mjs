import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const part=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert.ok(start>=0&&end>start);return source.slice(start,end);};
const moving=part('    private moving(){','    private observer').replace('private moving','moving');
const invalidate=part('    invalidateCapturedTap(){','    private relative(');
const keyListener=part("        this.canvas.addEventListener('keydown'","        this.canvas.addEventListener('pointerup'");
const code=ts.transpile(`Object.assign(map,{ ${moving}, ${invalidate} });(function(){${keyListener}}).call(map);`,{target:ts.ScriptTarget.ES2022});

test('arrow pan and orbit share the motion cache, keep independent camera math, and settle once after the last key',()=>{
 const callbacks=new Map(),events=[];
 let next=0,clock=1200;
 const map={center:[100.49,13.685],bearing:15,pitch:49,motionTimer:0,motionUntil:0,draw(){events.push('exact repaint');},
  onKeyboardPan(){events.push(['keyboard pan',...this.center]);},
  canvas:{clientWidth:940,clientHeight:700,addEventListener(t,f){assert.equal(t,'keydown');this.press=f;}},
  unproject(p){events.push(['pan target',p.x,p.y,this.motionUntil]);return [100.5,13.7];},
  setSceneView(v){if(v.center)this.center=v.center;events.push(['scene',JSON.parse(JSON.stringify(v)),this.motionUntil]);},
  resetView(){events.push('reset');},zoomIn(){events.push('zoom in');},zoomOut(){events.push('zoom out');}};
 const window={
  setTimeout(fn,ms){const id=++next;callbacks.set(id,{fn,ms});return id;},
  clearTimeout(id){callbacks.delete(id);},
 };
 vm.runInNewContext(code,{map,window,performance:{now:()=>clock}});
 function press(key,options={}){
  let prevented=false;
  map.canvas.press({key,preventDefault(){prevented=true;},...options});
  return prevented;
 }
 assert.equal(press('ArrowRight'),true);
 assert.deepEqual(events.splice(0),[['pan target',530,350,1315],['scene',{center:[100.5,13.7]},1315],['keyboard pan',100.5,13.7]]);
 assert.equal(press('ArrowRight'),true,'mock position unchanged still handles the usual arrow');
 assert.deepEqual(events.splice(0),[['pan target',530,350,1315],['scene',{center:[100.5,13.7]},1315]],'no notification without actual camera movement');
 clock+=40;
 assert.equal(press('ArrowUp',{shiftKey:true}),true);
 assert.deepEqual(events.splice(0),[['scene',{bearing:15,pitch:64},1355]]);
 assert.deepEqual([...callbacks.values()].map(o=>o.ms),[121]);
 const original=map.motionTimer;
 assert.equal(press('ArrowLeft',{ctrlKey:true}),false);
 assert.equal(map.motionTimer,original);
 assert.equal(press('Home'),true);
 assert.deepEqual(events.splice(0),['reset']);
 callbacks.get(original).fn();
 assert.equal(map.motionUntil,0);
 assert.deepEqual(events,['exact repaint']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {captureMapView,sameHandoffCamera} from '../map-handoff.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
assert.match(app,/<h3 tabindex="-1" data-station-heading>/);
const marker='        select:(id,purpose)=>';
const begin=app.indexOf(marker),end=app.indexOf('\n        }});',begin);
assert.ok(begin>=0&&end>begin);
const code=ts.transpile('const choose='+app.slice(begin+'        select:'.length,end)+'\n};globalThis.choose=choose;',{target:ts.ScriptTarget.ES2022});
function scenario(alreadySelected=false){
 const coords=[100.5018,13.7445],stop={id:1,geometry:{coordinates:coords}},calls=[],frames=[];
 const state={focused:null,journeyOrigin:null,journeyDestination:null};
 const focus=name=>options=>{state.focused=name;calls.push([name,options.preventScroll]);};
 let ctx;
 ctx={captureMapView,sameHandoffCamera,stations:{features:[stop]},map:{getSource:()=>true,resize:()=>calls.push(['resize']),fitBounds:(bounds,opts)=>calls.push(['fit',bounds,opts])},
  mode:'none',stationsToggle:{checked:true},handleLayerToggle:()=>calls.push(['enable stations']),
  selectedStationId:alreadySelected?1:null,selectStationForInspection:id=>{ctx.selectedStationId=id;},
  setLeftPanelMode:mode=>{ctx.leftPanelMode=mode;},leftPanelMode:null,panelOpen:true,
  stationDetailsPanel:{scrollTop:341,querySelector:sel=>sel==='[data-station-heading]'?{focus:focus('station heading')}:null},
  renderStationDetails:()=>{},requestAnimationFrame:f=>frames.push(f),matchMedia:()=>({matches:true}),innerHeight:1024,
  maplibregl:{LngLatBounds:class {constructor(first,last){Object.assign(this,{first,last});}}},
  journeyPlannerPanel:{querySelector:sel=>({focus:focus(sel)})},planJourney:()=>calls.push(['plan']),renderJourneyPlannerPanel:()=>calls.push(['render journey']),
  journeyOrigin:null,journeyDestination:null,
 };
 vm.runInNewContext(code,ctx);
 return {ctx,coords,calls,frames,state,choose:ctx.choose};
}
test('inspect focus lands at the visible top immediately, and the existing deferred camera work cannot steal it back',()=>{
 const f=scenario();f.choose(1,'inspect');
 assert.equal(f.ctx.stationDetailsPanel.scrollTop,0);
 assert.equal(f.state.focused,'station heading');assert.deepEqual(f.calls,[['station heading',true]]);
 assert.equal(f.frames.length,1);
 f.state.focused='external control';
 f.frames[0]();
 assert.equal(f.state.focused,'external control');
 assert.equal(f.calls[1][0],'resize');assert.equal(f.calls[2][0],'fit');assert.equal(f.calls[2][2].padding.bottom,230);
});
test('choosing the same station resets a scrolled sheet without repeating the map fit',()=>{
 const f=scenario(true);f.choose(1,'inspect');f.frames[0]();
 assert.equal(f.ctx.stationDetailsPanel.scrollTop,0);
 assert.equal(f.state.focused,'station heading');
 assert.deepEqual(f.calls,[['station heading',true],['resize']]);
});
test('Journey origin and destination still focus their counterpart controls and do not enter inspect',()=>{
 for(const [purpose,next] of [['origin','destination'],['destination','origin']]){
  const f=scenario();f.choose(1,purpose);
  const point=purpose==='origin'?f.ctx.journeyOrigin:f.ctx.journeyDestination;
  assert.equal(point.type,'Point');assert.deepEqual(Array.from(point.coordinates),f.coords);
  assert.equal(f.ctx.stationDetailsPanel.scrollTop,341);assert.equal(f.frames.length,0);assert.equal(f.ctx.leftPanelMode,null);
  assert.deepEqual(f.calls,[['plan'],['render journey'],['[data-pick-station="'+next+'"]',true]]);
 }
});

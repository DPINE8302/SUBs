import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {pickLayerFocus} from '../layers-focus.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=app.indexOf('function handleFinishLineClick('),end=app.indexOf('function refreshDraftEditor(',start);
assert.ok(start>=0&&end>start);
const limit=app.slice(app.indexOf('function trackLayoutAtLimit('),app.indexOf('function updateCostDisplay('));
const code=ts.transpile(limit+'\n'+app.slice(start,end)+'\nglobalThis.finish=handleFinishLineClick;', {target:ts.ScriptTarget.ES2022});
function fixture(s={active:'quick'}){
 const document={activeElement:null,body:{kind:'body'}},calls=[];
 const node=(kind,visible=true)=>({kind,visible,focus(o){calls.push(['focus',kind,o.preventScroll]);document.activeElement=this;}});
 const nodes={quick:node('quick Finish'),panel:node('inspector Finish'),dockTrack:node('dock Track',s.dock!==false),
  buildTrack:node('inspector Track',s.panel!==false),canvas:node('map'),external:node('another control')};
 document.activeElement=nodes[s.active];
 const context={CAREER_MODE:false,document,quickFinish:nodes.quick,finishLineBtn:nodes.panel,buildTrackBtn:nodes.buildTrack,
  drawingLinePoints:[[100.5,13.74],[100.51,13.75]],lines:{features:[]},stations:{features:[]},mapHint:null,modeHint:{textContent:''},
  seekAlignment:()=>({coordinates:[[100.5,13.74],[100.51,13.75]],curves:[]}),constructionSurvey:{set(){}},
  placedQuote:()=>({ready:s.ready!==false,quote:{total:4_058_680},curves:[]}),
  updateCostDisplay:()=>calls.push(['quote unchanged']),simulationProgress:{budget:s.budget??5e9},
  payForConstruction:cost=>calls.push(['debit',cost]),nextLineId:2,ROUTE_COLORS:['#007b6b'],elevation:0,buildMethod:'cut-and-cover',trackCount:'parallel',
  updateDataSource:()=>{},updateSimulationNetwork:(persist,additive)=>calls.push(['network',persist,additive]),
  setMode:mode=>{calls.push(['mode',mode]);if(s.transferFocus)document.activeElement=nodes.external;
   else if([nodes.quick,nodes.panel].includes(document.activeElement))document.activeElement=document.body;},
  uiContainer:{querySelector:()=>nodes.dockTrack},map:{getCanvas:()=>nodes.canvas},pickLayerFocus,visibleLayerControl:n=>n.visible,
 };
 vm.runInNewContext(code,context);
 return {doc:document,nodes,calls,lines:context.lines.features,finish:context.finish};
}
test('success restores focus from a consumed quick or inspector Finish, with map only as fallback',()=>{
 for(const [active,target,more] of [['quick','dock Track',{}],['panel','inspector Track',{}],['quick','map',{dock:false,panel:false}]]){
  const f=fixture({active,...more});
  f.finish({currentTarget:f.nodes[active],detail:0});
  assert.equal(f.lines.length,1);assert.equal(f.lines[0].id,2);
  assert.deepEqual(f.calls,[['debit',4_058_680],['network',true,true],['mode','none'],['focus',target,true]]);
 }
});
test('canvas Enter, non-focused buttons and any deliberately moved focus are left alone',()=>{
 for(const config of [{active:'canvas'},{active:'external'},{active:'quick',transferFocus:true}]){
  const f=fixture(config);
  if(config.active==='canvas')f.finish();else f.finish({currentTarget:f.nodes.quick,detail:0});
  assert.equal(f.lines.length,1);
  assert.equal(f.doc.activeElement,config.active==='canvas'?f.nodes.canvas:f.nodes.external);
  assert.ok(!f.calls.some(c=>c[0]==='focus'));
 }
});
test('blocked or unaffordable finishes leave the original control focused and do not charge',()=>{
 for(const config of [{active:'quick',ready:false},{active:'panel',budget:5}]){
  const f=fixture(config);
  f.finish({currentTarget:f.nodes[config.active],detail:0});
  assert.equal(f.lines.length,0);
  assert.equal(f.doc.activeElement,f.nodes[config.active]);
  assert.ok(!f.calls.some(c=>c[0]==='focus'||c[0]==='debit'));
 }
});

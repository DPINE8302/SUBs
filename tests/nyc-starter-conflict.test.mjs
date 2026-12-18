import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const oldWindow=globalThis.window,oldLocation=globalThis.location;
globalThis.window={location:{search:'?city=new-york&map=simple'},localStorage:{getItem:()=>null,setItem(){}}};
globalThis.location=window.location;
const saves=await import('../scenario-storage.ts');
const nyc=await import('../nyc-corridor.ts');
if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
if(oldLocation===undefined)delete globalThis.location;else globalThis.location=oldLocation;
assert.equal(saves.DRAFT_KEY,'metro-atlas.new-york.sandbox.v1');

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const code=ts.transpile([
 part('function storeLayout(', 'function runManualSave('),
 part('function payForConstruction(', 'function removePracticeSites('),
 part('function startNewYork(', 'const unionL'),
 part('function paintStationQueueHalos(', 'function renderBlueprintMemory('),
 part('function loadScenario(', '// --- UI RENDERING'),
 'globalThis.witness=()=>({result:startNewYork(),lines:lines.features.length,stations:stations.features.length,progress:simulationProgress,status:draftStatus.textContent});',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const initial={version:2,savedAt:1000,layout:{lines:[],stations:[]},progress:{simTime:25200,budget:5_000_000_000}};
function setup({change=false,offline=false}={}){
 const noop=()=>{},worker=[],writes=[],mapUpdates=[],records=new Map(offline?[]:[[saves.DRAFT_KEY,JSON.stringify(initial)]]);
 const localStorage={getItem:k=>records.get(k)??null,setItem(k,v){writes.push(k);records.set(k,v);}};
 const guard=offline?undefined:saves.createDraftWriteGuard(localStorage);guard?.load();
 if(change)records.set(saves.DRAFT_KEY,JSON.stringify({...initial,progress:{simTime:25320,budget:3_000_000_000}}));
 const before=records.get(saves.DRAFT_KEY);
 const ctx={...nyc,loadDraft:saves.loadDraft,normalizeProgress:saves.normalizeProgress,localStorage,draftWriteGuard:guard,
  map:{getSource:()=>true,setFeatureState:noop},
  simulationWorker:{postMessage:v=>worker.push(JSON.parse(JSON.stringify(v)))},simulationProgress:{...initial.progress},simulationRevision:1,
  lines:{features:[]},stations:{features:[]},stationQueueObservation:null,inspectorWatch:'',panelOpen:false,leftPanelMode:'construction',
  stationService:null,selectedStationId:null,hoveredStationId:null,selectedLineId:null,nycDemandState:'ready',lastSavedTimestamp:offline?0:1000,lastProgressSave:0,savedMinute:0,suppressSave:false,
  draftStatus:{textContent:''},modeHint:{textContent:''},mode:'none',NYC_MODE:true,CAREER_MODE:false,RUSH_MODE:false,rushStarted:false,
  catchmentDemand:null,estimateFare:null,nextLineId:1,nextStationId:1,
  setPlaying:x=>worker.push({type:x?'START':'PAUSE'}),setMode:noop,fitCityCorridor:()=>mapUpdates.push('fit'),clearStationService:()=>false,
  emptyFareComparison:()=>{},invalidateTrip:noop,watchInspector:noop,renderFirstService:noop,refreshTrackSpeeds:noop,refreshSix:noop,
  updateProgressDisplay:noop,updateDataSource:id=>mapUpdates.push(id),
  showBanner:noop,
  manualSaveMessage:kind=>kind==='unavailable'?'Could not save on this device.':'Save blocked: another tab changed this mode.',
 };
 vm.runInNewContext(code,ctx);
 return {run:ctx.witness,worker,writes,mapUpdates,before,read:()=>records.get(saves.DRAFT_KEY),record:()=>saves.loadDraft(localStorage)};
}

test('same-timestamp empty NYC peer edit is refused before debit, build, fit or Run',()=>{
 const f=setup({change:true}),x=f.run();
 assert.equal(x.result.built,false);
 assert.match(x.result.message,/changed in another tab.*Nothing was built or charged/);
 assert.equal(x.lines,0);assert.equal(x.stations,0);assert.deepEqual({...x.progress},initial.progress);
 assert.deepEqual(f.worker,[]);assert.deepEqual(f.mapUpdates,[]);assert.deepEqual(f.writes,[]);
 assert.equal(f.read(),f.before);assert.equal(f.record().progress.simTime,25320);
});
test('unchanged empty NYC draft builds a single packaged L for the quoted cost and saves it before first run',()=>{
 const f=setup(),x=f.run();
 assert.equal(x.result.built,true);assert.equal(x.lines,1);assert.equal(x.stations,6);
 assert.equal(x.progress.budget,initial.progress.budget-nyc.NYC_CORRIDOR_COST);
 assert.equal(f.record().progress.budget,x.progress.budget);
 assert.equal(f.record().layout.lines.length,1);assert.deepEqual(f.writes,[saves.DRAFT_KEY]);
 assert.deepEqual(f.worker.map(m=>m.type),['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
 assert.equal(f.worker[1].payload.cost,nyc.NYC_CORRIDOR_COST);
});
test('genuinely empty practice without a guard remains playable and does not announce persistence',()=>{
 const f=setup({offline:true}),x=f.run();
 assert.equal(x.result.built,true);assert.equal(x.lines,1);assert.equal(x.stations,6);
 assert.match(x.status,/Could not save/);assert.deepEqual(f.writes,[]);assert.equal(f.read(),undefined);
 assert.equal(f.worker.at(-1).type,'START');
});

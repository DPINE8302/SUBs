import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const oldWindow=globalThis.window,oldLocation=globalThis.location;
globalThis.window={location:{search:'?city=bangkok&map=simple'},localStorage:{getItem:()=>null,setItem(){}}};
globalThis.location=window.location;
const saves=await import('../scenario-storage.ts');
const blue=await import('../blue-corridor.ts');
const {STARTER_LOCAL_TRAINS}=await import('../operating-lab.ts');
if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
if(oldLocation===undefined)delete globalThis.location;else globalThis.location=oldLocation;
assert.equal(saves.DRAFT_KEY,saves.SANDBOX_DRAFT_KEY);

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const code=ts.transpile([
 part('function storeLayout(', 'function runManualSave('),
 part('function payForConstruction(', 'function removePracticeSites('),
 part('const BANGKOK_STARTER_SAVE_CONFLICT=', 'function startNewYork('),
 part('function canStartBlueCorridor(', 'function dispatchAction('),
 part('function turfDistance(', 'function updateDataSource('),
 source.match(/const demoCoordinates=[^;]+;/)[0],
 source.match(/const STATION_BUILD_COST\s*=[^;]+;/)[0],
 part('function paintStationQueueHalos(', 'function renderBlueprintMemory('),
 part('function loadScenario(', '// --- UI RENDERING'),
 'globalThis.witness=variant=>{const result=variant==="blue"?startBlueCorridor():startDemo(variant==="express");return {result,lines:lines.features.length,stations:stations.features.length,progress:simulationProgress,status:draftStatus.textContent,notice:blueCorridorError.textContent};};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const initial={version:2,savedAt:1000,layout:{lines:[],stations:[]},progress:{simTime:25200,budget:5_000_000_000}};
function setup({change=false,offline=false,unknownBaseline=false}={}){
 const noop=()=>{},worker=[],writes=[],mapUpdates=[],notices=[],records=new Map(offline||unknownBaseline?[]:[[saves.DRAFT_KEY,JSON.stringify(initial)]]);
 const localStorage={getItem:k=>records.get(k)??null,setItem(k,v){writes.push(k);records.set(k,v);}};
 const guard=offline?undefined:saves.createDraftWriteGuard(localStorage);if(!unknownBaseline)guard?.load();
 if(change)records.set(saves.DRAFT_KEY,JSON.stringify({...initial,progress:{simTime:25320,budget:3_000_000_000}}));
 const before=records.get(saves.DRAFT_KEY);
 const ctx={...blue,normalizeLayout:saves.normalizeLayout,STARTER_LOCAL_TRAINS,BLUE_CORRIDOR_COST:blue.BLUE_CORRIDOR_COST,blueCorridorError:{textContent:''},loadDraft:saves.loadDraft,normalizeProgress:saves.normalizeProgress,localStorage,draftWriteGuard:guard,
  map:{getSource:()=>true,setFeatureState:noop,fitBounds:()=>mapUpdates.push('fit')},removePracticeSites:noop,
  matchMedia:()=>({matches:true}),maplibregl:{LngLatBounds:class {extend(){}}},
  simulationWorker:{postMessage:v=>worker.push(JSON.parse(JSON.stringify(v)))},simulationProgress:{...initial.progress},simulationRevision:1,
  lines:{features:[]},stations:{features:[]},stationQueueObservation:null,inspectorWatch:'',panelOpen:false,leftPanelMode:'construction',
  stationService:null,selectedStationId:null,hoveredStationId:null,selectedLineId:null,nycDemandState:'ready',lastSavedTimestamp:offline?0:1000,lastProgressSave:0,savedMinute:0,suppressSave:false,
  draftStatus:{textContent:''},modeHint:{textContent:''},mode:'none',NYC_MODE:false,CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,rushStarted:false,
  catchmentDemand:null,estimateFare:null,nextLineId:1,nextStationId:1,
  setPlaying:x=>worker.push({type:x?'START':'PAUSE'}),setMode:noop,fitCityCorridor:()=>mapUpdates.push('fit'),clearStationService:()=>false,
  emptyFareComparison:()=>{},invalidateTrip:noop,watchInspector:noop,renderFirstService:noop,refreshTrackSpeeds:noop,refreshSix:noop,
  updateProgressDisplay:noop,updateDataSource:id=>mapUpdates.push(id),
  showBanner:noop,
  showErrorBanner:msg=>notices.push(msg),manualSaveMessage:kind=>kind==='unavailable'?'Could not save on this device.':'Save blocked: another tab changed this mode.',
 };
 vm.runInNewContext(code,ctx);
 return {run:ctx.witness,revisionState:guard?.revisionStatus(),worker,writes,mapUpdates,notices,before,read:()=>records.get(saves.DRAFT_KEY),record:()=>saves.loadDraft(localStorage)};
}

for(const variant of ['blue','legacy','express']){
    test('Bangkok '+variant+' refuses observed equal-time peer save before local charge, fit or Run',()=>{
        const f=setup({change:true}),x=f.run(variant);
        assert.equal(f.revisionState,'conflict');
        assert.equal(x.lines,0);assert.equal(x.stations,0);assert.deepEqual({...x.progress},initial.progress);
        assert.deepEqual(f.worker,[]);assert.deepEqual(f.mapUpdates,[]);assert.deepEqual(f.writes,[]);
        assert.equal(f.read(),f.before);assert.equal(f.record().progress.simTime,25320);
        if(variant==='blue'){
            assert.equal(x.result.built,false);
            assert.match(x.result.message,/Bangkok save changed in another tab.*Nothing was built or charged/);
        }else{
            assert.equal(f.notices.length,1);
            assert.match(f.notices[0],/Bangkok save changed in another tab.*Nothing was built or charged/);
        }
    });
    test('Bangkok '+variant+' still commissions an unchanged network and permits local play with no guard',()=>{
        const online=setup(),live=online.run(variant);
        assert.equal(live.lines,variant==='blue'?1:2);assert.equal(live.stations,variant==='blue'?6:3);
        assert.equal(online.record().layout.lines.length,live.lines);
        assert.equal(online.record().progress.budget,live.progress.budget);
        assert.deepEqual(online.writes,[saves.DRAFT_KEY]);
        assert.deepEqual(online.worker.map(m=>m.type),['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
        const debit=online.worker[1].payload.cost;
        assert.ok(debit>0);assert.equal(live.progress.budget,initial.progress.budget-debit);
        if(variant==='blue')assert.equal(debit,blue.BLUE_CORRIDOR_COST);
        for(const option of [{offline:true},{unknownBaseline:true}]){
            const offline=setup(option),local=offline.run(variant);
            if(option.unknownBaseline)assert.equal(offline.revisionState,'unavailable');
            assert.equal(local.lines,live.lines);assert.equal(local.stations,live.stations);
            assert.deepEqual({...live.progress},{...local.progress});
            assert.equal(offline.worker.at(-1).type,'START');
            assert.match(local.status,/Could not save/);assert.equal(offline.read(),undefined);assert.deepEqual(offline.writes,[]);
        }
    });
}

import {STATION_BUILD_COST} from '../career-stop-command.ts';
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
    `const STATION_BUILD_COST=${STATION_BUILD_COST};`,
 part('function paintStationQueueHalos(', 'function renderBlueprintMemory('),
 part('function loadScenario(', '// --- UI RENDERING'),
 'globalThis.witness=variant=>{const result=variant==="blue"?startBlueCorridor():startDemo(variant==="express");return {result,lines:lines.features.length,stations:stations.features.length,progress:simulationProgress,status:draftStatus.textContent,notice:blueCorridorError.textContent};};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const initial={version:2,savedAt:1000,layout:{lines:[],stations:[]},progress:{simTime:25200,budget:5_000_000_000}};
function setup({change=false,offline=false,unknownBaseline=false,budget=initial.progress.budget}={}){
 const current={...initial,progress:{...initial.progress,budget}};
 const noop=()=>{},worker=[],writes=[],mapUpdates=[],notices=[],records=new Map(offline||unknownBaseline?[]:[[saves.DRAFT_KEY,JSON.stringify(current)]]);
 const localStorage={getItem:k=>records.get(k)??null,setItem(k,v){writes.push(k);records.set(k,v);}};
 const guard=offline?undefined:saves.createDraftWriteGuard(localStorage);if(!unknownBaseline)guard?.load();
 if(change)records.set(saves.DRAFT_KEY,JSON.stringify({...initial,progress:{simTime:25320,budget:3_000_000_000}}));
 const before=records.get(saves.DRAFT_KEY);
 const ctx={...blue,normalizeLayout:saves.normalizeLayout,STARTER_LOCAL_TRAINS,BLUE_CORRIDOR_COST:blue.BLUE_CORRIDOR_COST,blueCorridorError:{textContent:''},loadDraft:saves.loadDraft,normalizeProgress:saves.normalizeProgress,localStorage,draftWriteGuard:guard,
  map:{getSource:()=>true,setFeatureState:noop,fitBounds:()=>mapUpdates.push('fit')},removePracticeSites:noop,
  matchMedia:()=>({matches:true}),maplibregl:{LngLatBounds:class {extend(){}}},
  simulationWorker:{postMessage:v=>worker.push(JSON.parse(JSON.stringify(v)))},simulationProgress:{...current.progress},simulationRevision:1,
  lines:{features:[]},stations:{features:[]},stationQueueObservation:null,inspectorWatch:'',panelOpen:false,leftPanelMode:'construction',
  stationService:null,selectedStationId:null,hoveredStationId:null,selectedLineId:null,nycDemandState:'ready',lastSavedTimestamp:offline?0:1000,lastProgressSave:0,savedMinute:0,suppressSave:false,
  draftStatus:{textContent:''},modeHint:{textContent:''},mode:'none',NYC_MODE:false,CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,rushStarted:false,
  catchmentDemand:{stops:0,attempts:0,rail:0,source:"loading"},estimateFare:null,nextLineId:1,nextStationId:1,
  isPlaying:false,setPlaying:x=>{ctx.isPlaying=x;worker.push({type:x?'START':'PAUSE'});},setMode:noop,fitCityCorridor:()=>mapUpdates.push('fit'),clearStationService:()=>false,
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


const viewCode=ts.transpile([
    part('function formatLedger(', 'function formatBudget('),
    part('const BANGKOK_STARTER_SAVE_CONFLICT=', 'function startNewYork('),
    part('function turfDistance(', 'function updateDataSource('),
    source.match(/const demoCoordinates=[^;]+;/)[0],
       `const STATION_BUILD_COST=${STATION_BUILD_COST};`,
    "let demoButton,expressDemoButton;let NYC_MODE=mode==='nyc',CAREER_MODE=mode==='career',RUSH_MODE=mode==='rush',ARL_MODE=mode==='arl';",
    part('    demoButton = document.createElement', '    blueCorridorCard=document.createElement'),
    'function visibleDemos(){',
    part('    if (!missionMarkup) return;', '    if(blueCorridorCard)blueCorridorCard.hidden=!canStartBlueCorridor();\n    const goal'),
    '}',
    'globalThis.witness=()=>{visibleDemos();return {budget:bangkokDemoBuildCost(),demoButton,expressDemoButton};};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function quoteView(mode='sandbox'){
    class Element{
        constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.hidden=false;}
        setAttribute(key,value){this.attrs[key]=value;}
        append(...items){this.children.push(...items);}
        appendChild(item){this.append(item);}
        search(id){return this.id===id?this:this.children.map(c=>c.search(id)).find(Boolean);}
    }
    const stationRows=[],lineRows=[],constructionPanel=new Element('panel');
    const document={createElement:tag=>new Element(tag),getElementById:id=>constructionPanel.search(id)??null};
    const ctx={mode,constructionPanel,document,missionMarkup:{},stations:{features:stationRows},lines:{features:lineRows},
        formatCurrency:()=>'$0',NYC_CORRIDOR_COST:0};
    vm.runInNewContext(viewCode,ctx);
    return {stationRows,lineRows,constructionPanel,quote:()=>document.getElementById('bangkok-demo-cost'),render:ctx.witness};
}

test('the exact shared price is visible in empty Bangkok Sandbox and describes both stock demo buttons',()=>{
    const f=quoteView(),first=f.render(),quote=f.quote();
    assert.equal(quote.tag,'p');assert.equal(quote.hidden,false);
    assert.equal(quote.textContent,'Either demo costs $100,296,720.31 in-game to build.');
    assert.equal(quote.className,'local-draft-note');
    assert.equal(f.constructionPanel.children[0],quote,'the ordinary flow paragraph is before the two buttons');
    assert.equal(first.demoButton.attrs['aria-describedby'],quote.id);
    assert.equal(first.expressDemoButton.attrs['aria-describedby'],quote.id);
    for(const rows of [f.lineRows,f.stationRows]){
        rows.push({});
        const next=f.render();
        assert.equal(quote.hidden,true);assert.equal(next.demoButton.hidden,true);assert.equal(next.expressDemoButton.hidden,true);
        rows.pop();
        f.render();assert.equal(quote.hidden,false);
    }
    for(const mode of ['career','rush','arl','nyc']){
        const other=quoteView(mode),render=other.render();
        assert.equal(other.quote(),null);
        assert.equal(render.demoButton.attrs['aria-describedby'],undefined);
        assert.equal(render.expressDemoButton.attrs['aria-describedby'],undefined);
    }
});

for(const variant of ['legacy','express'])test(variant+' upfront quote equals the debit and the existing strict cash threshold',()=>{
    const price=quoteView().render().budget;
    assert.equal(price,100_296_720.30799754);
    const exact=setup({budget:price});
    const built=exact.run(variant);
    assert.equal(built.progress.budget,0);assert.equal(built.lines,2);assert.equal(built.stations,3);
    assert.equal(exact.worker[1].payload.cost,price);
    assert.equal(exact.record().progress.budget,0);
    const short=setup({budget:price-.01});
    const denied=short.run(variant);
    assert.equal(denied.progress.budget,price-.01);assert.equal(denied.lines,0);assert.equal(denied.stations,0);
    assert.deepEqual(short.worker,[]);assert.deepEqual(short.mapUpdates,[]);assert.deepEqual(short.writes,[]);
    assert.equal(short.read(),short.before);assert.match(short.notices[0],/cannot fund/);
});

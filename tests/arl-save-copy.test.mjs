import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {ARL_START,emptyArlScore} from '../arl-cohort.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import {fleetSize,departureInterval} from '../service-fleet.ts';
import {manualSaveMessage} from '../save-shortcut.ts';
import {rushOpeningProgress} from '../rush-hour.ts';

const prior=globalThis.location;
globalThis.location={search:'?city=bangkok&challenge=arl2018'};
const saves=await import('../scenario-storage.ts?historical-replay-save-test');
if(prior===undefined)delete globalThis.location;else globalThis.location=prior;
assert.equal(saves.DRAFT_KEY,'bangkok-transit.arl2018.v1');

const worker=new URL('../simulation.worker.ts',import.meta.url),workerTs=readFileSync(worker,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(workerTs).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',worker);
    deps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const compiled=ts.transpile(workerTs.replaceAll('import.meta.url',JSON.stringify(worker.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['main','prepareArl','loadScenario','storeLayout','runManualSave'];
const exactFns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
const description=app.split('\n').find(s=>s.includes('Your layout, balance, and clock save on this device. Trains start fresh after reload.'));
const fromTick=app.split('\n').find(s=>s.includes('simulationProgress = normalizeProgress({ simTime, budget, funding:payload.funding'));
const boot=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='initSimulationWorker').body.statements
    .map(s=>s.getText()).filter(s=>s.includes('simulationWorker.postMessage('));
assert.ok(description&&fromTick&&boot.length>0);
const source=ts.transpile([...exactFns,
    'function renderUI(){'+description+'}',
    'function applyTick(payload){const {simTime,budget}=payload;'+fromTick+'}',
    'function initSimulationWorker(){'+boot.join('\n')+'}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function tab(localStorage,{arl=true,rush=false,career=false}={}){
    let seed=429,timer;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const messages=[],received=new Map(),banners=[],noop=()=>{};
    const self={postMessage(m){received.set(m.type,structuredClone(m.payload));},
        setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    vm.runInNewContext(compiled,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>{messages.push({type,payload:structuredClone(payload)});self.onmessage({data:{type,payload}});};
    const context={
        ARL_MODE:arl,RUSH_MODE:rush,CAREER_MODE:career,NYC_MODE:false,ACTIVE_CITY:'bangkok',
        localStorage,createDraftWriteGuard:saves.createDraftWriteGuard,normalizeProgress:saves.normalizeProgress,
        ARL_START,ARL_BASE_BUDGET,arlCorridorLayout,emptyArlScore,fleetSize,departureInterval,arlState:null,
        rushOpeningProgress,rushCapitalBudget:72000000,completedSessionTrips:0,playBtn:{disabled:false},
        lines:{features:[]},stations:{features:[]},simulationProgress:{simTime:0,budget:5e9},
        simulationWorker:{postMessage:m=>send(m.type,m.payload)},draftWriteGuard:undefined,draftStatus:{},
        nextLineId:1,nextStationId:1,lastSavedTimestamp:0,lastProgressSave:0,savedMinute:0,suppressSave:false,isPlaying:false,
        drawingLinePoints:[],blueprintMemory:{},hoveredStationId:null,selectedStationId:null,leftPanelMode:'construction',
        manualSaveMessage,updateProgressDisplay:noop,updateDataSource:noop,clearStationService:()=>false,
        setLeftPanelMode:noop,renderArl:noop,addProgressReset:noop,offerEditionMigration:noop,
        window:{addEventListener:noop},URLSearchParams,location:{search:'?challenge=arl2018&map=simple'},
        initMap:noop,startSchematic:noop,showBanner:text=>banners.push(text),
        setPlaying(playing){context.isPlaying=playing;send(playing?'START':'PAUSE');},
        updateSimulationNetwork(persist){
            send('UPDATE_NETWORK',{lines:context.lines.features,stations:context.stations.features,revision:1,persist});
        },
    };
    vm.createContext(context);vm.runInContext(source,context);
    return {context,messages,received,banners,send,step(n){for(let i=0;i<n;i++)timer();return received.get('TICK');}};
}
const initial=arlCorridorLayout(6,300);
const storage=()=>{const rows=new Map();return {getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),rows};};

test('Historical replay Save describes the reset actually taken after a real 07:30 run',async()=>{
    const store=storage();
    store.setItem('unrelated','unchanged');
    saves.saveDraft(store,initial,{simTime:25200,budget:1e8},1000);
    const first=tab(store);
    first.context.renderUI();
    const initialGuidance=first.context.draftStatus.textContent;
    await first.context.main();
    assert.equal(first.context.simulationProgress.simTime,25200);
    first.context.setPlaying(true);
    const live=first.step(150);
    assert.equal(live.simTime,27000);
    assert.equal(live.arl.arrived,566);
    assert.equal(live.budget,99999475.56608173);
    first.context.applyTick(live);
    first.context.runManualSave();
    assert.equal(first.banners.at(-1),'Historical replay setup saved. Reload restarts at 07:00.');
    assert.equal(first.context.draftStatus.textContent,first.banners.at(-1));
    assert.equal(saves.loadDraft(store).progress.simTime,27000,'keep the existing serialized clock');
    assert.equal(saves.loadDraft(store).progress.budget,live.budget,'keep the existing serialized cash');

    const fresh=tab(store);
    await fresh.context.main();
    assert.equal(fresh.context.simulationProgress.simTime,25200);
    assert.equal(fresh.context.simulationProgress.budget,100000000);
    assert.equal(fresh.received.get('CHECKPOINT').progress.simTime,25200);
    assert.deepEqual(fresh.context.lines.features.map(l=>[l.properties.fleet,l.properties.interval]),[[6,300]]);
    assert.equal(fresh.context.lines.features[0].geometry.coordinates.length,129);
    assert.equal(fresh.context.draftStatus.textContent,'Historical replay setup saved. Reload restarts at 07:00.');
    assert.match(initialGuidance,/setup.*Reload restarts at 07:00/);
    assert.deepEqual([...store.rows.keys()],['unrelated',saves.DRAFT_KEY]);
    assert.equal(store.getItem('unrelated'),'unchanged');
});

test('ordinary Save captions, Rush restart captions, and failed ARL saves stay unchanged',()=>{
    for(const [flags,expected] of [
        [{arl:false},'Layout, balance, and clock saved on this device.'],
        [{arl:false,career:true},'Layout, balance, and clock saved on this device.'],
        [{arl:false,rush:true},'Rush Hour setup saved. A reload restarts at 07:00.'],
    ]){
        const view=tab(storage(),flags).context;
        view.renderUI();
        view.draftWriteGuard={save:()=>({kind:'saved',savedAt:1000})};
        view.runManualSave();
        assert.equal(view.draftStatus.textContent,expected);
    }
    const arl=tab(storage()).context;
    arl.renderUI();
    arl.draftWriteGuard={save:()=>({kind:'conflict'})};
    arl.runManualSave();
    assert.match(arl.draftStatus.textContent,/Save stopped/);
    assert.doesNotMatch(arl.draftStatus.textContent,/setup saved/);
});

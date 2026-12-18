import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {ARL_START,ARL_END,ARL_DRAIN_END,emptyArlScore} from '../arl-cohort.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import {fleetSize,departureInterval} from '../service-fleet.ts';
import {manualSaveMessage} from '../save-shortcut.ts';
import {rushOpeningProgress} from '../rush-hour.ts';
import {gameMinutesPerRealSecond} from '../simulation-clock.ts';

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
const names=['main','prepareArl','loadScenario','storeLayout','runManualSave','updateProgressDisplay','formatCurrency','formatLedger','formatBudget','formatCashflow'];
const exactFns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
const description=app.split('\n').find(s=>s.includes('Your layout, balance, and clock save on this device. Trains start fresh after reload.'));
const fromTick=app.split('\n').find(s=>s.includes('simulationProgress = normalizeProgress({ simTime, budget, funding:payload.funding'));
const tickGuard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
const cashflowTick=app.split('\n').find(s=>s.includes('cashflowDisplay.textContent = formatCashflow(cashflowPerHour,'));
const boot=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='initSimulationWorker').body.statements
    .map(s=>s.getText()).filter(s=>s.includes('simulationWorker.postMessage('));
assert.ok(description&&fromTick&&tickGuard&&cashflowTick&&boot.length>0);
const source=ts.transpile([...exactFns,
    'function renderUI(){'+description+'}',
    'function applyTick(payload){'+tickGuard+'const {simTime,budget,cashflowPerHour}=payload;'+fromTick+'updateProgressDisplay();'+cashflowTick+'}',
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
        ARL_MODE:arl,RUSH_MODE:rush,CAREER_MODE:career,NYC_MODE:false,ACTIVE_CITY:'bangkok',pendingSandboxFare:undefined,
        pendingCareerStop:undefined,pendingCareerTrack:undefined,
        localStorage,createDraftWriteGuard:saves.createDraftWriteGuard,normalizeProgress:saves.normalizeProgress,
        ARL_START,ARL_BASE_BUDGET,arlCorridorLayout,emptyArlScore,fleetSize,departureInterval,arlState:null,
        rushOpeningProgress,rushCapitalBudget:72000000,completedSessionTrips:0,playBtn:{disabled:false},
        lines:{features:[]},stations:{features:[]},simulationProgress:{simTime:0,budget:5e9},simulationRevision:0,
        simulationWorker:{postMessage:m=>send(m.type,m.payload)},draftWriteGuard:undefined,draftStatus:{},
        nextLineId:1,nextStationId:1,lastSavedTimestamp:0,lastProgressSave:0,savedMinute:0,suppressSave:false,isPlaying:false,
        drawingLinePoints:[],blueprintMemory:{},hoveredStationId:null,selectedStationId:null,leftPanelMode:'construction',
        manualSaveMessage,updateDataSource:noop,clearStationService:()=>false,mode:'none',
        playbackPace:1,gameMinutesPerRealSecond,timeDisplay:{},budgetDisplay:{},cashflowDisplay:{},
        document:{querySelector:()=>null,querySelectorAll:()=>[]},updateFundingDisplay:noop,
        fareCents:()=>120,clearResolvedStationBudgetHint:noop,
        setLeftPanelMode:noop,renderArl:noop,addProgressReset:noop,offerEditionMigration:noop,
        window:{addEventListener:noop},URLSearchParams,location:{search:'?challenge=arl2018&map=simple'},
        initMap:noop,startSchematic:noop,showBanner:text=>banners.push(text),
        setPlaying(playing){context.isPlaying=playing;send(playing?'START':'PAUSE');},
        updateSimulationNetwork(persist){
            send('UPDATE_NETWORK',{lines:context.lines.features,stations:context.stations.features,revision:++context.simulationRevision,persist});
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

test('a true Historical replay starts an empty hour; the real attempt ledger and Pause/Resume remain comparable',async()=>{
    const store=storage();saves.saveDraft(store,arlCorridorLayout(2,600),{simTime:ARL_START,budget:ARL_BASE_BUDGET},1000);
    const game=tab(store),view=game.context;
    const hour=view.cashflowDisplay,stepSeconds=12;
    const toClose=(ARL_END-ARL_START)/stepSeconds,tail=(ARL_DRAIN_END-ARL_END)/stepSeconds;
    const exactAttempt=p=>({arl:p.arl,queues:p.stationQueues,arrived:p.totalRidership,
        ledger:[p.budget,p.fareReceipts,p.operatingSpend,p.stationOverhead,p.lineAccounts],services:p.services});
    await view.main();
    assert.equal(view.timeDisplay.textContent,'07:00');
    assert.equal(hour.textContent,'+$0/hr');
    view.setPlaying(true);
    const beforeClose=game.step(toClose-1);view.applyTick(beforeClose);
    assert.equal(beforeClose.simTime,ARL_END-stepSeconds);
    view.setPlaying(false);assert.equal(hour.textContent,'+$0/hr');
    view.setPlaying(true);
    const firstClose=game.step(1);view.applyTick(firstClose);
    assert.equal(view.timeDisplay.textContent,'08:00');
    assert.equal(firstClose.arl.released,5647);assert.equal(firstClose.arl.arrived,1430);
    assert.equal(hour.textContent,'+$634/hr');
    assert.equal(firstClose.cashflowPerHour,firstClose.fareReceipts-firstClose.operatingSpend);
    const firstEnd=game.step(tail);view.applyTick(firstEnd);
    assert.equal(firstEnd.simTime,ARL_DRAIN_END);assert.equal(firstEnd.arl.done,true);assert.equal(firstEnd.arl.arrived,3025);
    assert.equal(hour.textContent,'+$634/hr');
    assert.ok(firstEnd.fareReceipts-firstEnd.operatingSpend-firstClose.cashflowPerHour>1000,'prior attempt had a material unclosed tail');
    view.setPlaying(false);
    view.prepareArl(); // Existing Replay control performs this before sending START.
    assert.equal(view.timeDisplay.textContent,'07:00');
    assert.equal(view.simulationProgress.budget,ARL_BASE_BUDGET);
    assert.equal(hour.textContent,'+$0/hr','clear the previous close before a new tick can arrive');
    assert.notEqual(firstEnd.revision,view.simulationRevision);
    view.applyTick(firstEnd);assert.equal(hour.textContent,'+$0/hr');assert.equal(view.timeDisplay.textContent,'07:00');
    view.setPlaying(true);
    view.applyTick(firstClose);assert.equal(hour.textContent,'+$0/hr','queued old 08:00 packet is discarded even after START');
    const early=game.step(1);view.applyTick(early);
    assert.equal(early.cashflowPerHour,0);assert.equal(view.timeDisplay.textContent,'07:00');
    const repeatClose=game.step(toClose-1);view.applyTick(repeatClose);
    assert.equal(repeatClose.cashflowPerHour,firstClose.cashflowPerHour);
    assert.equal(hour.textContent,'+$634/hr');
    assert.deepEqual(exactAttempt(repeatClose),exactAttempt(firstClose));
    const repeatEnd=game.step(tail);view.applyTick(repeatEnd);
    assert.equal(hour.textContent,'+$634/hr');
    assert.deepEqual(exactAttempt(repeatEnd),exactAttempt(firstEnd));
});

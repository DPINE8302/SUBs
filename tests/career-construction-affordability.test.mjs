import {blueCorridorLayout} from '../blue-corridor.ts';
import {STATION_BUILD_COST as stationCost} from '../career-stop-command.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {parseLaunchSelection} from '../launch-selection.ts';
import {CAREER_RULES} from '../career-finance.ts';
import {nycCorridorLayout,nycSixLayout,NYC_CORRIDOR_COST} from '../nyc-corridor.ts';
import {loadDraft,normalizeLayout,normalizeProgress,saveDraft} from '../scenario-storage.ts';
import {departureInterval,fleetSize,MAX_FLEET} from '../service-fleet.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';
import {prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {QUOTE_FORMATTER} from '../construction-quote.ts';
import {serviceObjective,firstDispatchStep} from '../first-service.ts';
import {manualSaveMessage} from '../save-shortcut.ts';

const wp=new URL('../simulation.worker.ts',import.meta.url),src=readFileSync(wp,'utf8'),imports=new Map();
for(const {fileName} of ts.preProcessFile(src).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',wp);
    imports.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const js=ts.transpile(src.replaceAll('import.meta.url',JSON.stringify(wp.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function commands(fn){
    const block=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===fn)?.body;
    assert.ok(block);
    return ts.transpile(block.statements.map(s=>s.getText()).filter(s=>s.includes('simulationWorker.postMessage(')).join('\n'),{target:ts.ScriptTarget.ES2022});
}
const boot=commands('initSimulationWorker');
const EMPTY={stations:[],lines:[]},OPENING=CAREER_RULES.openingTime,CASH=CAREER_RULES.openingDollars;
const usd=value=>Math.round(value*100)/100;
const byMode={
    nyc:['nyc-ground-alternatives.json.gz','nyc-corridor-job-pairs-2024.json.gz','nyc-l-6-job-pairs-2024.json.gz','nyc-l-6-ground-alternatives.json.gz'],
    bkk:['bangkok-real-places.json.gz','bangkok-walk.json.gz'],
};

async function runtime(search,{network=EMPTY,progress,packaged=false}={}){
    const mode=parseLaunchSelection(search),nyc=mode.city==='new-york';
    let state=627,callback,ready;
    const demand=new Promise(resolve=>{ready=resolve;});
    const outbox=[],latest=new Map(),math=Object.create(Math),pack=byMode[nyc?'nyc':'bkk'];
    math.random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
    const self={
        postMessage(m){
            outbox.push(structuredClone(m));
            latest.set(m.type,structuredClone(m.payload));
            if(m.type==='NYC_DATA_STATE'||m.type==='PLACEMAP_DATA'||
               (m.type==='PLACEMAP_UNAVAILABLE'&&!nyc))ready(m);
        },
        setInterval(f){callback=f;return 1;},
        clearInterval(){callback=undefined;},
    };
    if(packaged)self.fetch=async url=>{
        assert.equal(url.protocol,'file:','only local packaged fixtures');
        assert.ok(pack.includes(url.pathname.split('/').at(-1)),url.pathname);
        return new Response(readFileSync(url));
    };
    vm.runInNewContext(js,{exports:{},require:key=>imports.get(key),self,URL,Math:math,Response,Blob,TextDecoder,DecompressionStream});
    const packets=[];
    const postMessage=m=>{packets.push(m.type);self.onmessage({data:m});};
    const send=(type,payload)=>postMessage({type,payload});
    const simulationWorker={postMessage};
    vm.runInNewContext(boot,{
        NYC_MODE:nyc,CAREER_MODE:mode.career,ACTIVE_CITY:mode.city,
        simulationProgress:{simTime:nyc||mode.career?OPENING:0,budget:mode.career?CASH:5e9},simulationWorker,
    });
    const startup=packets.slice();
    if(progress)send('RESTORE_PROGRESS',progress); // After boot, main() restores the save before loading its network.
    send('UPDATE_NETWORK',{...network,revision:1,persist:true});
    if(packaged){
        send('GET_DEMAND_GRID');
        const result=await Promise.race([demand,new Promise((_,reject)=>setTimeout(()=>reject(Error('Packaged city data timed out')),10000).unref())]);
        if(nyc)assert.deepEqual({...result.payload},{state:'ready',jobs:124492,extended:false});
        else assert.equal(result.payload.footprints.length,6177);
    }
    return {startup,send,outbox,latest:type=>latest.get(type),checkpoint:()=>latest.get('CHECKPOINT').progress,
        run(n){for(let i=0;i<n;i++)callback();return latest.get('TICK');}};
}
const NYC='?city=new-york',CAREER='&rules=career';
const saveModuleUrl=new URL('../scenario-storage.ts',import.meta.url),saveModuleSource=readFileSync(saveModuleUrl,'utf8');
const saveImports=new Map();
for(const {fileName} of ts.preProcessFile(saveModuleSource).importedFiles){
    const url=new URL(fileName.endsWith('.ts')?fileName:fileName+'.ts',saveModuleUrl);
    saveImports.set(fileName,await import(url.href));
}
const saveCode=new vm.Script(ts.transpile(saveModuleSource,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const actualSaveSlot=city=>{
    const exports={};
    saveCode.runInNewContext({exports,location:{search:`?city=${city}${CAREER}`},
        require:key=>key==='./city-profile.ts'?{...saveImports.get(key),ACTIVE_CITY:city}:saveImports.get(key)});
    assert.equal(exports.DRAFT_KEY,`metro-atlas.${city}.career.v1`);
    return exports;
};



const fn=['payForConstruction','loadScenario','updateSimulationNetwork','startNewYork','onMapClick','setMode','practicePinsAreDecorative','changeFleet',
    'updateDrawingUIState','stationPlacementHint','clearResolvedStationBudgetHint','setPlaying','currentLayout','storeLayout','showStarterSaveReceipt','formatCurrency','formatLedger','turfDistance',
    'requestCareerStop','receiveCareerStop','requestCareerTrack','receiveCareerTrack','updateCareerTrackSwitchNote','captureCareerTrackDraft','ownsCareerTrackDraft','bindCareerTrackFinishKeys','addProgressReset','handleFinishLineClick','createExpress','removeExpress','changeInterval','addNewYorkSix','startDemo','startBlueCorridor','addNewYorkQ'];
const uiCode=ts.transpile(ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&fn.includes(s.name?.text)||
    ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText()==='ROUTE_COLORS'))
    .map(s=>s.getText()).join('\n'),{target:ts.ScriptTarget.ES2022});
const intervalControl='select[aria-label="Departure interval"]';
const intervalBinding=(()=>{
    const start=app.indexOf('        const intervalPicker=');
    const end=app.indexOf('        for (const btn of container.querySelectorAll<HTMLButtonElement>',start);
    assert.ok(start>=0&&end>start);
    return ts.transpile('function mountTestInterval(container,line,currentService,displayedRevision){'+app.slice(start,end)+'}',
        {target:ts.ScriptTarget.ES2022});
})();
const nyc=NYC+CAREER;
async function screen({progress,network=EMPTY,packaged=true,city='new-york',writable=false}={}){
    const isNyc=city==='new-york';
    const live=await runtime(`?city=${city}${CAREER}`,{network,progress,packaged});
    live.outbox.length=0;
    const packets=[],nodes=[],writes=[],banners=[],noop=()=>{};
    let denyWrite=false;
    const records=new Map(),store={getItem:key=>records.get(key)??null,removeItem:key=>records.delete(key),
        setItem:(key,value)=>{if(denyWrite)throw Error('fixture quota');records.set(key,value);writes.push(value);}};
    const saveSlot=actualSaveSlot(city);
    let guard;
    if(writable){saveSlot.saveDraft(store,network,live.checkpoint(),1000);guard=saveSlot.createDraftWriteGuard(store);guard.load();writes.length=0;}
    const copy=x=>structuredClone(x);
    const button=()=>({style:{},attrs:{},classList:{toggle(){}},setAttribute(key,value){this.attrs[key]=value;},removeAttribute(key){delete this.attrs[key];},focus(){nodes.push('unexpected focus');}});
    const options=button(),canvas=button(),modeHint={},mapHint={dataset:{}},lineSource={setData(){}};
    const ctx={
        completeFirstManualTrack:noop,practiceMarkers:[],NYC_MODE:isNyc,CAREER_MODE:true,RUSH_MODE:false,ARL_MODE:false,nycDemandState:packaged?'ready':'unavailable',
        normalizeProgress,normalizeLayout,nycCorridorLayout,NYC_CORRIDOR_COST,STATION_BUILD_COST:stationCost,
        fleetSize,MAX_FLEET,loadDraft:()=>null,localStorage:{getItem:()=>null},lastSavedTimestamp:0,lastProgressSave:0,savedMinute:0,
        lines:{features:copy(network.lines)},stations:{features:copy(network.stations)},simulationProgress:live.checkpoint(),
        draftWriteGuard:guard,draftStatus:{},suppressSave:false,simulationRevision:1,ordinaryResetComplete:false,
        careerStopRequest:0,careerTrackRequest:0,pendingCareerStop:undefined,pendingCareerTrack:undefined,
        CAREER_TRACK_PENDING:'Checking funds for the submitted track…',careerFinishSpace:new WeakMap(),QUOTE_FORMATTER,trackAnchorCue:undefined,
        window:{setTimeout(fn){ctx.lateTrack=fn;return 1;},clearTimeout(){}},
        careerTrackModeNote:undefined,renderCityCareerTrackNote:undefined,CAREER_STOP_PENDING:'Checking construction funds for this station…',
        showErrorBanner:message=>banners.push(message),
        stationsToggle:{checked:true},mapGeneration:1,map:{getLayer:()=>true,getSource:()=>lineSource,getCanvas:()=>canvas},
        document:{querySelector:()=>null,getElementById:()=>options,activeElement:canvas},matchMedia:()=>({matches:false}),
        panelOpen:true,leftPanelMode:'construction',mode:'none',modeHint,mapHint,
        nextStationId:1+Math.max(0,...network.stations.map(s=>s.id)),nextLineId:1+Math.max(0,...network.lines.map(l=>l.id)),drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,costDisplay:null,
        playBtn:button(),pauseBtn:button(),buildTrackBtn:button(),buildStationBtn:button(),deleteBtn:button(),
        blueCorridorCard:null,blueCorridorError:{},blueprintMemory:new BlueprintMemory(),finder:null,undoPointBtn:null,finishLineBtn:null,quickUndo:null,quickFinish:null,mapActions:null,
        uiContainer:{dataset:{panel:'open',mapReady:'true'},querySelectorAll:()=>[],querySelector:()=>null},
        isPlaying:false,rushStarted:false,rushState:{done:false},fleetChangeMessage:'',serviceCounts:{},
        hoveredStationId:null,selectedStationId:null,selectedLineId:null,stationService:null,
        simulationWorker:{postMessage(m){packets.push(copy(m));live.send(m.type,copy(m.payload));}},
        showPanel(open){ctx.panelOpen=open;ctx.uiContainer.dataset.panel=open?'open':'closed';},
        connectedTrackCount:x=>Number(x.lines.length>0&&x.stations.length>=2),
        updateDraftOptionsToggle:noop,updateDataSource:noop,updateProgressDisplay:noop,renderBlueprintMemory:noop,
        emptyFareComparison:()=>({}),invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,renderFirstService:noop,
        updateCostDisplay:noop,clearStationHover:noop,startNycConstructionSurvey:noop,fitCityCorridor:noop,
        replaceStationQueueObservation:noop,clearStationService:()=>false,renderArl:noop,renderRush:noop,
        renderRouteDetailsPanel:noop,showBanner:noop,manualSaveMessage:()=>'',estimateFare:null,pendingFareReset:undefined,catchmentDemand:{source:packaged?'ready':'loading'},inspectorWatch:'',
    };
    vm.createContext(ctx);vm.runInContext(uiCode,ctx);
    const owner=ctx.simulationWorker;
    const receive=m=>{
        if(m.type==='CAREER_STOP_RESULT')ctx.receiveCareerStop(owner,m.payload);
        if(m.type==='CAREER_TRACK_RESULT')ctx.receiveCareerTrack(owner,m.payload);
        if(m.type==='TICK'&&m.payload.revision===ctx.simulationRevision){
            ctx.simulationProgress=normalizeProgress(m.payload);
        }
    };
    const drain=()=>{const sent=live.outbox.splice(0);for(const m of sent)receive(m);return sent;};
    return {ctx,owner,live,packets,nodes,canvas,drain,receive,writes,store,banners,saveSlot,
        readSave:()=>saveSlot.loadDraft(store),blockWrites(){denyWrite=true;},allowWrites(){denyWrite=false;},overwrite:(layout,progress,stamp)=>saveSlot.saveDraft(store,layout,progress,stamp),
        build:()=>ctx.startNewYork(),
        enterStation:()=>ctx.setMode('place-station'),
        station({coords=isNyc?[-73.985,40.74]:[100.50,13.77],defer=false}={}){
            const [lng,lat]=coords;ctx.onMapClick({point:{x:80,y:20},lngLat:{lng,lat}});if(!defer)drain();
        },
        addTrain:()=>ctx.changeFleet(ctx.lines.features[0],1),
        tick(n){
            const t=live.run(n);
            ctx.simulationProgress=normalizeProgress({simTime:t.simTime,budget:t.budget,careerClock:t.careerClock});
            return t;
        }};
}

test('corrected NYC Career: the actual starter debits once, the assigned fourth train bills later, reload keeps cost and time',async()=>{
 const f=await screen();
 const started=f.build();
 assert.equal(started.built,true);
 assert.deepEqual(f.packets.map(x=>x.type),['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
 assert.equal(NYC_CORRIDOR_COST,191407470);
 assert.equal(f.ctx.simulationProgress.budget,2808592530);
 assert.equal(f.live.checkpoint().budget,2808592530);
 assert.equal(f.ctx.stations.features.length,6);
 assert.equal(f.ctx.lines.features[0].properties.fleet,3);
 f.addTrain();
 assert.equal(f.ctx.lines.features[0].properties.fleet,4);
 assert.equal(f.ctx.simulationProgress.budget,2808592530);
 assert.equal(f.packets.filter(x=>x.type==='BUILD_INFRASTRUCTURE').length,1);
 const quarter=f.tick(75);
 assert.equal(quarter.simTime,26100);
 assert.equal(usd(quarter.lineAccounts[1].crew),45625);
 assert.equal(usd(quarter.stationOverhead),75);
 assert.equal(usd(quarter.lineAccounts[1].movement),48);
 assert.equal(usd(quarter.operatingSpend),45748);
 f.ctx.setPlaying(false);
 const records=new Map();
 const store={getItem:key=>records.get(key)??null,setItem:(key,value)=>records.set(key,value)};
 saveDraft(store,f.ctx.currentLayout(),f.live.checkpoint(),1000);
 const restored=loadDraft(store);
 assert.equal(restored.progress.budget,quarter.budget);
 assert.equal(restored.progress.simTime,26100);
 const re=await screen({network:restored.layout,progress:restored.progress});
 assert.equal(re.live.checkpoint().budget,quarter.budget);
 assert.equal(re.live.checkpoint().simTime,26100);
 assert.equal(re.ctx.lines.features[0].properties.fleet,4);
 re.ctx.setPlaying(true);
 const t=re.tick(1);
 assert.equal(t.simTime,26112);
 assert.equal(t.budget,quarter.budget);
 assert.deepEqual(re.packets.map(x=>x.type),['START']);
 assert.equal(quarter.budget,2808554447);
 assert.equal(quarter.totalRidership,7);
 assert.equal(quarter.fareReceipts,7665);
});

test('one cent below the packaged route price posts nothing; the exact route price debits once',async()=>{
 for(const budget of [NYC_CORRIDOR_COST-.01,NYC_CORRIDOR_COST]){
    const f=await screen({progress:{simTime:25992,budget}});
    const out=f.build(),enough=budget===NYC_CORRIDOR_COST;
    assert.equal(out.built,enough);
    assert.equal(f.ctx.simulationProgress.simTime,25992);
    assert.equal(f.live.checkpoint().simTime,25992);
    assert.equal(f.live.checkpoint().budget,enough?0:budget);
    assert.equal(f.packets.filter(m=>m.type==='BUILD_INFRASTRUCTURE').length,Number(enough));
    if(!enough)assert.match(out.message,/Not enough construction funds/);
 }
});

test('one cent below station price writes a visible map status; exact funds debit once',async()=>{
 for(const budget of [stationCost-.01,stationCost]){
    const f=await screen({progress:{simTime:25992,budget}});
    f.enterStation();
    assert.equal(f.ctx.panelOpen,false);
    assert.equal(f.ctx.mapHint.textContent,'Tap the map to place a station ($25.0M in-game).');
    const enough=budget===stationCost;
    f.station();
    assert.equal(f.ctx.mode,'place-station');
    assert.deepEqual(f.nodes,[]);
    assert.equal(f.ctx.document.activeElement,f.canvas);
    assert.equal(f.ctx.stations.features.length,Number(enough));
    assert.equal(f.ctx.simulationProgress.budget,enough?0:budget);
    assert.equal(f.ctx.simulationProgress.simTime,25992);
    assert.deepEqual(f.packets.map(m=>m.type),['BUILD_CAREER_STOP']);
    if(!enough){
        assert.equal(f.ctx.mapHint.textContent,'Station costs $25.0M. $0.01 short.');
        assert.equal(f.ctx.modeHint.textContent,f.ctx.mapHint.textContent);
        // Once funds become sufficient, a same-tool placement returns to the
        // regular guidance, rather than insisting after a successful build.
        f.live.send('RESTORE_PROGRESS',{simTime:25992,budget:stationCost});
        f.ctx.simulationProgress=f.live.checkpoint();
        f.station();
        assert.equal(f.ctx.simulationProgress.budget,0);
        assert.equal(f.ctx.stations.features.length,1);
        assert.equal(f.ctx.mapHint.textContent,'Tap the map to place a station ($25.0M in-game).');
        assert.equal(f.ctx.document.activeElement,f.canvas);
        assert.deepEqual(f.nodes,[]);
    }
 }
});


// Use the real formatting, budget paint and panel budget markup rather than reconstructing the display.
const budgetFunctions=['formatBudget','formatCurrency','formatLedger','updateProgressDisplay','clearResolvedStationBudgetHint'];
const budgetSource=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&budgetFunctions.includes(s.name?.text)).map(s=>s.getText());
const budgetService=app.match(/^\s*(<div class="ledger-inline">Available budget <strong data-ledger-budget>\$\{[^}]+\}<\/strong><\/div>)$/m)?.[1];
const budgetBuild=app.match(/^\s*(if\(!RUSH_MODE\)constructionPanel\.insertAdjacentHTML\('beforeend','<div class="ledger-inline">Available budget .*\);)$/m)?.[1];
assert.ok(budgetService&&budgetBuild);
const budgetRenderer=ts.transpile([...budgetSource,budgetBuild,'const serviceMarkup=`'+budgetService+'`;',
    'updateProgressDisplay(); ({hud:budgetDisplay.textContent,updated:[construction.textContent,service.textContent],initial:[initialBuild,serviceMarkup]});',
].join('\n'),
    {target:ts.ScriptTarget.ES2022});
function readBudget(budget,career=true){
    const ledgerBuild={},ledgerService={};
    const context={
        CAREER_MODE:career,RUSH_MODE:false,simulationProgress:{simTime:25500,budget},mode:'none',
        timeDisplay:{},budgetDisplay:{},playbackPace:1,gameMinutesPerRealSecond:()=>2,
        updateFundingDisplay(){},fareCents:()=>300,
        constructionPanel:{insertAdjacentHTML(_where,markup){context.initialBuild=markup;}},
        construction:ledgerBuild,service:ledgerService,initialBuild:'',
        document:{querySelector:()=>null,querySelectorAll:()=>[ledgerBuild,ledgerService]},
    };
    const out=vm.runInNewContext(budgetRenderer,context);
    return {budget:out.hud,updated:[...out.updated],initial:[...out.initial].map(html=>html.match(/data-ledger-budget>([^<]+)/)?.[1])};
}
test('Career budget keeps real nonzero sub-dollar cash and debt visible everywhere',()=>{
    for(const [value,expected] of [[-.05,'−$0.05'],[-.01,'−$0.01'],[.01,'$0.01'],[.05,'$0.05'],[0,'$0'],[-0,'$0'],[-.001,'$0'],[1,'$1'],[-1,'$-1'],[1.234e6,'$1.2M']]){
        assert.deepEqual(readBudget(value),{budget:expected,updated:[expected,expected],initial:[expected,expected]});
    }
    assert.deepEqual(readBudget(-.05,false),{budget:'$0',updated:['$0','$0'],initial:['$0','$0']},'non-Career display style is unchanged');
});

test('native NYC early build save restores accrued upkeep, while clockless legacy starts accruing at load',async()=>{
    const built=await screen({progress:{simTime:25200,budget:NYC_CORRIDOR_COST+40.95}});
    assert.equal(built.build().built,true);
    const t=built.tick(24);
    assert.equal(t.simTime,25488);
    assert.equal(t.budget,40.95);
    assert.equal(t.operatingSpend,0);
    built.ctx.setPlaying(false);
    const records=new Map(),store={getItem:key=>records.get(key)??null,setItem:(key,value)=>records.set(key,value)};
    saveDraft(store,built.ctx.currentLayout(),built.live.checkpoint(),1000);
    const saved=loadDraft(store);
    assert.ok(saved.progress.careerClock.stations>0);
    const resumed=await screen({network:saved.layout,progress:saved.progress});
    assert.equal(resumed.live.checkpoint().budget,40.95);
    assert.equal(resumed.live.checkpoint().simTime,25488);
    assert.deepEqual(resumed.live.checkpoint().careerClock,saved.progress.careerClock);
    resumed.ctx.setPlaying(true);
    const posted=resumed.tick(1);
    assert.equal(posted.simTime,25500);
    assert.equal(posted.operatingSpend,41);
    assert.equal(posted.lineAccounts[1].movement,16);
    assert.equal(posted.stationOverhead,25);
    assert.equal(posted.fareReceipts,0);
    assert.equal(posted.budget,-.05);
    assert.equal(readBudget(posted.budget).budget,'−$0.05');
    assert.equal(resumed.packets.some(m=>m.type==='BUILD_INFRASTRUCTURE'),false);
    assert.equal(resumed.tick(1).budget,posted.budget,'the next tick does not duplicate maintenance');
    const legacy=await screen({network:saved.layout,progress:{simTime:25488,budget:40.95}});
    assert.equal(legacy.live.checkpoint().budget,40.95);
    legacy.ctx.setPlaying(true);
    const current=legacy.tick(1);
    assert.equal(current.operatingSpend,1.64);
    assert.equal(current.budget,39.31);
    assert.equal(readBudget(current.budget).budget,'$39','the old whole-dollar style remains above $1');
});

// Keep the exact production progress/milestone writes in the foreground replay.
const foregroundFns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&
    ['formatBudget','updateProgressDisplay','renderFirstService'].includes(s.name?.text)).map(s=>s.getText());
const applyTick=app.match(/const previousTickBudget=simulationProgress\.budget;\s*simulationProgress = normalizeProgress\(\{ simTime, budget, funding:payload.funding, fareCents:payload.fareCents,careerClock:payload.careerClock \}\);\s*updateProgressDisplay\(previousTickBudget\);/)?.[0];
assert.ok(applyTick,'replay the actual accepted TICK budget and HUD assignment');
const foreground=ts.transpile(foregroundFns.join('\n'),{target:ts.ScriptTarget.ES2022});
const tickDisplay=new vm.Script(ts.transpile('{'+applyTick+'\nrenderFirstService();}',{target:ts.ScriptTarget.ES2022}));
function foregroundReplay(f){
    const c=f.ctx,widgets=new Map(),hintWrites=[];
    let text=c.mapHint.textContent;
    Object.defineProperty(c.mapHint,'textContent',{get:()=>text,set:next=>{text=next;hintWrites.push(next);}});
    c.document.querySelectorAll=()=>[];
    Object.assign(c,{timeDisplay:{},budgetDisplay:{},playbackPace:1,gameMinutesPerRealSecond:()=>2,
        updateFundingDisplay:()=>{},fareCents:x=>x,missionMarkup:{dataset:{},querySelector:q=>{
            if(!widgets.has(q))widgets.set(q,{attrs:{},setAttribute(name,value){this.attrs[name]=value;},removeAttribute(name){delete this.attrs[name];}});
            return widgets.get(q);
        }},demoButton:null,expressDemoButton:null,completedSessionTrips:0,missionSignature:'',dispatchGuide:null,
        practiceButton:{},practiceMarkers:[],serviceObjective,firstDispatchStep});
    vm.runInContext(foreground,c);
    return {writes:hintWrites, tick(){
        const payload=f.live.run(1);
        Object.assign(c,{payload,simTime:payload.simTime,budget:payload.budget,completedSessionTrips:payload.totalRidership});
        tickDisplay.runInContext(c);return payload;
    }};
}

test('an active station refusal survives real low-fund ticks, then clears only once when actual fares make it affordable',async()=>{
    const f=await screen({network:nycCorridorLayout(),progress:{simTime:OPENING,budget:stationCost-.01}});
    f.ctx.setPlaying(true);f.enterStation();f.station();
    const replay=foregroundReplay(f),normal='Tap to place a station ($25.0M in-game). Use Track to connect new stops.';
    assert.equal(f.ctx.mapHint.textContent,'Station costs $25.0M. $0.01 short.');
    let first,latest;
    for(let i=0;i<300;i++){
        latest=replay.tick();
        if(latest.budget<stationCost&&!first){
            assert.equal(f.ctx.mapHint.textContent,'Station costs $25.0M. $0.01 short.');
            assert.deepEqual(replay.writes,[]);
        }else if(!first){first=latest;assert.deepEqual(replay.writes,[normal]);}
    }
    assert.equal(first?.simTime,25668);
    assert.equal(first?.budget,25001053.99);
    assert.equal(latest.budget,25232742.99);
    assert.equal(f.ctx.budgetDisplay.textContent,'$25.2M');
    assert.equal(f.ctx.mapHint.textContent,normal);
    assert.equal(f.ctx.modeHint.textContent,normal);
    assert.equal(f.ctx.mapHint.dataset.stationBudgetRefusal,undefined);
    assert.equal(f.ctx.document.activeElement,f.canvas);
    assert.deepEqual(f.nodes,[]);
    assert.deepEqual(f.packets.map(m=>m.type),['START','BUILD_CAREER_STOP'],'the rejected purchase cannot change affordability');
    assert.deepEqual(replay.writes,[normal],'stable affordable ticks must not reannounce');
});

test('offline low funds remain refused, and a funded tick does not overwrite the different active tool’s hint',async()=>{
    const f=await screen({network:nycCorridorLayout(),progress:{simTime:OPENING,budget:stationCost-.01},packaged:false});
    f.ctx.setPlaying(true);f.enterStation();f.station();
    const replay=foregroundReplay(f);
    for(let i=0;i<90;i++){
        const t=replay.tick();
        assert.equal(t.totalRidership,0);
        assert.ok(t.budget<stationCost);
    }
    assert.equal(f.ctx.mapHint.textContent,'Station costs $25.0M. $0.01 short.');
    assert.deepEqual(replay.writes,[]);

    const online=await screen({network:nycCorridorLayout(),progress:{simTime:OPENING,budget:stationCost-.01}});
    online.ctx.setPlaying(true);online.enterStation();online.station();
    const o=foregroundReplay(online);
    online.ctx.setMode('delete');
    assert.equal(online.ctx.mapHint.dataset.stationBudgetRefusal,undefined);
    assert.deepEqual(o.writes,['Tap an existing track or station to remove it.']);
    let firstAffordable;
    for(let i=0;i<300;i++){
        const t=o.tick();
        if(!firstAffordable&&t.budget>=stationCost)firstAffordable=t;
    }
    assert.equal(firstAffordable?.simTime,25668,'use a real crossing worker packet with another active tool');
    assert.equal(online.ctx.mapHint.textContent,'Tap an existing track or station to remove it.');
    assert.deepEqual(o.writes,['Tap an existing track or station to remove it.']);
    assert.equal(online.ctx.document.activeElement,online.canvas);
    assert.deepEqual(online.nodes,[]);
});

const stopCheck='BUILD_CAREER_STOP',stopResult='CAREER_STOP_RESULT';
const postedStop=f=>f.packets.find(m=>m.type===stopCheck);
const stage=f=>{f.enterStation();f.station({defer:true});};
const receipt=f=>f.live.outbox.find(m=>m.type===stopResult);

for(const billFirst of [true,false])test(`an actual queued Career maintenance tick ${billFirst?'before':'after'} Stop preserves truthful cash and cold layout`,async()=>{
    const f=await screen({network:nycCorridorLayout(),progress:{simTime:OPENING,budget:stationCost},writable:true});
    f.ctx.setPlaying(true);f.tick(24);f.live.outbox.length=0;
    assert.equal(f.ctx.simulationProgress.simTime,25488);
    if(billFirst)assert.equal(f.live.run(1).budget,24999959);
    stage(f);
    assert.equal(f.ctx.simulationProgress.budget,stationCost,'no optimistic debit');
    assert.equal(f.ctx.stations.features.length,6,'no optimistic station');
    assert.equal(f.writes.length,0);
    assert.equal(f.ctx.document.activeElement,f.canvas);
    assert.equal(f.ctx.mapHint.textContent,'Checking construction funds for this station…');
    const result=receipt(f);
    assert.equal(result.payload.result,billFirst?'funds':'accepted');
    if(billFirst)assert.equal(result.payload.availableCents,2_499_995_900);
    else assert.deepEqual([result.payload.progress.simTime,result.payload.progress.budget],[25488,0]);
    assert.deepEqual(f.packets.map(m=>m.type),['START',stopCheck]);
    f.station({defer:true});
    assert.equal(f.packets.length,2,'second pointer activation does not send or charge');
    f.live.send(stopCheck,postedStop(f).payload); // duplicate transport delivery is ignored
    assert.equal(f.live.outbox.filter(m=>m.type===stopResult).length,1);
    const packets=f.drain();
    assert.equal(f.ctx.stations.features.length,billFirst?6:7);
    assert.deepEqual(packets.map(m=>m.type),billFirst?['TICK',stopResult]:[stopResult,'SERVICE_STATE']);
    if(billFirst)assert.match(f.ctx.mapHint.textContent,/\$41\.00 short/);
    else assert.equal(f.readSave().progress.budget,0,'one authoritative joined write before later operating expense');
    assert.equal(f.writes.length,billFirst?0:1);
    f.receive(result);assert.equal(f.writes.length,billFirst?0:1,'duplicate result cannot write again');
    assert.equal(f.ctx.isPlaying,true);
    if(!billFirst)f.live.run(1);
    f.drain();f.ctx.storeLayout(); // same real guarded save called by ordinary checkpoint path
    const cold=f.readSave();
    assert.deepEqual([cold.progress.simTime,cold.progress.budget,cold.layout.stations.length],
        [25500,billFirst?24999959:-41.16,billFirst?6:7]);
    const fresh=await screen({network:cold.layout,progress:cold.progress,packaged:false});
    assert.deepEqual(normalizeProgress(fresh.ctx.simulationProgress),structuredClone(cold.progress));
});

test('Career Stop pending gates committed edits, but Pause and tools do not revoke the owned same-Worker receipt',async()=>{
    const f=await screen({network:nycCorridorLayout(),progress:{simTime:25488,budget:stationCost},writable:true});
    stage(f);
    const result=receipt(f),line=f.ctx.lines.features[0],before=JSON.stringify(f.ctx.lines.features);
    assert.equal(result.payload.result,'accepted');
    f.ctx.changeFleet(line,1);f.ctx.changeInterval(line,240);f.ctx.createExpress(line);f.ctx.removeExpress(line);
    f.ctx.handleFinishLineClick();f.ctx.startDemo();f.ctx.startBlueCorridor();f.ctx.startNewYork();
    f.ctx.addNewYorkSix();await f.ctx.addNewYorkQ();
    assert.equal(f.ctx.loadScenario(EMPTY),'skipped');
    f.ctx.setMode('delete');f.station({defer:true});
    assert.deepEqual(f.packets.map(m=>m.type),[stopCheck]);
    assert.equal(JSON.stringify(f.ctx.lines.features),before);
    f.ctx.setPlaying(true);f.ctx.setPlaying(false);
    assert.deepEqual(f.packets.map(m=>m.type),[stopCheck,'START','PAUSE']);
    f.ctx.receiveCareerStop({},result.payload);assert.equal(f.writes.length,0,'wrong worker cannot adopt');
    f.drain();
    assert.equal(f.ctx.mode,'delete');assert.equal(f.ctx.document.activeElement,f.canvas);
    assert.equal(f.ctx.stations.features.length,7);assert.equal(f.ctx.simulationProgress.budget,0);
    assert.equal(f.live.checkpoint().simTime,25488);assert.equal(f.live.checkpoint().budget,0);
    assert.equal(f.writes.length,1);
    assert.deepEqual([f.readSave().layout.stations.length,f.readSave().progress.budget],[7,0]);
});

test('authorized same-Worker Stop is coherent despite a competing save; an actually retired view cannot save its late result',async()=>{
    for(const retired of [false,true]){
        const f=await screen({network:nycCorridorLayout(),progress:{simTime:25488,budget:stationCost},writable:true});
        stage(f);
        const existing=f.readSave();
        f.overwrite(retired?EMPTY:existing.layout,{...existing.progress,budget:retired?CASH:stationCost-123},existing.savedAt);
        f.writes.length=0;
        if(retired){f.ctx.ordinaryResetComplete=true;f.ctx.suppressSave=true;}
        f.drain();
        assert.equal(f.writes.length,0);
        assert.equal(f.ctx.stations.features.length,retired?6:7);
        assert.equal(f.ctx.simulationProgress.budget,retired?stationCost:0);
        assert.equal(f.readSave().layout.stations.length,retired?0:6);
        assert.equal(f.readSave().progress.budget,retired?CASH:stationCost-123);
        if(!retired)assert.match(f.banners.at(-1),/another tab changed this save/);
    }
});

test('NYC connected platform Stop receipt precedes all actual cached extension and inspector packets',async()=>{
    const first=nycCorridorLayout(),extension=nycSixLayout(7,2);
    const combined=normalizeLayout({stations:[...first.stations,...extension.stations],lines:[...first.lines,...extension.lines]});
    const union=first.stations.find(s=>s.id===3).geometry.coordinates;
    const before={...combined,stations:combined.stations.filter(s=>s.id!==3)};
    const f=await screen({network:before,progress:{simTime:28840,budget:5e9},writable:true});
    f.live.send('UPDATE_NETWORK',{...combined,revision:2,persist:false,additive:true});
    for(let i=0;i<50&&!f.live.latest('NYC_DATA_STATE')?.extended;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(f.live.latest('NYC_DATA_STATE')?.jobs,306779);
    f.live.send('UPDATE_NETWORK',{...before,revision:3,persist:false,additive:false});
    assert.equal(f.live.latest('NYC_DATA_STATE')?.jobs,124492);
    f.live.send('WATCH_INSPECTOR',{lineId:1});
    f.ctx.simulationRevision=3;
    f.live.outbox.length=0;
    f.enterStation();f.station({coords:union,defer:true});
    assert.deepEqual(f.live.outbox.map(m=>m.type),[stopResult,'DEMAND_GRID_DATA','NYC_DATA_STATE','SERVICE_STATE','INSPECTOR_TELEMETRY']);
    assert.equal(f.live.outbox[1].payload.features.length,215);
    assert.equal(f.live.outbox[2].payload.jobs,306779);
    assert.equal(f.live.outbox[3].revision,4);
    assert.equal(f.live.outbox[4].payload.revision,4);
    f.drain();
    assert.deepEqual([f.ctx.simulationRevision,f.ctx.simulationProgress.simTime,f.ctx.simulationProgress.budget,f.ctx.stations.features.length],
        [4,28840,4975000000,combined.stations.length]);
    const cold=f.readSave();
    assert.deepEqual([cold.progress.budget,cold.layout.stations.length],[4975000000,combined.stations.length]);
    assert.equal(f.writes.length,1);
});

test('wrong base, malformed geometry, and same-revision unrelated fleet substitution cannot book a Career Stop',async()=>{
    const game=await screen({network:nycCorridorLayout(),progress:{simTime:25488,budget:stationCost},packaged:false});
    const f=game.ctx,lines=structuredClone(f.lines.features),stations=structuredClone(f.stations.features);
    const station={type:'Feature',id:7,geometry:{type:'Point',coordinates:[-73.985,40.74]},properties:{id:7,name:'Station 7',cost:stationCost}};
    const base={request:1,baseRevision:1,lines,stations,station};
    const changed=structuredClone(lines);changed[0].properties.fleet=4;
    for(const p of [{...base,baseRevision:0},{...base,request:2,lines:changed},{...base,request:3,station:{...station,geometry:{type:'Point',coordinates:[500,40]}}}]){
        game.live.outbox.length=0;game.live.send(stopCheck,p);
        assert.deepEqual(game.live.outbox.map(m=>m.type),[stopResult]);assert.equal(receipt(game).payload.result,'unavailable');
        game.live.send('PAUSE');assert.equal(game.live.checkpoint().budget,stationCost);
    }
    game.live.outbox.length=0;game.live.send(stopCheck,{...base,request:4});
    assert.equal(receipt(game).payload.result,'accepted');assert.equal(receipt(game).payload.progress.budget,0);
});

test('Bangkok Career real late-clock upkeep is authoritative without changing a bank or route in Sandbox',async()=>{
    const network=blueCorridorLayout();
    const f=await screen({city:'bangkok',network,progress:{simTime:25488,budget:stationCost},writable:true});
    f.ctx.setPlaying(true);
    assert.equal(f.live.run(1).budget,24999998.15);
    stage(f);assert.equal(receipt(f).payload.result,'funds');
    f.drain();
    assert.match(f.ctx.mapHint.textContent,/\$1\.85 short/);
    assert.equal(f.ctx.stations.features.length,network.stations.length);
    assert.equal(f.writes.length,0);
    assert.equal(f.ctx.isPlaying,true);
    for(const city of ['bangkok','new-york']){
        const ordinary=await runtime(`?city=${city}`,{progress:{simTime:25488,budget:stationCost},network});
        ordinary.outbox.length=0;
        ordinary.send(stopCheck,postedStop(f).payload);
        assert.deepEqual(ordinary.outbox,[],'Career-only command cannot debit or update ordinary Sandbox');
        ordinary.send('PAUSE');assert.equal(ordinary.checkpoint().budget,stationCost);
    }
});

test('confirmed actual Reset retires a pending accepted Stop, but Cancel leaves the coherent receipt live',async()=>{
    for(const erase of [false,true]){
        const f=await screen({network:nycCorridorLayout(),progress:{simTime:25488,budget:stationCost},writable:true});
        stage(f);
        assert.equal(receipt(f).payload.result,'accepted');
        const nodes=[],selectors=new Map(),reloads=[];
        const el=tag=>({tag,children:[],open:false,dataset:{},disabled:false,append(...xs){this.children.push(...xs);},
            after(n){nodes.push(n);},contains(n){return this.children.includes(n);},setAttribute(){},
            querySelector(selector){if(!selectors.has(selector))selectors.set(selector,el('button'));return selectors.get(selector);},
            showModal(){this.open=true;},close(){this.open=false;this.onclose?.();},focus(){f.ctx.document.activeElement=this;}});
        const location={href:'https://example.invalid/?rules=career',reload(){reloads.push('attempted');}};
        Object.assign(f.ctx,f.saveSlot,{localStorage:f.store,location,URL,window:{location},history:{},pendingDemandTap:null});
        f.ctx.document.createElement=el;f.ctx.document.body=el('body');f.ctx.draftStatus.after=n=>nodes.push(n);
        f.ctx.addProgressReset();
        const open=nodes[0].children[0],confirm=selectors.get('[data-reset-confirm]'),cancel=selectors.get('[data-reset-cancel]');
        open.onclick();assert.equal(f.ctx.document.activeElement,cancel);
        if(erase)confirm.onclick();else cancel.onclick();
        const resetWrites=f.writes.length;
        assert.equal(resetWrites,erase?6:0);
        f.drain();
        assert.deepEqual(reloads,erase?['attempted']:[]);
        assert.equal(f.ctx.ordinaryResetComplete,erase);
        assert.equal(f.writes.length,resetWrites+(erase?0:1));
        assert.equal(f.readSave()?.layout.stations.length,erase?0:7);
        assert.equal(f.readSave()?.progress.budget,erase?CASH:0);
    }
});

test('a real earlier accepted reply cannot resolve a second owned Career Stop request on the same Worker',async()=>{
    const f=await screen({network:nycCorridorLayout(),progress:{simTime:25488,budget:2*stationCost},writable:true});
    stage(f);const first=receipt(f);f.drain();
    f.station({coords:[-73.965,40.75],defer:true});
    assert.equal(receipt(f).payload.request,first.payload.request+1);
    f.receive(first);
    assert.equal(f.ctx.pendingCareerStop.request,first.payload.request+1);
    assert.equal(f.writes.length,1);
    f.drain();assert.equal(f.writes.length,2);
    assert.deepEqual([f.readSave().progress.budget,f.readSave().layout.stations.length],[0,8]);
});

const trackCheck='BUILD_CAREER_TRACK',trackResult='CAREER_TRACK_RESULT';
function readyCareerTrack(f,city,coords){
    const water=createWaterSurvey(JSON.parse(readFileSync(
        new URL('../assets/cities/'+(city==='bangkok'?'BKK':'NYC')+'/water.json',import.meta.url))));
    const c=f.ctx;
    const alignment=prepareTrackAlignment(coords);
    const review=reviewTrackBlueprint(alignment,{method:'cut-and-cover',elevation:0,tracks:'single'},'unavailable',water(alignment.coordinates));
    assert.ok(review.ready);
    c.setMode('draw-track');
    c.drawingLinePoints=coords.map(p=>p.slice());c.draftUndo=[[]];c.draftRedo=[];
    c.buildMethod='cut-and-cover';c.elevation=0;c.trackCount='single';
    c.trackLayoutAtLimit=()=>c.lines.features.length+c.stations.features.length>=1000;
    c.seekAlignment=()=>prepareTrackAlignment(c.drawingLinePoints);
    c.constructionSurvey={set(){}};
    c.placedQuote=a=>reviewTrackBlueprint(a,{method:c.buildMethod,elevation:c.elevation,tracks:c.trackCount},'unavailable',water(a.coordinates),c.simulationProgress.budget);
    c.finishLineBtn={attrs:{},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
    c.quickFinish={attrs:{},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
    c.bindCareerTrackFinishKeys(c.finishLineBtn);c.bindCareerTrackFinishKeys(c.quickFinish);
    return review.quote.total;
}
const trackCases={
    bangkok:{network:blueCorridorLayout,coords:[[100.5197,13.7357],[100.522,13.737]],netToBill:1168.73,nextLegitimate:-.04},
    'new-york':{network:nycCorridorLayout,coords:[[-73.9628,40.7169],[-73.9599,40.7184]],netToBill:-27923.83,nextLegitimate:-.05},
};
function baseCareerQuote(city,coords){
    const water=createWaterSurvey(JSON.parse(readFileSync(
        new URL('../assets/cities/'+(city==='bangkok'?'BKK':'NYC')+'/water.json',import.meta.url))));
    const alignment=prepareTrackAlignment(coords);
    return reviewTrackBlueprint(alignment,{method:'cut-and-cover',elevation:0,tracks:'single'},'unavailable',water(alignment.coordinates)).quote.total;
}
for(const [city,fixture] of Object.entries(trackCases)){
    for(const variant of ['posted first','exact cents','build first'])test(city+' Career Track adjudicates actual fleet billing: '+variant,async()=>{
        const {network,coords,netToBill,nextLegitimate}=fixture;
        const quote=baseCareerQuote(city,coords);
        const start=usd(quote-netToBill-Number(variant!=='exact cents')*.01);
        const f=await screen({city,writable:true,network:network(),progress:{simTime:OPENING,budget:start}});
        const c=f.ctx;
        c.setPlaying(true);f.tick(74);c.setPlaying(false);f.drain();
        const firstCash=c.simulationProgress.budget;
        f.addTrain();
        assert.equal(c.simulationProgress.budget,firstCash);
        assert.equal(readyCareerTrack(f,city,coords),quote);
        assert.ok(c.placedQuote(c.seekAlignment()).ready);
        if(variant!=='build first'){
            c.setPlaying(true);
            assert.equal(f.live.run(1).budget,quote-Number(variant!=='exact cents')*.01);
            c.setPlaying(false); // Hold both real post-bill packets from the foreground.
        }
        const n=f.packets.length,writeCount=f.writes.length,points=c.drawingLinePoints,undo=c.draftUndo;
        c.handleFinishLineClick({currentTarget:c.finishLineBtn});
        c.handleFinishLineClick({currentTarget:c.quickFinish});
        assert.deepEqual(f.packets.slice(n).map(m=>m.type),[trackCheck]);
        assert.equal(c.finishLineBtn.attrs['aria-disabled'],'true');assert.equal(c.quickFinish.attrs['aria-disabled'],'true');
        assert.equal(c.simulationProgress.budget,firstCash);
        assert.equal(c.lines.features.length,1);assert.equal(f.writes.length,writeCount);
        assert.equal(c.drawingLinePoints,points);assert.equal(c.draftUndo,undo);
        const key=(name,repeat=false)=>({key:name,repeat,prevented:false,preventDefault(){this.prevented=true;}});
        for(const button of [c.finishLineBtn,c.quickFinish]){
            const space=key(' ');button.onkeydown(space);assert.equal(space.prevented,true);
        }
        const next=f.live.outbox.findLast(m=>m.type===trackResult);
        const pending=f.packets.at(-1);
        assert.equal(pending.payload.line.properties.cost,quote);
        f.live.send(trackCheck,pending.payload); // Duplicate transport.
        assert.equal(f.live.outbox.filter(m=>m.type===trackResult).length,1);
        c.receiveCareerTrack({},next.payload);
        c.receiveCareerTrack(f.owner,{...next.payload,costCents:next.payload.costCents+1});
        assert.equal(f.writes.length,writeCount);assert.equal(c.lines.features.length,1);
        f.drain();f.receive(next); // Duplicate foreground receipt.
        assert.equal(c.finishLineBtn.attrs['aria-disabled'],undefined);
        for(const button of [c.finishLineBtn,c.quickFinish]){
            const release=key(' ');button.onkeyup(release);assert.equal(release.prevented,true);
            const repeatEnter=key('Enter',true);button.onkeydown(repeatEnter);assert.equal(repeatEnter.prevented,true);
            const freshPress=key('Enter');button.onkeydown(freshPress);assert.equal(freshPress.prevented,false);
        }
        assert.equal(f.packets.length,n+1);
        if(variant==='posted first'){
            assert.equal(next.payload.result,'funds');
            assert.equal(next.payload.availableCents,quote*100-1);
            assert.equal(c.drawingLinePoints,points);assert.equal(c.draftUndo,undo);assert.equal(c.lines.features.length,1);
            assert.match(c.mapHint.textContent,/\$0\.01 short/);
            assert.equal(f.writes.length,writeCount);
            return;
        }
        assert.equal(next.payload.result,'accepted');assert.equal(c.mode,'none');assert.equal(c.drawingLinePoints.length,0);
        assert.equal(f.writes.length,writeCount+1);
        assert.equal(f.readSave().layout.lines.at(-1).properties.cost,quote);
        assert.equal(f.readSave().progress.budget,variant==='exact cents'?0:usd(firstCash-quote));
        if(variant==='build first'){
            assert.equal(f.readSave().progress.simTime,26088);
            c.setPlaying(true);
            const bill=f.live.run(1);
            assert.equal(bill.revision,2);assert.equal(bill.simTime,26100);
            assert.equal(bill.budget,nextLegitimate,'later accrual, not the purchase, creates debt');
            f.drain();c.storeLayout();assert.equal(f.readSave().progress.budget,nextLegitimate);
        }else{
            // A new deliberate Career track is also canonical without reloading the first.
            const sameId=c.lines.features.at(-1).id;
            assert.equal(c.lines.features.at(-1).properties.id,sameId);
            const durable=f.readSave();
            assert.deepEqual(structuredClone(durable.layout.lines.at(-1).geometry.coordinates),coords);
        }
    });
}

for(const [city,fixture] of Object.entries(trackCases))for(const action of ['Track','Stop']){
    test(city+' mounted Career Departures restores the active value while '+action+' checkout is pending',async()=>{
        const quote=action==='Track'?baseCareerQuote(city,fixture.coords):stationCost;
        const f=await screen({city,writable:true,network:fixture.network(),
            progress:{simTime:OPENING,budget:usd(quote-fixture.netToBill-.01)}});
        const c=f.ctx,line=c.lines.features[0],active=String(line.properties.interval);
        assert.equal(active,city==='bangkok'?'240':'360');
        c.setPlaying(true);f.tick(74);c.setPlaying(false);f.drain();
        f.addTrain();
        if(action==='Track')assert.equal(readyCareerTrack(f,city,fixture.coords),quote);
        c.setPlaying(true);
        const bill=f.live.run(1);
        assert.equal(bill.simTime,26100);assert.equal(bill.budget,quote-.01);
        c.setPlaying(false); // Keep the genuine bill and rejection queued in front of the app.
        const count=f.packets.length,writes=f.writes.length;
        if(action==='Track')c.handleFinishLineClick({currentTarget:c.quickFinish});else stage(f);
        const reply=f.live.outbox.findLast(p=>p.type===(action==='Track'?trackResult:stopResult));
        assert.equal(reply.payload.result,'funds');
        assert.equal(reply.payload.availableCents,quote*100-1);
        c.setMode('none','workspace');
        c.leftPanelMode='route-details';
        c.selectedLineId=line.id;
        c.showPanel(true);
        const node={value:active,disabled:false,isConnected:true},retired={...node};
        let mounted=retired;
        const container={querySelector:selector=>selector===intervalControl?mounted:null};
        Object.assign(c,{routeDetailsPanel:container,departureInterval,serviceScheduleFeedback:createServiceScheduleFeedback()});
        vm.runInContext(intervalBinding,c);
        const current=()=>c.lines.features.find(f=>f.id===c.selectedLineId);
        c.mountTestInterval(container,line,current,c.simulationRevision);
        mounted=node;retired.isConnected=false;
        c.mountTestInterval(container,line,current,c.simulationRevision);
        retired.value='300';retired.onchange({currentTarget:retired});
        assert.equal(retired.value,'300','a stale node is not rewritten');
        const choose=value=>{node.value=value;node.onchange({currentTarget:node});};
        c.document.activeElement=node;
        choose('300');
        assert.equal(node.value,active,'the blocked choice must not look accepted');
        assert.equal(c.document.activeElement,node);
        assert.equal(f.banners.at(-1),action==='Track'?c.CAREER_TRACK_PENDING:c.CAREER_STOP_PENDING);
        assert.deepEqual(f.packets.slice(count).map(m=>m.type),[action==='Track'?trackCheck:stopCheck]);
        assert.equal(f.writes.length,writes);
        assert.equal(String(f.readSave().layout.lines[0].properties.interval),active);
        f.drain();
        assert.equal(c.simulationProgress.budget,quote-.01);
        assert.equal(c.simulationRevision,1);assert.equal(c.lines.features.length,1);assert.equal(c.stations.features.length,6);
        assert.equal(node.value,active);assert.equal(c.document.activeElement,node);
        choose('300');
        assert.equal(node.value,'300');
        const ack=f.live.outbox.findLast(m=>m.type==='SERVICE_STATE')?.scheduleAck;
        assert.deepEqual(ack,{id:line.id,request:1,interval:300});
        assert.deepEqual(f.packets.slice(count+1).map(m=>m.type),['SET_INTERVAL']);
        assert.equal(f.writes.length,writes+1);
        assert.equal(f.readSave().layout.lines[0].properties.interval,300);
        assert.equal(f.readSave().progress.budget,quote-.01);
        assert.equal(c.document.activeElement,node);
    });
}

test('a paid Career Track receipt survives a retired renderer or newer editor, with one guarded save and no Focus theft',async()=>{
    const city='bangkok',fixture=trackCases[city];
    for(const lane of ['renderer','worker replaced','newer draft','parked','resumed','peer','quota','next Track']){
        const f=await screen({city,writable:true,network:fixture.network(),progress:{simTime:OPENING,budget:CASH},packaged:false});
        const c=f.ctx,quote=readyCareerTrack(f,city,fixture.coords);
        c.handleFinishLineClick({currentTarget:c.quickFinish});
        const message=f.live.outbox.findLast(m=>m.type===trackResult);
        assert.equal(message.payload.result,'accepted');
        const issued=f.packets.length;
        c.lateTrack();assert.match(f.banners.at(-1),/No track result/);
        c.changeFleet(c.lines.features[0],1);c.handleFinishLineClick();
        assert.equal(f.packets.length,issued);
        const outside={};c.document.activeElement=outside;
        if(lane==='renderer'){c.map=null;c.uiContainer.dataset.mapReady='false';c.mapGeneration++;}
        if(lane==='newer draft')c.drawingLinePoints=[...c.drawingLinePoints,[100.524,13.739]];
        const newer=c.drawingLinePoints;
        if(lane==='parked'||lane==='resumed'){
            c.setMode('none','workspace');assert.equal(c.blueprintMemory.summary.points,2);
            if(lane==='resumed')c.setMode('draw-track','resume');
        }
        const before=f.readSave();
        if(lane==='peer'){
            f.overwrite(before.layout,{...before.progress,budget:CASH+20},before.savedAt);f.writes.length=0;
        }
        if(lane==='quota')f.blockWrites();
        if(lane==='worker replaced')c.simulationWorker={postMessage(){assert.fail('a retired receipt must not send to a replacement');}};
        f.drain();f.receive(message);
        if(lane==='worker replaced'){
            assert.equal(f.writes.length,0);assert.equal(c.lines.features.length,1);
            assert.equal(c.simulationProgress.budget,CASH);assert.equal(c.drawingLinePoints,newer);
            continue;
        }
        assert.equal(c.lines.features.length,2);
        assert.equal(c.simulationProgress.budget,CASH-quote);
        assert.equal(c.document.activeElement,outside);
        assert.equal(f.writes.length,lane==='peer'||lane==='quota'?0:1);
        if(lane==='newer draft'){assert.equal(c.drawingLinePoints,newer);assert.equal(c.mode,'draw-track');}
        else{assert.equal(c.drawingLinePoints.length,0);assert.equal(c.mode,'none');}
        if(lane==='parked'||lane==='resumed')assert.equal(c.blueprintMemory.summary,null);
        if(lane==='peer'){assert.equal(f.readSave().progress.budget,CASH+20);assert.match(f.banners.at(-1),/another tab/);}
        else if(lane==='quota'){assert.equal(f.readSave().layout.lines.length,1);assert.match(f.banners.at(-1),/could not be saved/);}
        else assert.equal(f.readSave().progress.budget,CASH-quote);
        if(lane==='next Track'){
            const nextQuote=readyCareerTrack(f,city,fixture.coords.map(([lon,lat])=>[lon+.001,lat+.0006]));
            c.handleFinishLineClick({currentTarget:c.finishLineBtn});
            const next=f.live.outbox.findLast(m=>m.type===trackResult);
            assert.equal(next.payload.result,'accepted');assert.equal(next.payload.revision,3);
            assert.equal(next.payload.request,message.payload.request+1);
            f.receive(message);assert.equal(c.lines.features.length,2);
            f.drain();
            assert.equal(f.writes.length,2);assert.equal(c.simulationProgress.budget,CASH-quote-nextQuote);
            assert.equal(f.readSave().layout.lines.length,3);
        }
    }
});

test('both cities warn only about an accepted, still-local Career Track and clear after a real owned save',async()=>{
    for(const [city,fixture] of Object.entries(trackCases))for(const status of ['quota','peer','saved','refused']){
        const beforeCash=status==='refused'?1:CASH;
        const f=await screen({city,writable:true,network:fixture.network(),progress:{simTime:OPENING,budget:beforeCash},packaged:false});
        const c=f.ctx,quote=readyCareerTrack(f,city,fixture.coords),seen=[],modeNote={textContent:'',hidden:true};
        c.careerTrackModeNote=modeNote;c.renderCityCareerTrackNote=t=>seen.push(t);
        const selected={};c.document.activeElement=selected;
        c.handleFinishLineClick({currentTarget:c.finishLineBtn});
        const actual=f.live.outbox.findLast(m=>m.type===trackResult);
        if(status==='refused'){
            assert.equal(actual,undefined);
            assert.equal(modeNote.hidden,true);assert.equal(seen.length,0);assert.equal(c.lines.features.length,1);
            continue;
        }
        assert.equal(actual.payload.result,'accepted');assert.equal(modeNote.hidden,true);
        const existing=f.readSave();
        if(status==='peer'){
            f.overwrite(existing.layout,{...existing.progress,budget:CASH+19},existing.savedAt);
            f.writes.length=0;
        }
        if(status==='quota')f.blockWrites();
        f.drain();
        assert.equal(c.simulationProgress.budget,CASH-quote);
        assert.equal(c.document.activeElement,selected);
        if(status==='saved'){
            assert.equal(modeNote.hidden,true);assert.equal(seen.length,0);assert.equal(f.writes.length,1);
            continue;
        }
        assert.equal(f.writes.length,0);
        assert.equal(modeNote.hidden,false);
        assert.match(modeNote.textContent,/hasn’t been saved.*can’t restore Career progress/);
        assert.equal(seen.at(-1),modeNote.textContent);
        if(status==='peer'){
            assert.equal(c.storeLayout(),'updated-elsewhere');
            assert.equal(f.readSave().progress.budget,CASH+19);
            assert.equal(modeNote.hidden,false);assert.equal(f.writes.length,0);
        }else{
            f.allowWrites();assert.equal(c.storeLayout(),'saved');
            assert.equal(f.readSave().progress.budget,CASH-quote);
            assert.equal(modeNote.hidden,true);assert.equal(seen.at(-1),'');assert.equal(f.writes.length,1);
        }
        assert.equal(c.document.activeElement,selected);
    }
});

const careerManualSave=(()=>{
    const method=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='runManualSave');
    const bind=app.split('\n').find(line=>line.includes("getElementById('save-now-btn').onclick=runManualSave"));
    assert.ok(method&&bind);
    return ts.transpile(method.getText()+'\n'+bind,{target:ts.ScriptTarget.ES2022});
})();
for(const [city,fixture] of Object.entries(trackCases))for(const kind of ['track','station']){
    test(city+' Save now reports the confirmed snapshot while a Career '+kind+' receipt is held',async()=>{
        const quote=kind==='track'?baseCareerQuote(city,fixture.coords):stationCost;
        for(const variant of ['accepted','quota','peer','funds']){
            const initial=variant==='funds'?usd(quote-fixture.netToBill-.01):4e8;
            const f=await screen({city,writable:true,network:fixture.network(),progress:{simTime:OPENING,budget:initial}});
            const c=f.ctx,saveButton={},notices=[];
            const find=c.document.getElementById;
            c.document.getElementById=id=>id==='save-now-btn'?saveButton:find(id);
            Object.assign(c,{manualSaveMessage,showBanner:(message,id)=>notices.push({message,id})});
            vm.runInContext(careerManualSave,c);
            c.setPlaying(true);f.tick(74);c.setPlaying(false);f.drain();
            f.addTrain();
            const confirmed=c.simulationProgress.budget;
            if(kind==='track')assert.equal(readyCareerTrack(f,city,fixture.coords),quote);
            if(variant==='funds'){
                c.setPlaying(true);
                assert.equal(f.live.run(1).budget,quote-.01);
                c.setPlaying(false);
            }
            if(kind==='track')c.handleFinishLineClick({currentTarget:c.quickFinish});else stage(f);
            const result=f.live.outbox.findLast(p=>p.type===(kind==='track'?trackResult:stopResult));
            assert.equal(result.payload.result,variant==='funds'?'funds':'accepted');
            c.setMode('none','workspace');c.leftPanelMode='construction';c.showPanel(true);
            const existing=f.readSave();
            if(variant==='peer')f.overwrite(existing.layout,{...existing.progress,budget:confirmed+42},existing.savedAt);
            if(variant==='quota')f.blockWrites();
            const priorRaw=f.store.getItem(f.saveSlot.DRAFT_KEY),writes=f.writes.length,posted=f.packets.length;
            const save=()=>{
                c.document.activeElement=saveButton;
                saveButton.onclick({currentTarget:saveButton,isTrusted:true,detail:0});
                assert.equal(c.document.activeElement,saveButton);
                assert.equal(notices.at(-1).id,'metro-manual-save');
                assert.equal(notices.at(-1).message,c.draftStatus.textContent);
                return c.draftStatus.textContent;
            };
            const shown=save();
            assert.match(shown,new RegExp('submitted '+kind+' was still awaiting confirmation'));
            assert.equal(shown.includes('Unfinished drawing'),kind==='track'&&(variant==='accepted'||variant==='funds'));
            if(variant==='quota'||variant==='peer'){
                assert.match(shown,variant==='quota'?/^Save failed/:/^Save stopped/);
                assert.match(shown,/wasn’t in the local layout/);
                assert.equal(f.store.getItem(f.saveSlot.DRAFT_KEY),priorRaw);
                assert.equal(f.writes.length,writes);
            }else{
                assert.match(shown,/^Layout, balance, and clock saved/);
                assert.match(shown,/wasn’t included in this save/);
                assert.equal(f.writes.length,writes+1);
            }
            const saved=f.readSave();
            assert.deepEqual([saved.layout.lines.length,saved.layout.stations.length,saved.progress.simTime,saved.progress.budget],
                [1,6,26088,confirmed+Number(variant==='peer')*42]);
            assert.equal(f.packets.length,posted);
            const beforeReceiptWrites=f.writes.length;
            f.allowWrites();f.drain();
            assert.equal(f.writes.length,beforeReceiptWrites+Number(variant!=='funds'&&variant!=='peer'));
            assert.equal(c.simulationRevision,variant==='funds'?1:2);
            assert.deepEqual([c.lines.features.length,c.stations.features.length],variant==='funds'?[1,6]:kind==='track'?[2,6]:[1,7]);
            assert.equal(c.simulationProgress.budget,variant==='funds'?quote-.01:usd(confirmed-quote));
            assert.equal(f.packets.length,posted);
            if(variant==='peer')assert.equal(f.store.getItem(f.saveSlot.DRAFT_KEY),priorRaw);
            assert.doesNotMatch(save(),/was still awaiting confirmation/);
        }
    });
}

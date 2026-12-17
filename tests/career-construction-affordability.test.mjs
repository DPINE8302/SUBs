import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {parseLaunchSelection} from '../launch-selection.ts';
import {CAREER_RULES} from '../career-finance.ts';
import {nycCorridorLayout,NYC_CORRIDOR_COST} from '../nyc-corridor.ts';
import {loadDraft,normalizeLayout,normalizeProgress,saveDraft} from '../scenario-storage.ts';
import {fleetSize,MAX_FLEET} from '../service-fleet.ts';
import {serviceObjective,firstDispatchStep} from '../first-service.ts';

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
    nyc:['nyc-ground-alternatives.json.gz','nyc-corridor-job-pairs-2024.json.gz'],
    bkk:['bangkok-real-places.json.gz','bangkok-walk.json.gz'],
};

async function runtime(search,{network=EMPTY,progress,packaged=false}={}){
    const mode=parseLaunchSelection(search),nyc=mode.city==='new-york';
    let state=627,callback,ready;
    const demand=new Promise(resolve=>{ready=resolve;});
    const latest=new Map(),math=Object.create(Math),pack=byMode[nyc?'nyc':'bkk'];
    math.random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
    const self={
        postMessage(m){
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
    return {startup,send,latest:type=>latest.get(type),checkpoint:()=>latest.get('CHECKPOINT').progress,
        run(n){for(let i=0;i<n;i++)callback();return latest.get('TICK');}};
}
const NYC='?city=new-york',CAREER='&rules=career';



const fn=['payForConstruction','loadScenario','updateSimulationNetwork','startNewYork','onMapClick','setMode','practicePinsAreDecorative','changeFleet',
    'updateDrawingUIState','stationPlacementHint','clearResolvedStationBudgetHint','setPlaying','currentLayout','storeLayout','showStarterSaveReceipt','formatCurrency','formatLedger','turfDistance'];
const uiCode=ts.transpile(ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&fn.includes(s.name?.text))
    .map(s=>s.getText()).join('\n'),{target:ts.ScriptTarget.ES2022});
const stationCost=Number(app.match(/const STATION_BUILD_COST\s*=\s*([\d_]+);/)[1].replaceAll('_',''));
const nyc=NYC+CAREER;
async function screen({progress,network=EMPTY,packaged=true}={}){
    const live=await runtime(nyc,{network,progress,packaged});
    const packets=[],nodes=[],noop=()=>{};
    const copy=x=>structuredClone(x);
    const button=()=>({style:{},classList:{toggle(){}},setAttribute(){},focus(){nodes.push('unexpected focus');}});
    const options=button(),canvas=button(),modeHint={},mapHint={dataset:{}};
    const ctx={
        practiceMarkers:[],NYC_MODE:true,CAREER_MODE:true,RUSH_MODE:false,ARL_MODE:false,nycDemandState:packaged?'ready':'unavailable',
        normalizeProgress,normalizeLayout,nycCorridorLayout,NYC_CORRIDOR_COST,STATION_BUILD_COST:stationCost,
        fleetSize,MAX_FLEET,loadDraft:()=>null,localStorage:{getItem:()=>null},lastSavedTimestamp:0,lastProgressSave:0,savedMinute:0,
        lines:{features:copy(network.lines)},stations:{features:copy(network.stations)},simulationProgress:live.checkpoint(),
        draftWriteGuard:undefined,draftStatus:{},suppressSave:false,simulationRevision:1,
        stationsToggle:{checked:true},map:{getLayer:()=>true,getSource:()=>true,getCanvas:()=>canvas},
        document:{querySelector:()=>null,getElementById:()=>options,activeElement:canvas},matchMedia:()=>({matches:false}),
        panelOpen:true,leftPanelMode:'construction',mode:'none',modeHint,mapHint,
        nextStationId:1,nextLineId:1,drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,costDisplay:null,
        playBtn:button(),pauseBtn:button(),buildTrackBtn:button(),buildStationBtn:button(),deleteBtn:button(),
        blueCorridorCard:null,blueprintMemory:{summary:null},finder:null,undoPointBtn:null,finishLineBtn:null,quickUndo:null,quickFinish:null,mapActions:null,
        uiContainer:{dataset:{panel:'open'},querySelectorAll:()=>[]},
        isPlaying:false,rushStarted:false,rushState:{done:false},fleetChangeMessage:'',serviceCounts:{},
        hoveredStationId:null,selectedStationId:null,selectedLineId:null,stationService:null,
        simulationWorker:{postMessage(m){packets.push(copy(m));live.send(m.type,copy(m.payload));}},
        showPanel(open){ctx.panelOpen=open;ctx.uiContainer.dataset.panel=open?'open':'closed';},
        connectedTrackCount:x=>Number(x.lines.length>0&&x.stations.length>=2),
        updateDraftOptionsToggle:noop,updateDataSource:noop,updateProgressDisplay:noop,renderBlueprintMemory:noop,
        emptyFareComparison:()=>({}),invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,renderFirstService:noop,
        updateCostDisplay:noop,clearStationHover:noop,startNycConstructionSurvey:noop,fitCityCorridor:noop,
        replaceStationQueueObservation:noop,clearStationService:()=>false,renderArl:noop,renderRush:noop,
        renderRouteDetailsPanel:noop,showBanner:noop,manualSaveMessage:()=>'',estimateFare:null,pendingFareReset:undefined,catchmentDemand:null,inspectorWatch:'',
    };
    vm.createContext(ctx);vm.runInContext(uiCode,ctx);
    return {ctx,live,packets,nodes,canvas,
        build:()=>ctx.startNewYork(),
        enterStation:()=>ctx.setMode('place-station'),
        station:()=>ctx.onMapClick({point:{x:80,y:20},lngLat:{lng:-73.985,lat:40.74}}),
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
    assert.equal(f.live.checkpoint().budget,enough?0:budget);
    assert.equal(f.live.checkpoint().simTime,25992);
    assert.equal(f.packets.filter(m=>m.type==='BUILD_INFRASTRUCTURE').length,Number(enough));
    if(!enough){
        assert.equal(f.ctx.mapHint.textContent,'Station costs $25.0M. $0.01 short.');
        assert.equal(f.ctx.modeHint.textContent,f.ctx.mapHint.textContent);
        // Once funds become sufficient, a same-tool placement returns to the
        // regular guidance, rather than insisting after a successful build.
        f.live.send('RESTORE_PROGRESS',{simTime:25992,budget:stationCost});
        f.ctx.simulationProgress=f.live.checkpoint();
        f.station();
        assert.equal(f.live.checkpoint().budget,0);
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
    assert.deepEqual(f.packets.map(m=>m.type),['START'],'only actual Worker fares changed affordability');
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

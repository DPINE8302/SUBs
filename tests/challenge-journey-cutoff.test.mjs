import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {planReply,elapsedEstimate,journeyEstimateOverCutoff} from '../journey-freshness.ts';
import {RUSH_START,RUSH_END,RUSH_BUDGET,emptyRush,rushOpeningProgress,rushResultArrived,rushObservedOperations,rushFinalPlatformWaiting} from '../rush-hour.ts';
import {ARL_START,ARL_DRAIN_END,emptyArlScore} from '../arl-cohort.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {arlCorridorLayout,ARL_BASE_BUDGET} from '../arl-corridor.ts';
import {normalizeProgress} from '../scenario-storage.ts';
import {connectedTrackCount} from '../first-service.ts';
import {fleetSize,departureInterval} from '../service-fleet.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const exactAge=['updateJourneyAge','formatBoardingClock','setPlaying'].map(n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast));
const begin=app.indexOf("        } else if (type === 'JOURNEY_PLAN_RESULT') {"),end=app.indexOf("        } else if(type==='FULL_WALK_RESULT'){",begin);
assert.ok(begin>0&&end>begin);
const checkStart=app.indexOf("if (type === 'CHECKPOINT') {"),checkEnd=app.indexOf("        } else if(type==='INSPECTOR_TELEMETRY'){",checkStart);
assert.ok(checkStart>0&&checkEnd>checkStart);
const viewCode=new vm.Script(ts.transpile(exactAge.join('\n')+'\nfunction receive(type,payload){if(false){'+app.slice(begin,end)+'}}'+
    '\nfunction checkpoint(type,payload){'+app.slice(checkStart,checkEnd)+'}}',{target:ts.ScriptTarget.ES2022}));
const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName:n} of ts.preProcessFile(raw).importedFiles){
    if(!n.startsWith('.'))continue;
    const u=new URL(n.endsWith('.json')?n:n+'.ts',workerUrl);
    deps.set(n,await import(u.href,u.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=new vm.Script(ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function playthrough(rush,{planBeforePausing=false}={}){
    const layout=rush?rushStarterLayout():arlCorridorLayout(2,600),start=rush?RUSH_START:ARL_START,end=rush?RUSH_END:ARL_DRAIN_END;
    if(rush)Object.assign(layout.lines[0].properties,{fleet:2,interval:300});
    let timer,last,checkpoint,seed=429;
    const replies=new Map(),math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
        postMessage(m){
            if(m.type==='TICK')last=structuredClone(m.payload);
            if(m.type==='CHECKPOINT')checkpoint=structuredClone(m.payload);
            if(m.type==='JOURNEY_PLAN_RESULT')replies.set(m.payload.request,structuredClone(m.payload));
        },async fetch(u){assert.match(u.pathname,/bangkok-walk/);return new Response(gunzipSync(readFileSync(u)));}};
    workerCode.runInNewContext({self,Math:math,TextDecoder,Response,Blob,URL,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const origin=layout.stations[0].geometry.coordinates,destination=layout.stations.at(-1).geometry.coordinates;
    const plan=async(request,clock=checkpoint.progress.simTime)=>{
        send('PLAN_JOURNEY',{request,dispatchRevision:7,origin,destination});
        for(let tries=0;tries<20&&!replies.has(request);tries++)await flush();
        const p=replies.get(request);
        assert.ok(p?.route,p?.reason);assert.equal(p.plannedAt,clock);
        return p;
    };
    send('SET_CITY',{city:'bangkok'});send(rush?'SET_RUSH':'SET_ARL',{enabled:true});
    send('RESTORE_PROGRESS',{simTime:start,budget:rush?54e6:ARL_BASE_BUDGET});send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    send('START');for(let i=0;i<30;i++)timer();send('PAUSE');
    const early=await plan(71);send('START');
    for(let i=30;i<(end-start)/12-1;i++)timer();
    if(planBeforePausing){
        const late=await plan(72,last.simTime);
        return {late,end,origin,destination,pause(){send('PAUSE');return checkpoint;}};
    }
    send('PAUSE');const late=await plan(72);
    assert.equal(late.plannedAt,end-12);
    send('START');timer();assert.equal(timer,undefined);assert.equal(last.simTime,end);
    return {early,late,last,end,origin,destination};
}
function readout(rush,{origin,destination}){
    const status={textContent:''};
    const view={RUSH_MODE:rush,rushResetErased:false,ARL_MODE:!rush,RUSH_END,ARL_DRAIN_END,leftPanelMode:'journey-planner',panelOpen:true,isPlaying:false,
        journeyPlannerPanel:{querySelector:()=>status},journeyOrigin:{coordinates:origin},journeyDestination:{coordinates:destination},
        tripChecking:false,tripNeedsRefresh:false,tripAutoRetry:false,journeyResult:null,simulationRevision:1,
        arlState:{done:false},earlyArlRun:null,rushState:{done:false},playBtn:{style:{}},pauseBtn:{style:{}},normalizeProgress,
        updateProgressDisplay(){},storeLayout(){},renderRush(){},renderArl(){},renderFirstService(){},
        planReply,elapsedEstimate,journeyEstimateOverCutoff,showJourneyOnMap(){},
        renderJourneyRailReply(){status.textContent='';view.updateJourneyAge();}};
    vm.createContext(view);viewCode.runInContext(view);
    const publish=p=>{
        view.journeyRequest=p.request;view.dispatchRevision=p.dispatchRevision;view.simulationProgress={simTime:p.plannedAt};
        view.receive('JOURNEY_PLAN_RESULT',p);
        return status.textContent;
    };
    return {view,status,publish};
}

test('current paused real Rush and historical journeys name only the cutoff their estimate crosses',async()=>{
    for(const rush of [true,false]){
        const actual=await playthrough(rush),ui=readout(rush,actual);
        const label=rush?'07:35 Rush Hour':'08:45 historical replay';
        const expected=`This estimate extends past the ${label} cutoff.`;
        assert.equal(actual.last.totalRidership,rush?448:3025);
        assert.equal(ui.publish(actual.early),'');
        assert.equal(ui.publish(actual.late),expected);
        assert.equal(ui.view.journeyResult.route,actual.late.route,'the current route remains a valid hypothetical estimate');
        assert.equal(ui.view.journeyResult.timingSource,'nominal-estimate');
        ui.view.isPlaying=true;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,'');
        ui.view.isPlaying=false;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,expected);
        ui.view.simulationProgress.simTime=actual.end;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,'');
        ui.view.simulationProgress.simTime=actual.late.plannedAt;
        ui.view.tripNeedsRefresh=true;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,'');
        ui.view.tripNeedsRefresh=false;ui.view.tripChecking=true;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,'');
        ui.view.tripChecking=false;
        ui.view.dispatchRevision++;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,'');
        ui.view.receive('JOURNEY_PLAN_RESULT',actual.late);assert.equal(ui.status.textContent,'','out-of-order reply is ignored');
        assert.equal(ui.publish({...actual.late,request:73,stale:true}),'');assert.equal(ui.view.journeyResult,null);
        assert.equal(ui.publish(actual.late),expected);
        ui.view.RUSH_MODE=false;ui.view.ARL_MODE=false;ui.view.updateJourneyAge();assert.equal(ui.status.textContent,'');
    }
});

test('same-clock cutoff uses the visible rounded duration and never fills in unknown or stale observations',()=>{
    const now=RUSH_END-12,expected={request:71,dispatchRevision:12};
    const plan={...expected,plannedAt:now,timingSource:'nominal-estimate',walkToStationTime:1,walkFromStationTime:1,
        route:{rideTime:8,waitTime:2,transferTime:0,legs:[{}]}};
    const over=(p,at=now)=>journeyEstimateOverCutoff(p,expected,at,RUSH_END);
    assert.equal(over(plan),false,'exactly at cutoff does not exceed it');
    assert.equal(over({...plan,walkFromStationTime:1.49}),false,'displayed 12 s remains exactly at cutoff');
    assert.equal(over({...plan,walkFromStationTime:1.51}),true);
    const late={...plan,walkFromStationTime:8};
    assert.equal(over(late),true);
    for(const patch of [
        {request:70},{dispatchRevision:undefined},{dispatchRevision:13},{stale:true},{reason:'Not connected'},
        {plannedAt:now-12},{timingSource:undefined},{route:undefined},{walkFromStationTime:undefined},{walkToStationTime:Infinity},{walkToStationTime:-1},
        {route:{...plan.route,homeWait:null}},{route:{...plan.route,legs:[]}},{route:{...plan.route,legs:[null]}},{timingSource:'finite-timetable'},
    ])assert.equal(over({...late,...patch}),false,JSON.stringify(patch));
    assert.equal(over(late,now+12),false);
    const finite={...late,timingSource:'finite-timetable',route:{...late.route,legs:[{forecastBoarding:now+2}]}};
    assert.equal(over(finite),true);
    assert.equal(over({...finite,route:{...finite.route,legs:[{forecastBoarding:now-1}]}}),false);
});

test('real same-clock Pause reveals the already-accepted live challenge estimate without requesting a route again',async()=>{
    for(const rush of [true,false]){
        const actual=await playthrough(rush,{planBeforePausing:true}),ui=readout(rush,actual);
        const {view,status}=ui;
        const message=`This estimate extends past the ${rush?'07:35 Rush Hour':'08:45 historical replay'} cutoff.`;
        view.isPlaying=true;
        assert.equal(ui.publish(actual.late),'');
        let packet;const sent=[];
        view.simulationWorker={postMessage(m){sent.push(m.type);assert.equal(m.type,'PAUSE');packet=actual.pause();}};
        view.setPlaying(false);
        assert.equal(status.textContent,'','wait for the real clock receipt');
        assert.equal(packet.progress.simTime,actual.late.plannedAt);
        assert.equal(packet.revision,1);
        view.checkpoint('CHECKPOINT',packet);
        assert.equal(status.textContent,message);
        assert.deepEqual(sent,['PAUSE'],'no replan, new start or other worker command');
        assert.equal(view.journeyResult.route,actual.late.route);
        for(const setup of [
            ()=>{view.isPlaying=true;},()=>{view.simulationProgress.simTime+=12;},()=>{view.dispatchRevision++;},
            ()=>{view.RUSH_MODE=false;view.ARL_MODE=false;},()=>{view.tripNeedsRefresh=true;},
        ]){
            view.isPlaying=true;view.RUSH_MODE=rush;view.ARL_MODE=!rush;view.tripNeedsRefresh=false;
            assert.equal(ui.publish(actual.late),'');view.isPlaying=false;setup();
            view.checkpoint('CHECKPOINT',packet);
            assert.equal(status.textContent,'','running/other modes and stale clocks or stamps must not display the note');
        }
        for(const altered of [{...packet,reason:'restored'},{...packet,revision:0}]){
            view.isPlaying=true;view.tripNeedsRefresh=false;
            assert.equal(ui.publish(actual.late),'');view.isPlaying=false;
            view.checkpoint('CHECKPOINT',altered);assert.equal(status.textContent,'');
        }
    }
});

const playbackFns=['setPlaying','setPlayingFromHud','prepareArl','prepareRush','rememberEndedArlTimetable'].map(name=>
    ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name).getText(ast));
const hud=app.match(/    (?:(?:play|pause)Btn\.onclick = event => setPlayingFromHud[^\n]+)/g);
const terminalStart=app.indexOf('            if(ARL_MODE&&payload.arl){');
const terminalEnd=app.indexOf('            if (newGrant ||',terminalStart);
const guard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
assert.ok(hud?.length===2&&terminalStart>0&&terminalEnd>terminalStart&&guard);
const playbackCode=new vm.Script(ts.transpile([...playbackFns,...hud,
    'function receiveTerminal(payload,owner=simulationWorker){'+guard,
    'const {simTime,budget,totalRidership,stationQueues}=payload;simulationProgress={simTime,budget};',
    app.slice(terminalStart,terminalEnd)+'}',
].join('\n'),{target:ts.ScriptTarget.ES2022}));

function cutoffGame(mode,opening=ARL_START){
    const arl=mode==='arl',rush=mode==='rush',noop=()=>{};
    let board=rush?rushStarterLayout():arlCorridorLayout(4,360);
    let last,checkpoint,timer,starts=0,seed=627;
    const ticks=[],sent=[],math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={setInterval(cb){timer=cb;return ++starts;},clearInterval(){timer=undefined;},postMessage(m){
        if(m.type==='TICK'){last=structuredClone(m.payload);ticks.push(last);}
        if(m.type==='CHECKPOINT')checkpoint=structuredClone(m.payload);
    }};
    workerCode.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>{sent.push(type);self.onmessage({data:{type,payload}});};
    const body={},ctx={
        ARL_MODE:arl,RUSH_MODE:rush,rushResetErased:false,pendingArlOpeningCamera:null,earlyArlRun:null,arlHudPauseHandoff:false,rushState:emptyRush(),arlState:emptyArlScore(),
        ARL_START,ARL_DRAIN_END,endedArlTimetable:null,ARL_BASE_BUDGET,emptyArlScore,arlCorridorLayout,RUSH_BUDGET,RUSH_END,rushClosingBudget:null,emptyRush,rushOpeningProgress,
        rushStarterLayout,rushResultArrived,rushObservedOperations,rushFinalPlatformWaiting,connectedTrackCount,fleetSize,departureInterval,
        rushStarted:true,rushCapitalBudget:RUSH_BUDGET,rushCard:null,arlCard:null,rushPlan:undefined,
        completedSessionTrips:0,simulationRevision:0,simulationProgress:{simTime:opening},isPlaying:false,
        lines:{features:board.lines},stations:{features:board.stations},panelOpen:false,leftPanelMode:'construction',
        playBtn:{style:{}},pauseBtn:{style:{}},document:{body,activeElement:body},
        matchMedia:()=>({matches:false}),setLeftPanelMode(next){ctx.leftPanelMode=next;},
        showPanel(open){ctx.panelOpen=open;},updateProgressDisplay:noop,storeLayout:noop,
        renderArl:noop,renderRush:noop,renderFirstService:noop,recordRushResult:noop,formatCashflow:noop,cashflowDisplay:{},
        updateSimulationNetwork(persist){send('UPDATE_NETWORK',{...board,revision:++ctx.simulationRevision,persist});},
        loadScenario(layout,restoring){
            assert.equal(restoring,true);board=layout;ctx.lines.features=layout.lines;ctx.stations.features=layout.stations;
            ctx.updateSimulationNetwork(false);
        },
        simulationWorker:{postMessage:m=>send(m.type,m.payload)},
    };
    vm.createContext(ctx);playbackCode.runInContext(ctx);
    send('SET_CITY',{city:'bangkok'});
    if(arl)ctx.prepareArl();else if(rush)ctx.prepareRush(true);
    else{send('RESTORE_PROGRESS',{simTime:opening,budget:5e9});ctx.updateSimulationNetwork(false);}
    // Expect the real rush challenge to have a started attempt when its HUD is used.
    // The gate does not depend on the app's setup coaching or saving a baseline.
    if(rush)ctx.rushStarted=true;
    const press=play=>{
        const button=play?ctx.playBtn:ctx.pauseBtn;
        button.onclick({isTrusted:true,detail:1,currentTarget:button});
    };
    return {ctx,press,sent,ticks,get last(){return last;},get checkpoint(){return checkpoint;},get running(){return !!timer;},
        get starts(){return starts;},step(n){for(let i=0;i<n;i++){assert.equal(typeof timer,'function');timer();}return last;},
        tryNext(n){for(let i=0;i<n;i++)timer?.();},
    };
}

for(const [mode,n,end,arrived] of [['arl',525,ARL_DRAIN_END,5540],['rush',175,RUSH_END,147]]){
    test(mode+' cannot restart from a real terminal Worker result still queued behind HUD Pause and Run',()=>{
        const g=cutoffGame(mode),{ctx}=g;
        g.press(true);g.step(12);g.press(false);assert.equal(g.running,false);
        g.press(true);assert.equal(g.running,true,'a genuine mid-run pause still resumes');
        const prior=g.step(n-13);
        assert.equal(prior.simTime,end-12);ctx.simulationProgress={simTime:prior.simTime,budget:prior.budget};
        const done=g.step(1);
        assert.deepEqual([done.simTime,done[mode].done,done[mode].arrived,g.ticks.length],[end,true,arrived,n]);
        assert.equal(g.running,false);
        const beforeStarts=g.starts,before=g.sent.length;
        g.press(false);g.press(true); // Genuine UI still has the last pre-cutoff observation.
        assert.deepEqual(g.sent.slice(before),['PAUSE','START']);
        assert.equal(ctx.isPlaying,true);
        assert.equal(g.starts,beforeStarts,'no timer is registered for a completed attempt');
        g.tryNext(3);
        assert.equal(g.ticks.length,n);
        assert.equal(g.last,done,'no additional simulation tick or settlement');
        assert.deepEqual(g.checkpoint.progress,{simTime:end,budget:done.budget,careerClock:undefined,funding:undefined,fareCents:undefined});
        ctx.receiveTerminal(done);
        assert.equal(ctx.isPlaying,false);
        assert.equal(ctx.simulationProgress.budget,done.budget);
        assert.deepEqual(g.checkpoint.progress,{simTime:end,budget:done.budget,careerClock:undefined,funding:undefined,fareCents:undefined});
        const finished=g.sent.length;
        if(mode==='arl')ctx.prepareArl();else ctx.prepareRush(true);
        assert.deepEqual(g.sent.slice(finished),[mode==='arl'?'SET_ARL':'SET_RUSH','RESTORE_PROGRESS','UPDATE_NETWORK']);
        assert.deepEqual([ctx.simulationRevision,ctx.simulationProgress.simTime],[2,25200]);
        ctx.receiveTerminal(done);assert.equal(ctx.simulationProgress.simTime,25200,'old terminal cannot change a new attempt');
        if(mode==='rush')ctx.rushStarted=true;
        g.press(true);
        const first=g.step(1);
        assert.deepEqual([first.simTime,first.revision,first[mode].done],[25212,2,false]);
        g.press(false);g.press(true);
        assert.equal(g.step(1).simTime,25224);
    });
}

test('ordinary Sandbox can Pause and Run across both challenge wall clocks',()=>{
    for(const cutoff of [RUSH_END,ARL_DRAIN_END]){
        const g=cutoffGame('sandbox',cutoff-12);
        g.press(true);assert.equal(g.step(1).simTime,cutoff);
        g.press(false);g.press(true);
        assert.equal(g.step(1).simTime,cutoff+12);
    }
});

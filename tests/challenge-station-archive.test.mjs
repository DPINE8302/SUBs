import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {ARL_START,ARL_DRAIN_END,emptyArlScore} from '../arl-cohort.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import * as rush from '../rush-hour.ts';
import {rushStarterLayout,previewRushSetup} from '../rush-advisor.ts';
import {connectedTrackCount} from '../first-service.ts';
import {fleetSize,departureInterval} from '../service-fleet.ts';
import {stationLive,stationQueueHeadline} from '../atlas-inspector-views.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const part=(a,b)=>{const start=app.indexOf(a),end=app.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return app.slice(start,end);};
const fn=name=>{const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(node,name);return node.getText(ast);};
const phase=part('            if(ARL_MODE&&payload.arl){','            if (newGrant ||');
const guard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
assert.ok(guard);
const observer=part("} else if(type==='INSPECTOR_TELEMETRY'){","} else if(type==='NYC_EXTENDED_UNAVAILABLE'){");
const run=ts.transpile([...'watchInspector renderLiveInspector renderSelectedReadyQueue setPlaying prepareArl prepareRush rememberEndedArlTimetable'.split(' ').map(fn),
    'function receiveTick(payload,owner=simulationWorker){'+guard+'const {simTime,budget,totalRidership,stationQueues}=payload;',
    'simulationProgress={simTime,budget};',phase,'}',
    'function receive(type,payload){const owner=simulationWorker;if(false){'+observer+'}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),worker=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(worker).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const code=ts.transpile(worker.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const noop=()=>{}, historicalBoard=arlCorridorLayout(4,360);
function fixture(mode,opening=25200){
    const historical=mode==='arl',challenge=mode==='rush';
    let board=structuredClone(challenge?rushStarterLayout():historicalBoard);
    let timer,tick,seed=627;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const commands=[],inbox=[];
    const self={postMessage(m){
        if(m.type==='TICK')tick=structuredClone(m.payload);
        if(m.type==='TICK'||m.type==='INSPECTOR_TELEMETRY')inbox.push(structuredClone(m));
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    vm.runInNewContext(code,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>{commands.push(type);self.onmessage({data:{type,payload}});};
    const body={dataset:{},innerHTML:'',querySelector:()=>null,ownerDocument:{activeElement:null}};
    const queue={textContent:''},status={textContent:''};
    const labels={station:id=>board.stations.find(s=>s.id===id)?.properties.name??String(id),
        route:()=>({name:historical?'Airport Rail Link':'Line 1 · Local',badge:'1',color:'#2255BB'})};
    const ctx={...rush,CAREER_MODE:false,ARL_MODE:historical,RUSH_MODE:challenge,rushResetErased:false,pendingArlOpeningCamera:null,earlyArlRun:null,arlState:emptyArlScore(),rushState:rush.emptyRush(),
        rushStarted:false,rushBaseline:null,rushPlan:undefined,arlHudPauseHandoff:false,rushCard:null,
        ARL_START,ARL_DRAIN_END,endedArlTimetable:null,ARL_BASE_BUDGET,emptyArlScore,arlCorridorLayout,rushStarterLayout,previewRushSetup,fleetSize,departureInterval,connectedTrackCount,
        simulationRevision:0,simulationProgress:{simTime:opening},inspectorWatch:'',inspectorTelemetry:null,selectedReadyQueue:undefined,
        panelOpen:true,leftPanelMode:'construction',selectedStationId:null,modeHint:null,isPlaying:false,
        rushCapitalBudget:rush.RUSH_BUDGET,completedSessionTrips:0,playBtn:{style:{}},pauseBtn:{style:{}},
        stationDetailsPanel:{querySelector:key=>key==='[data-observed-station]'?body:key==='[data-station-queue]'?queue:status},
        lines:{features:board.lines},stations:{features:board.stations},atlasLabels:labels,stationLive,stationQueueHeadline,
        currentLayout:()=>board,renderArl:noop,renderRush:noop,recordRushResult:noop,storeLayout:noop,
        renderFirstService:noop,formatCashflow:noop,updateProgressDisplay:noop,cashflowDisplay:{},
        matchMedia:query=>({matches:query==='(min-width:701px)'}),
        setLeftPanelMode(next){ctx.leftPanelMode=next;ctx.panelOpen=true;ctx.watchInspector();},
        showPanel(open){ctx.panelOpen=open;ctx.watchInspector();},
        updateSimulationNetwork(persist){
            send('UPDATE_NETWORK',{...board,revision:++ctx.simulationRevision,persist});
            ctx.inspectorWatch='';ctx.watchInspector();
        },
        loadScenario(layout,restoring){
            assert.equal(restoring,true);board=layout;
            ctx.lines.features=layout.lines;ctx.stations.features=layout.stations;
            ctx.updateSimulationNetwork(false);
        },
        simulationWorker:{postMessage:m=>send(m.type,m.payload)},
    };
    vm.runInNewContext(run,ctx);
    const drain=()=>{for(const {type,payload} of inbox.splice(0))
        if(type==='TICK')ctx.receiveTick(payload);else ctx.receive(type,payload);};
    send('SET_CITY',{city:'bangkok'});
    if(historical)ctx.prepareArl();else if(challenge)ctx.prepareRush(true);
    else{send('RESTORE_PROGRESS',{simTime:opening,budget:5e9,fareCents:120});ctx.updateSimulationNetwork(false);}
    drain();
    const openStation=id=>{ctx.selectedStationId=id;ctx.setLeftPanelMode('station-details');drain();return ctx.inspectorTelemetry;};
    return {ctx,body,queue,labels,commands,openStation,drain,get tick(){return tick;},get running(){return !!timer;},
        step(n){for(let i=0;i<n;i++){assert.equal(typeof timer,'function');timer();drain();}return tick;}};
}
const history=html=>html.match(/<details><summary>Recent actual departures<\/summary>[\s\S]*?<\/details>/)?.[0];
const totals=html=>html.slice(html.indexOf('<section aria-label="Station ridership">'));
const estimate=/Estimated from active trains/;

for(const [mode,id,steps,end,arrived,caption,oldEstimate] of [
    ['arl',8,525,ARL_DRAIN_END,5540,'Replay ended','3 min, 33 min'],
    ['rush',1,175,rush.RUSH_END,147,'Rush Hour ended','7 min'],
]){
    test(mode+' finished Station keeps observed history, not future estimates, and Replay starts it fresh',()=>{
        const game=fixture(mode),{ctx,body,commands}=game;
        ctx.setPlaying(true);
        game.step(15);
        ctx.setPlaying(false);
        const mid=game.openStation(id);
        assert.ok(mid.station.upcoming.length);
        assert.match(body.innerHTML,estimate);
        assert.doesNotMatch(body.innerHTML,/data-station-ended/);
        ctx.setPlaying(true);
        const final=game.step(steps-15);
        assert.equal(final.simTime,end);
        assert.equal(final[mode].done,true);
        assert.equal(final[mode].arrived,arrived);
        assert.equal(game.running,false);
        if(mode==='arl')assert.deepEqual([final.arl.released,final.arl.waiting,final.arl.onboard],[5647,0,107]);
        else assert.equal(final.rush.rail+final.rush.walk+final.rush.car,500);
        const stop=game.openStation(id);
        assert.equal(stop.at,end);assert.equal(stop.revision,1);assert.equal(stop.station.id,id);
        assert.ok(stop.station.upcoming.some(call=>call.at>end));
        assert.equal(game.queue.textContent,String(stop.station.waiting));
        const generic={dataset:{},innerHTML:'',querySelector:()=>null,ownerDocument:{activeElement:null}};
        stationLive(generic,stop.station,stop.at,game.labels);
        assert.ok(generic.innerHTML.includes(oldEstimate));
        const ended=body.innerHTML;
        assert.ok(ended.includes('data-station-ended>'+caption+'.'));
        assert.doesNotMatch(ended,/Estimated from active trains|\b\d+ min\b|No departures to estimate yet/);
        assert.ok(history(ended));
        assert.equal(history(ended),history(generic.innerHTML),'recorded game-clock rows stay exact');
        assert.equal(totals(ended),totals(generic.innerHTML),'actual totals are not zeroed or relabeled');
        const count=commands.length;
        ctx.setPlaying(true);assert.equal(commands.length,count);assert.equal(game.running,false);
        if(mode==='arl')ctx.prepareArl();else ctx.prepareRush(true);
        game.drain();
        const fresh=game.openStation(id),reset=body.innerHTML;
        assert.deepEqual([ctx.simulationRevision,ctx.simulationProgress.simTime],[2,25200]);
        assert.equal(fresh.station.recent.length,0);
        assert.match(reset,estimate);
        assert.doesNotMatch(reset,/data-station-ended|Recent actual departures/);
        ctx.receiveTick(final);ctx.receive('INSPECTOR_TELEMETRY',stop);
        assert.equal(body.innerHTML,reset,'a queued prior attempt cannot resurrect archived history or status');
        assert.equal(ctx.simulationProgress.simTime,25200);
        ctx.setPlaying(true);
        assert.equal(game.step(1).simTime,25212);
    });
}

test('ordinary Sandbox Pause at 08:45 keeps the current station forecast and still resumes',()=>{
    const game=fixture('sandbox',ARL_DRAIN_END-120),{ctx,body}=game;
    ctx.setPlaying(true);
    assert.equal(game.step(10).simTime,ARL_DRAIN_END);
    ctx.setPlaying(false);
    const snapshot=game.openStation(8);
    assert.equal(snapshot.at,ARL_DRAIN_END);assert.ok(snapshot.station.upcoming.length);
    assert.match(body.innerHTML,estimate);
    assert.doesNotMatch(body.innerHTML,/data-station-ended/);
    ctx.setPlaying(true);
    assert.equal(game.step(1).simTime,ARL_DRAIN_END+12);
});

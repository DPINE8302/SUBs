import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as rush from '../rush-hour.ts';
import * as advisor from '../rush-advisor.ts';
import * as recovery from '../rush-recovery.ts';
import {matchedRushCoverage} from '../rush-coverage.ts';
import {MAX_FLEET,fleetSize,departureInterval} from '../service-fleet.ts';
import {normalizeProgress} from '../scenario-storage.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

const root=new URL('../',import.meta.url),file=new URL('index.tsx',root),app=readFileSync(file,'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['initSimulationWorker','updateSimulationNetwork','renderRush','prepareRush','recordRushResult','rushBaselineLabel'];
const functions=names.map(name=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name).getText(ast));
const code=new vm.Script(ts.transpile(functions.join('\n').replaceAll('import.meta.url',JSON.stringify(file.href)),{target:ts.ScriptTarget.ES2022}));
const layout=advisor.rushStarterLayout();
const twoLines=structuredClone(layout),east=structuredClone(twoLines.lines[0]);
twoLines.lines[0].geometry.coordinates.splice(2);
east.id=east.properties.id=2;east.geometry.coordinates.splice(0,1);
Object.assign(east.properties,{fleet:1,interval:240});twoLines.lines.push(east);
const worker=workerFixture({captureAccounting:true});
const opening=36_000_000;
const auto=worker(1,0,opening).accounting.final,slotted=worker(1,240,opening).accounting.final;
const transfer=worker(2,0,opening,160,twoLines).accounting.final,cleared=worker(2,300,opening).accounting.final;
const baselineKey='rush-first-run-fixture',format=n=>String(n),noop=()=>{};
function screen(network=layout,{rushMode=true,playing=true}={}){
    const nodes=new Map(),saved=new Map(),commands=[];
    const node=k=>{if(!nodes.has(k))nodes.set(k,{textContent:'',dataset:{},focus:noop,querySelector:child=>node(k+' '+child)});return nodes.get(k);};
    class FakeWorker{postMessage(message){commands.push(structuredClone(message));}}
    const ctx={...rush,...advisor,...recovery,matchedRushCoverage,MAX_FLEET,fleetSize,departureInterval,normalizeProgress,URL,Worker:FakeWorker,
        RUSH_MODE:rushMode,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,ACTIVE_CITY:'bangkok',map:undefined,SchematicMap:class {},
        rushState:rush.emptyRush(),rushStarted:true,rushFinalWaiting:null,rushClosingBudget:null,rushCapitalBudget:opening,rushFirstStudy:null,rushPlan:undefined,rushOperations:undefined,rushPreparedReplay:undefined,
        rushCard:rushMode?{querySelector:node,querySelectorAll:()=>[],dataset:{}}:undefined,playBtn:{},
        lines:{features:network.lines},stations:{features:network.stations},trains:{features:[]}, simulationRevision:1,
        simulationProgress:rush.rushOpeningProgress(opening),isPlaying:playing,leftPanelMode:'construction',panelOpen:true,
        document:{querySelector:()=>null},formatCurrency:format,formatCashflow:format,formatTime:format,formatNumber:format,
        rushBaseline:null,rushResetErased:false,rushBaselineInThisTabOnly:false,rushCompared:false,rushBaselineObserved:null,savedMinute:0,lastProgressSave:Infinity,
        localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},RUSH_BASELINE_KEY:baselineKey,
        draftWriteGuard:{revisionStatus:()=> 'current'},
        currentLayout:()=>network,updateProgressDisplay:noop,updateJourneyAge:noop,normalizeFunding:x=>x,fundingEarned:()=>0,
        setPlaying(v){ctx.isPlaying=v;ctx.renderRush();},setLeftPanelMode:noop,
        updateDataSource:noop,trainsCountDisplay:{},ridershipDisplay:{},waitTimeDisplay:{},cashflowDisplay:{},renderFirstService:noop,
        serviceScheduleFeedback:{observe:noop},pendingFareReset:undefined,renderRouteDetailsPanel:noop,
        storeLayout:noop,replaceStationQueueObservation:noop,emptyFareComparison:()=>({}),
        invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,
        selectedLineId:null,stationService:null,
    };
    vm.createContext(ctx);code.runInContext(ctx);ctx.initSimulationWorker();
    const tick=payload=>ctx.simulationWorker.onmessage({data:{type:'TICK',payload}});
    return {ctx,tick,commands,saved,node,text:()=>node('[data-rush-hint]').textContent};
}

test('real Rush deadline shows ready platform riders, distinguishes measured zero and omits clear results',()=>{
    const fixtures=[
        [slotted,layout,{1:29,2:0,3:0},'148 chose rail. 119 arrived by 07:35; 29 did not. 29 were still waiting on platforms at 07:35.'],
        [auto,layout,{1:0,2:0,3:0},'148 chose rail. 124 arrived by 07:35; 24 did not. No one was waiting on platforms at 07:35.'],
        [transfer,twoLines,{1:0,2:8,3:0},'295 chose rail. 286 arrived by 07:35; 9 did not. 8 were still waiting on platforms at 07:35.'],
        [cleared,layout,{1:0,2:0,3:0},'448 chose rail. 448 arrived by 07:35.'],
    ];
    for(const [packet,network,counts,text] of fixtures){
        assert.equal(packet.simTime,rush.RUSH_END);
        assert.deepEqual(packet.stationQueues,counts);
        const tab=screen(network,{playing:false}); // final TICK can arrive after local Pause
        tab.tick(packet);
        assert.equal(tab.text(),text);
        assert.equal(tab.ctx.rushCard.dataset.outcome,packet.rush.passed?'pass':'fail');
        const {arrived,rail,car,walk}=packet.rush;
        assert.deepEqual(JSON.parse(tab.saved.get(baselineKey)),{arrived,rail,car,walk},'transient report is not archived');
    }
});

test('Rush final platform observation only accepts the first matching exact complete packet',()=>{
    const generic='148 chose rail. 119 arrived by 07:35; 29 did not.';
    for(const patch of [
        {stationQueues:undefined},{stationQueues:[29,0,0]},{stationQueues:{1:0,2:0}},
        {stationQueues:{1:0,2:0,4:0}},{stationQueues:{1:0,2:0,3:0,4:0}},
        {stationQueues:{1:-1,2:0,3:0}},{stationQueues:{1:0.1,2:0,3:0}},{stationQueues:{1:Infinity,2:0,3:0}},
        {stationQueues:{1:'0',2:0,3:0}},{stationQueues:{1:20,2:10,3:0}},
        {simTime:rush.RUSH_END-12},{simTime:rush.RUSH_END+12},{totalRidership:118},
        {rush:{...slotted.rush,car:slotted.rush.car-1}},
    ]){
        const tab=screen();tab.tick({...slotted,...patch});
        assert.equal(tab.text(),generic,JSON.stringify(patch));
        tab.tick(slotted);
        assert.equal(tab.text(),generic,'duplicate cannot fill an unknown deadline');
    }
    const otherLayout={...layout,stations:layout.stations.map(s=>({...s,id:s.id===3?4:s.id}))};
    const wrong=screen(otherLayout);wrong.tick(slotted);assert.equal(wrong.text(),generic);
    const tab=screen();
    tab.tick({...slotted,revision:0});assert.equal(tab.text(),'');assert.equal(tab.saved.size,0);
    tab.tick(slotted);const expected=tab.text();
    tab.tick({...slotted,stationQueues:{1:0,2:0,3:0}});
    assert.equal(tab.text(),expected,'repeated final cannot replace the captured ready count');
    tab.ctx.prepareRush(true);
    assert.equal(tab.ctx.simulationRevision,2);
    assert.equal(tab.ctx.rushFinalWaiting,null);
    assert.match(tab.text(),/^Get 210 riders/);
    const countBefore=tab.commands.length;
    tab.tick(slotted);assert.match(tab.text(),/^Get 210 riders/);assert.equal(tab.commands.length,countBefore);
    tab.ctx.rushStarted=true;
    tab.tick({...auto,revision:2});
    assert.match(tab.text(),/No one was waiting on platforms at 07:35\.$/);
    assert.deepEqual(JSON.parse(tab.saved.get(baselineKey)),{arrived:119,rail:148,car:slotted.rush.car,walk:slotted.rush.walk});
    const sandbox=screen(layout,{rushMode:false});sandbox.tick(slotted);
    assert.equal(sandbox.text(),'');assert.equal(sandbox.ctx.rushFinalWaiting,null);
});


test('a completed cash receipt is accepted once, uses raw finite cents and never falls back to live cash',()=>{
    for(const patch of [{budget:NaN},{budget:Infinity},{simTime:rush.RUSH_END-12},{simTime:rush.RUSH_END+12}]){
        const tab=screen();
        tab.tick({...slotted,...patch});
        assert.equal(tab.node('[data-rush-budget]').textContent,'—');
        assert.equal(tab.node('[data-rush-goal="budget"] [data-rush-check]').textContent,'Unavailable');
        assert.ok(tab.node('[data-rush-try]').hidden);
        tab.tick(slotted);
        assert.equal(tab.node('[data-rush-budget]').textContent,'—','later packet cannot fill an unknown closing receipt');
    }
    for(const [budget,label,check] of [[0,'0','Met'],[-.01,'Below $0','Missed']]){
        const tab=screen();
        tab.tick({...slotted,budget});
        assert.equal(tab.node('[data-rush-budget]').textContent,label);
        assert.equal(tab.node('[data-rush-goal="budget"] [data-rush-check]').textContent,check);
        tab.tick({...slotted,budget:1e6});
        assert.equal(tab.node('[data-rush-budget]').textContent,label);
        assert.equal(tab.node('[data-rush-goal="budget"] [data-rush-check]').textContent,check);
    }
});

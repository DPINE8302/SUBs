import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import {indexTrackStops} from '../rail-stop-index.ts';
import ts from 'typescript';
import {normalizeLayout,isPersistableExpressParentId} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {connectedStopCount} from '../shared-service.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {RUSH_BUDGET,TRAIN_PURCHASE} from '../rush-hour.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {sandboxCrewReadout} from '../sandbox-crew-readout.ts';
import {CAREER_RULES} from '../career-finance.ts';
import {ARL_START,emptyArlScore} from '../arl-cohort.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import {serviceLive,stationLive,stationQueueHeadline} from '../atlas-inspector-views.ts';
import {departureInterval,estimatedHeadway,fleetSize,INTERVAL_OPTIONS,MAX_FLEET,TRAIN_CREW_PER_HOUR} from '../service-fleet.ts';
import {departureTiming,terminalSummary} from '../dispatch-summary.ts';
import {emptyLineAccount,SANDBOX_SERVICE_PAYMENT} from '../line-accounts.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const code=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});

function serviceFixture({career=false,packaged=false,coldRush=false,arl=false,localOnly=false,arlFleet=6,arlInterval=300,stockSharedInterval}={}){
    let seed=627,timer,last,service,inspector,confirmPack;
    const loaded=packaged?new Promise(resolve=>confirmPack=resolve):null;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='TICK')last=structuredClone(m.payload);
        if(m.type==='SERVICE_STATE')service=structuredClone(m.payload);
        if(m.type==='INSPECTOR_TELEMETRY')inspector=structuredClone(m.payload);
        if(m.type==='PLACEMAP_DATA')confirmPack?.(m.payload.footprints.length);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    if(packaged)self.fetch=async url=>{
        assert.equal(url.protocol,'file:','read only packaged assets');
        return new Response(gunzipSync(readFileSync(url)));
    };
    vm.runInNewContext(code,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const stockShared=stockSharedInterval!==undefined;
    const board=arl?arlCorridorLayout(arlFleet,arlInterval):stockShared?blueCorridorLayout():rushStarterLayout(),base=board.lines[0];
    if(packaged&&!stockShared){
        const mappedCorridor=[[100.5018,13.7445],[100.5292,13.7324],[100.5445,13.7258]];
        board.stations.forEach((s,i)=>s.geometry.coordinates=mappedCorridor[i]);
        base.geometry.coordinates=mappedCorridor;
    }
    if(coldRush)Object.assign(base.properties,{fleet:8,interval:360});
    else if(!arl){
        Object.assign(base.properties,{fleet:stockShared?4:2,interval:240});
        if(!localOnly){
            const express=structuredClone(base);express.id=express.properties.id=2;
            Object.assign(express.properties,{fleet:stockShared?2:4,interval:stockSharedInterval??180,sharedWith:1});
            board.lines.push(express);
        }
    }
    send('SET_CITY',{city:'bangkok'});
    if(arl){
        send('SET_ARL',{enabled:true});
        send('RESTORE_PROGRESS',{simTime:ARL_START,budget:ARL_BASE_BUDGET});
    }else if(career)send('SET_CAREER');
    else{
        if(coldRush)send('SET_RUSH',{enabled:true});
        send('RESTORE_PROGRESS',{simTime:25200,budget:coldRush?RUSH_BUDGET:5e9});
    }
    send('UPDATE_NETWORK',{...normalizeLayout(board),revision:1});
    send('GET_DEMAND_GRID');
    if(!coldRush)send('START');
    return {send,board,loaded,latestService:()=>service,latestInspector:()=>inspector,latestTick:()=>last,step:()=>{timer();return last;}};
}

test('Sandbox distinguishes planned crew reductions from actual billed withdrawal on a shared express',()=>{
    const op=serviceFixture(),before=Array.from({length:30},()=>op.step()).at(-1);
    assert.equal(before.simTime,25560);
    assert.equal(before.trains.features.find(t=>t.properties.id===6).properties.loadFactor,23/200);
    op.send('SET_FLEET',{id:2,count:3});
    const pending=op.latestService()[2];
    assert.equal(pending.active,4);
    assert.equal(pending.retiring,1);
    assert.deepEqual(sandboxCrewReadout(1,1,pending),{
        rate:'$500',message:'Withdrawing trains finish carrying riders and still count toward crew costs until they leave at a terminal.',
    });
    const next=op.step();
    assert.ok(Math.abs((next.lineAccounts[2].crew-before.lineAccounts[2].crew)*3600/12-500)<1e-8);
    assert.equal(next.services[2].retiring,1);
    assert.equal(sandboxCrewReadout(2,1,pending).rate,'—','stale counts do not masquerade as the new layout');
    assert.equal(sandboxCrewReadout(1,1,undefined).rate,'—','missing counts are not zero trains');
    assert.equal(sandboxCrewReadout(1,1,{active:0,retiring:0}).rate,'$0','a confirmed zero really is zero');
    let settled;
    for(let remaining=100;remaining>0;remaining--){const v=op.step();if(v.services[2].retiring===0){settled=v;break;}}
    assert.ok(settled);
    assert.equal(settled.simTime,25800);
    assert.equal(settled.services[2].active,3);
    assert.ok(!settled.trains.features.some(t=>t.properties.id===6));
    const after=op.step();
    assert.ok(Math.abs((after.lineAccounts[2].crew-settled.lineAccounts[2].crew)*3600/12-375)<1e-8);
    assert.deepEqual(sandboxCrewReadout(1,1,after.services[2]),{rate:'$375',message:''});
    assert.equal(sandboxCrewReadout(1,1,after.services[1]).rate,'$250','local crew is counted separately');
});



const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const functions=['serviceStopIndex','serviceStopPattern','publishServiceRidership','renderRouteDetailsPanel','formatBudget','formatCurrency','formatLedger','formatNumber','formatJourneyTime','escapeHtml','serviceName','turfDistance'];
const appRenderer=ts.transpile(ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&functions.includes(s.name?.text))
    .map(s=>s.getText()).join('\n')+'\nrenderRouteDetailsPanel();',{target:ts.ScriptTarget.ES2022});
function renderCosts(board,tick,id,{
    career=true,rush=false,rushStarted=false,arl=false,nyc=false,services=tick.services,isPlaying=true,revision=1,confirmedRevision=1,
    feedback={state:()=> 'current',hasLayoutObservation:()=>true},updates=[],
}={}){
    const elements=new Map();
    const querySelector=selector=>{
        if(!elements.has(selector))elements.set(selector,{dataset:{},style:{},after(){}});
        return elements.get(selector);
    };
    const panel={ownerDocument:{},querySelector,querySelectorAll:()=>[]};
    const context={
        CAREER_MODE:career,RUSH_MODE:rush,isPersistableExpressParentId,rushStarted,TRAIN_PURCHASE,ARL_MODE:arl,arlState:tick.arl??emptyArlScore(),NYC_MODE:nyc,routeDetailsPanel:panel,
        lines:{features:board.lines},stations:{features:board.stations},selectedLineId:id,simulationRevision:revision,confirmedServiceRevision:confirmedRevision,
        indexTrackStops,routePanelSignature:'',servicePanelRender:0,renderedServiceId:undefined,stationServiceStop:()=>null,panelOpen:false,
        simulationProgress:{budget:tick.budget},fareReceipts:tick.fareReceipts,servicePayments:tick.servicePayments,
        operatingSpend:tick.operatingSpend,stationOverhead:tick.stationOverhead,lineAccounts:tick.lineAccounts,
        transfersDelivered:tick.transfersDelivered,serviceCounts:services,lineRidership:tick.dailyLineRidership,
        sandboxModes:{rail:0,car:0,walk:0},catchmentDemand:{},nycConnectedChoices:nyc,isPlaying,transitSections:[],mapRidership:false,mapQueueSignature:'',
        fleetChangeMessage:'Withdrawing at terminal.',serviceScheduleFeedback:{saveFailure:()=>undefined,...feedback},inspectorTelemetry:null,
        updateDataSource(){},renderServiceQueues(){},renderLiveInspector(){},renderFareComparison(){},renderSandboxFareSaveFailure(){},updateFundingDisplay(){},attachLineWorkspaces(){},
        mappedRouteBadge:()=>null,CAREER_RULES,departureInterval,estimatedHeadway,fleetSize,INTERVAL_OPTIONS,MAX_FLEET,TRAIN_CREW_PER_HOUR,
        departureTiming,terminalSummary,emptyLineAccount,SANDBOX_SERVICE_PAYMENT,sandboxCrewReadout,FARE_PLANS:[],
    };
    vm.runInNewContext(appRenderer,context);
    const text=selector=>querySelector(selector).textContent;
    const patterns=[text('[data-service-pattern]')],unchangedMarkup=panel.innerHTML;
    for(const state of updates){
        Object.assign(context,state);context.renderRouteDetailsPanel();
        patterns.push(text('[data-service-pattern]'));
        assert.equal(panel.innerHTML,unchangedMarkup,'Run/Pause updates the existing help without remounting the control');
    }
    const match=panel.innerHTML.match(/<dt([^>]*)>([^<]*)<\/dt><dd data-fleet-cost>/);
    return {label:match?.[2],title:match?.[1].match(/title="([^"]+)"/)?.[1],rate:text('[data-fleet-cost]'),
        expressWarning:panel.innerHTML.match(/id="express-remove-note">([^<]+)/)?.[1],
        expressButton:panel.innerHTML.match(/<button[^>]+data-express-action[^>]*>[^<]+/)?.[0],
        pattern:text('[data-service-pattern]'),patterns,expressHidden:querySelector('button[data-express-action]').hidden,
        expressDisabled:querySelector('button[data-express-action]').disabled,
        intervalDisabled:querySelector('select[aria-label="Departure interval"]').disabled,
        live:text('[data-fleet-live]'),crew:text('[data-line-crew]'),track:text('[data-line-movement]'),
        fleetHelp:text('[data-fleet-message]'),fleetHelpBound:/data-fleet="-1"[^>]*aria-describedby="rush-fleet-help"/.test(panel.innerHTML)
            && /data-fleet-message id="rush-fleet-help"/.test(panel.innerHTML),
        minusDisabled:querySelector('button[data-fleet="-1"]').disabled,
        signal:text('[data-signal-summary]'),signalHidden:querySelector('[data-signal-summary]').hidden,
        stations:text('[data-station-overhead]'),network:panel.innerHTML.match(/<strong data-running-cost>([^<]+)/)?.[1]};
}
const cents=n=>Math.round(n*100);
function advance(sim,steps){let last;for(let i=0;i<steps;i++)last=sim.step();return last;}
test('Service separates real in-line slowing from the accumulated wait at terminal signals',async()=>{
    const auto=serviceFixture({packaged:true,stockSharedInterval:0});
    assert.equal(await auto.loaded,6177);
    const unloaded=auto.step();
    const noHold=renderCosts(auto.board,unloaded,2,{career:false});
    assert.equal(unloaded.totalRidership,0);
    assert.equal(noHold.signal,'');
    assert.equal(noHold.signalHidden,true);
    const inLine=advance(auto,35);
    assert.equal(inLine.simTime,7*3600+7*60+12);
    const autoStats=inLine.services[2];
    assert.deepEqual([autoStats.runningLimited,autoStats.signalHeld,autoStats.signalSeconds],[1,0,0]);
    assert.equal(renderCosts(auto.board,inLine,2,{career:false}).signal,
        'Shared track: 0 held at terminals · 1 slowed behind trains. Total wait at terminal signals across trains: 0 s.');

    const timed=serviceFixture({packaged:true,stockSharedInterval:240});
    assert.equal(await timed.loaded,6177);
    const due=advance(timed,20);
    assert.equal(due.simTime,7*3600+4*60);
    const held=due.services[2];
    assert.deepEqual([held.signalHeld,held.signalSeconds],[2,24]);
    const signal=renderCosts(timed.board,due,2,{career:false});
    assert.equal(signal.signalHidden,false);
    assert.match(signal.signal,/2 held at terminals .*Total wait at terminal signals across trains: 24 s\.$/);
    const released=advance(timed,12);
    const releaseStats=released.services[2];
    assert.deepEqual([releaseStats.signalHeld,releaseStats.signalSeconds,releaseStats.dispatchReliability.late],[0,72,2]);
    assert.match(renderCosts(timed.board,released,2,{career:false}).signal,
        /0 held at terminals .*Total wait at terminal signals across trains: 72 s\.$/);
});

test('Historical Service describes its fixed route instead of offering express',()=>{
    const historical=serviceFixture({arl:true});
    const morning=advance(historical,150);
    assert.equal(morning.simTime,27000);
    assert.equal(morning.arl.arrived,566);
    assert.equal(historical.board.stations.length,8);
    const live=renderCosts(historical.board,morning,1,{career:false,arl:true});
    assert.equal(live.pattern,'Fixed historical route · trains stop at every station.');
    assert.equal(live.expressHidden,true);
    assert.equal(live.intervalDisabled,false);
    assert.equal(live.live,'6 trains present');
    const ordinary=serviceFixture({localOnly:true}),normal=ordinary.step();
    const editable=renderCosts(ordinary.board,normal,1,{career:false});
    assert.match(editable.pattern,/Adding express clears any waiting or onboard riders across all lines/);
    assert.equal(editable.expressHidden,false);
    assert.equal(editable.expressDisabled,false);
});
test('Historical Service labels assigned crew separately from actual billing until a train withdraws',()=>{
    const replay=serviceFixture({arl:true}),before=advance(replay,150);
    const settings={arl:true,career:false};
    assert.equal(before.simTime,27000);
    assert.equal(before.arl.arrived,566);
    const start=renderCosts(replay.board,before,1,settings);
    assert.equal(start.rate,'$750');
    assert.equal(start.crew,'$375.00');

    // The real app updates the assignment immediately, then sends this worker command.
    replay.board.lines[0].properties.fleet=5;
    replay.send('SET_FLEET',{id:1,count:5});
    const pending=replay.latestService();
    const live=renderCosts(replay.board,before,1,{...settings,services:pending});
    assert.equal(live.label,'Planned crew / hr');
    assert.equal(live.rate,'$625');
    assert.equal(live.live,'6 trains present · 1 withdrawing');
    assert.equal(live.crew,'$375.00');

    const mid=replay.step();
    assert.equal(mid.simTime,27012);
    assert.equal(mid.services[1].retiring,1);
    assert.equal(cents(mid.lineAccounts[1].crew-before.lineAccounts[1].crew),250,'all six still bill $750/hr');
    const running=renderCosts(replay.board,mid,1,settings);
    assert.equal(running.label,live.label);
    assert.equal(running.rate,live.rate);
    assert.equal(running.crew,'$377.50');

    const lastWithdrawal=advance(replay,60);
    assert.equal(lastWithdrawal.simTime,27732);
    assert.equal(lastWithdrawal.services[1].retiring,1);
    const settled=replay.step();
    assert.equal(settled.simTime,27744);
    assert.equal(settled.services[1].active,5);
    assert.equal(settled.services[1].retiring,0);
    const next=replay.step(),cash=renderCosts(replay.board,next,1,settings);
    assert.ok(Math.abs((next.lineAccounts[1].crew-settled.lineAccounts[1].crew)*300-625)<1e-8);
    assert.equal(cash.rate,'$625','the displayed plan does not change as actual billing catches up');
    assert.equal(cash.live,'5 trains present');
});
const inspectorCode=ts.transpile(ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='renderLiveInspector').getText(),
    {target:ts.ScriptTarget.ES2022});
function inspectorMarkup(board,packet,{ARL_MODE=true,revision=1,selected=1,station=null}={}){
    const body={dataset:{},innerHTML:'',querySelector:()=>null,ownerDocument:{activeElement:null}};
    const byId=new Map(board.stations.map(s=>[String(s.id),s.properties.name]));
    const context={ARL_MODE,RUSH_MODE:false,selectedReadyQueue:undefined,renderSelectedReadyQueue(){},arlState:{done:false},panelOpen:true,isPlaying:false,simulationRevision:revision,inspectorTelemetry:packet,simulationProgress:{simTime:ARL_START},selectedLineId:selected,selectedStationId:station,
        leftPanelMode:station===null?'route-details':'station-details',routeDetailsPanel:{querySelector:()=>body},
        stationDetailsPanel:{querySelector:key=>key==='[data-observed-station]'?body:null},serviceLive,stationLive,stationQueueHeadline,
        atlasLabels:{station:id=>byId.get(String(id))??String(id),route:()=>({name:'Airport Rail Link',badge:'ARL',color:'#994441'})}};
    vm.runInNewContext(inspectorCode+'\nrenderLiveInspector();',context);
    return body.innerHTML;
}
test('Historical Service identifies the worst station for capacity blocks from the current worker watch',()=>{
    for(const [interval,station,byEnd,byLine,arrivals] of [[600,5,1122,2883,3025],[120,7,1091,3335,3825]]){
        const replay=serviceFixture({arl:true,arlFleet:2,arlInterval:interval});
        replay.send('WATCH_INSPECTOR',{lineId:1});
        const empty=replay.latestInspector();
        assert.doesNotMatch(inspectorMarkup(replay.board,empty),/data-arl-capacity-bottleneck/);
        const last=advance(replay,525),live=replay.latestInspector();
        assert.equal(last.simTime,31500);
        assert.equal(last.arl.arrived,arrivals);
        assert.equal(live.line.byStation[station].denied,byEnd);
        assert.equal(Object.values(live.line.byStation).reduce((sum,t)=>sum+t.denied,0),byLine);
        const row=inspectorMarkup(replay.board,live);
        assert.match(row,/Most boarding attempts blocked by full trains/);
        assert.ok(row.includes(replay.board.stations[station-1].properties.name+' · '+byEnd.toLocaleString('en-US')));
        assert.match(row,/A rider can count more than once/);
        assert.equal((row.match(/data-arl-capacity-bottleneck/g)??[]).length,1);
        for(const [packet,opts] of [[live,{ARL_MODE:false}],[live,{selected:99}],[live,{revision:2}],[null,{}]]){
            assert.doesNotMatch(inspectorMarkup(replay.board,packet,opts),/data-arl-capacity-bottleneck/);
        }
        replay.send('WATCH_INSPECTOR',{stationId:station});
        const detail=replay.latestInspector();
        assert.equal(detail.station.byLine[1].denied,byEnd);
        assert.match(inspectorMarkup(replay.board,detail,{station}),/Left-behind boarding attempts/);
        assert.doesNotMatch(inspectorMarkup(replay.board,detail,{station}),/data-arl-capacity-bottleneck/);
    }
});
test('equal ARL capacity counts choose the same station regardless of watch order and escape its name',()=>{
    const board=arlCorridorLayout(2,120),counts={boarded:4,alighted:1,denied:12,transfersBoarded:0,transferWaitSeconds:0};
    for(const entries of [[['Z',counts],['A <East>',counts]],[['A <East>',counts],['Z',counts]]]){
        const packet={revision:1,at:25320,line:{id:1,byStation:Object.fromEntries(entries),trains:[]}};
        const row=inspectorMarkup(board,packet);
        assert.match(row,/A &lt;East&gt; · 12/);
        assert.doesNotMatch(row,/Z · 12|A <East>/);
    }
});
async function readyCareer(){
    const op=serviceFixture({career:true,packaged:true});
    assert.equal(await Promise.race([op.loaded,new Promise((_,reject)=>setTimeout(()=>reject(Error('Packaged mapped demand did not load')),10000).unref())]),6177);
    return op;
}

test('Career selected-route price is a fleet plan, not the active withdrawing crew or all-network ledger',async()=>{
    const op=await readyCareer();
    const before=advance(op,74);
    assert.equal(before.simTime,26088);
    assert.equal(before.trains.features.find(t=>t.properties.id===6).properties.loadFactor,26/200);
    assert.equal(renderCosts(op.board,before,1).rate,'$91,250');
    assert.equal(renderCosts(op.board,before,2).rate,'$182,500');

    // Change the main-thread assignment just as changeFleet() mutates it, then
    // drive the actual worker and render its current SERVICE_STATE and billing tick.
    op.board.lines[1].properties.fleet=3;
    op.send('SET_FLEET',{id:2,count:3});
    const services=op.latestService();
    const pending=renderCosts(op.board,before,2,{services});
    assert.equal(pending.rate,'$136,875');
    assert.equal(pending.live,'4 trains present · 1 withdrawing');

    const quarter=op.step();
    assert.equal(quarter.simTime,26100);
    assert.equal(quarter.trains.features.find(t=>t.properties.id===6).properties.loadFactor,26/200);
    const local=renderCosts(op.board,quarter,1),express=renderCosts(op.board,quarter,2),network=renderCosts(op.board,quarter,null);
    assert.equal(express.label,'Planned train cost / hr');
    assert.equal(local.label,express.label);
    assert.match(express.title,/assigned trains only.*Track and station upkeep are separate.*Withdrawing trains still incur costs/);
    const sandbox=renderCosts(op.board,quarter,2,{career:false});
    assert.equal(sandbox.label,'Crew / hr');
    assert.equal(sandbox.title,undefined);
    assert.equal(sandbox.rate,'$500','Sandbox still uses actual dispatched including withdrawing');
    for(const [flags,label] of [[{rush:true},'Crew / hr'],[{arl:true},'Planned crew / hr']]){
        const challenge=renderCosts(op.board,quarter,2,{career:false,...flags});
        assert.equal(challenge.label,label);
        assert.equal(challenge.title,undefined);
        assert.equal(challenge.rate,'$375');
    }
    assert.equal(local.rate,'$91,250');
    assert.equal(local.live,'2 trains present');
    assert.equal(local.crew,'$22,812.50');
    assert.equal(local.track,'$52.69');
    assert.equal(express.rate,'$136,875');
    assert.equal(express.crew,'$45,625.00');
    assert.equal(express.track,'$0.00','shared track is not charged to the express again');
    assert.equal(express.stations,'$37.50');
    assert.equal(network.rate,undefined,'All routes has no selected fleet rate');
    assert.equal(network.network,'$68,527.69','both train operating accounts plus local-owned track and all station charges');
    assert.equal(cents(quarter.operatingSpend),6852769);

    let removed=quarter;
    while(removed.services[2].retiring&&removed.simTime<26300)removed=op.step();
    assert.equal(removed.simTime,26256);
    assert.equal(removed.services[2].active,3);
    assert.equal(removed.services[2].retiring,0);
    assert.ok(!removed.trains.features.some(t=>t.properties.id===6));
    assert.equal(renderCosts(op.board,removed,2).rate,pending.rate,'unchanged plan when actual fleet catches up');

    const end=advance(op,(28800-removed.simTime)/12);
    const peer=await readyCareer();
    const stable=advance(peer,300);
    assert.equal(end.totalRidership,1476);
    assert.equal(end.fareReceipts,1616220);
    assert.equal(stable.totalRidership,1496);
    assert.equal(stable.fareReceipts,1638120);
    assert.equal(cents(end.operatingSpend),24186912);
    assert.equal(cents(stable.operatingSpend),27411079);
    assert.equal(cents(end.stationOverhead),cents(stable.stationOverhead));
    assert.equal(cents(end.lineAccounts[1].movement),cents(stable.lineAccounts[1].movement));
    assert.equal(cents(end.lineAccounts[2].movement),0);
    assert.equal(cents(end.budget-CAREER_RULES.openingDollars),cents(end.fareReceipts)-cents(end.operatingSpend));
});


test('eight staged Rush trains are present before the first departure, not eight dispatches',()=>{
    const run=serviceFixture({coldRush:true});
    run.send('WATCH_INSPECTOR',{lineId:1});
    const before=run.latestService();
    assert.equal(run.latestTick(),undefined,'no running tick has occurred');
    assert.equal(before[1].active,8);
    assert.equal(before[1].retiring,0);
    assert.equal(before[1].recent.length,0);
    const trains=run.latestInspector().line.trains;
    assert.equal(trains.length,8);
    assert.ok(trains.every(train=>train.state==='dwelling'&&train.speedKmh===0&&train.load===0));
    const t={budget:RUSH_BUDGET,lineAccounts:{},dailyLineRidership:{}};
    const feedback=createServiceScheduleFeedback();
    const render=(services,b=run.board,revision=1)=>renderCosts(b,t,1,{career:false,rush:true,isPlaying:false,services,feedback,revision});
    assert.equal(feedback.observe(1,1),true);
    assert.equal(render(before).live,'8 trains present · paused');

    run.send('SET_FLEET',{id:1,count:7});
    assert.equal(run.latestService()[1].retiring,1);
    assert.equal(render(run.latestService()).live,'8 trains present · 1 withdrawing · paused');

    const replacement=structuredClone(run.board);
    replacement.lines[0].properties.fleet=1;
    run.send('UPDATE_NETWORK',{...normalizeLayout(replacement),revision:2});
    const newer=run.latestService();
    assert.equal(render({}).live,'—','a packet without a route count is not a confirmed zero');
    assert.equal(render(before,replacement,2).live,'—','same numeric ID must not recycle the old train count');
    feedback.begin(2,1,240);
    assert.equal(feedback.observe(1,2),false,'old replies are ignored even while a timetable edit is pending');
    assert.equal(render(before,replacement,2).live,'—');
    assert.equal(feedback.observe(2,2),true,'matching layout snapshot proves presence even before schedule ack');
    assert.equal(feedback.state(2,1),'schedule-pending');
    assert.equal(render(newer,replacement,2).live,'1 train present · paused');
    assert.equal(render({},replacement,2).live,'—','a matching snapshot without the line still has no count');
});


test('Rush shows the nonrefundable removal cost only while the existing fleet action is eligible',()=>{
    const run=serviceFixture({coldRush:true});
    const services=run.latestService();
    const tick={budget:RUSH_BUDGET,lineAccounts:{},dailyLineRidership:{}};
    const options={career:false,rush:true,isPlaying:false,services};
    const open=renderCosts(run.board,tick,1,options);
    const warning='Removing a train doesn’t refund its purchase. Adding one again costs $18.0M.';
    assert.equal(open.minusDisabled,false);
    assert.equal(open.fleetHelpBound,true);
    assert.equal(open.fleetHelp,warning);
    for(const isPlaying of [false,true]){
        const started=renderCosts(run.board,tick,1,{...options,rushStarted:true,isPlaying});
        assert.equal(started.minusDisabled,true);
        assert.equal(started.fleetHelp,'Train and departure settings unlock in the next Rush Hour setup.');
    }
    const one=structuredClone(run.board);one.lines[0].properties.fleet=1;
    const minimum=renderCosts(one,tick,1,options);
    assert.equal(minimum.minusDisabled,true);assert.equal(minimum.fleetHelp,'');
    const unserved=structuredClone(run.board);unserved.stations.length=1;
    const noService=renderCosts(unserved,tick,1,options);
    assert.equal(noService.minusDisabled,true);assert.equal(noService.fleetHelp,'');
    for(const scope of [{career:false},{career:true},{career:false,arl:true}]){
        const outside=renderCosts(run.board,tick,1,{...scope,services,isPlaying:false});
        assert.doesNotMatch(outside.fleetHelp,/refund/);
        assert.equal(outside.fleetHelpBound,false);
    }
});

test('both Sandbox cities explain what removing an express does before its existing action',()=>{
    const service=serviceFixture(),tick=advance(service,30);
    for(const nyc of [false,true])for(const isPlaying of [false,true]){
        const options={career:false,nyc,isPlaying};
        const express=renderCosts(service.board,tick,2,options);
        assert.equal(express.expressHidden,false);assert.equal(express.expressDisabled,false);
        assert.match(express.expressButton,/aria-describedby="express-remove-note">Remove express service$/);
        assert.equal(express.pattern,'Nonstop · bypasses 1 · shares Line 1 rails');
        assert.equal(express.expressWarning,'Removal clears waiting and onboard riders across all lines. Press Run to restart the remaining trains.');
        const local=renderCosts(service.board,tick,1,options);
        assert.match(local.expressButton,/aria-describedby="express-add-context">Add express service$/);
        assert.doesNotMatch(local.pattern,/clears any waiting or onboard riders/);
        assert.equal(local.expressWarning,undefined);
    }
    for(const options of [{career:true},{career:false,rush:true},{career:false,arl:true}]){
        const controlled=renderCosts(service.board,tick,2,options);
        assert.doesNotMatch(controlled.expressButton,/aria-describedby/);
        assert.equal(controlled.expressWarning,undefined);
    }
});


test('the ordinary Add Express context warns while running or warm-paused, without alarming an unused first setup',async()=>{
    const live=serviceFixture({packaged:true,localOnly:true});await live.loaded;
    const before=advance(live,110);
    assert.equal(before.simTime,26520);
    assert.ok(before.trains.features.some(({properties})=>properties.loadFactor>0),'genuine mapped riders are already aboard');
    live.send('PAUSE');
    const wording='Local · stops everywhere. Adding express clears any waiting or onboard riders across all lines. Press Run to restart trains.';
    for(const nyc of [false,true]){
        for(const isPlaying of [true,false]){
            const visible=renderCosts(live.board,before,1,{career:false,nyc,isPlaying});
            assert.equal(visible.pattern,wording);
            assert.match(visible.expressButton,/aria-describedby="express-add-context">Add express service$/);
            assert.equal(visible.expressDisabled,false);
        }
        const cold=serviceFixture({localOnly:true});assert.equal(cold.latestTick(),undefined);
        const idle=renderCosts(cold.board,{...before,dailyLineRidership:{}},1,
            {career:false,nyc,isPlaying:false,services:cold.latestService(),confirmedRevision:-1});
        assert.equal(idle.pattern,'Local · stops everywhere.');
        const resumed=renderCosts(cold.board,before,1,{career:false,nyc,isPlaying:false,services:cold.latestService(),confirmedRevision:-1,
            updates:[{isPlaying:true},{isPlaying:false,confirmedServiceRevision:1,serviceCounts:before.services}]});
        assert.deepEqual(resumed.patterns,['Local · stops everywhere.',wording,wording]);
        const unavailable=renderCosts(live.board,before,1,{career:false,nyc,isPlaying:false,revision:2,
            feedback:{state:()=> 'layout-pending',hasLayoutObservation:()=>false}});
        assert.equal(unavailable.pattern,'Local · stops everywhere.');
    }
    for(const settings of [{career:true},{career:false,rush:true},{career:false,arl:true}]){
        const protectedMode=renderCosts(live.board,before,1,settings);
        assert.doesNotMatch(protectedMode.pattern,/clears any waiting or onboard riders/);
        assert.doesNotMatch(protectedMode.expressButton,/express-add-context/);
    }
});

test('ordinary Add Express describes the existing feature cap at 1,000; 999 still adds exactly one service',()=>{
    const body=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='createExpress').getText();
    const create=ts.transpile(body+'\ncreateExpress(lines.features[0]);',{target:ts.ScriptTarget.ES2022});
    const tick=serviceFixture({localOnly:true}).step();
    for(const count of [999,1000]){
        const board=structuredClone(blueCorridorLayout());
        while(board.stations.length+board.lines.length<count){
            const id=board.stations.length+1,i=id-7;
            board.stations.push({type:'Feature',id,properties:{id,name:'Scenario Stop '+id,cost:25e6},
                geometry:{type:'Point',coordinates:[100.58+(i%40)*.002,13.64+Math.floor(i/40)*.002]}});
        }
        const normalized=normalizeLayout(JSON.parse(JSON.stringify(board)));
        assert.equal(normalized.stations.length+normalized.lines.length,count);
        for(const nyc of [false,true]){
            const report=renderCosts(normalized,tick,1,{career:false,nyc,isPlaying:false,confirmedRevision:-1});
            assert.equal(report.expressDisabled,count===1000);
            assert.match(report.expressButton,/aria-describedby="express-add-context">Add express service$/);
            assert.equal(report.pattern,count===1000?
                'Local · stops everywhere. The layout has reached its 1,000-item limit. Make room to add express.':
                'Local · stops everywhere.');
        }
        for(const protection of [{career:true},{career:false,rush:true},{career:false,arl:true}]){
            const unchanged=renderCosts(normalized,tick,1,protection);
            assert.doesNotMatch(unchanged.pattern,/1,000-item limit/);
            assert.equal(unchanged.expressDisabled,false);
        }
        const actions=[];
        const context={lines:{features:normalized.lines},stations:{features:normalized.stations},connectedStopCount,isPersistableExpressParentId,
            CAREER_MODE:false,RUSH_MODE:false,isPlaying:false,nextLineId:2,simulationProgress:{budget:tick.budget},
            updateDataSource(){actions.push('map');},updateSimulationNetwork(){actions.push('update');},
            setSelectedLine(){actions.push('select');},showErrorBanner(){actions.push('notice');},payForConstruction(){actions.push('debit');}};
        vm.runInNewContext(create,context);
        assert.deepEqual(actions,count===999?['map','update','select']:[]);
        assert.equal(context.lines.features.length,count===999?2:1);
        assert.equal(context.simulationProgress.budget,tick.budget);
    }
});

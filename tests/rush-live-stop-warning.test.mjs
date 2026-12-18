import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const root=new URL('../',import.meta.url),file=new URL('simulation.worker.ts',root),raw=readFileSync(file,'utf8');
const app=readFileSync(new URL('index.tsx',root),'utf8'),tree=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true),imports=new Map();
for(const {fileName:p} of ts.preProcessFile(raw).importedFiles){if(!p.startsWith('.'))continue;const u=new URL(p.endsWith('.json')?p:p+'.ts',file);imports.set(p,await import(u.href,u.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));}
const worker=new vm.Script(ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(file.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const advisor=await import(new URL('rush-advisor.ts',root));
const {rushStarterLayout,previewRushSetup}=advisor;
const recovery=await import(new URL('rush-recovery.ts',root));
const {matchedRushCoverage}=await import(new URL('rush-coverage.ts',root));
const {normalizeProgress,normalizeLayout,isPersistableExpressParentId}=await import(new URL('scenario-storage.ts',root));
const {connectedTrackCount}=await import(new URL('first-service.ts',root));
const {connectedStopCount}=await import(new URL('shared-service.ts',root));
const rush=await import(new URL('rush-hour.ts',root)),service=await import(new URL('service-fleet.ts',root));
const names=['onMapClick','setMode','setBuildToolFromInspector','practicePinsAreDecorative','stationPlacementHint','rushStationRestartHint','clearResolvedStationBudgetHint','updateDrawingUIState','updateSimulationNetwork','prepareRush','setPlaying','payForConstruction','changeFleet','turfDistance','formatCurrency','formatLedger','currentLayout','renderRush','rushBaselineLabel','recordRushResult','createExpress'];
const functions=names.map(n=>tree.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n)?.getText(tree)).filter(Boolean);
const begin=app.indexOf("    write('[data-rush-hint]'"),end=app.indexOf('    const recap=',begin);
const buildWiring=app.match(/buildStationBtn\.onclick = [^\n]+/)[0];
const phaseStart=app.indexOf('            if(RUSH_MODE&&payload.rush){'),phaseEnd=app.indexOf('            if (newGrant ||',phaseStart);
const tickGuard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
assert.ok(phaseStart>0&&phaseEnd>phaseStart&&tickGuard);
const observe=`function observeRush(payload){${tickGuard}
    const {simTime,budget,totalRidership,stationQueues}=payload;
    simulationProgress=normalizeProgress({simTime,budget});
    ${app.slice(phaseStart,phaseEnd)}
}`;
const viewSource=ts.transpile(functions.join('\n')+'\n'+observe+'\n'+buildWiring+'\nfunction currentHint(){let hint;const write=(k,v)=>hint=v;const uncleared=rushState.rail-rushState.arrived;const cash=formatCurrency(simulationProgress.budget);'+app.slice(begin,end)+'\nreturn hint;}',{target:ts.ScriptTarget.ES2022});
const cost=Number(app.match(/const STATION_BUILD_COST\s*=\s*([\d_]+);/)[1].replaceAll('_',''));
const opening=rush.RUSH_BUDGET-rush.TRAIN_PURCHASE;
function exercise(action,{paused=false,reserve=opening,at=160}={}){
 let timer,tick,checkpoint;
 const math=Object.create(Math);math.random=()=>{throw Error('No random in Rush');};
 const self={postMessage(msg){if(msg.type==='TICK')tick=structuredClone(msg.payload);if(msg.type==='CHECKPOINT')checkpoint=structuredClone(msg.payload);},
 setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
 worker.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>imports.get(n)});
 const send=(type,payload)=>self.onmessage({data:{type,payload}});
 const board=rushStarterLayout(),archive=action.startsWith('archive');
 if(!archive)Object.assign(board.lines[0].properties,{fleet:2,interval:300});
 send('SET_CITY',{city:'bangkok'});send('SET_RUSH',{enabled:true});send('RESTORE_PROGRESS',{simTime:25200,budget:reserve});
 send('UPDATE_NETWORK',{...board,revision:1,persist:false});
 const layout=()=>structuredClone({lines:ctx.lines.features,stations:ctx.stations.features});
 const packets=[],saves=[],notices=[],rows=new Map(),baseline=new Map(),noop=()=>{},button=()=>({style:{},classList:{toggle:noop},setAttribute:noop});
 const hint={textContent:'',dataset:{}},modeHint=button(),canvas=button(),options=button();
 const node=key=>{if(!rows.has(key))rows.set(key,{textContent:'',dataset:{},focus:noop,querySelector:node});return rows.get(key);};
 const ctx={...rush,...service,...advisor,...recovery,matchedRushCoverage,practiceMarkers:[],RUSH_MODE:true,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,STATION_BUILD_COST:cost,
   activeElement:canvas,mode:'none',modeHint,mapHint:hint,lines:{features:board.lines},stations:{features:board.stations},
   simulationRevision:1,simulationProgress:checkpoint.progress,rushState:rush.emptyRush(),rushCapitalBudget:reserve,
   rushStarted:false,isPlaying:false,rushPlan:undefined,rushBaseline:null,rushCompared:false,rushOperations:undefined,rushFirstStudy:null,rushPreparedReplay:undefined,rushClosingBudget:null,rushFinalWaiting:null,
   rushCard:archive?{querySelector:node,querySelectorAll:()=>[],dataset:{}}:null,
   RUSH_BASELINE_KEY:'first-rush-in-ram',localStorage:{getItem:k=>baseline.get(k)??null,setItem:(k,v)=>baseline.set(k,v)},
   rushResetErased:false,rushBaselineInThisTabOnly:false,rushBaselineObserved:undefined,draftWriteGuard:{revisionStatus:()=> 'current'},formatNumber:String,
   leftPanelMode:'construction',panelOpen:true,blueprintMemory:{summary:null},drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
   blueCorridorCard:null,finder:null,undoPointBtn:null,finishLineBtn:null,quickUndo:null,quickFinish:null,mapActions:null,
   playBtn:button(),pauseBtn:button(),buildTrackBtn:button(),buildStationBtn:button(),deleteBtn:button(),
   document:{querySelector:()=>null,getElementById:()=>options,activeElement:canvas},map:{getLayer:()=>true,getCanvas:()=>canvas},
   uiContainer:{dataset:{},querySelectorAll:()=>[]},matchMedia:()=>({matches:false}),costDisplay:null,
   hoverStationId:null,selectedStationId:null,selectedLineId:null,stationService:null,inspectorWatch:'',catchmentDemand:{},estimateFare:{},pendingFareReset:undefined,nextStationId:4,nextLineId:2,
   simulationWorker:{postMessage:m=>{packets.push(structuredClone(m));send(m.type,m.payload);}},
   previewRushSetup,rushStarterLayout,connectedTrackCount,connectedStopCount,normalizeProgress,normalizeLayout,isPersistableExpressParentId,
   showPanel(v){ctx.panelOpen=v;},setLeftPanelMode(v){ctx.leftPanelMode=v;},setSelectedLine:noop,storeLayout(){saves.push({layout:layout(),progress:structuredClone(ctx.simulationProgress)});return 'saved';},
   showErrorBanner(text){notices.push(text);},renderArl:noop,renderFirstService:noop,renderRouteDetailsPanel:noop,
   renderBlueprintMemory:noop,clearStationHover:noop,updateDraftOptionsToggle:noop,updateDataSource:noop,updateProgressDisplay:noop,
   invalidateTrip:noop,replaceStationQueueObservation:noop,emptyFareComparison:()=>({}),refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,
 };
 vm.createContext(ctx);vm.runInContext(viewSource,ctx);
 const step=n=>{
    for(let i=0;i<n;i++)timer();
    if(archive)ctx.observeRush(tick);
    else{
        ctx.rushState=tick.rush;
        ctx.simulationProgress=normalizeProgress({simTime:tick.simTime,budget:tick.budget});
    }
    ctx.clearResolvedStationBudgetHint(ctx.simulationProgress.budget);
    return structuredClone(tick);
 };
 if(action==='fresh'){
    ctx.buildStationBtn.onclick();
    return {hint:hint.textContent,packets};
 }
 ctx.setPlaying(true);
 const before=step(at);assert.equal(before.simTime,25200+at*12);assert.equal(before.rush.done,false);
 if(archive){
    const point={point:{x:40,y:90},lngLat:{lng:100.515,lat:13.698}};
    const text=key=>node('[data-rush-'+key+']').textContent;
    if(action==='archive-superseded'){
        assert.equal(at,174);
        timer();const queued=structuredClone(tick);
        assert.equal(queued.simTime,rush.RUSH_END);assert.equal(queued.rush.done,true);
        ctx.setMode('place-station');ctx.onMapClick(point);
        assert.deepEqual([ctx.simulationRevision,ctx.simulationProgress.simTime,ctx.simulationProgress.budget],[2,25200,47e6]);
        ctx.observeRush(queued);
        assert.equal(ctx.rushClosingBudget,null);
        assert.equal(ctx.rushState.done,false);
        assert.equal(baseline.size,0);
        return;
    }
    const end=step(175-at);
    assert.equal(end.rush.arrived,147);assert.equal(end.rush.rail,148);
    assert.equal(end.simTime,rush.RUSH_END);
    assert.equal(end.budget,71999818.5434341);
    assert.equal(ctx.rushClosingBudget,end.budget);
    assert.equal(text('budget-label'),'Cash at 07:35');
    assert.equal(text('budget'),'$72.0M');
    const study=text('study'),ops=text('cashdetail'),archivedBaseline=baseline.get(ctx.RUSH_BASELINE_KEY);
    assert.match(study,/matched the trial: 5\/10 scheduled slots and 147 on-time arrivals/);
    assert.match(ops,/Net .*181\.45/);
    assert.match(text('next'),/Your train covered 5 of 10/);
    const from=packets.length,capital=action==='archive-express'?36e6:25e6;
    if(action==='archive-express')ctx.createExpress(ctx.lines.features[0]);
    else{ctx.setMode('place-station');ctx.onMapClick(point);}
    ctx.renderRush();
    assert.deepEqual(packets.slice(from).map(m=>m.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
    assert.equal(packets[from].payload.cost,capital);
    assert.equal(checkpoint.progress.simTime,rush.RUSH_END);
    assert.equal(checkpoint.progress.budget,end.budget-capital);
    assert.equal(ctx.simulationProgress.budget,end.budget-capital);
    assert.equal(ctx.rushCapitalBudget,rush.RUSH_BUDGET-capital);
    assert.equal(text('budget'),'$72.0M','next construction is not a cost of the finished attempt');
    assert.equal(text('study'),study);
    assert.equal(text('cashdetail'),ops);
    assert.equal(baseline.get(ctx.RUSH_BASELINE_KEY),archivedBaseline);
    assert.doesNotMatch(archivedBaseline,/71999818|rushClosingBudget/);
    assert.match(text('next'),/previous setup/,'the edited live plan cannot use the earlier recommendation');
    ctx.prepareRush(true);
    assert.equal(ctx.rushClosingBudget,null);
    assert.equal(ctx.rushState.done,false);
    assert.equal(ctx.simulationProgress.simTime,rush.RUSH_START);
    assert.equal(ctx.simulationProgress.budget,rush.RUSH_BUDGET-capital);
    assert.equal(text('budget-label'),'Cash left');
    assert.equal(text('budget'),ctx.formatCurrency(rush.RUSH_BUDGET-capital));
    assert.equal(ctx.stations.features.length,action==='archive-express'?3:4);
    assert.equal(ctx.lines.features.length,action==='archive-express'?2:1);
    return;
 }
 if(action==='completed'){
    const final=step(175-at);
    assert.equal(final.rush.done,true);
    ctx.setPlaying(false);
    ctx.buildStationBtn.onclick();
    return {hint:hint.textContent,run:final.rush};
 }
 if(action==='finish')return {before:before.rush,final:step(15).rush};
 if(paused)ctx.setPlaying(false);
 const beforePrompt=ctx.currentHint();const armedAt=packets.length;
 if(action==='missingWorker')ctx.simulationWorker=undefined;
 ctx.buildStationBtn.onclick();
 assert.equal(ctx.mode,'place-station');assert.equal(ctx.panelOpen,false);assert.equal(packets.length,armedAt);
 const guidance={map:hint.textContent,drawer:modeHint.textContent,mission:beforePrompt};
 if(action==='missingWorker')return {guidance};
 if(action==='downward')step(5);
 if(action==='duplicate'){
   const [lng,lat]=board.stations[0].geometry.coordinates;ctx.onMapClick({point:{x:40,y:90},lngLat:{lng,lat}});
   assert.equal(packets.length,armedAt);
   assert.equal(ctx.simulationProgress.simTime,27120);
   assert.equal(saves.length,0);
   return {before:before.rush,guidance,refusal:hint.textContent,packets:packets.slice(armedAt)};
 }
 const promptAtClick=hint.textContent;
 const clickClock=ctx.simulationProgress.simTime;
 ctx.onMapClick({point:{x:40,y:90},lngLat:{lng:100.565,lat:13.752}});
 if(action==='unfunded'||action==='downward'){
    assert.equal(ctx.simulationProgress.simTime,clickClock);
    assert.equal(ctx.stations.features.length,3);
    assert.equal(saves.length,0);
    return {guidance,promptAtClick,refusal:hint.textContent,packets:packets.slice(armedAt)};
 }
 const placed=packets.slice(armedAt);assert.equal(placed[0].type,'BUILD_INFRASTRUCTURE');
 assert.equal(placed[0].payload.cost,cost);assert.equal(ctx.stations.features.length,4);
 assert.equal(ctx.simulationProgress.simTime,25200);
 assert.equal(ctx.simulationProgress.budget,reserve-cost);
 assert.deepEqual(ctx.rushState,rush.emptyRush());
 assert.ok(!ctx.isPlaying&&!ctx.rushStarted);
 assert.equal(placed.filter(x=>x.type==='PAUSE').length,paused?0:1);
 assert.equal(placed.filter(x=>x.type==='SET_RUSH').length,1);
 assert.equal(checkpoint.progress.budget,reserve-cost);
 assert.equal(saves[0].progress.simTime,25200);
 assert.equal(saves[0].layout.stations.length,4);
 const out={before:before.rush,beforeLedger:{clock:before.simTime,budget:before.budget,operatingSpend:before.operatingSpend,fares:before.fareReceipts},guidance,after:{simTime:ctx.simulationProgress.simTime,budget:ctx.simulationProgress.budget,score:ctx.rushState},paused,placed,notices,saved:saves[0].progress};
 ctx.setMode('none');ctx.setPlaying(true);
 out.replayed=step(175).rush;
 return out;
}
const generic='Tap a location on the map to place a station.';
const warning=/Placing a new \$25\.0M station restarts Rush Hour at 07:00\./;

test('Rush Stop warns before a successful paid map placement resets 448 actual arrivals',()=>{
 const baseline=exercise('finish');
 assert.equal(baseline.final.arrived,448);
 assert.equal(baseline.final.passed,true);
 for(const paused of [false,true]){
    const replay=exercise('build',{paused});
    assert.equal(replay.before.arrived,448);
    assert.match(replay.guidance.map,warning);
    assert.equal(replay.guidance.drawer,replay.guidance.map);
    assert.equal(replay.after.score.arrived,0);
    assert.equal(replay.after.simTime,25200);
    assert.equal(replay.after.budget,29e6);
    assert.equal(replay.replayed.arrived,448);
    assert.deepEqual(replay.placed.map(m=>m.type),[
        'BUILD_INFRASTRUCTURE',...(paused?[]:['PAUSE']),'SET_RUSH','RESTORE_PROGRESS','UPDATE_NETWORK',
    ]);
 }
});
test('fresh, finished, unavailable and refused Rush Stop actions do not preview a restart they cannot make',()=>{
 assert.equal(exercise('fresh').hint,generic);
 assert.equal(exercise('completed').hint,generic);
 assert.equal(exercise('missingWorker').guidance.map,generic);
 const duplicate=exercise('duplicate',{paused:true});
 assert.equal(duplicate.refusal,'There is already a station here.');
 assert.deepEqual(duplicate.packets,[]);
 const short=exercise('unfunded',{reserve:cost,paused:true});
 assert.equal(short.guidance.map,generic);
 assert.match(short.refusal,/Station costs \$25\.0M.*short\./);
 assert.deepEqual(short.packets,[]);
 const falling=exercise('downward',{reserve:cost+5,at:1});
 assert.match(falling.guidance.map,warning);
 assert.equal(falling.promptAtClick,generic,'an actual fare and cost tick withdrew affordability while Stop was armed');
 assert.match(falling.refusal,/Station costs \$25\.0M.*short\./);
 assert.deepEqual(falling.packets,[]);
});


test('genuine post-result Stop and Express keep completed Rush cash and study separate from next setup',()=>{
 for(const action of ['archive-stop','archive-express'])exercise(action,{reserve:rush.RUSH_BUDGET});
 exercise('archive-superseded',{reserve:rush.RUSH_BUDGET,at:174});
});

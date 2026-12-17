import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const root=new URL('../',import.meta.url),file=new URL('simulation.worker.ts',root),raw=readFileSync(file,'utf8');
const app=readFileSync(new URL('index.tsx',root),'utf8'),tree=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true),imports=new Map();
for(const {fileName:p} of ts.preProcessFile(raw).importedFiles){if(!p.startsWith('.'))continue;const u=new URL(p.endsWith('.json')?p:p+'.ts',file);imports.set(p,await import(u.href,u.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));}
const worker=new vm.Script(ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(file.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const {rushStarterLayout,previewRushSetup}=await import(new URL('rush-advisor.ts',root));
const {normalizeProgress,normalizeLayout}=await import(new URL('scenario-storage.ts',root));
const {connectedTrackCount}=await import(new URL('first-service.ts',root));
const rush=await import(new URL('rush-hour.ts',root)),service=await import(new URL('service-fleet.ts',root));
const names=['onMapClick','setMode','setBuildToolFromInspector','practicePinsAreDecorative','stationPlacementHint','rushStationRestartHint','clearResolvedStationBudgetHint','updateDrawingUIState','updateSimulationNetwork','prepareRush','setPlaying','payForConstruction','changeFleet','turfDistance','formatCurrency','formatLedger','currentLayout'];
const functions=names.map(n=>tree.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n)?.getText(tree)).filter(Boolean);
const begin=app.indexOf("    write('[data-rush-hint]'"),end=app.indexOf('    const recap=',begin);
const buildWiring=app.match(/buildStationBtn\.onclick = [^\n]+/)[0];
const viewSource=ts.transpile(functions.join('\n')+'\n'+buildWiring+'\nfunction currentHint(){let hint;const write=(k,v)=>hint=v;const uncleared=rushState.rail-rushState.arrived;const cash=formatCurrency(simulationProgress.budget);'+app.slice(begin,end)+'\nreturn hint;}',{target:ts.ScriptTarget.ES2022});
const cost=Number(app.match(/const STATION_BUILD_COST\s*=\s*([\d_]+);/)[1].replaceAll('_',''));
const opening=rush.RUSH_BUDGET-rush.TRAIN_PURCHASE;
function exercise(action,{paused=false,reserve=opening,at=160}={}){
 let timer,tick,checkpoint;
 const math=Object.create(Math);math.random=()=>{throw Error('No random in Rush');};
 const self={postMessage(msg){if(msg.type==='TICK')tick=structuredClone(msg.payload);if(msg.type==='CHECKPOINT')checkpoint=structuredClone(msg.payload);},
 setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
 worker.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>imports.get(n)});
 const send=(type,payload)=>self.onmessage({data:{type,payload}});
 const board=rushStarterLayout();Object.assign(board.lines[0].properties,{fleet:2,interval:300});
 send('SET_CITY',{city:'bangkok'});send('SET_RUSH',{enabled:true});send('RESTORE_PROGRESS',{simTime:25200,budget:reserve});
 send('UPDATE_NETWORK',{...board,revision:1,persist:false});
 const layout=()=>structuredClone({lines:ctx.lines.features,stations:ctx.stations.features});
 const packets=[],saves=[],notices=[],noop=()=>{},button=()=>({style:{},classList:{toggle:noop},setAttribute:noop});
 const hint={textContent:'',dataset:{}},modeHint=button(),canvas=button(),options=button();
 const ctx={...rush,...service,practiceMarkers:[],RUSH_MODE:true,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,STATION_BUILD_COST:cost,
   activeElement:canvas,mode:'none',modeHint,mapHint:hint,lines:{features:board.lines},stations:{features:board.stations},
   simulationRevision:1,simulationProgress:checkpoint.progress,rushState:rush.emptyRush(),rushCapitalBudget:reserve,
   rushStarted:false,isPlaying:false,rushPlan:undefined,rushBaseline:null,rushCompared:false,rushOperations:undefined,rushFirstStudy:null,rushPreparedReplay:undefined,rushCard:null,
   leftPanelMode:'construction',panelOpen:true,blueprintMemory:{summary:null},drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
   blueCorridorCard:null,finder:null,undoPointBtn:null,finishLineBtn:null,quickUndo:null,quickFinish:null,mapActions:null,
   playBtn:button(),pauseBtn:button(),buildTrackBtn:button(),buildStationBtn:button(),deleteBtn:button(),
   document:{querySelector:()=>null,getElementById:()=>options,activeElement:canvas},map:{getLayer:()=>true,getCanvas:()=>canvas},
   uiContainer:{dataset:{},querySelectorAll:()=>[]},matchMedia:()=>({matches:false}),costDisplay:null,
   hoverStationId:null,selectedStationId:null,selectedLineId:null,stationService:null,inspectorWatch:'',catchmentDemand:{},estimateFare:{},pendingFareReset:undefined,nextStationId:4,
   simulationWorker:{postMessage:m=>{packets.push(structuredClone(m));send(m.type,m.payload);}},
   previewRushSetup,rushStarterLayout,connectedTrackCount,normalizeProgress,normalizeLayout,
   showPanel(v){ctx.panelOpen=v;},storeLayout(){saves.push({layout:layout(),progress:structuredClone(ctx.simulationProgress)});return 'saved';},
   showErrorBanner(text){notices.push(text);},renderRush:noop,renderArl:noop,renderFirstService:noop,renderRouteDetailsPanel:noop,
   renderBlueprintMemory:noop,clearStationHover:noop,updateDraftOptionsToggle:noop,updateDataSource:noop,updateProgressDisplay:noop,
   invalidateTrip:noop,replaceStationQueueObservation:noop,emptyFareComparison:()=>({}),refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,
 };
 vm.createContext(ctx);vm.runInContext(viewSource,ctx);
 const step=n=>{
    for(let i=0;i<n;i++)timer();
    ctx.rushState=tick.rush;
    ctx.simulationProgress=normalizeProgress({simTime:tick.simTime,budget:tick.budget});
    ctx.clearResolvedStationBudgetHint(ctx.simulationProgress.budget);
    return structuredClone(tick);
 };
 if(action==='fresh'){
    ctx.buildStationBtn.onclick();
    return {hint:hint.textContent,packets};
 }
 ctx.setPlaying(true);
 const before=step(at);assert.equal(before.simTime,25200+at*12);assert.equal(before.rush.done,false);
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

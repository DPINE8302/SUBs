import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {ARL_START,emptyArlScore} from '../arl-cohort.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import {connectedTrackCount} from '../first-service.ts';
import {departureInterval,fleetSize} from '../service-fleet.ts';
import {visibleLayerControl} from '../layers-focus.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(source).importedFiles){
 if(!fileName.startsWith('.'))continue;
 const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
 deps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true);
const fns=['createArlPanel','renderArl','prepareArl','setPlaying','setPlayingFromHud','showPanel','setLeftPanelMode'];
const tickGuard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
assert.ok(tickGuard);
const finishCode=ts.transpile('(function(payload){'+tickGuard+app.slice(app.indexOf('            if(ARL_MODE&&payload.arl){'),
 app.indexOf('            if(RUSH_MODE&&payload.rush){'))+'})(payload)',{target:ts.ScriptTarget.ES2022});
const setupTip='Before starting, set trains and departures in Service → Line 1. Changes mid-run affect that run. To compare from 07:00, finish and choose Replay same morning.';
const runCode=ts.transpile(ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&fns.includes(s.name?.text))
 .map(s=>s.getText()).join('\n')+'\n'+app.match(/    (?:(?:play|pause)Btn\.onclick = event => setPlayingFromHud|playBtn\.onblur =)[^\n]+/g).join('\n')+'\ncreateArlPanel();renderArl();',{target:ts.ScriptTarget.ES2022});

function exercise({width=320,initial='paused',detail=0,focused=true,connected=true,
    blur='body',transferOutside=false,targetDisabled=false,targetVisible=true,correctSource=true,trusted=true,hudPause,fromHud=false,hudResume,complete}={}){
 const board=arlCorridorLayout(6,300),received=[],commands=[],focusCalls=[];
 let timer,seed=429,last,restarting=false,finishing=false,completion;
 const math=Object.create(Math);
 math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const worker={postMessage(m){received.push(m.type);if(m.type==='TICK')last=structuredClone(m.payload);},
     setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
 vm.runInNewContext(workerCode,{self:worker,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
 const send=(type,payload)=>worker.onmessage({data:{type,payload}});
 const tick=n=>{for(let i=0;i<n;i++)timer();return last;};
 send('SET_CITY',{city:'bangkok'});
 send('SET_ARL',{enabled:true});
 send('RESTORE_PROGRESS',{simTime:ARL_START,budget:ARL_BASE_BUDGET});
 send('UPDATE_NETWORK',{...board,revision:1,persist:false});
 if(initial!=='fresh'){
    send('START');
    const step=tick(initial==='finished'?525:150);
    assert.equal(step.simTime,initial==='finished'?31500:27000);
    send('PAUSE');
 }
 let activeElement=null;
 const document={body:{id:'body'},get activeElement(){return activeElement;},set activeElement(next){
    const old=activeElement;activeElement=next;if(old!==next)old?.onblur?.();
 }};
 const external={id:'external'};
 const {lines,stations}=connected?board:{lines:[],stations:[]};
 const sheet={hidden:false,inert:false};
 const history=new Map();
 const blurButton=button=>{
    if(document.activeElement!==button)return;
    if(blur==='body')document.activeElement=document.body;
    if(blur==='null')document.activeElement=null;
 };
 class Button{
    isConnected=true;
    constructor(id,display='block'){
        this.id=id;this.style={};
        let disabled=false;
        Object.defineProperty(this,'disabled',{get:()=>disabled,set:value=>{disabled=value;if(value)blurButton(this);}});
        Object.defineProperty(this.style,'display',{get:()=>display,set:value=>{
            display=value;
            if(value==='none')blurButton(this);
        }});
    }
    focus(options){focusCalls.push([this.id,options.preventScroll]);document.activeElement=this;}
    closest(){return this.id==='card'&&(sheet.hidden||sheet.inert)?sheet:null;}
    getClientRects(){return this.style.display==='none'?[]:[{}];}
 }
 const run=new Button('card'),hudRun=new Button('Run'),pause=new Button('Pause','none');
 pause.disabled=targetDisabled;hudRun.disabled=!!hudPause?.targetDisabled;
 Object.defineProperty(sheet,'inert',{get:()=>sheet.hidden,set(value){
    if(value&&document.activeElement===run){
        if(blur==='body')document.activeElement=document.body;
        if(blur==='null')document.activeElement=null;
    }
 }});
 document.createElement=tag=>{
    assert.equal(tag,'section');
    return {querySelector(key){
        if(key==='[data-arl-run]')return run;
        if(!history.has(key))history.set(key,{});
        return history.get(key);
    }};
 };
 const noop=()=>{},workspace={classList:{toggle:noop},setAttribute:noop,prepend:noop,scrollTop:0};
 sheet.querySelector=()=>null;
 const cx={document,arlCard:null,arlState:last?.arl??emptyArlScore(),isPlaying:false,
    lines:{features:lines},stations:{features:stations},panelOpen:true,leftPanelMode:'construction',leftPanelContainer:sheet,
    constructionPanel:workspace,journeyPlannerPanel:workspace,routeDetailsPanel:workspace,demandDetailsPanel:workspace,
    stationDetailsPanel:workspace,constructionBtn:workspace,analyticsBtn:workspace,plannerBtn:workspace,uiContainer:{dataset:{},querySelector:()=>null},
    playBtn:hudRun,pauseBtn:pause,RUSH_MODE:false,ARL_MODE:true,simulationRevision:1,arlHudPauseHandoff:false,connectedTrackCount,formatNumber:x=>x.toLocaleString('en-US'),
    ARL_START,ARL_BASE_BUDGET,arlCorridorLayout,emptyArlScore,fleetSize,departureInterval,completedSessionTrips:0,simulationProgress:{},
    matchMedia:q=>({matches:q==='(min-width:701px)'?width>=701:q==='(max-width:700px)'?width<=700:q==='(min-width:1100px)'?width>=1100:false}),
    getComputedStyle:target=>({visibility:target===pause&&(!targetVisible||restarting&&hudResume?.targetHidden)||target===hudRun&&hudPause?.targetHidden||target===run&&finishing&&complete?.targetHidden?'hidden':'visible'}),visibleLayerControl,
    clearStationService:noop,selectStationForInspection:noop,setSelectedLine:noop,mode:'none',watchInspector:noop,closeMapLayers:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,
    renderFirstService(){if(transferOutside||hudPause?.transferOutside&&commands.includes('START')||restarting&&hudResume?.transferOutside||finishing&&complete?.transferOutside)document.activeElement=external;},renderRush:noop,renderRouteDetailsPanel:noop,
    setMode:noop,modeHint:null,updateProgressDisplay:noop,storeLayout:noop,cashflowDisplay:null,
    loadScenario(layout){send('UPDATE_NETWORK',{...layout,revision:++cx.simulationRevision,persist:false});},
    simulationWorker:{postMessage(m){commands.push(m.type);send(m.type,m.payload);}},
 };
 vm.createContext(cx);
 const original=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
 try{
    vm.runInContext(runCode,cx);
    const start=fromHud?hudRun:run;
    document.activeElement=focused?start:external;
    start.onclick({detail,isTrusted:trusted,currentTarget:correctSource?start:pause});
    if(complete){
        assert.equal(cx.isPlaying,true);
        const prev=tick((31488-(last?.simTime??ARL_START))/12);
        assert.equal(prev.simTime,31488);
        cx.payload=prev;
        vm.runInContext(finishCode,cx);
        const reached=tick(1);
        assert.equal(reached.simTime,31500);
        assert.equal(reached.arl.done,true);
        assert.equal(timer,undefined,'the Worker stops before delivering its final packet');
        if(complete.latePause){
            const late=complete.latePause;
            if(late.focusHud)document.activeElement=pause;
            if(late.foreign)document.activeElement=external;
            pause.onclick({detail:late.pointer?1:0,isTrusted:!late.untrusted,currentTarget:pause});
            assert.equal(cx.isPlaying,false);
            if(late.blurReturn){document.activeElement=external;document.activeElement=hudRun;}
            if(late.stale){
                cx.payload={...reached,revision:0};
                vm.runInContext(finishCode,cx);
                assert.equal(hudRun.disabled,false);
                assert.equal(cx.arlState.done,false);
            }
        }
        const focusBefore=document.activeElement?.id;
        if(complete.external)document.activeElement=external;
        if(complete.targetDisabled)run.disabled=true;
        cx.payload=reached;
        finishing=true;
        vm.runInContext(finishCode,cx);
        assert.equal(timer,undefined);
        // Identical trailing completed data is accepted without moving focus twice.
        vm.runInContext(finishCode,cx);
        finishing=false;
        completion={focusBefore,focus:document.activeElement?.id??null,calls:[...focusCalls],runDisabled:hudRun.disabled,
           snapshot:reached.arl,stage:history.get('[data-arl-stage]').textContent,button:run.textContent,sheet:sheet.hidden};
        if(complete.manualReplay){
            document.activeElement=run;
            run.onclick({detail:0,isTrusted:true,currentTarget:run});
            if(complete.redeliverAfterReplay){
                cx.payload=reached;
                vm.runInContext(finishCode,cx);
                assert.equal(cx.arlState.done,false);
                assert.equal(cx.isPlaying,true);
            }
        }
    }
    if(hudPause){
        assert.equal(cx.isPlaying,true);
        tick(1);
        if(hudPause.focus==='external')document.activeElement=external;
        if(hudPause.focus==='hud')document.activeElement=pause;
        if(hudPause.terminal)cx.arlState={...last.arl,done:true};
        pause.onclick({detail:hudPause.detail??0,isTrusted:hudPause.trusted??true,currentTarget:hudPause.wrongSource?hudRun:pause});
        assert.equal(timer,undefined,'the real worker is paused');
        if(hudResume){
            restarting=true;
            if(hudResume.external)document.activeElement=external;
            if(hudResume.targetDisabled)pause.disabled=true;
            if(hudResume.refused)cx.lines.features=[];
            if(hudResume.terminal)cx.arlState={...last.arl,done:true};
            if(hudResume.direct)cx.setPlaying(true);
            else hudRun.onclick({detail:hudResume.detail??0,isTrusted:hudResume.trusted??true,currentTarget:hudResume.wrongSource?pause:hudRun});
        }
    }
 }finally{if(original===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=original;}
 const result=cx.isPlaying?tick(1):last;
 const tip=cx.arlCard.innerHTML.match(/<p class="mode-hint">([^<]+)<\/p>/)?.[1];
 return {tip,playing:cx.isPlaying,focus:document.activeElement?.id??null,sheet:sheet.hidden,focusCalls,commands,arrived:result?.arl.arrived,
    time:result?.simTime,button:run.textContent,pause:pause.style.display,hudRun:hudRun.style.display,hudRunDisabled:hudRun.disabled,completion};
}
test('owned compact historical Resume starts actual playback and hands focus to the visible HUD Pause',()=>{
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
   const r=exercise({width,blur});
   assert.equal(r.tip,setupTip);
   assert.equal(r.time,27012);
   assert.equal(r.arrived,566);
   assert.equal(r.playing,true);
   assert.deepEqual(r.commands,['START']);
   assert.equal(r.sheet,true);
   assert.equal(r.pause,'block');
   assert.equal(r.focus,'Pause');
   assert.deepEqual(r.focusCalls,[['Pause',true]]);
 }
 const fresh=exercise({width:320,initial:'fresh'});
 assert.equal(fresh.time,25212);
 assert.equal(fresh.focus,'Pause');
 assert.deepEqual(fresh.commands,['START']);
});
test('wide ARL and refused or unowned focus stays unchanged',()=>{
 for(const width of [701,768]){
    const wide=exercise({width});
    assert.equal(wide.sheet,false);
    assert.equal(wide.button,'Pause replay');
    assert.equal(wide.focus,'card');
    assert.deepEqual(wide.focusCalls,[]);
 }
 const refused=exercise({connected:false});
 assert.equal(refused.playing,false);
 assert.equal(refused.sheet,false);
 assert.equal(refused.focus,'card');
 assert.deepEqual(refused.commands,[]);
 for(const opts of [{detail:1},{focused:false},{transferOutside:true},{correctSource:false},{trusted:false},{targetDisabled:true},{targetVisible:false}]){
    const r=exercise(opts);
    assert.equal(r.time,27012);
    assert.deepEqual(r.commands,['START']);
    assert.deepEqual(r.focusCalls,[]);
    assert.equal(r.focus,opts.focused===false||opts.transferOutside?'external':'body');
 }
});
test('an owned compact Replay hands off only after restarting; wide and externally moved focus stay',()=>{
 const compact=exercise({initial:'finished'});
 assert.equal(compact.tip,setupTip);
 assert.equal(compact.time,25212);
 assert.equal(compact.focus,'Pause');
 assert.deepEqual(compact.commands,['SET_ARL','RESTORE_PROGRESS','START']);
 const wide=exercise({initial:'finished',width:768});
 assert.equal(wide.time,25212);
 assert.equal(wide.focus,'card');
 assert.deepEqual(wide.focusCalls,[]);
 const other=exercise({initial:'finished',transferOutside:true});
 assert.equal(other.time,25212);
 assert.equal(other.arrived,0);
 assert.deepEqual(other.commands,['SET_ARL','RESTORE_PROGRESS','START']);
 assert.equal(other.focus,'external');
 assert.deepEqual(other.focusCalls,[]);
});

test('a successful owned compact HUD Pause hands focus back to visible Run and stops the historical clock',()=>{
 for(const opt of [{width:320,initial:'paused',blur:'body'},{width:700,initial:'fresh',blur:'keep'},{width:390,initial:'paused',blur:'null'}]){
    const r=exercise({...opt,hudPause:{}});
    assert.equal(r.playing,false);
    assert.equal(r.pause,'none');
    assert.equal(r.hudRun,'block');
    assert.equal(r.sheet,true);
    assert.equal(r.time,opt.initial==='fresh'?25212:27012);
    assert.equal(r.arrived,opt.initial==='fresh'?0:566);
    assert.deepEqual(r.commands,['START','PAUSE']);
    assert.equal(r.focus,'Run');
    assert.deepEqual(r.focusCalls,[['Pause',true],['Run',true]]);
 }
});
test('historical HUD Pause does not steal focus after unowned, pointer, wide or unavailable activation',()=>{
 const routes=[
    [{focus:'external'},'external'],[{transferOutside:true},'external'],
    [{trusted:false},'body'],[{detail:1},'body'],[{wrongSource:true},'body'],
    [{targetDisabled:true},'body'],[{targetHidden:true},'body'],[{terminal:true},'body'],
 ];
 for(const [hudPause,focus] of routes){
    const r=exercise({hudPause});
    assert.equal(r.focus,focus);
    assert.deepEqual(r.commands,['START','PAUSE']);
    assert.deepEqual(r.focusCalls,[['Pause',true]]);
 }
 const wide=exercise({width:768,hudPause:{focus:'hud'}});
 assert.equal(wide.focus,'body');
 assert.equal(wide.sheet,false);
 assert.deepEqual(wide.commands,['START','PAUSE']);
 assert.deepEqual(wide.focusCalls,[]);
});

test('owned compact HUD Run keeps focus on Pause for a fresh replay and a same-attempt resume',()=>{
 const fresh=exercise({initial:'fresh',fromHud:true,width:320});
 assert.equal(fresh.time,25212);
 assert.equal(fresh.arrived,0);
 assert.equal(fresh.sheet,true);
 assert.equal(fresh.focus,'Pause');
 assert.deepEqual(fresh.focusCalls,[['Pause',true]]);
 assert.deepEqual(fresh.commands,['START']);
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
    const resumed=exercise({width,blur,hudPause:{},hudResume:{}});
    assert.equal(resumed.time,27024);
    assert.equal(resumed.arrived,566);
    assert.equal(resumed.sheet,true);
    assert.equal(resumed.pause,'block');
    assert.equal(resumed.hudRun,'none');
    assert.equal(resumed.focus,'Pause');
    assert.deepEqual(resumed.focusCalls,[['Pause',true],['Run',true],['Pause',true]]);
    assert.deepEqual(resumed.commands,['START','PAUSE','START']);
 }
});
test('historical HUD Run keeps external focus and does not hand off if playback refuses or remains wide',()=>{
 const noFocus=[
    [{external:true},'external'],[{transferOutside:true},'external'],[{trusted:false},'body'],
    [{detail:1},'body'],[{wrongSource:true},'body'],[{direct:true},'body'],
    [{targetDisabled:true},'body'],[{targetHidden:true},'body'],
 ];
 for(const [hudResume,focus] of noFocus){
    const r=exercise({hudPause:{},hudResume});
    assert.equal(r.focus,focus);
    assert.equal(r.time,27024);
    assert.deepEqual(r.focusCalls,[['Pause',true],['Run',true]]);
    assert.deepEqual(r.commands,['START','PAUSE','START']);
 }
 for(const hudResume of [{refused:true},{terminal:true}]){
    const r=exercise({hudPause:{},hudResume});
    assert.equal(r.focus,'Run');
    assert.equal(r.time,27012);
    assert.equal(r.hudRun,'block');
    assert.equal(r.pause,'none');
    assert.deepEqual(r.focusCalls,[['Pause',true],['Run',true]]);
    assert.deepEqual(r.commands,['START','PAUSE']);
 }
 for(const width of [701,768]){
    const wide=exercise({initial:'fresh',fromHud:true,width});
    assert.equal(wide.focus,'body');
    assert.equal(wide.sheet,false);
    assert.equal(wide.button,'Pause replay');
    assert.deepEqual(wide.focusCalls,[]);
    assert.deepEqual(wide.commands,['START']);
 }
});

test('real compact completion disables HUD Run and focuses the revealed Replay, without restarting',()=>{
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
    const r=exercise({width,blur,complete:{}});
    assert.equal(r.time,31500);
    assert.equal(r.arrived,5647);
    assert.equal(r.playing,false);
    assert.equal(r.pause,'none');
    assert.equal(r.hudRun,'block');
    assert.equal(r.completion.focusBefore,'Pause');
    assert.equal(r.completion.sheet,false);
    assert.equal(r.completion.button,'Replay same morning');
    assert.equal(r.completion.stage,'REPLAY COMPLETE');
    assert.equal(r.completion.runDisabled,true);
    assert.deepEqual(r.commands,['START','PAUSE']);
    assert.equal(r.completion.focus,'card');
    assert.deepEqual(r.completion.calls,[['Pause',true],['card',true]]);
 }
});
test('completion keeps external and wide focus, and only the existing Replay restarts the morning',()=>{
 for(const [complete,target] of [[{external:true},'external'],[{transferOutside:true},'external'],
    [{targetHidden:true},'body'],[{targetDisabled:true},'body']]){
    const r=exercise({complete});
    assert.equal(r.time,31500);
    assert.equal(r.completion.runDisabled,true);
    assert.equal(r.completion.focus,target);
    assert.deepEqual(r.completion.calls,[['Pause',true]]);
    assert.deepEqual(r.commands,['START','PAUSE']);
 }
 for(const width of [701,768]){
    const wide=exercise({width,complete:{}});
    assert.equal(wide.time,31500);
    assert.equal(wide.completion.focusBefore,'card');
    assert.equal(wide.completion.focus,'card');
    assert.equal(wide.completion.runDisabled,true);
    assert.deepEqual(wide.completion.calls,[]);
    assert.deepEqual(wide.commands,['START','PAUSE']);
 }
 const replay=exercise({complete:{manualReplay:true}});
 assert.equal(replay.time,25212);
 assert.equal(replay.arrived,0);
 assert.equal(replay.hudRunDisabled,false);
 assert.equal(replay.focus,'Pause');
 assert.deepEqual(replay.commands,['START','PAUSE','SET_ARL','RESTORE_PROGRESS','START']);
});

test('a queued final TICK rescues compact focus only from the owned late HUD Pause handoff',()=>{
 for(const [width,blur] of [[320,'body'],[390,'null'],[700,'keep']]){
    const r=exercise({width,blur,complete:{latePause:{stale:true}}});
    assert.equal(r.time,31500);
    assert.equal(r.arrived,5647);
    assert.equal(r.completion.focusBefore,'Run');
    assert.equal(r.completion.runDisabled,true);
    assert.equal(r.completion.sheet,false);
    assert.equal(r.completion.focus,'card');
    assert.deepEqual(r.completion.calls,[['Pause',true],['Run',true],['card',true]]);
    assert.deepEqual(r.commands,['START','PAUSE'],'no extra PAUSE or restart on final delivery');
 }
 const replay=exercise({complete:{latePause:{},manualReplay:true,redeliverAfterReplay:true}});
 assert.equal(replay.time,25212);
 assert.equal(replay.hudRunDisabled,false);
 assert.equal(replay.focus,'Pause');
 assert.deepEqual(replay.commands,['START','PAUSE','SET_ARL','RESTORE_PROGRESS','START']);
});
test('a queued final TICK does not reopen a compact sheet for foreign, pointer, blurred or untrusted Pause',()=>{
 for(const [latePause,focus] of [[{foreign:true},'external'],[{pointer:true},'body'],[{blurReturn:true},'body'],[{untrusted:true},'body']]){
    const r=exercise({complete:{latePause}});
    assert.equal(r.time,31500);
    assert.equal(r.completion.runDisabled,true);
    assert.equal(r.completion.sheet,true);
    assert.equal(r.completion.focus,focus);
    assert.ok(!r.completion.calls.some(([id])=>id==='card'));
    assert.deepEqual(r.commands,['START','PAUSE']);
 }
 const wide=exercise({width:768,complete:{latePause:{focusHud:true}}});
 assert.equal(wide.completion.runDisabled,true);
 assert.equal(wide.completion.focus,'body');
 assert.equal(wide.completion.sheet,false);
 assert.deepEqual(wide.completion.calls,[]);
 assert.deepEqual(wide.commands,['START','PAUSE']);
});

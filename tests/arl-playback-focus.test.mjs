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
const fns=['createArlPanel','renderArl','prepareArl','setPlaying','showPanel'];
const runCode=ts.transpile(ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&fns.includes(s.name?.text))
 .map(s=>s.getText()).join('\n')+'\ncreateArlPanel();renderArl();',{target:ts.ScriptTarget.ES2022});

function exercise({width=320,initial='paused',detail=0,focused=true,connected=true,
    blur='body',transferOutside=false,targetDisabled=false,targetVisible=true,correctSource=true,trusted=true}={}){
 const board=arlCorridorLayout(6,300),received=[],commands=[],focusCalls=[];
 let timer,seed=429,last;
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
 const document={activeElement:null,body:{id:'body'}};
 const external={id:'external'};
 const {lines,stations}=connected?board:{lines:[],stations:[]};
 const sheet={hidden:false,inert:false};
 const history=new Map();
 class Button{
    isConnected=true;
    disabled=false;
    constructor(id,display='block'){this.id=id;this.style={display};}
    focus(options){focusCalls.push([this.id,options.preventScroll]);document.activeElement=this;}
    closest(){return this.id==='card'&&(sheet.hidden||sheet.inert)?sheet:null;}
    getClientRects(){return this.style.display==='none'?[]:[{}];}
 }
 const run=new Button('card'),hudRun=new Button('Run'),pause=new Button('Pause','none');
 pause.disabled=targetDisabled;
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
 const noop=()=>{};
 const cx={document,arlCard:null,arlState:last?.arl??emptyArlScore(),isPlaying:false,
    lines:{features:lines},stations:{features:stations},panelOpen:true,leftPanelMode:'construction',leftPanelContainer:sheet,
    constructionPanel:{prepend:noop,scrollTop:0},constructionBtn:null,uiContainer:{dataset:{},querySelector:()=>null},
    playBtn:hudRun,pauseBtn:pause,RUSH_MODE:false,ARL_MODE:true,connectedTrackCount,formatNumber:x=>x.toLocaleString('en-US'),
    ARL_START,ARL_BASE_BUDGET,arlCorridorLayout,emptyArlScore,fleetSize,departureInterval,completedSessionTrips:0,simulationProgress:{},
    matchMedia:q=>({matches:q==='(min-width:701px)'?width>=701:q==='(max-width:700px)'?width<=700:q==='(min-width:1100px)'?width>=1100:false}),
    getComputedStyle:target=>({visibility:target===pause&&!targetVisible?'hidden':'visible'}),visibleLayerControl,
    setLeftPanelMode:noop,watchInspector:noop,closeMapLayers:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,
    renderFirstService(){if(transferOutside)document.activeElement=external;},renderRush:noop,renderRouteDetailsPanel:noop,
    setMode:noop,modeHint:null,updateProgressDisplay:noop,storeLayout:noop,
    loadScenario(layout){send('UPDATE_NETWORK',{...layout,revision:2,persist:false});},
    simulationWorker:{postMessage(m){commands.push(m.type);send(m.type,m.payload);}},
 };
 vm.createContext(cx);
 const original=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
 try{
    vm.runInContext(runCode,cx);
    document.activeElement=focused?run:external;
    run.onclick({detail,isTrusted:trusted,currentTarget:correctSource?run:pause});
 }finally{if(original===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=original;}
 const result=cx.isPlaying?tick(1):last;
 return {playing:cx.isPlaying,focus:document.activeElement?.id??null,sheet:sheet.hidden,focusCalls,commands,arrived:result?.arl.arrived,
    time:result?.simTime,button:run.textContent,pause:pause.style.display};
}
test('owned compact historical Resume starts actual playback and hands focus to the visible HUD Pause',()=>{
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
   const r=exercise({width,blur});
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

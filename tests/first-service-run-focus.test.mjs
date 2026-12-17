import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {gunzipSync} from 'node:zlib';
import {serviceObjective,firstDispatchStep,connectedTrackCount} from '../first-service.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';import {blueCorridorLayout} from '../blue-corridor.ts';import {visibleLayerControl} from '../layers-focus.ts';
import test from 'node:test';
import {manualSaveKey} from '../save-shortcut.ts';
const url=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(url,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(source).importedFiles){
 if(!fileName.startsWith('.'))continue;
 const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',url);
 deps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8'),ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const subset=['renderFirstService','dispatchAction','setPlaying','showPanel','setPlayingFromHud','handleHudPlaybackKey'];
const reads=ast.statements.filter(x=>ts.isFunctionDeclaration(x)&&subset.includes(x.name?.text)).map(x=>x.getText(ast));assert.equal(reads.length,subset.length);
const start=app.indexOf("    document.addEventListener('keydown', event => {",app.indexOf('renderJourneyPlannerPanel(); // Initial render'));
const end=app.indexOf('\n    });',start)+'\n    });'.length;
const bind=app.match(/^\s*playBtn\.onkeydown = pauseBtn\.onkeydown = .*;$/m)?.[0];
assert.ok(start>0&&end>start&&bind);
const current=ts.transpile([...reads,app.slice(start,end),bind,'renderFirstService();'].join('\n'),{target:ts.ScriptTarget.ES2022});
const css=readFileSync(new URL('../atlas-appearance.css',import.meta.url),'utf8');
const range=(name,re)=>{const found=css.match(re);assert.ok(found,name);return found.slice(1).map(Number);};
const [hud]=range('compact target',/\.ac-status \.playback-trigger\{min-width:(\d+)px;min-height:44px;height:44px\}/);
const [stackDay,stackTool]=range('dock stack',/--atlas-status-h:(\d+)px;--atlas-tools-h:(\d+)px/);
const [flowLo,flowRate,flowHi]=range('flow clamp',/--atlas-flow-sheet:min\(clamp\((\d+)px,(\d+)dvh,(\d+)px\),/);
const dims=[390,740];
function geometry(w,h){
 const dock=stackDay+stackTool,max=Math.min(flowHi,Math.max(flowLo,h*flowRate/100)),panel={left:8,right:w-8,top:h-dock-5-max,bottom:h-dock-5};
 const body={top:panel.top+56,bottom:panel.bottom-9};
 return {panel,body,fitMission:body.bottom-body.top>=44,HUDheight:hud,hudTop:h-stackDay};
}
assert.ok(geometry(...dims).fitMission);
function launch(city,{variant='owned',running=false,width=390,height=740,career=false,hotkey=null}={}){
 const pack=city==='bangkok'?blueCorridorLayout():nycCorridorLayout(), network=pack;
 let counter=627,timer,last;const math=Object.create(Math);math.random=()=>((counter=(Math.imul(counter,1664525)+1013904223)>>>0)/4294967296);
 const worker={postMessage(m){if(m.type==='TICK')last=structuredClone(m.payload);},
     setInterval(f){timer=f;return 1;},clearInterval(){timer=null;},
     async fetch(u){assert.equal(u.protocol,'file:');const bytes=readFileSync(u);return new Response(u.pathname.endsWith('.gz')?gunzipSync(bytes):bytes);}};
 vm.runInNewContext(workerCode,{self:worker,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
 const send=(type,payload)=>worker.onmessage({data:{type,payload}});
 if(career)send('SET_CAREER');
 send('SET_CITY',{city});
 send('RESTORE_PROGRESS',{simTime:25200,budget:career?3e9:5e9,fareCents:60});
 send('UPDATE_NETWORK',{...network,revision:1,persist:false});
 if(running){send('START');timer();assert.equal(last.simTime,25212);}
 let active,keydown,modal=false;
 const document={body:{id:'body'},get activeElement(){return active;},querySelector:()=>modal?{}:null,
    addEventListener(k,handler){if(k==='keydown')keydown=handler;}};
 const noop=()=>{},commands=[],focus=[],fields=new Map();
 class Button{
  constructor(id,owner,display='block'){Object.assign(this,{id,owner,style:{display},isConnected:true,disabled:false});}
  setAttribute(k,v){(this.attrs??={})[k]=String(v);}
  removeAttribute(k){if(this.attrs)delete this.attrs[k];}
  getClientRects(){return this.style.display==='none'||this.owner?.hidden||this.owner?.inert?[]:[{}];}
  closest(selector){
    if(selector==='[hidden],[inert]')return this.owner?.hidden||this.owner?.inert?this.owner:null;
    if(selector==='button,a')return this.id==='canvas'||this.id==='typing field'?null:this;
    if(selector.startsWith('input,')&&this.id==='typing field')return this;
    return null;
  }
  focus(opts){if(this.getClientRects().length&&!this.disabled){focus.push([this.id,opts?.preventScroll??false]);active=this;}}
 }
 const sheet={_hidden:false,inert:false,get hidden(){return this._hidden;},set hidden(x){this._hidden=x;if(x&&active?.owner===this&&variant!=='defer blur')active=document.body;},
      querySelector:()=>({scrollTo:noop})};
 const sourceButton=new Button('data-first-step',sheet),run=new Button('hud Run',null,running?'none':'block'),pause=new Button('hud Pause',null,running?'block':'none');
 const external=new Button('external live target',null);
 if(variant==='counterpart hidden')pause.style.visibility='hidden';
 if(variant==='counterpart disabled')pause.disabled=true;
 const mission={dataset:{},querySelector:k=>{
    if(k==='[data-first-step]')return sourceButton;
    if(!fields.has(k)) fields.set(k,{});
    return fields.get(k);
 }};
 const stage={dataset:{panel:'open',mapReady:'true'},querySelector:()=>null};
 const view={document,Element:Button,manualSaveKey,suppressSave:false,ordinaryResetComplete:false,uiContainer:stage,HTMLButtonElement:Button,missionMarkup:mission,demoButton:{disabled:false,textContent:'Play demo route'},expressDemoButton:null,blueCorridorCard:null,
  map:{getSource:()=>({}),resize:noop},leftPanelContainer:sheet,panelOpen:true,leftPanelMode:'construction',playBtn:run,pauseBtn:pause,
  constructionBtn:null,practiceButton:{},practiceMarkers:[],isPlaying:running,dispatchGuide:null,RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:career,NYC_MODE:city==='new-york',
  simulationRevision:1,nycDemandState:'ready',nycFirstServiceAccess:undefined,nycFirstServiceJobs:undefined,catchmentDemand:{source:'ready'},completedSessionTrips:0,mode:'none',missionSignature:'',connectedTrackCount,serviceObjective,firstDispatchStep,
  setLeftPanelMode:noop,requestAnimationFrame:noop,draftOptionsOpen:()=>false,watchInspector:noop,updateRidershipVisibility:noop,closeMapLayers:noop,updateDraftOptionsToggle:noop,
  updateDrawingUIState:noop,renderRush(){if(variant==='new focus during press'&&commands.length===0&&stage.dataset.panel==='map')active=external;},
  renderArl:noop,constructionPanel:{scrollTop:0},modeHint:{textContent:''},visibleLayerControl,
  matchMedia:q=>q==='(max-width:700px)'?width<=700:q==='(min-width:1100px)'?width>=1100:false,
  getComputedStyle:el=>({visibility:el.style.visibility??'visible'}),
  simulationWorker:{postMessage(m){commands.push(m.type);send(m.type,m.payload);}},
  lines:{features:network.lines},stations:{features:network.stations}};
 document.getElementById=()=>null;
 const prior=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
 try{
    vm.createContext(view);vm.runInContext(current,view);
    const before=sourceButton.textContent;
    (variant==='foreign already'?external:sourceButton).focus({preventScroll:true});
    if(variant==='connection lost'){
        const disconnected={lines:[],stations:network.stations};
        view.lines.features=disconnected.lines;
        send('UPDATE_NETWORK',{...disconnected,revision:2,persist:false});
    }
    if(variant==='direct')vm.runInContext("dispatchAction('run');",view);
    else sourceButton.onclick(variant==='no event'?undefined:{isTrusted:variant!=='synthetic',
        currentTarget:variant==='wrong current target'?external:sourceButton,detail:variant==='pointer'?1:0});
    if(timer&&!running)timer();
    if(hotkey){
        assert.equal(active,pause,'from the existing real keyboard Build Run handoff');
        assert.equal(last.simTime,25212);
        const canvas=new Button('canvas'),typed=new Button('typing field');
        const key=(target,options={})=>{
            const event={key:'r',target,currentTarget:target,isTrusted:true,detail:0,defaultPrevented:false,
                preventDefault(){this.defaultPrevented=true;},...options};
            target.onkeydown?.(event);
            event.currentTarget=document;
            keydown(event); // actual document shortcut bubbles after the existing focused HUD control
            return {handled:event.defaultPrevented,playing:view.isPlaying,focus:active.id,commands:[...commands]};
        };
        const before=commands.length;
        if(hotkey==='round-trip'){
            const first=key(pause),second=key(run,{key:'R'});
            canvas.focus();
            const map=key(canvas);
            return {first,second,map,before,clock:last.simTime,trains:last.trains.features.length};
        }
        if(hotkey==='refused Run'){
            key(pause);
            const disconnected={lines:[],stations:network.stations};
            view.lines.features=disconnected.lines;
            send('UPDATE_NETWORK',{...disconnected,revision:2,persist:false});
            return {state:key(run),hint:view.modeHint.textContent};
        }
        const options={};
        let target=pause,expected='hud Pause';
        if(hotkey==='repeat')options.repeat=true;
        if(hotkey==='composing')options.isComposing=true;
        if(hotkey==='untrusted')options.isTrusted=false;
        if(hotkey==='handled')options.defaultPrevented=true;
        if(hotkey.endsWith('Key'))options[hotkey]=true;
        if(hotkey==='modal')modal=true;
        if(hotkey==='foreign'){external.focus();expected=external.id;}
        if(hotkey==='other control'){target=external;target.focus();expected=target.id;}
        if(hotkey==='typing'){target=typed;target.focus();expected=target.id;}
        if(hotkey==='hidden')pause.style.visibility='hidden';
        if(hotkey==='disabled')pause.disabled=true;
        if(hotkey==='inconsistent action')target=run;
        if(hotkey==='RUSH_MODE'||hotkey==='ARL_MODE')view[hotkey]=true;
        return {state:key(target,options),expected};
    }
    if(running){assert.equal(before,'Pause');assert.deepEqual(commands,['PAUSE']);assert.equal(sheet.inert,false);assert.equal(active,sourceButton);assert.equal(timer,null);}
    return {city,width,height,variant,before,after:sourceButton.textContent,sourceVisible:!!sourceButton.getClientRects().length,
       focus:active.id,focusHistory:focus,tick:last?.simTime,playing:view.isPlaying,refusal:view.modeHint.textContent,HUD:[run.style.display,pause.style.display],HUDtarget:pause.getClientRects().length===1,commands,
       trains:last?.trainCount??last?.trains?.features?.length??last?.trains?.length??null};
 }finally{if(prior===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=prior;}
}

test('the mounted Build mission and direct HUD Pause have physically usable boxes in the stock phone layout',()=>{
    assert.match(app,/data-first-step type="button"/);
    assert.match(app,/<button id="pause-btn" type="button" aria-label="Pause"/);
    assert.match(css,/bottom:calc\(var\(--atlas-stack\) \+ 5px\);height:var\(--atlas-sheet-real\)/);
    assert.match(css,/inset:56px 11px 9px/);
    assert.match(css,/\.ac-status \.play-controls button,\s*html\.atlas-console #ui-container \.ac-status \.playback-trigger\{min-width:44px;min-height:44px;height:44px\}/);
    assert.deepEqual(geometry(390,740),{
        panel:{left:8,right:382,top:337,bottom:633},body:{top:393,bottom:624},
        fitMission:true,HUDheight:44,hudTop:692,
    });
});

for(const city of ['bangkok','new-york'])test(city+' existing Build Run sends exact keyboard focus to Pause only after closing the focused sheet',()=>{
    for(const [width,height] of [[390,740],[1280,800]])for(const career of [false,true]){
        const f=launch(city,{width,height,career});
        assert.equal(f.before,'Run service');assert.equal(f.after,'Pause');assert.equal(f.sourceVisible,false);
        assert.deepEqual(f.commands,['START']);assert.equal(f.tick,25212);
        assert.equal(f.trains,city==='bangkok'?4:3);assert.equal(f.playing,true);
        assert.deepEqual(f.HUD,['none','block']);assert.equal(f.focus,'hud Pause');
        assert.deepEqual(f.focusHistory,[['data-first-step',true],['hud Pause',true]]);
    }
    for(const variant of ['pointer','synthetic','wrong current target','no event','direct','counterpart disabled',
                          'counterpart hidden','foreign already','new focus during press','defer blur','connection lost']){
        const f=launch(city,{variant});
        assert.equal(f.before,'Run service',variant);
        if(variant!=='defer blur')assert.notEqual(f.focusHistory.at(-1)[0],'hud Pause',variant);
        if(variant==='connection lost'){
            assert.equal(f.playing,false);assert.deepEqual(f.commands,[]);assert.equal(f.sourceVisible,true);
            assert.equal(f.focus,'data-first-step');assert.match(f.refusal,/Use Track to connect two stations/);
        }else{
            assert.deepEqual(f.commands,['START'],variant);assert.equal(f.sourceVisible,false);
            assert.equal(f.playing,true);assert.equal(f.tick,25212);
            if(variant==='foreign already'||variant==='new focus during press')assert.equal(f.focus,'external live target');
        }
    }
    const deferred=launch(city,{variant:'defer blur'});
    assert.equal(deferred.focus,'hud Pause');
    assert.deepEqual(deferred.focusHistory.at(-1),['hud Pause',true]);
    const pause=launch(city,{running:true});
    assert.equal(pause.after,'Run service');assert.equal(pause.focus,'data-first-step');
    assert.deepEqual(pause.HUD,['block','none']);
});
for(const city of ['bangkok','new-york'])test(city+' existing keyboard HUD R uses the current playback button after a real Build Run without replacing the map shortcut',()=>{
    for(const [width,height] of [[390,740],[1280,800]])for(const career of [false,true]){
        const f=launch(city,{hotkey:'round-trip',width,height,career});
        assert.deepEqual(f.first,{handled:true,playing:false,focus:'hud Run',commands:['START','PAUSE']});
        assert.deepEqual(f.second,{handled:true,playing:true,focus:'hud Pause',commands:['START','PAUSE','START']});
        assert.deepEqual(f.map,{handled:false,playing:false,focus:'canvas',commands:['START','PAUSE','START','PAUSE']});
        assert.equal(f.clock,25212);assert.equal(f.trains,city==='bangkok'?4:3);
    }
    for(const hotkey of ['repeat','composing','untrusted','handled','ctrlKey','metaKey','altKey','shiftKey','modal','foreign',
        'other control','typing','hidden','disabled','inconsistent action','RUSH_MODE','ARL_MODE']){
        const {state,expected}=launch(city,{hotkey});
        assert.deepEqual(state,{handled:hotkey==='handled',playing:true,focus:expected,commands:['START']},hotkey);
    }
    const denied=launch(city,{hotkey:'refused Run'});
    assert.deepEqual(denied.state,{handled:true,playing:false,focus:'hud Run',commands:['START','PAUSE']});
    assert.match(denied.hint,/Use Track to connect two stations/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as rush from '../rush-hour.ts';
import {rushStarterLayout,previewRushSetup} from '../rush-advisor.ts';
import {fleetSize,departureInterval} from '../service-fleet.ts';
import {connectedTrackCount} from '../first-service.ts';
import {visibleLayerControl} from '../layers-focus.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['renderRushEntry','setPlaying','setPlayingFromHud','showPanel','prepareRush'];
const functions=names.map(name=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name).getText(ast));
const bindings=app.match(/    (?:play|pause)Btn\.onclick = event => setPlayingFromHud[^\n]+/g);
assert.equal(bindings.length,2);
const compile=code=>new vm.Script(ts.transpile(code,{target:ts.ScriptTarget.ES2022}));
const setup=compile([...functions,...bindings,'renderRushEntry();'].join('\n'));
const guard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
const start=app.indexOf('            if(RUSH_MODE&&payload.rush){'),end=app.indexOf('            if (newGrant ||',start);
assert.ok(guard&&start>0&&end>start);
const finish=compile('(function(payload){'+guard+'const {simTime,totalRidership,stationQueues}=payload;'+app.slice(start,end)+'})(payload)');

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName:name} of ts.preProcessFile(raw).importedFiles){
    if(!name.startsWith('.'))continue;
    const url=new URL(name.endsWith('.json')?name:name+'.ts',workerUrl);
    deps.set(name,await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=new vm.Script(ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const noop=()=>{};
function playthrough({width=320,connected=true,blurBody=true,targetBlocked='',sourceBlocked='',outsideMoves=false,disabledTarget=false}={}){
    const board=rushStarterLayout(),commands=[],focus=[],external={id:'external'};
    Object.assign(board.lines[0].properties,{fleet:2,interval:300});
    const opening=rush.RUSH_BUDGET-rush.TRAIN_PURCHASE;
    let timer,latest;
    const math=Object.create(Math);math.random=()=>{throw Error('Unexpected stochastic draw');};
    const self={postMessage(m){if(m.type==='TICK')latest=structuredClone(m.payload);},setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    workerCode.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'bangkok'});send('SET_RUSH',{enabled:true});send('RESTORE_PROGRESS',{simTime:rush.RUSH_START,budget:opening});
    send('UPDATE_NETWORK',{...board,revision:1,persist:false});
    const document={body:{id:'BODY'},activeElement:null};
    const blur=node=>{if(blurBody&&document.activeElement===node)document.activeElement=document.body;};
    const panel={hidden:false,querySelector:()=>null};
    Object.defineProperty(panel,'inert',{get:()=>panel.hidden,set(v){if(v)blur(card);}});
    class Button{
        isConnected=true;disabled=false;
        constructor(id,display='block'){
            this.id=id;this.style={};
            Object.defineProperty(this.style,'display',{get:()=>display,set:v=>{display=v;if(v==='none')blur(this);}});
        }
        getClientRects(){return this.style.display==='none'?[]:[{}];}
        closest(){return this.id==='card'&&panel.inert?panel:null;}
        focus(options){focus.push([this.id,options?.preventScroll??false]);document.activeElement=this;}
    }
    const card=new Button('card'),run=new Button('Run'),pause=new Button('Pause','none'),heading=new Button('result');
    if(disabledTarget)pause.disabled=true;
    const nodes={'[data-rush-run]':card,'[data-rush-title]':heading};
    document.createElement=()=>({querySelector:k=>nodes[k]??{},querySelectorAll:()=>[],setAttribute:noop});
    const context={...rush,RUSH_MODE:true,ARL_MODE:false,NYC_MODE:false,CAREER_MODE:false,document,HTMLButtonElement:Button,
        lines:{features:connected?board.lines:[]},stations:{features:connected?board.stations:[]},rushState:rush.emptyRush(),
        rushCapitalBudget:opening,rushStarted:false,rushBaseline:null,isPlaying:false,rushFinalWaiting:null,
        leftPanelContainer:panel,leftPanelMode:'construction',panelOpen:true,constructionPanel:{appendChild:noop},constructionBtn:null,modeHint:null,
        playBtn:run,pauseBtn:pause,uiContainer:{dataset:{},querySelector:()=>null},simulationRevision:1,simulationProgress:rush.rushOpeningProgress(opening),
        renderRush:noop,renderArl:noop,renderFirstService(){if(outsideMoves)document.activeElement=external;},
        renderRouteDetailsPanel:noop,resetRushChallenge:noop,initializeRushBaseline:noop,watchInspector:noop,closeMapLayers:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,
        requestAnimationFrame:noop,INTERVAL_OPTIONS:[0,300],connectedTrackCount,fleetSize,departureInterval,previewRushSetup,visibleLayerControl,
        getComputedStyle:x=>({visibility:[targetBlocked,sourceBlocked].includes(x.id)?'hidden':'visible'}),
        matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:q==='(min-width:1100px)'?width>=1100:false}),
        setLeftPanelMode(){context.leftPanelMode='construction';context.showPanel(true);},
        currentLayout:()=>board,updateProgressDisplay:noop,recordRushResult:noop,rushResetErased:false,storeLayout:noop,
        updateSimulationNetwork(){context.simulationWorker.postMessage({type:'UPDATE_NETWORK',payload:{...board,revision:++context.simulationRevision,persist:false}});},
        simulationWorker:{postMessage(m){commands.push(m.type);send(m.type,m.payload);}},
    };
    vm.createContext(context);setup.runInContext(context);
    function press(node,{trusted=true,detail=0,owns=true,correct=true,moveTo}={}){
        document.activeElement=moveTo??(owns?node:external);
        const old=globalThis.HTMLButtonElement;
        globalThis.HTMLButtonElement=Button;
        try{node.onclick({isTrusted:trusted,detail,currentTarget:correct?node:heading});}
        finally{if(old===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=old;}
        return document.activeElement?.id;
    }
    const step=ticks=>{for(let i=0;i<ticks;i++)timer();return latest;};
    const apply=payload=>{context.payload=payload;finish.runInContext(context);};
    return {context,document,card,run,pause,panel,heading,press,step,apply,focus,commands,active:()=>timer!==undefined};
}

test('trusted Rush Run/Pause/Resume keeps keyboard focus with actual advancing service, compact and wide',()=>{
    for(const opts of [{width:320},{width:390,blurBody:false},{width:768},{width:1100}]){
        const game=playthrough(opts);
        assert.equal(game.press(game.card),'Pause');
        assert.ok(game.panel.hidden&&game.panel.inert);
        const first=game.step(1);assert.equal(first.simTime,25212);
        assert.equal(game.press(game.pause),'Run');
        assert.equal(game.active(),false);
        assert.ok(!game.panel.hidden&&!game.panel.inert);
        assert.equal(game.press(game.run),'Pause');
        const second=game.step(1);assert.equal(second.simTime,25224);assert.ok(second.budget<=first.budget);
        assert.equal(game.press(game.pause),'Run');
        assert.equal(game.press(game.card),'Pause');
        assert.deepEqual(game.commands,['START','PAUSE','START','PAUSE','START']);
        assert.deepEqual(game.focus,[['Pause',true],['Run',true],['Pause',true],['Run',true],['Pause',true]]);
        assert.equal(game.step(1).simTime,25236);
    }
});

test('non-owned, unavailable and refused Rush controls do not take keyboard focus',()=>{
    for(const from of ['card','run','pause']){
        for(const opts of [{trusted:false},{detail:1},{owns:false},{correct:false}]){
            const game=playthrough();
            if(from==='pause')game.press(game.card,{detail:1});
            const finish=game.press(game[from],opts);
            assert.equal(finish,opts.owns===false?'external':'BODY',JSON.stringify({from,opts,focus:game.focus,commands:game.commands}));
            assert.equal(game.focus.length,0);
        }
        const hidden=playthrough({targetBlocked:from==='pause'?'Run':'Pause'});
        if(from==='pause')hidden.press(hidden.card,{detail:1});
        assert.equal(hidden.press(hidden[from]),'BODY');assert.deepEqual(hidden.focus,[]);
        const external=playthrough({outsideMoves:true});
        if(from==='pause')external.press(external.card,{detail:1});
        assert.equal(external.press(external[from]),'external');assert.deepEqual(external.focus,[]);
    }
    for(const from of ['card','run']){
        const game=playthrough({connected:false});
        assert.equal(game.press(game[from]),game[from].id);
        assert.deepEqual(game.commands,[]);assert.deepEqual(game.focus,[]);
        const disabled=playthrough({disabledTarget:true});
        assert.equal(disabled.press(disabled[from]),'BODY');assert.deepEqual(disabled.focus,[]);
        const hiddenSource=playthrough({sourceBlocked:game[from].id});
        assert.equal(hiddenSource.press(hiddenSource[from]),'BODY');assert.deepEqual(hiddenSource.focus,[]);
    }
    const open=playthrough();open.press(open.card);open.context.showPanel(true);
    assert.equal(open.press(open.card),'card','pausing within the still-visible card leaves its focus alone');
    assert.deepEqual(open.focus,[['Pause',true]]);
});

test('real Rush completion keeps the existing result heading and only explicit setup resets the clock',()=>{
    for(const latePause of [false,true]){
        const game=playthrough();game.press(game.card);
        const final=game.step(175);assert.equal(final.simTime,rush.RUSH_END);assert.equal(final.rush.arrived,448);assert.equal(final.rush.passed,true);
        assert.equal(game.active(),false,'the final packet can already be queued when the player pauses');
        if(latePause)assert.equal(game.press(game.pause),'Run');
        game.apply(final);
        const finished=[['Pause',true],...(latePause?[['Run',true]]:[]),['result',false]];
        assert.deepEqual(game.focus,finished);
        assert.deepEqual(game.commands,['START','PAUSE']);
        game.apply(final);assert.deepEqual(game.focus,finished);
        assert.equal(game.press(game.card),'result');
        assert.equal(game.context.simulationProgress.simTime,rush.RUSH_START);
        assert.equal(game.active(),false);
        assert.deepEqual(game.commands,['START','PAUSE','SET_RUSH','RESTORE_PROGRESS','UPDATE_NETWORK']);
        assert.deepEqual(game.focus,[...finished,['result',false]]);
    }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {connectedTrackCount} from '../first-service.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {visibleLayerControl} from '../layers-focus.ts';

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const packageL=nycCorridorLayout();
const file=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const get=n=>file.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===n)?.getText(file);
assert.ok(get('setPlaying'));
assert.ok(get('setPlayingFromHud'));
const start=source.indexOf("    playBtn.title = 'Run the simulation (R)';");
const end=source.indexOf('    addPlaybackControls(hud);',start);
assert.ok(start>0&&end>start);
const rShortcut=source.match(/if \(event\.key\.toLowerCase\(\) === 'r'\) setPlaying\(!isPlaying\);/);
assert.ok(rShortcut);
function replay({playing=false,connected=true,invoke='hud',focus='source',auxVisibility='visible',auxDisabled=false,asideFocus=false,deferBlur=false,challenge='',pressedMatches=true}={}){
    const history=[],nodes={};
    const styleOf={};
    const doc={body:{name:'body'},activeElement:null};
    class Button{
        disabled=false;
        isConnected=true;
        constructor(name,display){this.name=name;styleOf[name]=display;this.style={};Object.defineProperty(this.style,'display',{
            get:()=>styleOf[name],
            set:val=>{
                styleOf[name]=val;
                if(val==='none'&&!deferBlur&&doc.activeElement===this)doc.activeElement=doc.body;
            },
        });}
        focus(opts){history.push([this.name,opts.preventScroll]);doc.activeElement=this;}
        closest(){return null;}
        getClientRects(){return this.style.display==='none'?[]:[{}];}
    }
    const btnRun=nodes.run=new Button('Run',playing?'none':'block');
    const btnPause=nodes.pause=new Button('Pause',playing?'block':'none');
    const sourceBtn=playing?btnPause:btnRun,target=playing?btnRun:btnPause;
    target.disabled=auxDisabled;
    nodes.external={name:'external native control'};
    nodes.canvas={name:'Canvas'};
    nodes.mission={name:'First service action'};
    doc.activeElement=focus==='source'?sourceBtn:nodes[focus];
    const game=connected?packageL:{lines:[],stations:[]};
    // visibleLayerControl was built in the host realm; expose its DOM constructor for this replay.
    const prior=globalThis.HTMLButtonElement;
    globalThis.HTMLButtonElement=Button;
    const context={document:doc,playBtn:btnRun,pauseBtn:btnPause,showPanel(){},RUSH_MODE:challenge==='rush',rushResetErased:false,ARL_MODE:challenge==='arl',pendingArlOpeningCamera:null,earlyArlRun:null,
        rushState:{done:false},arlState:{done:false},rushStarted:true,lines:{features:game.lines},stations:{features:game.stations},
        connectedTrackCount,setLeftPanelMode(){},modeHint:null,constructionPanel:{scrollTop:0},visibleLayerControl,
        getComputedStyle:n=>({visibility:n===target?auxVisibility:'visible',display:n.style.display}),matchMedia:()=>({matches:false}),
        event:{key:'r'},isPlaying:playing,panelOpen:false,leftPanelMode:'construction',
        renderFirstService(){if(asideFocus)doc.activeElement=nodes.external;},renderRush(){},renderArl(){},
        simulationWorker:{postMessage:m=>history.push(m.type)},
    };
    try{
        const code=get('setPlaying')+'\n'+(get('setPlayingFromHud')??'')+'\n'+source.slice(start,end);
        vm.runInNewContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022}),context);
        if(invoke==='hud')sourceBtn.onclick({detail:0,currentTarget:pressedMatches?sourceBtn:target});
        else if(invoke==='r')vm.runInNewContext(rShortcut[0],context);
        else if(invoke==='mission'){
            vm.runInNewContext(ts.transpile(get('dispatchAction'),{target:ts.ScriptTarget.ES2022}),context);
            context.map={getSource:()=>({})};
            vm.runInNewContext(playing?"dispatchAction('pause');":"dispatchAction('run');",context);
        }else vm.runInNewContext(playing?'setPlaying(false);':'setPlaying(true);',context);
    } finally{
        if(prior===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=prior;
    }
    return {focus:doc.activeElement?.name??null,playing:context.isPlaying,sourceDisplay:sourceBtn.style.display,
        targetDisplay:target.style.display,history};
}
test('HUD Run and Pause maintain keyboard focus on the newly visible native control',()=>{
    const run=replay();
    assert.deepEqual(run,{focus:'Pause',playing:true,sourceDisplay:'none',targetDisplay:'block',history:['START',['Pause',true]]});
    const pause=replay({playing:true});
    assert.deepEqual(pause,{focus:'Run',playing:false,sourceDisplay:'none',targetDisplay:'block',history:['PAUSE',['Run',true]]});
    assert.equal(replay({deferBlur:true}).focus,'Pause');
});

test('rejected Run, stale or distinct focus, and unavailable counterparts cannot trigger a handoff',()=>{
    const rejected=replay({connected:false});
    assert.equal(rejected.focus,'Run');assert.equal(rejected.sourceDisplay,'block');assert.deepEqual(rejected.history,[]);
    for(const opts of [{auxVisibility:'hidden'},{auxDisabled:true},{pressedMatches:false},{challenge:'rush'},{challenge:'arl'}]){
        const out=replay(opts);
        assert.equal(out.focus,'body');assert.deepEqual(out.history,['START']);
    }
    assert.equal(replay({focus:'external'}).focus,'external native control');
    assert.equal(replay({asideFocus:true}).focus,'external native control');
});

test('only the HUD activation owns focus; map shortcut, mission and worker cannot take it',()=>{
    assert.deepEqual(replay({invoke:'r',focus:'canvas'}).history,['START']);
    assert.equal(replay({invoke:'r',focus:'canvas'}).focus,'Canvas');
    assert.equal(replay({invoke:'mission',focus:'mission'}).focus,'First service action');
    const worker=replay({invoke:'direct',playing:true,focus:'external'});
    assert.equal(worker.focus,'external native control');assert.deepEqual(worker.history,['PAUSE']);
});

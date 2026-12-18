import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {firstDispatchStep,serviceObjective} from '../first-service.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const intro=read('first-dispatch.ts').replace(/^import .*$/gm,'').replace('export function installFirstDispatch','function installFirstDispatch');
const main=read('index.tsx');
const layerVisibility=read('layers-focus.ts').replace(/export (?=(function|const) )/g,'');
const file=ts.createSourceFile('index.tsx',main,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const get=name=>file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)?.getText(file);
assert.ok(get('setMode')&&get('dispatchAction'));
const markup=intro.match(/intro\.innerHTML=`([^]*?)`;/)?.[1]??'';
for(const key of ['data-dismiss','data-commission','data-manual','data-briefing','data-dispatch','data-dispatch-title','data-dispatch-save','data-next','data-inspect'])assert.ok(markup.includes(key));
function simulate(path,{focusInside=true,detail=0,refused=false,hiddenStop=false,disabledStop=false,unpressedStop=false,movedFocus=false,city='bangkok',stopCount=1,compact=true,trusted=true,refuseNext=false,hiddenTrack=false,disabledTrack=false,unpressedTrack=false,parked=false,retryCase=false,finishSave=''}={}){
    const focusLog=[],focusOptions=[],work=[];
    const observer=[];
    let active=null;
    let body;
    class Node {
        constructor(name){this.name=name;this.attrs={};this.children=new Map();this.dataset={};this.style={};this.textContent='';this.classList={toggle(){},contains(){return false;}};this.disabled=false;}
        set hidden(flag){this._hidden=flag;if(flag&&this.contains(active))active=body;}
        get hidden(){return this._hidden??false;}
        contains(node){return node===this||[...this.children.values()].some(c=>c.contains(node));}
        get visible(){return !this.hidden&&(!this.parent||this.parent.visible);}
        get isConnected(){return true;}
        focus(options){if(this.visible&&!this.disabled){active=this;focusLog.push(this.name);focusOptions.push(options??null);}}
        getClientRects(){return this.visible?[{}]:[];}
        closest(){return this.visible?null:this;}
        getAttribute(key){return this.attrs[key]??null;}
        setAttribute(k,v){this.attrs[k]=v;}
        removeAttribute(k){delete this.attrs[k];}
        append(node,key){node.parent=this;this.children.set(key??node.name,node);}
        querySelector(key){return this.children.get(key)??[...this.children.values()].map(n=>n.querySelector(key)).find(Boolean)??null;}
        set innerHTML(_html){
            const briefing=new Node('briefing'), progress=new Node('live progress');
            this.append(briefing,'[data-briefing]');this.append(progress,'[data-dispatch]');
            for(const [key,name] of [['[data-commission]','Start this line'],['[data-manual]','Build my own'],['#first-briefing-status','Briefing status']])briefing.append(new Node(name),key);
            for(const [key,name] of [['[data-dispatch-title]','Dispatch title'],['[data-dispatch-detail]','Dispatch detail'],['[data-dispatch-save]','Track save receipt'],['progress','Progress'],['[data-next]','Current next step'],['[data-inspect]','Inspect service']])progress.append(new Node(name),key);
            this.append(new Node('Dismiss'),'[data-dismiss]');
        }
    }
    body=new Node('BODY');
    const root=new Node('game page');
    const primary=new Node('primary');
    const build=new Node('Build');
    const stop=new Node('Stop dock button');stop.hidden=hiddenStop;stop.disabled=disabledStop;
    const track=new Node('Track dock button');track.hidden=hiddenTrack;track.disabled=disabledTrack;
    const blueprintCard=new Node('Paused draft'),resume=new Node('Resume track');
    blueprintCard.append(resume,'[data-blueprint-resume]');
    const canvas=new Node('keyboard map canvas');
    const external=new Node('Map layers');
    const options=new Node('Track options');
    root.append(build,'#ac-build');root.append(stop,'button[data-dock-tool="place-station"]');root.append(track,'button[data-dock-tool="draw-track"]');root.append(canvas);root.append(external);
    root.dataset={tool:'none',panel:'map',network:'no',mapReady:'true'};
    let ready=!refused,afterInitial=false;
    const layout=(city==='bangkok'?blueCorridorLayout:nycCorridorLayout)();
    const retryGoal=serviceObjective(layout,0,false);
    const firstStep=retryCase?firstDispatchStep(retryGoal,false,'bangkok'):
        firstDispatchStep(serviceObjective({stations:layout.stations.slice(0,stopCount),lines:[]},0,false),false);
    const context={firstStep,firstDispatchStep,retryGoal,document:{createElement:()=>new Node('first-dispatch'),get activeElement(){return active;},body,getElementById:()=>options},
        MutationObserver:class{constructor(cb){observer.push(cb);}observe(){}},root,primary,map:{getSource:()=>ready,getCanvas:()=>canvas},
        HTMLButtonElement:Node,getComputedStyle:target=>({visibility:target.visible?'visible':'hidden'}),
        mode:'none',panelOpen:false,leftPanelMode:'construction',ARL_MODE:false,blueprintMemory:{summary:null},blueprintCard,renderBlueprintMemory(){},costDisplay:null,
        buildTrackBtn:new Node('Build tracks'),buildStationBtn:new Node('Place station'),deleteBtn:new Node('Remove'),
        setLeftPanelMode(mode){context.leftPanelMode=mode;context.panelOpen=true;root.dataset.panel='open';},
        showPanel(open){context.panelOpen=open;root.dataset.panel=open?'open':'map';},
        matchMedia:q=>({matches:q.includes('min-width')?!compact:compact}),startNycConstructionSurvey(){},clearStationHover(){},drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        updateDataSource(name){work.push(['overlay',name]);},updateDraftOptionsToggle(){},
        updateDrawingUIState(){root.dataset.tool=context.mode;stop.setAttribute('aria-pressed',String(context.mode==='place-station'&&!unpressedStop));track.setAttribute('aria-pressed',String(context.mode==='draw-track'&&!unpressedTrack));if(movedFocus&&(path!=='[data-next]'||afterInitial))external.focus();},
        NYC_MODE:city==='new-york',CAREER_MODE:false,RUSH_MODE:false,ordinaryResetComplete:false,
        uiContainer:root,catchmentDemand:{source:'unavailable'},nextBangkokDemandRetry:0,bangkokDemandRetry:undefined,
        simulationWorker:{postMessage(message){work.push(JSON.parse(JSON.stringify(message)));}},
        renderFirstService(){context.retrying();},
        practiceMarkers:[],preview(){},launch(){return {built:true};},focusLog,work};
    const code=layerVisibility+'\n'+intro+'\n'+get('practicePinsAreDecorative')+'\n'+get('setMode')+'\n'+get('dispatchAction')+
        "\nconst service=installFirstDispatch({parent:root,place:{code:'NYC',title:'Across the East River',prompt:'Prompt',badge:'L',origin:'8 Av',destination:'Bedford Av'},primary,preview,buildStarter:launch,act:dispatchAction,cost:'$191M',loading:()=>''});service.update({step:{action:'stop',status:'Place stations',detail:'Use Stop',button:'Place station'},progress:0,connected:false});globalThis.afterStop=()=>{setMode('none');service.update({step:firstStep,progress:16,connected:false});};globalThis.retrying=()=>service.update({step:firstDispatchStep(retryGoal,false,'bangkok-retrying'),progress:50,connected:true});globalThis.reportFinishSave=message=>service.setTrackSaveDetail(message);";
    vm.runInNewContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022}),context);
    if(path==='[data-next]'){
        const first=root.querySelector('[data-manual]');
        first.focus();first.onclick({currentTarget:first,detail:0,isTrusted:true});
        assert.equal(context.mode,'place-station');
        context.afterStop();for(const notify of observer)notify();
        ready=!refuseNext;afterInitial=true;
        if(parked)context.blueprintMemory.summary={points:2};
    }
    if(finishSave){
        const note=root.querySelector('[data-dispatch-save]'),detail=root.querySelector('[data-dispatch-detail]'),next=root.querySelector('[data-next]');
        const before={steps:detail.textContent,next:next.textContent};
        assert.equal(note.visible,true);
        context.reportFinishSave(finishSave);
        for(const notify of observer)notify();
        assert.equal(note.textContent,finishSave);
        assert.equal(detail.textContent,before.steps);
        assert.equal(next.textContent,before.next);
        context.reportFinishSave('');
        assert.equal(note.textContent,'');
        assert.equal(detail.textContent,before.steps);
    }
    const origin=root.querySelector(path);
    assert.equal(origin.visible,true);
    if(focusInside)origin.focus();else external.focus();
    origin.onclick({currentTarget:origin,detail,isTrusted:trusted});
    if(retryCase)origin.onclick({currentTarget:origin,detail,isTrusted:trusted});
    for(const notify of observer)notify();
    return {path,retryAria:origin.getAttribute('aria-disabled'),retryDisabled:origin.disabled,focus:active.name,focusLog,focusOptions,mode:context.mode,panel:root.dataset.panel,
        stopPressed:stop.attrs['aria-pressed'],trackPressed:track.attrs['aria-pressed'],nextLabel:origin.textContent,starterHidden:root.querySelector('first-dispatch')?.hidden??null,work};
}
test('owned keyboard Build my own hands focus to visible pressed Stop only after entering placement',()=>{
    const run=simulate('[data-manual]');
    assert.equal(run.mode,'place-station');assert.equal(run.panel,'map');assert.equal(run.starterHidden,true);
    assert.equal(run.stopPressed,'true');assert.equal(run.focus,'Stop dock button');
    assert.equal(run.focusOptions.at(-1)?.preventScroll,true);
});
test('pointer, refused, hidden, disabled, or unpressed Stop never cause the manual handoff',()=>{
    for(const flags of [{detail:1},{refused:true},{hiddenStop:true},{disabledStop:true},{unpressedStop:true}]){
        assert.equal(simulate('[data-manual]',flags).focus,'BODY');
    }
    assert.equal(simulate('[data-manual]',{refused:true}).mode,'none');
    assert.equal(simulate('[data-manual]',{focusInside:false}).focus,'Map layers');
    assert.equal(simulate('[data-manual]',{movedFocus:true}).focus,'Map layers');
});
test('explicit briefing dismissal and successful starter still keep their own original focus paths',()=>{
    assert.equal(simulate('[data-dismiss]').focus,'Build');
    assert.equal(simulate('[data-commission]').focus,'Dispatch title');
});


test('visible live dispatch after a partial build transfers only an owned new Stop or Track action',()=>{
    for(const city of ['bangkok','new-york'])for(const compact of [true,false])for(const stopCount of [1,2]){
        const opts={city,compact,stopCount};
        const result=simulate('[data-next]',opts),ordinaryPointer=simulate('[data-next]',{...opts,detail:1});
        assert.equal(result.starterHidden,true);
        assert.equal(result.nextLabel,stopCount===1?'Place a station':'Draw a track');
        assert.equal(result.mode,stopCount===1?'place-station':'draw-track');
        assert.equal(stopCount===1?result.stopPressed:result.trackPressed,'true');
        assert.equal(result.focus,stopCount===1?'Stop dock button':'Track dock button');
        assert.equal(result.focusOptions.at(-1)?.preventScroll,true);
        assert.equal(ordinaryPointer.focus,'BODY');
        assert.deepEqual(result.work,ordinaryPointer.work,'focus does not alter map or draft work');
    }
});
test('the live next tool does not steal moved, refused, parked, untrusted, or unavailable focus',()=>{
    const run=opts=>simulate('[data-next]',{stopCount:2,...opts});
    assert.equal(run({focusInside:false}).focus,'Map layers');
    assert.equal(run({movedFocus:true}).focus,'Map layers');
    assert.equal(run({refuseNext:true}).focus,'Current next step');
    assert.equal(run({refuseNext:true}).mode,'none');
    assert.equal(run({parked:true}).focus,'Resume track');
    assert.equal(run({parked:true}).mode,'none');
    for(const flags of [{trusted:false},{hiddenTrack:true},{disabledTrack:true},{unpressedTrack:true}])assert.equal(run(flags).focus,'BODY');
});

test('the live Retry preserves keyboard focus and ignores repeated pending or untrusted activations',()=>{
    const trusted=simulate('[data-next]',{retryCase:true});
    assert.equal(trusted.focus,'Current next step');
    assert.equal(trusted.nextLabel,'Retrying…');
    assert.equal(trusted.retryAria,'true');assert.equal(trusted.retryDisabled,false);
    assert.deepEqual(trusted.work.filter(row=>row.type),[{type:'RETRY_BANGKOK_DEMAND',payload:{request:1}}]);
    assert.equal(trusted.mode,'none');
    const untrusted=simulate('[data-next]',{retryCase:true,trusted:false});
    assert.equal(untrusted.retryAria,null);assert.equal(untrusted.work.filter(row=>row.type).length,0);
    assert.equal(untrusted.nextLabel,'Retry passenger data');
    const foreign=simulate('[data-next]',{retryCase:true,focusInside:false});
    assert.equal(foreign.focus,'Map layers');assert.equal(foreign.retryAria,'true');
});

test('existing live first-service keeps its entire instructional detail while rendering an actual Finish save note',()=>{
    assert.match(markup,/<p data-dispatch-save role="status"><\/p><p data-dispatch-detail>/);
    for(const city of ['bangkok','new-york']){
        for(const finishSave of ['Track built, but couldn’t save it. See Build for recovery.','Track built here. Save changed elsewhere. Export layout before reloading.']){
            const run=simulate('[data-next]',{city,stopCount:2,finishSave});
            assert.equal(run.focus,'Track dock button');
        }
    }
});

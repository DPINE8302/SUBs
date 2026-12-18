import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {firstDispatchStep,serviceObjective} from '../first-service.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {indexTrackStops} from '../rail-stop-index.ts';
import {fleetSize,departureInterval} from '../service-fleet.ts';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const intro=read('first-dispatch.ts').replace(/^import .*$/gm,'').replace('export function installFirstDispatch','function installFirstDispatch');
const main=read('index.tsx');
const layerVisibility=read('layers-focus.ts').replace(/export (?=(function|const) )/g,'');
const file=ts.createSourceFile('index.tsx',main,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const get=name=>file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)?.getText(file);
assert.ok(get('setMode')&&get('dispatchAction'));
const markup=intro.match(/intro\.innerHTML=`([^]*?)`;/)?.[1]??'';
for(const key of ['data-dismiss','data-commission','data-manual','data-briefing','data-dispatch','data-dispatch-title','data-dispatch-save','data-next','data-inspect'])assert.ok(markup.includes(key));
function simulate(path,{focusInside=true,detail=0,refused=false,hiddenStop=false,disabledStop=false,unpressedStop=false,movedFocus=false,city='bangkok',stopCount=1,compact=true,trusted=true,refuseNext=false,hiddenTrack=false,disabledTrack=false,unpressedTrack=false,parked=false,retryCase=false,finishSave='',manualFlow=false}={}){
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
        before(node){const old=[...node.parent.children].find(([,child])=>node===child);node.parent.children.delete(old[0]);this.parent.append(node,old[0]);}
        querySelector(key){return this.children.get(key)??[...this.children.values()].map(n=>n.querySelector(key)).find(Boolean)??null;}
        set innerHTML(_html){
            const briefing=new Node('briefing'), progress=new Node('live progress');
            this.append(briefing,'[data-briefing]');this.append(progress,'[data-dispatch]');
            for(const [key,name] of [['[data-commission]','Start this line'],['[data-manual]','Build my own'],['#first-briefing-status','Briefing status']])briefing.append(new Node(name),key);
            for(const [key,name] of [['[data-dispatch-title]','Dispatch title'],['[data-dispatch-detail]','Dispatch detail'],['[data-dispatch-save]','Track save receipt'],['[data-dispatch-line]','Local line'],['progress','Progress'],['[data-next]','Current next step'],['[data-inspect]','Inspect service']])progress.append(new Node(name),key);
            const stages=new Node('Stations/Track/Line');
            stages.dataset.workflowContext='intro';
            this.append(stages,'[data-workflow-stage]');
            for(const name of ['stations','track','line'])stages.append(new Node(name),'[data-stage="'+name+'"]');
            stages.append(new Node('Point guidance'),'[data-workflow-prompt]');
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
    const footer=new Node('Map actions'),mapHint=new Node('Map hint'),construction=new Node('Construction');
    footer.append(mapHint,'[data-map-hint]');root.append(footer);
    construction.append(new Node('Build hint'),'#construction-panel > .mode-hint');root.append(construction);
    root.append(build,'#ac-build');root.append(stop,'button[data-dock-tool="place-station"]');root.append(track,'button[data-dock-tool="draw-track"]');root.append(canvas);root.append(external);
    root.dataset={tool:'none',panel:'map',network:'no',mapReady:'true'};
    let ready=!refused,afterInitial=false;
    const layout=(city==='bangkok'?blueCorridorLayout:nycCorridorLayout)();
    const retryGoal=serviceObjective(layout,0,false);
    const firstStep=retryCase?firstDispatchStep(retryGoal,false,'bangkok'):
        firstDispatchStep(serviceObjective({stations:layout.stations.slice(0,stopCount),lines:[]},0,false),false);
    const context={firstStep,firstDispatchStep,retryGoal,document:{createElement:()=>new Node('first-dispatch'),get activeElement(){return active;},body,getElementById:()=>options,querySelector:()=>null},
        MutationObserver:class{constructor(cb){observer.push(cb);}observe(){}},root,primary,map:{getSource:()=>ready,getLayer:()=>ready,getCanvas:()=>canvas},
        HTMLButtonElement:Node,getComputedStyle:target=>({visibility:target.visible?'visible':'hidden'}),
        mode:'none',panelOpen:false,leftPanelMode:'construction',ARL_MODE:false,blueprintMemory:{summary:null,discard(){}},blueprintCard,renderBlueprintMemory(){},costDisplay:null,
        buildTrackBtn:new Node('Build tracks'),buildStationBtn:new Node('Place station'),deleteBtn:new Node('Remove'),
        setLeftPanelMode(mode){context.leftPanelMode=mode;context.panelOpen=true;root.dataset.panel='open';},
        showPanel(open){context.panelOpen=open;root.dataset.panel=open?'open':'map';},
        matchMedia:q=>({matches:q.includes('min-width')?!compact:compact}),startNycConstructionSurvey(){},clearStationHover(){},drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        updateDataSource(name){work.push(['overlay',name]);},updateDraftOptionsToggle(){},
        updateDrawingUIState(){root.dataset.tool=context.mode;stop.setAttribute('aria-pressed',String(context.mode==='place-station'&&!unpressedStop));track.setAttribute('aria-pressed',String(context.mode==='draw-track'&&!unpressedTrack));if(movedFocus&&(path!=='[data-next]'||afterInitial))external.focus();},
        NYC_MODE:city==='new-york',CAREER_MODE:false,RUSH_MODE:false,ordinaryResetComplete:false,
        lines:{features:[]},stations:{features:[]},indexTrackStops,fleetSize,departureInterval,mappedRouteBadge:()=>null,
        setSelectedLine(id){work.push(['select line',id]);},setPlaying(play){work.push(['play',play]);},
        uiContainer:root,catchmentDemand:{source:'unavailable'},nextBangkokDemandRetry:0,bangkokDemandRetry:undefined,
        simulationWorker:{postMessage(message){work.push(JSON.parse(JSON.stringify(message)));}},
        renderFirstService(){context.retrying();},
        practiceMarkers:[],preview(){},launch(){return {built:true};},focusLog,work};
    const installed=['dispatchAction','completeFirstManualTrack','serviceStopIndex','serviceStopPattern','serviceName'].map(get).join('\n');
    const code=layerVisibility+'\n'+intro+'\n'+get('practicePinsAreDecorative')+'\n'+get('setMode')+'\n'+installed+
        "\nconst dispatchGuide=installFirstDispatch({parent:root,place:{badge:'L',origin:'8 Av',destination:'Bedford Av'},primary,preview,buildStarter:launch,act:dispatchAction,cost:'$191M',loading:()=>''});globalThis.guide=dispatchGuide;dispatchGuide.update({step:{action:'stop',status:'Place stations',detail:'Use Stop',button:'Place station'},progress:0,connected:false});globalThis.afterStop=()=>{setMode('none');dispatchGuide.update({step:firstStep,progress:16,connected:false});};globalThis.retrying=()=>dispatchGuide.update({step:firstDispatchStep(retryGoal,false,'bangkok-retrying'),progress:50,connected:true});globalThis.reportFinishSave=message=>dispatchGuide.setTrackSaveDetail(message);";
    vm.runInNewContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022}),context);
    if(manualFlow)return {context,root,layout,footer,construction,work,notify:()=>observer.forEach(fn=>fn())};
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

test('the first-play coach is manual first, reuses one stage, and inspects the exact first runnable Local',()=>{
    assert.match(markup,/<button[^>]*data-manual[^>]*>Place stations<\/button><button[^>]*data-commission[^>]*>Build &amp; run starter<\/button>/);
    assert.match(markup,/id="first-starter-cost"[^>]*>.*in-game/);
    for(const city of ['bangkok','new-york'])for(const compact of [true,false]){
        const {context:c,root,layout,footer,construction,notify,work}=simulate(null,{city,compact,manualFlow:true});
        const locate=q=>root.querySelector(q),press=q=>{const b=locate(q);b.onclick({currentTarget:b,detail:0,isTrusted:true});};
        const workflow=locate('[data-workflow-stage]'),prompt=locate('[data-workflow-prompt]');
        assert.equal(workflow.dataset.workflowContext,'intro');
        assert.equal(workflow.querySelector('[data-stage="stations"]').getAttribute('aria-current'),'step');
        const deliver=()=>{
            const goal=serviceObjective({stations:c.stations.features,lines:c.lines.features},0,false);
            c.guide.update({step:firstDispatchStep(goal,false),progress:goal.percent,connected:goal.stage==='service',stationCount:c.stations.features.length});
        };
        press('[data-manual]');
        assert.strictEqual(workflow.parent,footer);assert.equal(prompt.textContent,'0 / 2 stations placed');
        c.stations.features.push(...layout.stations.slice(0,1));deliver();
        assert.equal(prompt.textContent,'1 / 2 stations placed');
        c.stations.features.push(...layout.stations.slice(1,2));deliver();
        assert.equal(prompt.textContent,'2 stations placed. Choose Track.');
        c.setMode('none');notify();press('[data-next]');
        assert.equal(c.mode,'draw-track');
        if(!compact){root.dataset.panel='open';root.dataset.inspector='construction';notify();assert.strictEqual(workflow.parent,construction);}
        c.setMode('none');root.dataset.panel='map';notify();
        const points=c.stations.features.map(f=>f.geometry.coordinates),newLine={
            id:4,geometry:{coordinates:points},properties:{id:4,fleet:3,interval:240}};
        c.lines.features.push({id:3,geometry:{coordinates:[points[0],[0,0]]},properties:{id:3}});
        c.completeFirstManualTrack(c.lines.features[0]);deliver();
        assert.equal(locate('[data-dispatch-line]').hidden,true,'a paid track without two stops is not a line receipt');
        c.lines.features.push(newLine);deliver();
        c.completeFirstManualTrack(newLine);
        assert.equal(workflow.dataset.workflowContext,'intro');
        assert.strictEqual(locate('[data-workflow-stage]'),workflow);
        assert.equal(workflow.querySelector('[data-stage="line"]').getAttribute('aria-current'),'step');
        assert.equal(locate('[data-dispatch-line]').textContent,'Line 4 · Local · 2 stops · 3 assigned trains · Every 4 min');
        assert.equal(locate('[data-next]').textContent,'Run service');
        assert.equal(work.some(([k])=>k==='play'),false,'no automatic run');
        const inspect=locate('[data-inspect]'),launch=locate('[data-next]'),oldMap=c.map;
        inspect.focus();
        root.dataset.mapReady='false';c.map=null;notify();
        assert.equal(locate('[data-dispatch-title]').textContent,'Map isn’t ready');
        assert.match(locate('[data-dispatch-line]').textContent,/Line 4 · Local · 2 stops/);
        assert.equal(inspect.getAttribute('aria-disabled'),'true');assert.equal(launch.getAttribute('aria-disabled'),'true');
        press('[data-inspect]');press('[data-next]');
        assert.strictEqual(c.document.activeElement,inspect);
        assert.equal(work.some(([k])=>k==='play'||k==='select line'),false);
        root.dataset.mapReady='true';c.map={...oldMap,getLayer:()=>false};notify();
        assert.equal(inspect.getAttribute('aria-disabled'),'true');assert.equal(launch.getAttribute('aria-disabled'),'true');
        c.map=oldMap;notify();
        assert.equal(inspect.getAttribute('aria-disabled'),null);assert.equal(launch.getAttribute('aria-disabled'),null);
        assert.equal(locate('[data-dispatch-title]').textContent,'Ready to run');
        assert.strictEqual(c.document.activeElement,inspect);
        newLine.properties.interval=0;notify();
        assert.match(locate('[data-dispatch-line]').textContent,/Auto departures$/);
        c.lines.features.unshift({...newLine,id:2});
        press('[data-inspect]');
        assert.deepEqual(work.filter(([k])=>k==='select line'),[['select line',4]]);
        c.showPanel(false);notify();press('[data-next]');
        assert.deepEqual(work.filter(([k])=>k==='play'),[['play',true]]);
        // A late retained callback cannot use a replacement with the same numeric ID.
        c.lines.features=c.lines.features.map(l=>l===newLine?{...l}:l);
        inspect.onclick({currentTarget:inspect,detail:0,isTrusted:true});
        assert.deepEqual(work.filter(([k])=>k==='select line'),[['select line',4]]);
        c.setMode('draw-track');notify();
        assert.equal(c.mode,'draw-track');
        assert.equal(workflow.dataset.workflowContext,'intro');
    }
});

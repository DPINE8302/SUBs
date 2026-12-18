import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {visibleLayerControl} from '../layers-focus.ts';
import {manualSaveKey} from '../save-shortcut.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const app=read('../index.tsx'),shell=read('../atlas-console.ts'),css=read('../index.css'),compactCss=read('../atlas-appearance.css');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['renderMapActions','setMode','practicePinsAreDecorative','updateDrawingUIState','showPanel','setLeftPanelMode','stationPlacementHint',
    'ownsCompactRemoveFocus','focusAfterRemoveControl','watchInspector','updateJourneyAge','formatCurrency','setBuildToolFromInspector','renderBlueprintMemory','updateCostDisplay','bindCareerTrackFinishKeys'];
const fns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
const assignment=app.slice(app.indexOf('    deleteBtn.onclick ='),app.indexOf('    constructionTools.appendChild(deleteBtn);'));
const toolBindings=(app.match(/^    build(?:Track|Station)Btn\.onclick = .*$/gm)??[]).join('\n');
assert.ok(toolBindings.includes('buildTrackBtn.onclick')&&toolBindings.includes('buildStationBtn.onclick'));
assert.match(app,/stopBtn\.dataset\.dockTool='place-station'/);
assert.match(app,/trackBtn\.dataset\.dockTool='draw-track'/);
const add=shell.slice(shell.indexOf(' const addTool='),shell.indexOf(" addTool(dock.querySelector('#layers-trigger')"));
assert.ok(assignment.includes('setMode(')&&add.includes("c.openBuild,'ac-build'"));
assert.match(app,/openBuild:\(\)=>setLeftPanelMode\('construction'\)/);
assert.match(css,/#map-inspector\[hidden\]\s*\{\s*display:none!important/);
assert.match(css,/\[data-tool="delete"\] \[data-exit-tools\]/);
assert.match(css,/\[data-tool="set-origin"\] \[data-exit-tools\]/);
assert.match(css,/\[data-tool="set-destination"\] \[data-exit-tools\]/);
assert.match(css,/\.map-action-row\s*\{\s*display:none/);
assert.match(css,/\.map-actions button\s*\{[^}]*min-height:44px/);
assert.match(css,/#ui-container\[data-experience="arl"\]:not\(\[data-tool="set-origin"\],\[data-tool="set-destination"\]\) \.map-actions,/);
assert.match(css,/#ui-container\[data-experience="arl"\] \[data-map-tool\],/);
assert.match(css,/#ui-container\[data-panel="open"\] \.map-actions \{ display:none \}/);
assert.match(compactCss,/\.transit-dock :is\(button,#layers-trigger\)\{min-height:46px/);
const keyBegin=app.indexOf("    document.addEventListener('keydown', event => {",app.indexOf("renderJourneyPlannerPanel(); // Initial render"));
const keyEnd=app.indexOf('\n    });',keyBegin);
assert.ok(keyBegin>0&&keyEnd>keyBegin);
const keyHandler=app.slice(keyBegin,keyEnd+'\n    });'.length);
const dockItem=app.slice(app.indexOf('    const dockItem='),app.indexOf('    const useTool='));
const serviceBind=app.slice(app.indexOf("    const serviceBtn=document.createElement('button');serviceBtn.id='service-dock';"),app.indexOf("    dockItem(layersTrigger,'Layers'"));
assert.ok(dockItem.includes('button.innerHTML')&&serviceBind.includes("setLeftPanelMode('route-details')"));
const serviceMount='function mountServiceForBuild(){'+dockItem+'\n'+serviceBind+'\nreturn serviceBtn;}';
const code=ts.transpile(fns.join('\n')+'\n'+assignment+'\n'+toolBindings+'\n'+add+'\n'+serviceMount+'\nrenderMapActions();\n'+keyHandler,{target:ts.ScriptTarget.ES2022});

function exercise({width=320,detail=0,trusted=true,outside=false,outsideExit=false,missingDone=false,missingBuild=false,
    protectedArl=false,protectedRush=false,nyc=false,career=false,journey=false,escapeTarget=null,modal=false,alreadyHandled=false,
    missingEndpoint=false,preFocusOutside=false,buildTool=null,parkedTool=false,toolTarget='available',wrongToolSource=false,panelAlreadyArmed=false,serviceHint=false,empty=false}={}){
    const work=[],focusCalls=[],worker=[],keyEvents=new Map(),noop=()=>{};
    const doc={activeElement:null,body:null};
    let ui,phase='begin';
    class Node{
        constructor(name){this.name=name;this.style={};this.dataset={};this.attrs={};this.children=new Map();this.disabled=false;this.isConnected=true;this.classList={toggle(){}};}
        get hidden(){return !!this._hidden;} set hidden(value){this._hidden=value;if(value&&this.contains(doc.activeElement))doc.activeElement=doc.body;}
        get inert(){return !!this._inert;} set inert(value){this._inert=value;if(value&&this.contains(doc.activeElement))doc.activeElement=doc.body;}
        get visible(){
            if(this.name==='Done'&&(missingDone||ui.dataset.tool!=='delete'&&ui.dataset.tool!=='set-origin'&&ui.dataset.tool!=='set-destination'||ui.dataset.panel==='open'))return false;
            if(this.name==='map actions'&&protectedArl&&ui.dataset.tool!=='set-origin'&&ui.dataset.tool!=='set-destination')return false;
            if(this.name==='Build'&&missingBuild&&phase==='exit')return false;
            if(missingEndpoint&&this.name==='Pick Destination')return false;
            return !this.hidden&&!this.inert&&(!this.parent||this.parent.visible);
        }
        set innerHTML(value){
            this.markup=value;
            if(this.name!=='map actions')return;
            for(const [selector,name] of [['[data-map-hint]','map notice'],['[data-map-price]','price'],['[data-map-finish]','Finish'],
                ['[data-map-undo]','Undo'],['[data-map-options]','Options'],['[data-map-cancel]','Done']])this.append(new Node(name),selector);
        }
        contains(node){return node===this||[...this.children.values()].some(n=>n.contains(node));}
        append(node,key){node.parent=this;this.children.set(key??node.name,node);}
        appendChild(node){this.append(node);return node;}
        insertBefore(node){node.name=node.id==='ac-build'?'Build':node.name;this.append(node,'#'+node.id);}
        querySelector(key){return this.children.get(key)??[...this.children.values()].map(n=>n.querySelector(key)).find(Boolean)??null;}
        querySelectorAll(key){
            if(key!=='[data-dock-tool]')return [];
            return [...this.children.values()].flatMap(node=>[...(node.dataset.dockTool?[node]:[]),...node.querySelectorAll(key)]);
        }
        setAttribute(key,value){this.attrs[key]=key==='aria-pressed'&&toolTarget==='not pressed'&&this.dataset.dockTool? 'false':value;}
        getAttribute(key){return this.attrs[key]??null;}
        scrollTo(){}
        closest(selector){return selector==='[hidden],[inert]'&&!this.visible?this:null;}
        getClientRects(){return this.visible?[{width:44,height:44}]:[];}
        focus(options){if(this.visible&&!this.disabled){doc.activeElement=this;focusCalls.push([this.name,options?.preventScroll??false]);}}
    }
    doc.body=new Node('BODY');doc.activeElement=doc.body;
    ui=new Node('app');ui.dataset.panel='map';ui.dataset.tool='none';
    const dock=new Node('dock'),panel=new Node('inspector'),construction=new Node('construction'),
        options=new Node('options'),remove=new Node('Remove'),external=new Node('Map Layers'),canvas=new Node('canvas'),journeySheet=new Node('journey');
    ui.append(dock);ui.append(panel);ui.append(external);ui.append(canvas);
    panel.append(construction,'.panel-content.active');construction.append(remove);construction.append(options);panel.append(journeySheet);
    for(const [id,name] of [['set-origin-btn','Pick Origin'],['set-dest-btn','Pick Destination']]){
        assert.match(app,new RegExp('<button id="'+id+'"(?:\\s|>)'),'use the app’s actual Journey button ID');
        journeySheet.append(new Node(name),'#'+id);
    }
    panel.hidden=true;panel.inert=true;
    doc.getElementById=()=>options;
    doc.querySelector=key=>modal&&key==='dialog[open],.modal-backdrop[style*="flex"]'?panel:null;
    doc.addEventListener=(type,listener)=>keyEvents.set(type,listener);
    doc.createElement=tag=>new Node(tag==='section'?'map actions':tag);
    const layout=protectedArl?arlCorridorLayout():nyc?nycCorridorLayout():blueCorridorLayout();
    const blueprintMemory=new BlueprintMemory(),blueprintCard=buildTool?new Node('Paused track draft'):null;
    const dockTool=buildTool==='track'?'draw-track':'place-station';
    const expectedDock=buildTool==='track'?'Dock Track':'Dock Stop';
    if(buildTool){
        // These are the exact two native dock buttons authored by renderUI (asserted above).
        for(const [mode,name] of [['draw-track','Dock Track'],['place-station','Dock Stop']]){
            const dest=new Node(name);dest.dataset.dockTool=mode;
            if(name===expectedDock&&toolTarget==='missing')continue;
            if(name===expectedDock&&toolTarget==='hidden')dest.hidden=true;
            if(name===expectedDock&&toolTarget==='disabled')dest.disabled=true;
            dock.append(dest,'button[data-dock-tool="'+mode+'"]');
        }
        blueprintCard.append(new Node('draft text'),'p');
        blueprintCard.append(new Node('Resume track'),'[data-blueprint-resume]');
        construction.append(blueprintCard);
        if(parkedTool)blueprintMemory.suspend({points:layout.stations.slice(0,2).map(stop=>stop.geometry.coordinates),
            undo:[[]],redo:[],moveHandle:0});
    }
    const ctx={practiceMarkers:[],stationsToggle:{checked:true},STATION_BUILD_COST:25_000_000,document:doc,Element:Node,manualSaveKey,suppressSave:false,ordinaryResetComplete:false,requestAnimationFrame:noop,uiContainer:ui,dock,c:{openBuild:()=>ctx.setLeftPanelMode('construction')},icon:noop,visibleLayerControl,
        getComputedStyle:n=>({visibility:n.visible?'visible':'hidden'}),HTMLButtonElement:Node,
        NYC_MODE:nyc,RUSH_MODE:protectedRush,rushResetErased:false,rushStarted:false,CAREER_MODE:career,pendingCareerTrack:undefined,ARL_MODE:protectedArl,leftPanelMode:'construction',panelOpen:false,mode:'none',
        leftPanelContainer:panel,constructionPanel:construction,journeyPlannerPanel:journeySheet,journeyResult:null,routeDetailsPanel:new Node('service'),
        demandDetailsPanel:new Node('demand'),stationDetailsPanel:new Node('station'),constructionBtn:new Node('inside Build'),
        plannerBtn:new Node('inside Journey'),analyticsBtn:new Node('inside Service'),buildTrackBtn:new Node('Track'),buildStationBtn:new Node('Stop'),deleteBtn:remove,
        map:{getSource:()=>true,getLayer:()=>true,getCanvas:()=>canvas},
        simulationWorker:{postMessage:message=>worker.push(message)},inspectorWatch:'',inspectorTelemetry:null,selectedLineId:null,selectedReadyQueue:undefined,renderSelectedReadyQueue:noop,
        updateRidershipVisibility:noop,closeMapLayers:noop,
        eraseCohortOverlay:noop,clearStationService:()=>false,selectStationForInspection:noop,setSelectedLine:noop,resumeTripView:noop,
        hideTripMap:noop,renderRouteDetailsPanel:noop,renderStationDetails:noop,updateDraftOptionsToggle:noop,draftOptionsOpen:()=>false,
        clearStationHover:noop,startNycConstructionSurvey(){if(buildTool&&outside&&phase==='enter')external.focus();},setPlaying:noop,modeHint:new Node('inspector status'),
        modeHintText:'',mapHint:null,mapPrice:null,mapActions:null,quickUndo:null,quickFinish:null,finishLineBtn:null,undoPointBtn:null,
        handleUndoPointClick:noop,handleFinishLineClick:noop,finder:null,blueCorridorCard:null,blueprintMemory,blueprintCard,costDisplay:null,
        drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,lines:{features:layout.lines},stations:{features:layout.stations},
        simulationProgress:{budget:5e9},
        updateDataSource(id){work.push(id);if(id==='drawing-guide'&&(outside&&phase==='enter'||outsideExit&&phase==='exit'))external.focus();},
        updateSimulationNetwork(){assert.fail('entering or exiting Remove must not mutate the network');},
        matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:q==='(min-width:901px)'?width>=901:q==='(min-width:1100px)'?width>=1100:false}),
    };
    const old=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Node;
    try{
        vm.runInNewContext(code,ctx);
        const build=ui.querySelector('#ac-build'),done=ui.querySelector('[data-map-cancel]');
        if(serviceHint){
            if(empty){ctx.lines.features=[];ctx.stations.features=[];}
            construction.append(ctx.modeHint);
            const service=ctx.mountServiceForBuild();
            const saved=JSON.stringify([ctx.lines,ctx.stations,ctx.simulationProgress]);
            build.onclick();ctx.updateDrawingUIState();
            const hint=ctx.modeHint.visible&&ctx.modeHint.textContent;
            const action=service.markup.match(/<span>([^<]+)<\/span>/)?.[1];
            service.onclick({isTrusted:trusted,detail,currentTarget:service});
            return {hint,action,inspector:ui.dataset.inspector,panel:ui.dataset.panel,
                unchanged:JSON.stringify([ctx.lines,ctx.stations,ctx.simulationProgress])===saved,
                wrote:worker.some(message=>message.type!=='WATCH_INSPECTOR')};
        }
        if(buildTool){
            construction.append(ctx.buildTrackBtn);
            construction.append(ctx.buildStationBtn);
            build.focus();build.onclick();
            const source=buildTool==='track'?ctx.buildTrackBtn:ctx.buildStationBtn;
            if(panelAlreadyArmed)ctx.setMode(dockTool);
            (preFocusOutside?external:source).focus();
            const previousGeometry=JSON.stringify([ctx.lines,ctx.stations]);
            const previousPackets=worker.length;
            focusCalls.length=0;
            phase='enter';
            source.onclick({target:new Node('nested text'),currentTarget:wrongToolSource?external:source,isTrusted:trusted,detail});
            const activeDock=ui.querySelector('button[data-dock-tool="'+dockTool+'"]');
            return {focus:doc.activeElement?.name,focusCalls:[...focusCalls],mode:ctx.mode,pressed:activeDock?.getAttribute('aria-pressed'),
                open:ctx.panelOpen,hidden:panel.hidden,inert:panel.inert,source:source.name,sourceVisible:source.visible,
                hint:ctx.mapHint?.textContent,worker:worker.slice(previousPackets),
                unchanged:JSON.stringify([ctx.lines,ctx.stations])===previousGeometry&&ctx.simulationProgress.budget===5e9,
                parked:blueprintMemory.summary,painted:work};
        }
        const activate=(node,settings={})=>node.onclick({currentTarget:node,detail:settings.detail??detail,isTrusted:settings.trusted??trusted});
        const seen=()=>({mode:ctx.mode,sheetHidden:panel.hidden,sheetInert:panel.inert,doneVisible:done.visible,mapActionsVisible:ctx.mapActions.visible,
            focus:doc.activeElement?.visible?doc.activeElement.name:null,directFocusCalls:focusCalls.slice(),hint:ctx.mapHint?.textContent});
        if(journey||escapeTarget){
            const source=journey==='destination'?'set-destination':journey?'set-origin':'delete';
            ctx.journeyOrigin=layout.stations[0].geometry;ctx.journeyDestination=layout.stations.at(-1).geometry;
            const pins=JSON.stringify([ctx.journeyOrigin,ctx.journeyDestination]),layoutBefore=JSON.stringify([ctx.lines,ctx.stations]);
            ctx.setLeftPanelMode(journey?'journey-planner':'construction');ctx.setMode(source);
            const armed=seen();let prevented=false;
            const messages=worker.length;
            phase='exit';
            if(escapeTarget){
                const target=escapeTarget==='done'?done:escapeTarget==='outside'?external:escapeTarget==='body'?doc.body:canvas;
                target.focus();
                if(escapeTarget==='hidden')target.hidden=true;
                if(escapeTarget==='editing')target.closest=selector=>selector.startsWith('input,')?target:null;
                doc.activeElement=target;
                focusCalls.length=0;
                keyEvents.get('keydown')({target,key:'Escape',isTrusted:trusted,defaultPrevented:alreadyHandled,
                    preventDefault(){prevented=true;}});
            }else{(preFocusOutside?external:done).focus();focusCalls.length=0;activate(done);}
            return {armed,journey:seen(),prevented,unchanged:JSON.stringify([ctx.journeyOrigin,ctx.journeyDestination])===pins&&
                JSON.stringify([ctx.lines,ctx.stations])===layoutBefore&&ctx.simulationProgress.budget===5e9,worker:worker.slice(messages)};
        }
        build.focus();activate(build);
        const opened=seen();focusCalls.length=0;
        remove.focus();focusCalls.length=0;
        phase='enter';activate(remove);
        const entered=seen();focusCalls.length=0;
        if(done.visible){
            if(doc.activeElement!==done){done.focus();focusCalls.length=0;} // emulate later Tab to the genuinely visible node
            phase='exit';activate(done);
        }
        const exited=seen();
        return {opened,entered,exited,lineCount:ctx.lines.features.length,stationCount:ctx.stations.features.length,
            budget:ctx.simulationProgress.budget,uiTool:ui.dataset.tool,overlays:work};
    }finally{
        if(old===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=old;
    }
}

test('connected Build guidance names its mounted Service control in both cities and screen sizes',()=>{
    for(const width of [390,1440])for(const nyc of [false,true]){
        const row=exercise({width,nyc,serviceHint:true,detail:width===390?1:0});
        assert.equal(row.action,'Service');
        assert.equal(row.hint,'Add another station to grow the network, or open '+row.action+' to inspect a route.');
        assert.equal(row.inspector,'route-details');assert.equal(row.panel,'open');
        assert.equal(row.unchanged,true);assert.equal(row.wrote,false);
        assert.equal(exercise({width,nyc,serviceHint:true,empty:true}).hint,'Start with two stations, then draw a track to link them.');
    }
});

test('compact Build→Remove→Done uses the current existing controls on the packaged Bangkok route',()=>{
    const f=exercise();
    assert.equal(f.opened.sheetHidden,false);assert.equal(f.opened.sheetInert,false);assert.equal(f.opened.focus,'Build');
    assert.equal(f.entered.mode,'delete');assert.equal(f.entered.sheetInert,true);assert.equal(f.entered.doneVisible,true);
    assert.equal(f.exited.mode,'none');assert.equal(f.exited.sheetInert,true);assert.equal(f.exited.doneVisible,false);
    assert.equal(f.lineCount,1);assert.equal(f.stationCount,6);assert.equal(f.budget,5e9);
    assert.equal(f.entered.focus,'Done');assert.equal(f.exited.focus,'Build');
    assert.deepEqual(f.entered.directFocusCalls,[['Done',true]]);
    assert.deepEqual(f.exited.directFocusCalls,[['Build',true]]);
    console.log('REMOVE_MODE_FOCUS_WITNESS '+JSON.stringify(f));
});

test('Remove focus recovery is keyboard-owned and compact, and never overrides another control',()=>{
    assert.equal(exercise({width:700}).exited.focus,'Build');
    for(const options of [{width:701},{width:768},{detail:1},{trusted:false}]){
        const f=exercise(options);
        assert.equal(f.entered.focus,'BODY');assert.equal(f.exited.focus,null);
        assert.deepEqual(f.entered.directFocusCalls,[]);assert.deepEqual(f.exited.directFocusCalls,[]);
    }
    const entered=exercise({outside:true});
    assert.equal(entered.entered.focus,'Map Layers');
    assert.ok(!entered.entered.directFocusCalls.some(([name])=>name==='Done'));
    const exited=exercise({outsideExit:true});
    assert.equal(exited.exited.focus,'Map Layers');
    assert.ok(!exited.exited.directFocusCalls.some(([name])=>name==='Build'));
    assert.equal(exercise({missingDone:true}).entered.focus,'BODY');
    assert.equal(exercise({missingBuild:true}).exited.focus,null);
});
test('historical protection and Journey Done keep their original state transitions',()=>{
    const arl=exercise({protectedArl:true});
    assert.equal(arl.entered.mode,'none'); assert.equal(arl.entered.sheetHidden,false);
    assert.equal(arl.entered.focus,'Remove'); assert.deepEqual(arl.entered.directFocusCalls,[]);
    const {journey}=exercise({journey:true});
    assert.equal(journey.mode,'none'); assert.equal(journey.sheetHidden,false);
    assert.equal(journey.doneVisible,false);assert.deepEqual(journey.directFocusCalls,[['Pick Origin',true]]);
});


test('keyboard-owned Journey Done returns to the exact armed endpoint, preserving both real planned pins and layout',()=>{
    for(const width of [320,390,768,1120])for(const [journey,expected] of [['origin','Pick Origin'],['destination','Pick Destination']]){
        const f=exercise({width,journey});
        assert.deepEqual(f.journey.directFocusCalls,[[expected,true]]);
        assert.equal(f.journey.focus,expected);assert.equal(f.journey.sheetHidden,false);assert.equal(f.journey.sheetInert,false);
        assert.equal(f.journey.mode,'none');assert.equal(f.journey.doneVisible,false);
        assert.equal(f.unchanged,true);assert.deepEqual(f.worker,[]);
    }
});

test('Journey Done never steals pointer, script, unrelated, or unavailable focus',()=>{
    for(const [extra,expected] of [
        [{detail:1},null],[{trusted:false},null],[{preFocusOutside:true},'Map Layers'],
        [{outsideExit:true},'Map Layers'],[{missingEndpoint:true},null],[{missingDone:true},'BODY'],
    ]){
        const f=exercise({journey:'destination',width:390,...extra});
        assert.equal(f.journey.focus,expected,JSON.stringify(extra));
        assert.deepEqual(f.journey.directFocusCalls.filter(([name])=>name!=='Map Layers'),[]);
        assert.equal(f.journey.sheetHidden,false);assert.equal(f.journey.mode,'none');
        assert.equal(f.unchanged,true);assert.deepEqual(f.worker,[]);
    }
});

test('Escape from an owned active Journey map pick returns to that same sheet like Done, without guessing focus',()=>{
    for(const journey of ['origin','destination']){
        for(const width of [320,1120]){
            const done=exercise({journey,width});
            for(const escapeTarget of ['canvas','body','done']){
                const f=exercise({journey,width,escapeTarget});
                assert.equal(f.journey.mode,'none');assert.equal(f.journey.sheetHidden,done.journey.sheetHidden);
                assert.equal(f.journey.sheetInert,false);assert.equal(f.journey.doneVisible,false);
                assert.equal(f.unchanged,true);assert.deepEqual(f.worker,[]);assert.equal(f.prevented,true);
                assert.deepEqual(f.journey.directFocusCalls,[]);
                if(escapeTarget!=='done')assert.equal(f.journey.focus,escapeTarget==='body'?'BODY':'canvas');
            }
        }
    }
});

test('Journey cancel does not reopen through unrelated, hidden, synthetic, modal or protected actions',()=>{
    const outside=exercise({journey:'origin',escapeTarget:'outside'});
    assert.equal(outside.journey.focus,'Map Layers');
    assert.equal(outside.journey.sheetHidden,true);assert.equal(outside.journey.mode,'none');
    for(const extra of [{escapeTarget:'hidden'},{escapeTarget:'body',trusted:false},
                        {escapeTarget:'canvas',protectedArl:true},{escapeTarget:'canvas',protectedRush:true}]){
        const f=exercise({journey:'destination',...extra});
        assert.equal(f.journey.sheetHidden,true);assert.equal(f.journey.mode,'none');
        assert.equal(f.unchanged,true);assert.deepEqual(f.worker,[]);assert.deepEqual(f.journey.directFocusCalls,[]);
    }
    for(const extra of [{modal:true},{alreadyHandled:true},{escapeTarget:'editing'}]){
        const f=exercise({journey:'origin',escapeTarget:'canvas',...extra});
        assert.equal(f.journey.sheetHidden,true);assert.equal(f.journey.mode,'set-origin');assert.equal(f.prevented,false);
    }
    const ordinary=exercise({escapeTarget:'canvas'});
    assert.equal(ordinary.journey.mode,'none');assert.equal(ordinary.journey.sheetHidden,true);
    assert.equal(ordinary.journey.focus,'canvas');assert.equal(ordinary.unchanged,true);
    assert.deepEqual(ordinary.worker,[]);
});


test('Both Sandbox cities warn of a possible service reset before a Remove hit',()=>{
    for(const width of [320,768]){
        const newYork=exercise({nyc:true,width}),bangkok=exercise({width});
        assert.equal(newYork.entered.mode,'delete');
        assert.match(newYork.entered.hint,/can restart trains and clear waiting and onboard riders/);
        assert.match(bangkok.entered.hint,/can restart trains and clear waiting and onboard riders/);
        assert.notEqual(newYork.exited.hint,newYork.entered.hint);
        assert.deepEqual([newYork.lineCount,newYork.stationCount,newYork.budget],[1,6,5e9]);
    }
    for(const extra of [{nyc:true,career:true},{career:true},{protectedRush:true}]){
        assert.equal(exercise(extra).entered.hint,'Tap an existing track or station to remove it.');
    }
    assert.equal(exercise({protectedArl:true}).entered.mode,'none');
});


test('historical ARL shows the existing map pick hint and Done only during a Journey pin pick',()=>{
    for(const width of [320,390,1120]){
        const ordinaryArl=exercise({width,protectedArl:true});
        assert.equal(ordinaryArl.entered.mode,'none','attempted edit remains blocked');
        assert.equal(ordinaryArl.entered.mapActionsVisible,false,'none/blocked build still hides historical map tools');
        for(const journey of ['origin','destination']){
            for(const detail of [0,1]){
                const f=exercise({width,journey,protectedArl:true,detail});
                assert.equal(f.armed.mode,'set-'+journey);
                assert.match(f.armed.hint,/Tap the map/);
                assert.equal(f.armed.sheetHidden,true);assert.equal(f.armed.mapActionsVisible,true);assert.equal(f.armed.doneVisible,true);
                assert.equal(f.journey.mode,'none');assert.equal(f.journey.sheetHidden,false);
                assert.equal(f.journey.doneVisible,false);assert.equal(f.journey.mapActionsVisible,false);
                assert.equal(f.unchanged,true);assert.deepEqual(f.worker,[]);
                if(detail===0)assert.equal(f.journey.focus,journey==='origin'?'Pick Origin':'Pick Destination');
                else assert.deepEqual(f.journey.directFocusCalls,[],'pointer cancel retains its existing focus semantics');
            }
            const escape=exercise({width,journey,protectedArl:true,escapeTarget:'canvas'});
            assert.equal(escape.journey.sheetHidden,true);assert.equal(escape.journey.mode,'none');
            assert.equal(escape.journey.mapActionsVisible,false);assert.equal(escape.unchanged,true);assert.deepEqual(escape.worker,[]);
        }
    }
});

test('existing Build Stop and Track hand off only after closing their real keyboard owner in both cities',()=>{
    for(const nyc of [false,true])for(const career of [false,true])for(const width of [390,768,900,901,1120]){
        for(const buildTool of ['stop','track']){
            const f=exercise({nyc,career,width,buildTool});
            const closes=buildTool==='stop'||width<901;
            assert.equal(f.mode,buildTool==='stop'?'place-station':'draw-track');
            assert.equal(f.pressed,'true');
            assert.equal(f.open,!closes);
            assert.equal(f.sourceVisible,!closes);
            assert.equal(f.hidden,closes);assert.equal(f.inert,closes);
            assert.equal(f.focus,closes?(buildTool==='stop'?'Dock Stop':'Dock Track'):f.source);
            assert.deepEqual(f.focusCalls,closes?[[f.focus,true]]:[]);
            assert.equal(f.unchanged,true);
            assert.deepEqual(f.worker,[]);
        }
    }
});

test('Build tool focus refuses stale or non-owned activation and keeps parked Track and wide toggle-back exact',()=>{
    for(const buildTool of ['stop','track'])for(const [options,expected] of [
        [{detail:1},'BODY'],[{trusted:false},'BODY'],[{wrongToolSource:true},'BODY'],
        [{toolTarget:'hidden'},'BODY'],[{toolTarget:'disabled'},'BODY'],[{toolTarget:'not pressed'},'BODY'],
        [{toolTarget:'missing'},'BODY'],[{outside:true},'Map Layers'],[{preFocusOutside:true},'Map Layers'],
        [{protectedArl:true},buildTool==='stop'?'Stop':'Track'],[{protectedRush:true},'BODY'],
    ]){
        const f=exercise({width:390,buildTool,...options});
        assert.equal(f.focus,expected,JSON.stringify({buildTool,options,f}));
        assert.deepEqual(f.focusCalls.filter(([name])=>name.startsWith('Dock')),[]);
        assert.equal(f.unchanged,true);
        assert.deepEqual(f.worker,[]);
        if(options.protectedArl){assert.equal(f.open,true);assert.equal(f.mode,'none');}
    }
    for(const nyc of [false,true]){
        const parked=exercise({width:390,buildTool:'track',parkedTool:true,nyc});
        assert.equal(parked.mode,'none');assert.equal(parked.open,true);assert.equal(parked.pressed,'false');
        assert.equal(parked.focus,'Resume track');assert.deepEqual(parked.parked,{points:2,canUndo:true,canRedo:false});
        assert.deepEqual(parked.focusCalls,[['Resume track',false]]);
        const toggle=exercise({width:1120,buildTool:'track',panelAlreadyArmed:true,nyc});
        assert.equal(toggle.mode,'none');assert.equal(toggle.open,true);assert.equal(toggle.pressed,'false');
        assert.equal(toggle.focus,'Track');assert.deepEqual(toggle.focusCalls,[]);
    }
});

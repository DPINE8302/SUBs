import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {visibleLayerControl} from '../layers-focus.ts';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const app=read('../index.tsx'),shell=read('../atlas-console.ts'),css=read('../index.css'),compactCss=read('../atlas-appearance.css');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['renderMapActions','setMode','updateDrawingUIState','showPanel','setLeftPanelMode','stationPlacementHint',
    'ownsCompactRemoveFocus','focusAfterRemoveControl'];
const fns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
const assignment=app.slice(app.indexOf('    deleteBtn.onclick ='),app.indexOf('    constructionTools.appendChild(deleteBtn);'));
const add=shell.slice(shell.indexOf(' const addTool='),shell.indexOf(" addTool(dock.querySelector('#layers-trigger')"));
assert.ok(assignment.includes('setMode(')&&add.includes("c.openBuild,'ac-build'"));
assert.match(app,/openBuild:\(\)=>setLeftPanelMode\('construction'\)/);
assert.match(css,/#map-inspector\[hidden\]\s*\{\s*display:none!important/);
assert.match(css,/\[data-tool="delete"\] \[data-exit-tools\]/);
assert.match(css,/\.map-action-row\s*\{\s*display:none/);
assert.match(css,/\.map-actions button\s*\{[^}]*min-height:44px/);
assert.match(compactCss,/\.transit-dock :is\(button,#layers-trigger\)\{min-height:46px/);
const code=ts.transpile(fns.join('\n')+'\n'+assignment+'\n'+add+'\nrenderMapActions();',{target:ts.ScriptTarget.ES2022});

function exercise({width=320,detail=0,trusted=true,outside=false,outsideExit=false,missingDone=false,missingBuild=false,protectedArl=false,journey=false}={}){
    const work=[],focusCalls=[],noop=()=>{};
    const doc={activeElement:null,body:null};
    let ui,phase='begin';
    class Node{
        constructor(name){this.name=name;this.style={};this.dataset={};this.attrs={};this.children=new Map();this.disabled=false;this.isConnected=true;this.classList={toggle(){}};}
        get hidden(){return !!this._hidden;} set hidden(value){this._hidden=value;if(value&&this.contains(doc.activeElement))doc.activeElement=doc.body;}
        get inert(){return !!this._inert;} set inert(value){this._inert=value;if(value&&this.contains(doc.activeElement))doc.activeElement=doc.body;}
        get visible(){
            if(this.name==='Done'&&(missingDone||ui.dataset.tool!=='delete'&&ui.dataset.tool!=='set-origin'&&ui.dataset.tool!=='set-destination'||ui.dataset.panel==='open'))return false;
            if(this.name==='Build'&&missingBuild&&phase==='exit')return false;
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
        querySelectorAll(){return [];}
        setAttribute(key,value){this.attrs[key]=value;}
        getAttribute(key){return this.attrs[key]??null;}
        scrollTo(){}
        closest(){return this.visible?null:this;}
        getClientRects(){return this.visible?[{width:44,height:44}]:[];}
        focus(options){if(this.visible&&!this.disabled){doc.activeElement=this;focusCalls.push([this.name,options?.preventScroll??false]);}}
    }
    doc.body=new Node('BODY');doc.activeElement=doc.body;
    ui=new Node('app');ui.dataset.panel='map';ui.dataset.tool='none';
    const dock=new Node('dock'),panel=new Node('inspector'),construction=new Node('construction'),
        options=new Node('options'),remove=new Node('Remove'),external=new Node('Map Layers'),canvas=new Node('canvas');
    ui.append(dock);ui.append(panel);ui.append(external);ui.append(canvas);
    panel.append(construction,'.panel-content.active');construction.append(remove);construction.append(options);
    panel.hidden=true;panel.inert=true;
    doc.getElementById=()=>options;
    doc.querySelector=()=>null;
    doc.createElement=tag=>new Node(tag==='section'?'map actions':tag);
    const layout=blueCorridorLayout();
    const ctx={document:doc,uiContainer:ui,dock,c:{openBuild:()=>ctx.setLeftPanelMode('construction')},icon:noop,visibleLayerControl,
        getComputedStyle:n=>({visibility:n.visible?'visible':'hidden'}),HTMLButtonElement:Node,
        NYC_MODE:false,RUSH_MODE:false,CAREER_MODE:false,ARL_MODE:protectedArl,leftPanelMode:'construction',panelOpen:false,mode:'none',
        leftPanelContainer:panel,constructionPanel:construction,journeyPlannerPanel:new Node('journey'),routeDetailsPanel:new Node('service'),
        demandDetailsPanel:new Node('demand'),stationDetailsPanel:new Node('station'),constructionBtn:new Node('inside Build'),
        plannerBtn:new Node('inside Journey'),analyticsBtn:new Node('inside Service'),buildTrackBtn:new Node('Track'),buildStationBtn:new Node('Stop'),deleteBtn:remove,
        map:{getSource:()=>true,getLayer:()=>true,getCanvas:()=>canvas},watchInspector:noop,updateRidershipVisibility:noop,closeMapLayers:noop,
        eraseCohortOverlay:noop,clearStationService:()=>false,selectStationForInspection:noop,setSelectedLine:noop,resumeTripView:noop,
        hideTripMap:noop,renderRouteDetailsPanel:noop,renderStationDetails:noop,updateDraftOptionsToggle:noop,draftOptionsOpen:()=>false,
        clearStationHover:noop,startNycConstructionSurvey:noop,setPlaying:noop,modeHint:new Node('inspector status'),
        modeHintText:'',mapHint:null,mapPrice:null,mapActions:null,quickUndo:null,quickFinish:null,finishLineBtn:null,undoPointBtn:null,
        handleUndoPointClick:noop,handleFinishLineClick:noop,finder:null,blueCorridorCard:null,blueprintMemory:{summary:null},costDisplay:null,
        drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,lines:{features:layout.lines},stations:{features:layout.stations},
        simulationProgress:{budget:5e9},renderBlueprintMemory:noop,
        updateDataSource(id){work.push(id);if(id==='drawing-guide'&&(outside&&phase==='enter'||outsideExit&&phase==='exit'))external.focus();},
        updateSimulationNetwork(){assert.fail('entering or exiting Remove must not mutate the network');},
        matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:q==='(min-width:901px)'?width>=901:q==='(min-width:1100px)'?width>=1100:false}),
    };
    const old=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Node;
    try{
        vm.runInNewContext(code,ctx);
        const build=ui.querySelector('#ac-build'),done=ui.querySelector('[data-map-cancel]');
        const activate=(node,settings={})=>node.onclick({currentTarget:node,detail:settings.detail??detail,isTrusted:settings.trusted??trusted});
        const seen=()=>({mode:ctx.mode,sheetHidden:panel.hidden,sheetInert:panel.inert,doneVisible:done.visible,
            focus:doc.activeElement?.visible?doc.activeElement.name:null,directFocusCalls:focusCalls.slice()});
        if(journey){
            ctx.setLeftPanelMode('journey-planner');ctx.setMode('set-origin');
            done.focus();focusCalls.length=0;
            phase='exit';activate(done);
            return {journey:seen()};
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
test('historical protection and non-Remove map Done retain the original path',()=>{
    const arl=exercise({protectedArl:true});
    assert.equal(arl.entered.mode,'none'); assert.equal(arl.entered.sheetHidden,false);
    assert.equal(arl.entered.focus,'Remove'); assert.deepEqual(arl.entered.directFocusCalls,[]);
    const {journey}=exercise({journey:true});
    assert.equal(journey.mode,'none'); assert.equal(journey.sheetHidden,false);
    assert.equal(journey.doneVisible,false);assert.deepEqual(journey.directFocusCalls,[]);
});

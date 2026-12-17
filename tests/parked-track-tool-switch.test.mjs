import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const {BlueprintMemory}=await import('../blueprint-memory.ts');
const {editTrackDraft}=await import('../track-blueprint.ts');
const {normalizeProgress}=await import('../scenario-storage.ts');
const ast=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const get=name=>{
    const found=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
    assert.ok(found,name);return found.getText(ast);
};
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const dock=part('    const useTool=(target:Mode)=>{','    const stopBtn=document.createElement');
const resume=part("    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-resume]')!.onclick=", "    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-discard]')!.onclick=");
const discard=part("    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-discard]')!.onclick=",'    drawingControls = document.createElement');
const picker=part('    handlePicker.onchange=','    handleControls.querySelector<HTMLButtonElement>');
const shortcutAt=source.indexOf("    document.addEventListener('keydown', event => {",source.indexOf('    renderJourneyPlannerPanel(); // Initial render'));
const shortcuts=source.slice(shortcutAt,source.indexOf('\n}\n\nfunction setupMapLayers',shortcutAt));
const start=[100.5018,13.7445], authored=[[100.5019,13.7446],[100.5044,13.7454],[100.5065,13.746]];
const unsafeClick=[100.5096,13.7468];
function app(width){
    const writes=[],commands=[],mapSources=[],focusLog=[];let active=null,hit=null;
    class Elem{
        constructor(name){this.name=name;this.attrs={};this.dataset={};this.style={};this.hidden=false;this.children=new Map();this.classList={toggle(){},contains(){return false;}};this.textContent='';}
        focus(){active=this;focusLog.push(this.name);}
        closest(){return null;}
        contains(e){return e===this||[...this.children.values()].some(x=>x.contains(e));}
        querySelector(s){return this.children.get(s)??null;}
        querySelectorAll(){return [];}
        setAttribute(k,v){this.attrs[k]=v;}
        scrollTo(){}
    }
    const surface=new Elem('Canvas'),options=new Elem('Track options'),option=new Elem('Elevation option'),
        inspector=new Elem('Inspector'),optionsTrigger=new Elem('Options'),blueprintCard=new Elem('Paused track'),pauseResume=new Elem('Resume track'),
        discardBtn=new Elem('Discard draft'), rootUI=new Elem('Game'),dockStop=new Elem('Stop'),dockTrack=new Elem('Track'),
        modeHint=new Elem('Mode hint'),mapHint=new Elem('Map hint'),mapActions=new Elem('Map actions');
    rootUI.children.set('button[data-dock-tool="draw-track"]',dockTrack);
    rootUI.querySelectorAll=q=>q==='[data-dock-tool]'?[dockStop,dockTrack]:[];
    dockStop.dataset.dockTool='place-station';dockTrack.dataset.dockTool='draw-track';
    options.children.set('button:not(:disabled)',option);
    mapActions.children.set('[data-map-options]',optionsTrigger);
    blueprintCard.children.set('p',new Elem('Paused draft state'));
    blueprintCard.children.set('[data-blueprint-resume]',pauseResume);
    blueprintCard.children.set('[data-blueprint-discard]',discardBtn);
    inspector.children.set('.panel-content.active',options);
    inspector.children.set('arms',option);inspector.children.set('paused',pauseResume);
    const handlePicker=new Elem('Handle chooser');handlePicker.options=[];
    handlePicker.replaceChildren=(...args)=>{handlePicker.options=args;};
    const body=new Elem('BODY');
    const document={body,get activeElement(){return active;},querySelector:s=>s==='[data-draft-handle]'?handlePicker:null,
        getElementById:s=>s==='construction-options'?options:null,addEventListener(k,callback){if(k==='keydown')document.keys=callback;}};
    const noop=()=>{};
    const ctx={Element:Elem,document,handlePicker,Option:class{constructor(label,value){Object.assign(this,{label,value});}},
        map:{getLayer:()=>true,getSource:()=>true,getCanvas:()=>surface,
            project:coords=>({x:coords[0]*1e5,y:coords[1]*1e5}),queryRenderedFeatures:(_point,{layers})=>
                hit&&layers.includes('stations-points')?[{source:'stations',properties:{id:hit}}]:[]},
        clearStationService:()=>false,selectStationForInspection:noop,renderStationDetails:noop,renderRouteDetailsPanel:noop,setSelectedLine:noop,
        clearDrive:noop,hideTripMap:noop,resumeTripView:noop,watchInspector:noop,updateRidershipVisibility:noop,closeMapLayers:noop,eraseCohortOverlay:noop,
        uiContainer:rootUI,leftPanelContainer:inspector,mapActions,constructionPanel:new Elem('Construction'),constructionOptions:options,
        journeyPlannerPanel:new Elem('Journey'),routeDetailsPanel:new Elem('Service'),demandDetailsPanel:new Elem('Demand'),stationDetailsPanel:new Elem('Stop info'),
        constructionBtn:new Elem('Build'),plannerBtn:new Elem('Journey'),analyticsBtn:new Elem('Network'),
        buildTrackBtn:new Elem('Build tracks'),buildStationBtn:new Elem('Place station'),deleteBtn:new Elem('Remove'),
        matchMedia:query=>({matches:query.includes('min-width:901px')?width>=901:query.includes('min-width:1100px')?width>=1100:width<=700}),
        requestAnimationFrame:noop,blueprintMemory:new BlueprintMemory(),blueprintCard,
        STARTER_LOCAL_TRAINS:2,STATION_BUILD_COST:25_000_000,SNAP_THRESHOLD:14,stationsToggle:{checked:false},tracksToggle:{checked:true},demandToggle:{checked:false},
        RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,finder:null,suppressSave:false,manualSaveKey:()=>false,
        blueCorridorCard:null,undoPointBtn:null,finishLineBtn:null,quickUndo:null,quickFinish:null,modeHint,mapHint,
        editTrackDraft,normalizeProgress,updateCostDisplay:noop,startNycConstructionSurvey:noop,updateProgressDisplay:noop,refreshTrackSpeeds:noop,refreshSix:noop,
        storeLayout:()=>writes.push({lines:ctx.lines.features.length,stations:ctx.stations.features.length}),
        simulationWorker:{postMessage:m=>commands.push({type:m.type,payload:structuredClone(m.payload)})},
        updateDataSource:(id,data)=>mapSources.push([id,data?.features?.length??0]),replaceStationQueueObservation:noop,emptyFareComparison:noop,
        invalidateTrip:noop,renderFirstService:noop,lines:{features:[]},stations:{features:[]},mode:'none',leftPanelMode:'construction',panelOpen:false,
        stationService:null,tripRefreshFocus:false,hoveredStationId:null,selectedLineId:null,selectedStationId:null,
        nextStationId:1,drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,buildMethod:'tbm',elevation:-21,trackCount:'single',
        simulationProgress:{budget:5_000_000_000,simTime:25200},simulationRevision:1,inspectorWatch:'',catchmentDemand:null,estimateFare:null,costDisplay:null};
    const fn=['turfDistance','payForConstruction','renderBlueprintMemory','stationPlacementHint','updateDrawingUIState','draftOptionsOpen',
        'updateDraftOptionsToggle','showPanel','dismissInspector','setLeftPanelMode','setMode','refreshDraftEditor','handleUndoPointClick',
        'handleRedoPointClick','handleCancelDrawClick','clearStationHover','nearestBuildStation','inspectMapHit','onMapClick','updateSimulationNetwork'].map(get);
    const code=ts.transpile([...fn,dock,resume,discard,picker,shortcuts,
        'globalThis.actions={useTool,onMapClick,dismissInspector,setLeftPanelMode,undo:handleUndoPointClick,clear:handleCancelDrawClick,show:showPanel,enterRemove:()=>setMode(mode==="delete"?"none":"delete")};'].join('\n'),
        {target:ts.ScriptTarget.ES2022});
    vm.runInNewContext(code,ctx);
    const api=ctx.actions;
    return {ctx,api,commands,writes,mapSources,focusLog,stop:dockStop,track:dockTrack,
        click(coords,hitId){hit=hitId??null;api.onMapClick({point:ctx.map.project(coords),lngLat:{lng:coords[0],lat:coords[1]}});hit=null;},
        resume:()=>pauseResume.onclick(), discard:()=>discardBtn.onclick(),arm:index=>{handlePicker.value=String(index);handlePicker.onchange();},
        draft(){return JSON.parse(JSON.stringify({points:ctx.drawingLinePoints,undo:ctx.draftUndo,redo:ctx.draftRedo,move:ctx.moveDraftHandle,
            buildMethod:ctx.buildMethod,elevation:ctx.elevation,trackCount:ctx.trackCount}));},
        escape(e){document.keys({key:'Escape',target:e,preventDefault(){}});},optionsTrigger,
        budget(){return ctx.simulationProgress.budget;},focus(){return active?.name??null;}};
}
function author(f){
    f.api.useTool('place-station');f.click(start);
    assert.equal(f.ctx.stations.features.length,1);assert.equal(f.budget(),4_975_000_000);
    f.api.useTool('draw-track');for(const at of authored)f.click(at);f.api.undo();f.arm(1);
    const shot=f.draft();assert.equal(shot.points.length,2);assert.equal(shot.redo.length,1);assert.equal(shot.move,1);
    return shot;
}

for(const width of [390,1120]){
    test('Options and workspace return preserve authored geometry/history at '+width+' until explicit Clear',()=>{
        const f=app(width),before=author(f),baseline={commands:f.commands.length,writes:f.writes.length,budget:f.budget()};
        f.api.show(true);f.escape(f.optionsTrigger);
        assert.equal(f.ctx.mode,'draw-track');assert.equal(f.ctx.panelOpen,false);assert.deepEqual(f.draft(),before);
        f.api.setLeftPanelMode('route-details');assert.equal(f.ctx.mode,'none');
        assert.deepEqual(f.ctx.blueprintMemory.summary,{points:2,canUndo:true,canRedo:true});
        f.api.useTool('draw-track');assert.equal(f.focus(),'Resume track');assert.equal(f.ctx.mode,'none');
        f.api.dismissInspector();assert.equal(f.ctx.panelOpen,false);assert.equal(f.ctx.mode,'none');
        f.api.useTool('draw-track');f.resume();assert.equal(f.ctx.mode,'draw-track');assert.deepEqual(f.draft(),before);
        assert.equal(f.focus(),width===390?'Track':'Elevation option');
        assert.equal(f.commands.length,baseline.commands);assert.equal(f.writes.length,baseline.writes);assert.equal(f.budget(),baseline.budget);
        f.api.clear();assert.deepEqual(f.draft().points,[]);assert.equal(f.ctx.blueprintMemory.summary,null);
    });

    test('closing a parked Track chooser cannot leave the previous destructive tool armed at '+width,()=>{
        for(const mode of ['place-station','delete']){
            const f=app(width),before=author(f);
            if(mode==='place-station')f.api.useTool('place-station');else f.api.enterRemove();
            assert.equal(f.ctx.mode,mode);assert.deepEqual(f.ctx.blueprintMemory.summary,{points:2,canUndo:true,canRedo:true});
            const baseline={commands:f.commands.length,writes:f.writes.length,budget:f.budget(),stations:f.ctx.stations.features.length};
            f.api.useTool('draw-track');
            assert.equal(f.ctx.mode,'none');assert.equal(f.focus(),'Resume track');assert.equal(f.ctx.panelOpen,true);
            assert.equal(f.stop.attrs['aria-pressed'],'false');
            f.api.dismissInspector();assert.equal(f.ctx.panelOpen,false);assert.equal(f.ctx.mode,'none');
            if(mode==='place-station')f.click(unsafeClick);else f.click(start,1);
            assert.equal(f.budget(),baseline.budget);assert.equal(f.ctx.stations.features.length,baseline.stations);
            assert.equal(f.commands.length,baseline.commands);assert.equal(f.writes.length,baseline.writes);
            f.api.useTool('draw-track');f.resume();
            assert.equal(f.ctx.mode,'draw-track');assert.deepEqual(f.draft(),before);
            assert.equal(f.focus(),width===390?'Track':'Elevation option');
        }
    });
}

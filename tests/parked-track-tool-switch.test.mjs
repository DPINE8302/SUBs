import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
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
const dockButtons=part('    const stopBtn=document.createElement', '    const serviceBtn=document.createElement');
const resume=part("    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-resume]')!.onclick=", "    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-discard]')!.onclick=");
const discard=part("    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-discard]')!.onclick=",'    drawingControls = document.createElement');
const picker=part('    handlePicker.onchange=','    handleControls.querySelector<HTMLButtonElement>');
const shortcutAt=source.indexOf("    document.addEventListener('keydown', event => {",source.indexOf('    renderJourneyPlannerPanel(); // Initial render'));
const shortcuts=source.slice(shortcutAt,source.indexOf('\n}\n\nfunction setupMapLayers',shortcutAt));
const citySource=readFileSync(new URL('../atlas-console.ts',import.meta.url),'utf8');
const cityStart=citySource.indexOf(" const city=document.createElement('button');"),cityEnd=citySource.indexOf(" const dock=parent.querySelector",cityStart);
assert.ok(cityStart>=0&&cityEnd>cityStart);
const citySetup=citySource.slice(cityStart,cityEnd);
const start=[100.5018,13.7445], authored=[[100.5019,13.7446],[100.5044,13.7454],[100.5065,13.746]];
const unsafeClick=[100.5096,13.7468];
function app(width,{historical=false}={}){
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
    const body=new Elem('BODY'),title=new Elem('Metro Atlas title'),dialogs=[];
    title.append=()=>{};body.append=node=>{if(node.tag==='dialog')dialogs.push(node);};
    const createElement=tag=>{
        const node=new Elem(tag);node.tag=tag;node.append=()=>{};
        if(tag==='dialog'){
            const close=new Elem('Close city selector'),links=new Elem('Cities');
            close.closest=s=>s==='button,a'?close:null;links.append=node=>links.children.set(String(links.children.size),node);
            node.children.set('button',close);node.children.set('.ac-cities',links);
            node.open=false;node.showModal=()=>{node.open=true;close.focus();};
            node.close=()=>{node.open=false;node.onclose?.();};
        }
        return node;
    };
    const document={body,createElement,get activeElement(){return active;},querySelector:s=>
        s==='[data-draft-handle]'?handlePicker:s.includes('dialog[open]')?dialogs.find(n=>n.open)??null:null,
        getElementById:s=>s==='construction-options'?options:null,addEventListener(k,callback){if(k==='keydown')document.keys=callback;}};
    const noop=()=>{};
    const ctx={practiceMarkers:[],Element:Elem,document,title,icon:()=>'',CITY:{name:'Bangkok'},ACTIVE_CITY:'bangkok',handlePicker,Option:class{constructor(label,value){Object.assign(this,{label,value});}},
        map:{getLayer:()=>true,getSource:()=>true,getCanvas:()=>surface,
            setFeatureState:(key,value)=>mapSources.push([String(key.id),value.selected]),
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
        dockItem:(button,label,_icon,click)=>{button.name=label;button.onclick=click;},
        setPlaying:value=>{ctx.isPlaying=value;commands.push({type:value?'START':'PAUSE'});},
        STARTER_LOCAL_TRAINS:2,STATION_BUILD_COST:25_000_000,SNAP_THRESHOLD:14,stationsToggle:{checked:false},tracksToggle:{checked:true},demandToggle:{checked:false},
        RUSH_MODE:false,rushStarted:false,ARL_MODE:historical,CAREER_MODE:false,NYC_MODE:false,finder:null,suppressSave:false,manualSaveKey:()=>false,
        blueCorridorCard:null,undoPointBtn:null,finishLineBtn:null,quickUndo:null,quickFinish:null,modeHint,mapHint,
        editTrackDraft,normalizeProgress,updateCostDisplay:noop,startNycConstructionSurvey:noop,updateProgressDisplay:noop,refreshTrackSpeeds:noop,refreshSix:noop,
        storeLayout:()=>writes.push({lines:ctx.lines.features.length,stations:ctx.stations.features.length}),
        simulationWorker:{postMessage:m=>commands.push({type:m.type,payload:structuredClone(m.payload)})},
        updateDataSource:(id,data)=>mapSources.push([id,data?.features?.length??0]),replaceStationQueueObservation:noop,emptyFareComparison:noop,
        invalidateTrip:noop,renderFirstService:noop,lines:{features:[]},stations:{features:[]},mode:'none',leftPanelMode:'construction',panelOpen:false,
        stationService:null,tripRefreshFocus:false,hoveredStationId:null,selectedLineId:null,selectedStationId:null,
        nextStationId:1,drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,buildMethod:'tbm',elevation:-21,trackCount:'single',
        simulationProgress:{budget:5_000_000_000,simTime:25200},simulationRevision:1,inspectorWatch:'',catchmentDemand:{stops:0,attempts:0,rail:0,source:"loading"},estimateFare:null,pendingFareReset:undefined,costDisplay:null};
    const fn=['turfDistance','payForConstruction','renderBlueprintMemory','stationPlacementHint','formatCurrency','updateDrawingUIState','draftOptionsOpen',
        'updateDraftOptionsToggle','showPanel','dismissInspector','setLeftPanelMode','setMode','practicePinsAreDecorative','refreshDraftEditor','handleUndoPointClick',
        'handleRedoPointClick','handleCancelDrawClick','clearStationHover','nearestBuildStation','inspectMapHit','onMapClick','updateSimulationNetwork',
        ...(historical?['setSelectedLine']:[])].map(get);
    const code=ts.transpile([part('const HIDDEN_STOP_LAYER_HINT=','function stationPlacementHint('),...fn,dock,dockButtons,'globalThis.editDock=[stopBtn,trackBtn];',resume,discard,picker,citySetup,'globalThis.cityWitness={city,dialog};',shortcuts,
        'globalThis.actions={useTool,onMapClick,dismissInspector,setLeftPanelMode,undo:handleUndoPointClick,clear:handleCancelDrawClick,show:showPanel,enterRemove:()=>setMode(mode==="delete"?"none":"delete")};'].join('\n'),
        {target:ts.ScriptTarget.ES2022});
    vm.runInNewContext(code,ctx);
    const api=ctx.actions;
    return {ctx,api,commands,writes,mapSources,focusLog,stop:dockStop,track:dockTrack,editDock:ctx.editDock,
        press(key){
            surface.focus();
            const event={key,isTrusted:true,target:surface,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
            document.keys(event);return event.defaultPrevented;
        },
        click(coords,hitId){hit=hitId??null;api.onMapClick({point:ctx.map.project(coords),lngLat:{lng:coords[0],lat:coords[1]}});hit=null;},
        resume:()=>pauseResume.onclick(), discard:()=>discardBtn.onclick(),arm:index=>{handlePicker.value=String(index);handlePicker.onchange();},
        draft(){return JSON.parse(JSON.stringify({points:ctx.drawingLinePoints,undo:ctx.draftUndo,redo:ctx.draftRedo,move:ctx.moveDraftHandle,
            buildMethod:ctx.buildMethod,elevation:ctx.elevation,trackCount:ctx.trackCount}));},
        openCity(){ctx.cityWitness.city.onclick();return ctx.cityWitness.dialog;},
        modalEscape(dialog){
            const e={key:'Escape',isTrusted:true,target:document.activeElement,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
            document.keys(e);
            // Boundary adapter: mirror the browser's default close only when the key was not consumed.
            if(!e.defaultPrevented&&dialog.open)dialog.close();
            return e.defaultPrevented;
        },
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


test('the actual City dialog releases Escape before map shortcuts can erase current draft and redo history',()=>{
    for(const width of [390,1120]){
        const f=app(width),pack=blueCorridorLayout();
        f.ctx.lines.features=pack.lines;f.ctx.stations.features=pack.stations;
        if(width>700)f.api.show(true);
        f.api.useTool('draw-track');for(const at of authored)f.click(at);f.api.undo();f.arm(1);
        const before=f.draft(),wasOpen=f.ctx.panelOpen,commands=f.commands.length,writes=f.writes.length,budget=f.budget();
        assert.equal(before.points.length,2);assert.equal(before.redo.length,1);assert.equal(before.move,1);
        assert.equal(f.ctx.mode,'draw-track');assert.equal(wasOpen,width>700);
        const modal=f.openCity();assert.equal(modal.className,'ac-city-dialog');assert.equal(modal.open,true);
        assert.equal(f.focus(),'Close city selector');
        assert.equal(f.modalEscape(modal),false,'global shortcuts must not prevent the native close');
        assert.equal(modal.open,false);assert.equal(f.ctx.mode,'draw-track');assert.equal(f.ctx.panelOpen,wasOpen);
        assert.equal(f.focus(),'button','existing City onclose returns focus to its trigger');
        assert.deepEqual(f.draft(),before,'points, undo, redo, armed handle and selected construction options are all intact');
        assert.equal(f.ctx.lines.features.length,1);assert.equal(f.ctx.stations.features.length,6);
        assert.equal(f.commands.length,commands);assert.equal(f.writes.length,writes);assert.equal(f.budget(),budget);
        assert.equal(f.modalEscape(modal),true,'a later Escape goes back to ordinary map behavior, not the closed dialog');
        if(wasOpen){
            assert.equal(f.ctx.panelOpen,false);assert.equal(f.ctx.mode,'draw-track');assert.deepEqual(f.draft(),before);
        }else{
            assert.equal(f.ctx.mode,'none');assert.deepEqual(f.draft().points,[]);
        }
    }
});

test('closing the City dialog does not close an ordinary open Build inspector',()=>{
    const f=app(390);f.api.show(true);
    assert.equal(f.ctx.mode,'none');
    const modal=f.openCity();assert.equal(f.modalEscape(modal),false);
    assert.equal(modal.open,false);assert.equal(f.ctx.panelOpen,true);
    f.modalEscape(modal);assert.equal(f.ctx.panelOpen,false,'with no native dialog, the normal Escape dismisses Build');
});

test('staying in the Current city does not navigate away or discard the existing Track blueprint',()=>{
    const f=app(390),pack=blueCorridorLayout();
    f.ctx.lines.features=pack.lines;f.ctx.stations.features=pack.stations;
    f.api.useTool('draw-track');for(const at of authored)f.click(at);f.api.undo();f.arm(1);
    const before=f.draft(),writes=f.writes.length,commands=f.commands.length,budget=f.budget();
    const modal=f.openCity(),rows=[...modal.querySelector('.ac-cities').children.values()];
    const current=rows.find(n=>n.attrs['aria-current']==='location');
    assert.equal(current.tag,'button');assert.equal(current.type,'button');assert.equal(current.href,undefined);
    assert.equal(rows.find(n=>n!==current).href,'?city=new-york');
    current.focus();current.onclick();
    assert.equal(modal.open,false);assert.equal(f.focus(),'button');
    assert.equal(f.ctx.mode,'draw-track');assert.equal(f.ctx.panelOpen,false);assert.deepEqual(f.draft(),before);
    assert.equal(f.writes.length,writes);assert.equal(f.commands.length,commands);assert.equal(f.budget(),budget);
});


test('historical ARL does not abandon an active route for an unavailable Stop or Track action',()=>{
    for(const width of [390,1120]){
        const f=app(width,{historical:true}),layout=arlCorridorLayout();
        const ctx=f.ctx;
        ctx.lines.features=layout.lines;ctx.stations.features=layout.stations;
        ctx.simulationProgress={budget:ARL_BASE_BUDGET,simTime:25812};ctx.isPlaying=true;
        f.api.setLeftPanelMode('route-details');ctx.setSelectedLine(1);
        assert.equal(ctx.leftPanelMode,'route-details');assert.equal(ctx.selectedLineId,1);
        assert.deepEqual(Array.from(f.editDock,b=>b.disabled),[true,true]);
        assert.deepEqual(Array.from(f.editDock,b=>b.title),['Historical replay uses a fixed route.','Historical replay uses a fixed route.']);
        const mapWrites=f.mapSources.length,track=structuredClone(layout);
        assert.equal(f.press('s'),false);assert.equal(f.press('B'),false);
        for(const button of f.editDock)button.onclick(); // defensive path even if a disabled handler were directly called
        assert.equal(ctx.leftPanelMode,'route-details');assert.equal(ctx.selectedLineId,1);assert.equal(ctx.panelOpen,true);
        assert.equal(f.mapSources.length,mapWrites,'must not clear the selected route highlight');
        assert.equal(ctx.mode,'none');assert.equal(f.budget(),ARL_BASE_BUDGET);
        assert.equal(ctx.isPlaying,true);assert.deepEqual(f.commands,[]);assert.deepEqual(f.writes,[]);
        assert.deepEqual(structuredClone({lines:ctx.lines.features,stations:ctx.stations.features}),track);
        assert.equal(f.press('r'),false);assert.equal(ctx.isPlaying,false);assert.deepEqual(f.commands,[{type:'PAUSE'}]);
        f.api.setLeftPanelMode('construction');assert.equal(ctx.leftPanelMode,'construction','the actual Setup workspace is still available');
    }
});

test('editable cities and rules keep Stop and Track natively enabled and keyboard-accessible',()=>{
    for(const [NYC_MODE,CAREER_MODE,RUSH_MODE] of [[false,false,false],[true,false,false],[false,true,false],[false,false,true]]){
        const f=app(390);
        Object.assign(f.ctx,{NYC_MODE,CAREER_MODE,RUSH_MODE});
        assert.equal(f.editDock.some(b=>b.disabled),false);
        assert.equal(f.press('s'),false);assert.equal(f.ctx.mode,'place-station');
        assert.equal(f.press('b'),false);assert.equal(f.ctx.mode,'draw-track');
    }
});

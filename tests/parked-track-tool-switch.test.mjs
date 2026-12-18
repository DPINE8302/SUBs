import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import {visibleLayerControl} from '../layers-focus.ts';
const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const {BlueprintMemory}=await import('../blueprint-memory.ts');
const {editTrackDraft}=await import('../track-blueprint.ts');
const {normalizeProgress,createDraftWriteGuard,loadDraft,readSecondEdition,INITIAL_PROGRESS,
    DRAFT_KEY,SECOND_EDITION_KEY,MIGRATION_KEY}=await import('../scenario-storage.ts');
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
const optionsClick=part("    mapActions.querySelector<HTMLButtonElement>('[data-map-options]')!.onclick=", '    const done=mapActions.querySelector');
const guideCss=readFileSync(new URL('../index.css',import.meta.url),'utf8');
assert.match(guideCss,/#ui-container\[data-panel="open"\] \.map-actions \{ display:none \}/);
assert.match(guideCss,/#ui-container\[data-tool="draw-track"\] \[data-track-tools\]/);
assert.match(guideCss,/\.map-actions button \{[^}]*min-height:44px/);
const picker=part('    handlePicker.onchange=','    handleControls.querySelector<HTMLButtonElement>');
const shortcutAt=source.indexOf("    document.addEventListener('keydown', event => {",source.indexOf('    renderJourneyPlannerPanel(); // Initial render'));
const shortcuts=source.slice(shortcutAt,source.indexOf('\n}\n\nfunction setupMapLayers',shortcutAt));
const citySource=readFileSync(new URL('../atlas-console.ts',import.meta.url),'utf8');
const cityStart=citySource.indexOf(" const city=document.createElement('button');"),cityEnd=citySource.indexOf(" const dock=parent.querySelector",cityStart);
assert.ok(cityStart>=0&&cityEnd>cityStart);
const citySetup=citySource.slice(cityStart,cityEnd);
const buildDockSetup=citySource.slice(citySource.indexOf(' const addTool='),citySource.indexOf(" addTool(dock.querySelector('#layers-trigger')"));
const closeBinding=part('    let closePressed=false;', '    leftPanelContainer.appendChild(closePanel);');
const exportBinding=part("    document.getElementById('export-btn').onclick =","    window.addEventListener('storage'");
const start=[100.5018,13.7445], authored=[[100.5019,13.7446],[100.5044,13.7454],[100.5065,13.746]];
const unsafeClick=[100.5096,13.7468];
function app(width,{historical=false,city='bangkok',career=false,resumeCase={},closeCase={}}={}){
    const writes=[],commands=[],mapSources=[],focusLog=[],downloads=[];let active=null,hit=null,onResume=false,onClose=false,modalOn=!!resumeCase.modal;
    class Elem{
        constructor(name){this.name=name;this.attrs={};this.dataset={};this.style={};this.hidden=false;this.isConnected=true;this.scrollTop=0;this.children=new Map();this.classList={toggle(){},contains(){return false;}};this.textContent='';}
        focus(options){active=this;this.focusOptions=options;focusLog.push(this.name);}
        getClientRects(){return this.visible()?[this.getBoundingClientRect()]:[];}
        getBoundingClientRect(){return {top:240,left:10,width:44,height:44};}
        visible(){return this.isConnected&&!this.hidden&&!this.inert&&(this.visibleInLayout?.()??true);}
        closest(selector){
            if(selector==='[hidden],[inert]'&&!this.visible())return this;
            if(selector==='button,a'&&this.tag==='button')return this;
            return null;
        }
        contains(e){return e===this||[...this.children.values()].some(x=>x.contains(e));}
        querySelector(s){return this.children.get(s)??null;}
        querySelectorAll(){return [];}
        setAttribute(k,v){this.attrs[k]=v;}
        removeAttribute(k){delete this.attrs[k];}
        scrollTo(){}
    }
    const surface=new Elem('Canvas'),options=new Elem('Track options'),option=new Elem('Elevation option'),
        inspector=new Elem('Inspector'),optionsTrigger=new Elem('Options'),blueprintCard=new Elem('Paused track'),pauseResume=new Elem('Resume track'),
        discardBtn=new Elem('Discard draft'), rootUI=new Elem('Game'),
        modeHint=new Elem('Mode hint'),mapHint=new Elem('Map hint'),mapActions=new Elem('Map actions');
    const closePanel=new Elem('Close inspector'),exportLayout=new Elem('Export layout'),exportNotice=new Elem('Export receipt'),
        dockModel=new Elem('Transit dock');
    closePanel.tag=exportLayout.tag='button';
    inspector.children.set('close',closePanel);inspector.children.set('export',exportLayout);
    for(const control of [closePanel,exportLayout])control.visibleInLayout=()=>ctx.panelOpen&&!inspector.inert;
    dockModel.insertBefore=node=>{
        if(node.id!=='ac-build')return;
        rootUI.children.set('#ac-build',node);node.name='Build dock';
        node.visibleInLayout=()=>!closeCase.hiddenBuild;
        if(closeCase.disabledBuild)node.disabled=true;
        if(closeCase.invisibleBuild)node.style.visibility='hidden';
    };
    options.children.set('button:not(:disabled)',option);
    mapActions.children.set('[data-map-options]',optionsTrigger);
    optionsTrigger.tag=pauseResume.tag='button';
    optionsTrigger.visibleInLayout=()=>ctx.mode==='draw-track'&&!ctx.panelOpen&&!resumeCase.hiddenOptions;
    pauseResume.visibleInLayout=()=>!blueprintCard.hidden&&ctx.panelOpen&&!inspector.inert;
    const external=new Elem('Layers');
    Object.defineProperty(inspector,'hidden',{
        get(){return this.nowHidden??false;},
        set(yes){
            this.nowHidden=yes;
            if(yes&&(active===pauseResume||active===closePanel||active===exportLayout||
                    onClose&&active===option))active=body;
            if(yes&&onClose){
                if(closeCase.outsideAfter)external.focus();
                if(closeCase.sameIdReplacement){
                    const replacement=new Elem('Replacement Build dock');
                    replacement.id='ac-build';replacement.onclick=rootUI.querySelector('#ac-build').onclick;
                    rootUI.children.set('#ac-build',replacement);
                }
                if(closeCase.lateModal)modalOn=true;
                if(closeCase.retireInspector)ctx.leftPanelContainer=new Elem('Replacement inspector');
                if(closeCase.terminal)ctx.ordinaryResetComplete=true;
            }
            if(!yes||!onResume)return;
            if(resumeCase.outsideAfter)external.focus();
            if(resumeCase.replaceMap)ctx.map={...ctx.map};
            if(resumeCase.replaceOptions)mapActions.children.set('[data-map-options]',new Elem('Replacement Options'));
            if(resumeCase.unreadyAfter)rootUI.dataset.mapReady='false';
            if(resumeCase.detachOptions)optionsTrigger.isConnected=false;
            if(resumeCase.detachOpener)pauseResume.isConnected=false;
            if(resumeCase.lateModal)modalOn=true;
            if(resumeCase.newSource)layerSource={};
        }
    });
    blueprintCard.children.set('p',new Elem('Paused draft state'));
    blueprintCard.children.set('[data-blueprint-resume]',pauseResume);
    blueprintCard.children.set('[data-blueprint-discard]',discardBtn);
    inspector.children.set('.panel-content.active',options);
    inspector.children.set('arms',option);inspector.children.set('paused',pauseResume);
    const handlePicker=new Elem('Handle chooser');handlePicker.options=[];
    handlePicker.replaceChildren=(...args)=>{handlePicker.options=args;};
    const body=new Elem('BODY'),title=new Elem('Metro Atlas title'),dialogs=[];
    title.append=()=>{};body.append=node=>{if(node.tag==='dialog')dialogs.push(node);};body.appendChild=body.append;
    const createElement=tag=>{
        const node=new Elem(tag);node.tag=tag;node.append=()=>{};
        if(tag==='a'){node.click=()=>downloads.push({...node.attrs});node.remove=()=>{};}
        if(tag==='dialog'){
            const close=new Elem('Close city selector'),links=new Elem('Cities');
            close.closest=s=>s==='button,a'?close:null;links.append=node=>links.children.set(String(links.children.size),node);
            const notice=new Elem('Unfinished track warning');notice.id='ac-city-unfinished';notice.hidden=true;
            node.children.set('button',close);node.children.set('.ac-cities',links);node.children.set('#ac-city-unfinished',notice);
            node.open=false;node.showModal=()=>{node.open=true;close.focus();};
            node.close=()=>{node.open=false;node.onclose?.();};
        }
        return node;
    };
    const document={body,createElement,hasFocus:()=>true,visibilityState:'visible',get activeElement(){return active;},querySelector:s=>
        s==='[data-draft-handle]'?handlePicker:s.includes('dialog[open]')?dialogs.find(n=>n.open)??(modalOn?external:null):null,
        getElementById:s=>s==='construction-options'?options:s==='export-btn'?exportLayout:s==='layout-export-notice'?exportNotice:null,
        addEventListener(k,callback){if(k==='keydown')document.keys=callback;}};
    const noop=()=>{};let layerSource={};
    rootUI.dataset.mapReady=resumeCase.unready?'false':'true';
    const ctx={closePanel,dock:dockModel,TextEncoder,MAX_IMPORT_BYTES:2*1024*1024,practiceMarkers:[],Element:Elem,HTMLButtonElement:Elem,document,title,icon:()=>'',CITY:{name:city==='bangkok'?'Bangkok':'New York'},ACTIVE_CITY:city,handlePicker,Option:class{constructor(label,value){Object.assign(this,{label,value});}},
        map:{getLayer:()=>true,getSource:()=>layerSource,getCanvas:()=>surface,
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
        requestAnimationFrame:noop,getComputedStyle:node=>({visibility:node.style.visibility??'visible'}),blueprintMemory:new BlueprintMemory(),blueprintCard,
        dockItem:(button,label,_icon,click)=>{button.name=label;button.onclick=click;},
        setPlaying:value=>{ctx.isPlaying=value;commands.push({type:value?'START':'PAUSE'});},
        STARTER_LOCAL_TRAINS:2,STATION_BUILD_COST:25_000_000,SNAP_THRESHOLD:14,stationsToggle:{checked:false},tracksToggle:{checked:true},demandToggle:{checked:false},
        RUSH_MODE:!!resumeCase.rush,rushResetErased:false,rushStarted:false,ARL_MODE:historical,CAREER_MODE:career,pendingCareerTrack:undefined,NYC_MODE:city==='new-york',finder:null,suppressSave:false,ordinaryResetComplete:false,manualSaveKey:()=>false,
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
        'updateDraftOptionsToggle','canTransferCanvasFocus','showPanel','dismissInspector','setLeftPanelMode','setMode','practicePinsAreDecorative','refreshDraftEditor','handleUndoPointClick',
        'handleRedoPointClick','handleExportScenario','handleCancelDrawClick','clearStationHover','nearestBuildStation','inspectMapHit','onMapClick','updateSimulationNetwork','cityHasUnfinishedTrack',
        ...(historical?['setSelectedLine']:[])].map(get);
    const code=ts.transpile([part('const HIDDEN_STOP_LAYER_HINT=','function stationPlacementHint('),...fn,visibleLayerControl.toString(),dock,dockButtons,'globalThis.editDock=[stopBtn,trackBtn];',resume,discard,picker,optionsClick,'const c={hasUnfinishedTrack:cityHasUnfinishedTrack,openBuild:()=>setLeftPanelMode("construction")};',
        citySetup,buildDockSetup,closeBinding,exportBinding,'globalThis.cityWitness={city,dialog};',shortcuts,
        'globalThis.actions={useTool,onMapClick,dismissInspector,setLeftPanelMode,undo:handleUndoPointClick,clear:handleCancelDrawClick,show:showPanel,enterRemove:()=>setMode(mode==="delete"?"none":"delete")};'].join('\n'),
        {target:ts.ScriptTarget.ES2022});
    vm.runInNewContext(code,ctx);
    const api=ctx.actions,[mountedStop,mountedTrack]=ctx.editDock;
    rootUI.children.set('button[data-dock-tool="draw-track"]',mountedTrack);
    rootUI.querySelectorAll=q=>q==='[data-dock-tool]'?[mountedStop,mountedTrack]:[];
    mountedTrack.tag='button';
    return {ctx,api,commands,writes,mapSources,focusLog,downloads,exportNotice,
        build(){const node=rootUI.querySelector('#ac-build');node.focus();node.onclick();},
        followBuild(){const node=rootUI.querySelector('#ac-build');if(active===node)node.onclick();},
        buildFocus:()=>rootUI.querySelector('#ac-build').focusOptions,
        export(){exportLayout.focus();exportLayout.onclick();},
        close({detail=0,trusted=true,pressed=true,wrongTarget=false,outside=false,modal=false,sourceRetired=false,escape=false}={}){
            if(outside)external.focus();else closePanel.focus();
            if(sourceRetired)closePanel.isConnected=false;
            if(modal)modalOn=true;
            if(detail&&pressed)closePanel.onpointerdown();
            onClose=true;
            if(escape)document.keys({key:'Escape',isTrusted:true,target:active,preventDefault(){}});
            else closePanel.onclick({isTrusted:trusted,detail,currentTarget:wrongTarget?external:closePanel});
            onClose=false;
        },stop:mountedStop,track:mountedTrack,editDock:ctx.editDock,
        repeatCurrent(key){
            const target=active,event={key,repeat:true,isTrusted:true,target,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
            document.keys(event);
            // Model an already-delivered follow-on click only; browser repeat generation is not asserted.
            if(!event.defaultPrevented&&target?.tag==='button'&&[optionsTrigger,mountedTrack].includes(target)&&target.visible())
                target.onclick?.({isTrusted:true,detail:0,currentTarget:target});
        },
        press(key){
            surface.focus();
            const event={key,isTrusted:true,target:surface,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
            document.keys(event);return event.defaultPrevented;
        },
        click(coords,hitId){hit=hitId??null;api.onMapClick({point:ctx.map.project(coords),lngLat:{lng:coords[0],lat:coords[1]}});hit=null;},
        resume(input){
            if(input)(resumeCase.outsideBefore?external:pauseResume).focus();
            if(resumeCase.missingOptions)mapActions.children.delete('[data-map-options]');
            onResume=true;
            pauseResume.onclick(input?{...input,currentTarget:resumeCase.wrongTarget?external:pauseResume}:undefined);
            onResume=false;
        }, discard:()=>discardBtn.onclick(),arm:index=>{handlePicker.value=String(index);handlePicker.onchange();},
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


for(const [city,pack] of [['bangkok',blueCorridorLayout()],['new-york',nycCorridorLayout()]]){
    test(city+' City warning follows the current active or parked draft without changing links, focus or saves',()=>{
        for(const width of [320,390,1120]){
            const f=app(width,{city});
            f.ctx.lines.features=pack.lines;f.ctx.stations.features=pack.stations;
            f.api.useTool('draw-track');
            const baseline={layout:JSON.stringify([f.ctx.lines,f.ctx.stations]),writes:f.writes.length,commands:f.commands.length,budget:f.budget()};
            const rows=modal=>[...modal.querySelector('.ac-cities').children.values()];
            const check=(expected,close)=>{
                const before=f.draft(),parked=f.ctx.blueprintMemory.summary,mode=f.ctx.mode,open=f.ctx.panelOpen;
                const modal=f.openCity(),notice=modal.querySelector('#ac-city-unfinished');
                assert.equal(modal.open,true);
                assert.equal(f.focus(),'Close city selector');
                assert.equal(notice.hidden,!expected);
                assert.equal(modal.attrs['aria-describedby'],expected?notice.id:undefined);
                assert.match(modal.innerHTML,/Switching cities in this tab won’t save unfinished track or its edit history\./);
                const [stay,other]=[rows(modal).find(n=>n.tag==='button'),rows(modal).find(n=>n.tag==='a')];
                assert.equal(stay.attrs['aria-current'],'location');
                assert.equal(stay.href,undefined);
                assert.equal(other.href,city==='bangkok'?'?city=new-york':'?city=bangkok');
                assert.equal(other.onclick,undefined,'no intervention in the normal other-city link');
                if(close==='escape')assert.equal(f.modalEscape(modal),false);
                else{stay.focus();stay.onclick();}
                assert.equal(modal.open,false);
                assert.equal(f.focus(),'button','the original City trigger still owns return focus');
                assert.equal(f.ctx.mode,mode);assert.equal(f.ctx.panelOpen,open);
                assert.deepEqual(f.draft(),before);assert.deepEqual(f.ctx.blueprintMemory.summary,parked);
                assert.equal(f.writes.length,baseline.writes);assert.equal(f.commands.length,baseline.commands);
                assert.equal(JSON.stringify([f.ctx.lines,f.ctx.stations]),baseline.layout);assert.equal(f.budget(),baseline.budget);
            };
            check(false,'stay');
            for(const stop of pack.stations.slice(1,3))f.click(stop.geometry.coordinates);
            assert.equal(f.draft().points.length,2);
            check(true,'escape');
            f.api.undo();f.api.undo();
            assert.equal(f.draft().points.length,0);assert.equal(f.draft().redo.length,2);
            check(true,'stay');
            f.api.setLeftPanelMode('route-details');
            assert.equal(f.ctx.mode,'none');
            assert.deepEqual(f.ctx.blueprintMemory.summary,{points:0,canUndo:false,canRedo:true});
            check(true,'stay');
            f.api.useTool('draw-track');f.discard();
            assert.equal(f.ctx.blueprintMemory.summary,null);
            check(false,'escape');
        }
    });
}

function authoredTown(width,city,career=false,resumeCase={}){
    const f=app(width,{city,career,resumeCase}),pack=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    f.ctx.lines.features=pack.lines;f.ctx.stations.features=pack.stations;
    f.api.useTool('draw-track');
    for(const station of pack.stations.slice(0,3))f.click(station.geometry.coordinates,station.id);
    f.api.undo();f.arm(1);
    const before=f.draft();
    assert.equal(before.points.length,2);assert.equal(before.redo.length,1);assert.equal(before.move,1);
    f.api.setLeftPanelMode('route-details');
    f.api.useTool('draw-track');
    assert.equal(f.focus(),'Resume track');
    return {f,before};
}

for(const city of ['bangkok','new-york'])for(const width of [390,768,900,901,1120])for(const career of [false,true]){
    test(`keyboard Resume uses the safe existing action: ${city}, ${width}px, ${career?'Career':'Sandbox'}`,()=>{
        const {f,before}=authoredTown(width,city,career),budget=f.budget();
        f.resume({isTrusted:true,detail:0});
        assert.equal(f.focus(),width<901?'Options':'Elevation option');
        assert.deepEqual(f.draft(),before);
        if(width<901){
            assert.equal(f.ctx.panelOpen,false);
            f.repeatCurrent(career?' ':'Enter');
            assert.equal(f.focus(),'Track options');
            assert.equal(f.ctx.panelOpen,true);
            f.repeatCurrent('Enter');
            f.repeatCurrent(' ');
        }
        assert.equal(f.ctx.mode,'draw-track');
        assert.deepEqual(f.draft(),before);
        assert.equal(f.budget(),budget);
        assert.deepEqual([f.commands,f.writes],[[],[]]);
    });
}

test('compact Resume retains pointer/protected behavior and skips the handoff when ownership is lost',()=>{
    const keyboard={isTrusted:true,detail:0};
    for(const flag of ['outsideBefore','outsideAfter','wrongTarget','unready','unreadyAfter','replaceMap','replaceOptions',
        'detachOptions','detachOpener','missingOptions','newSource','hiddenOptions','modal','lateModal']){
        const {f,before}=authoredTown(390,'bangkok',false,{[flag]:true});
        f.resume(keyboard);
        assert.notEqual(f.focus(),'Track',flag);
        assert.notEqual(f.focus(),'Options',flag);
        if(flag.startsWith('outside'))assert.equal(f.focus(),'Layers',flag);
        assert.deepEqual(f.draft(),before);
        assert.deepEqual([f.commands,f.writes],[[],[]],flag);
    }
    const pointer=authoredTown(390,'bangkok');
    pointer.f.resume({isTrusted:true,detail:1});
    assert.equal(pointer.f.focus(),'Track');
    assert.deepEqual(pointer.f.draft(),pointer.before);
    const rush=authoredTown(390,'bangkok',false,{rush:true});
    rush.f.resume(keyboard);
    assert.equal(rush.f.focus(),'Track');
    assert.deepEqual(rush.f.draft(),rush.before);
    const arl=app(390,{historical:true});
    arl.resume(keyboard);
    assert.equal(arl.ctx.mode,'none');
    assert.equal(arl.focus(),'Track','retains the unmounted ARL binding behavior for direct invocation');
});


function earlierChoice(f,{current}={}){
    const layouts=blueCorridorLayout(),values=new Map(),writes=[],reads=[],reloads=[];
    const legacy=JSON.stringify({version:2,network:{
        lines:{type:'FeatureCollection',features:layouts.lines},
        stations:{type:'FeatureCollection',features:layouts.stations}
    },checkpoint:{elapsed:25680,budget:4_975_002_770.14}});
    values.set(SECOND_EDITION_KEY,legacy);
    if(current)values.set(DRAFT_KEY,JSON.stringify({version:2,savedAt:400,layout:current,progress:{simTime:25200,budget:5e9}}));
    const storage={getItem(key){reads.push(key);return values.get(key)??null;},setItem(key,raw){values.set(key,raw);writes.push(key);}};
    const guard=createDraftWriteGuard(storage);
    const adopted=guard.load();
    assert.equal(Boolean(adopted),Boolean(current));
    if(adopted){
        f.ctx.lines.features=adopted.layout.lines;
        f.ctx.stations.features=adopted.layout.stations;
        f.ctx.nextStationId=adopted.layout.stations.length+1;
        f.ctx.storeLayout=()=>guard.save(()=>({lines:f.ctx.lines.features,stations:f.ctx.stations.features}),f.ctx.simulationProgress);
    }
    let card;
    const original=f.ctx.document.createElement;
    f.ctx.document.createElement=tag=>{
        if(tag!=='details')return original(tag);
        const node=original(tag);
        node.children.set('p',original('p'));node.children.set('button',original('button'));
        node.children.get('button').textContent='Use earlier network';
        return node;
    };
    const location={search:'?city=bangkok&continue&map=simple',reload(){reloads.push('older network');}};
    Object.assign(f.ctx,{localStorage:storage,location,window:{location},URLSearchParams,Error,loadDraft,readSecondEdition,
        draftWriteGuard:guard,INITIAL_PROGRESS,DRAFT_KEY,SECOND_EDITION_KEY,MIGRATION_KEY,
        simulationProgress:adopted?.progress??{...INITIAL_PROGRESS},isPlaying:false,draftStatus:{before(n){card=n;}}});
    vm.runInContext(ts.transpile(get('offerEditionMigration'),{target:ts.ScriptTarget.ES2022}),f.ctx);
    f.ctx.offerEditionMigration();
    assert.equal(card.open,true);
    return {values,writes,reads,reloads,legacy,button:card.querySelector('button'),info:card.querySelector('p'),storage};
}

test('Use earlier network waits for an active Redo-only Track draft and lets its real Redo remain usable',()=>{
    const f=app(1120,{city:'bangkok'}),migration=earlierChoice(f),a=blueCorridorLayout().stations.slice(0,2).map(s=>s.geometry.coordinates);
    f.api.show(true);f.api.useTool('draw-track');
    for(const point of a)f.click(point);
    f.api.undo();f.api.undo();
    const draft=f.draft();
    assert.equal(f.ctx.mode,'draw-track');assert.deepEqual(draft.points,[]);assert.equal(draft.redo.length,2);
    assert.equal(f.ctx.blueprintMemory.summary,null);
    migration.button.onclick();
    assert.equal(migration.button.textContent,'Confirm switch');
    assert.match(migration.info.textContent,/unfinished drawings are not included/);
    assert.deepEqual(f.draft(),draft);assert.equal(f.budget(),5e9);assert.deepEqual(f.commands,[]);
    assert.deepEqual(migration.writes,[]);assert.deepEqual(migration.reloads,[]);
    assert.equal(migration.values.has(DRAFT_KEY),false);assert.equal(migration.values.has(MIGRATION_KEY),false);
    assert.equal(migration.values.get(SECOND_EDITION_KEY),migration.legacy);
    f.ctx.handleRedoPointClick();assert.deepEqual(f.draft().points,[a[0]]);
    assert.deepEqual(migration.writes,[]);
    migration.button.onclick();
    assert.deepEqual(migration.writes,[DRAFT_KEY,MIGRATION_KEY]);
    assert.deepEqual(migration.reloads,['older network']);
    assert.equal(f.ctx.suppressSave,true);assert.deepEqual(f.commands,[]);
    assert.equal(migration.values.get(SECOND_EDITION_KEY),migration.legacy);
    assert.deepEqual(loadDraft(migration.storage).progress,{simTime:25680,budget:4_975_002_770.14});
});

test('earlier network still opens in one step for pristine work but asks before active points or a parked Redo-only draft',()=>{
    for(const kind of ['pristine','active','parked']){
        const f=app(1120,{city:'bangkok'}),migration=earlierChoice(f);
        if(kind!=='pristine'){
            f.api.show(true);f.api.useTool('draw-track');f.click(blueCorridorLayout().stations[0].geometry.coordinates);
            if(kind==='parked'){
                f.api.undo();f.api.setLeftPanelMode('route-details');
                assert.equal(f.ctx.blueprintMemory.summary.canRedo,true);
            }
        }
        migration.button.onclick();
        if(kind==='pristine'){
            assert.deepEqual(migration.writes,[DRAFT_KEY,MIGRATION_KEY]);assert.equal(migration.reloads.length,1);
        }else{
            assert.equal(migration.button.textContent,'Confirm switch');
            assert.deepEqual(migration.writes,[]);assert.deepEqual(migration.reloads,[]);
        }
        assert.equal(migration.values.get(SECOND_EDITION_KEY),migration.legacy);
    }
});


test('a completed legacy switch keeps its receipt and retires the same control even if reload does not replace the page',()=>{
    for(const outcome of ['denied','returned','newer peer']){
        const f=app(1120,{city:'bangkok'}),m=earlierChoice(f);
        f.ctx.window.location.reload=()=>{
            m.reloads.push(outcome);
            if(outcome!=='returned')throw Error('synthetic reload denial');
        };
        m.button.focus();
        const activate=detail=>m.button.onclick({isTrusted:true,detail,currentTarget:m.button});
        activate(0);
        const applied=m.values.get(DRAFT_KEY);
        assert.equal(m.button.textContent,'Earlier network saved');
        assert.equal(m.button.attrs['aria-disabled'],'true');assert.equal(f.ctx.document.activeElement,m.button);
        const receipt=m.info.textContent;assert.match(receipt,/Earlier layout saved.*open the current save/);
        assert.deepEqual(m.writes,[DRAFT_KEY,MIGRATION_KEY]);assert.deepEqual(m.reloads,[outcome]);
        let kept=applied;
        if(outcome==='newer peer'){
            const remote=JSON.parse(applied);remote.progress.budget-=10;
            kept=JSON.stringify(remote);m.values.set(DRAFT_KEY,kept);
        }
        const observed=m.reads.length;
        activate(1);activate(0);activate(1);
        assert.equal(m.info.textContent,receipt);assert.equal(m.reads.length,observed);
        assert.deepEqual(m.writes,[DRAFT_KEY,MIGRATION_KEY]);assert.deepEqual(m.reloads,[outcome]);
        assert.equal(m.values.has('bangkok-transit.pre-consolidation.v1'),false);
        assert.equal(m.values.get(DRAFT_KEY),kept);assert.equal(m.values.get(SECOND_EDITION_KEY),m.legacy);
        assert.equal(f.ctx.suppressSave,true);assert.equal(f.ctx.document.activeElement,m.button);
        assert.deepEqual(f.commands,[]);assert.equal(f.budget(),5e9);
    }
});

test('a real failed current-draft write leaves the same Use earlier network step retryable',()=>{
    for(const blocked of [DRAFT_KEY,MIGRATION_KEY]){
        const f=app(1120,{city:'bangkok'}),m=earlierChoice(f);
        const accept=m.storage.setItem;
        m.storage.setItem=(key,raw)=>{
            if(key===blocked)throw Error('synthetic quota failure');
            accept(key,raw);
        };
        m.button.focus();m.button.onclick();
        if(blocked===DRAFT_KEY){
            assert.match(m.info.textContent,/quota failure/);
            assert.equal(m.button.attrs['aria-disabled'],undefined);assert.equal(f.ctx.suppressSave,false);
            assert.deepEqual(m.writes,[]);assert.deepEqual(m.reloads,[]);
            assert.equal(m.values.has(DRAFT_KEY),false);assert.equal(m.values.has(MIGRATION_KEY),false);
            m.storage.setItem=accept;m.button.onclick();
            assert.deepEqual(m.writes,[DRAFT_KEY,MIGRATION_KEY]);
        }else{
            // A marker error does not undo an already accepted canonical write.
            assert.deepEqual(m.writes,[DRAFT_KEY]);
            assert.equal(m.values.has(MIGRATION_KEY),false);
            m.storage.setItem=accept;m.button.onclick();
            assert.deepEqual(m.writes,[DRAFT_KEY],'repeated native activation cannot retry the committed write');
        }
        assert.deepEqual(m.reloads,['older network']);
        assert.equal(m.button.attrs['aria-disabled'],'true');assert.equal(f.ctx.document.activeElement,m.button);
        assert.equal(m.values.get(SECOND_EDITION_KEY),m.legacy);
        assert.equal(f.ctx.suppressSave,true);
    }
});

for(const city of ['bangkok','new-york'])test(city+' compact Build Close returns a keyboard owner to the safe Build dock after export',()=>{
    for(const [width,career,redoes] of [[320,false,1],[390,false,3],[700,true,1],[700,false,3],[701,true,3],[1120,false,1]]){
        const f=app(width,{city,career});
        const expected=stageBuildExportDraft(f,city,redoes);
        const before={writes:f.writes.length,commands:f.commands.length,budget:f.budget(),paint:f.mapSources.length};
        f.close();
        assert.equal(f.focus(),width<=700?'Build dock':'BODY');
        if(width<=700)assert.equal(f.buildFocus().preventScroll,true);
        assert.equal(f.ctx.mode,'none');assert.equal(f.ctx.panelOpen,false);
        assert.equal(f.ctx.uiContainer.dataset.panel,'map');
        assert.deepEqual([f.writes.length,f.commands.length,f.budget(),f.mapSources.length],Object.values(before));
        if(width<=700)f.followBuild();else f.build();
        assert.equal(f.ctx.panelOpen,true);assert.equal(f.ctx.mode,'none');
        assert.ok(f.ctx.blueprintMemory.summary.canRedo);
        f.resume();
        assert.deepEqual(f.draft(),expected);
        assert.deepEqual([f.writes.length,f.commands.length,f.budget(),f.downloads.length],[before.writes,before.commands,before.budget,1]);
    }
});
function stageBuildExportDraft(f,city,redoes){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    f.ctx.lines.features=layout.lines;f.ctx.stations.features=layout.stations;f.ctx.stationsToggle.checked=true;
    f.build();f.api.useTool('draw-track');
    const anchors=layout.stations.slice(0,3).map(s=>s.geometry.coordinates);
    for(const at of anchors)f.click(at);
    for(let i=0;i<redoes;i++)f.api.undo();
    if(redoes===1)f.arm(1);
    const before=f.draft();assert.deepEqual(before.points,anchors.slice(0,3-redoes));assert.equal(before.redo.length,redoes);
    f.api.setLeftPanelMode('route-details');f.build();
    assert.equal(f.ctx.mode,'none');assert.equal(f.ctx.panelOpen,true);
    assert.equal(f.ctx.blueprintMemory.summary.points,3-redoes);
    assert.equal(f.ctx.blueprintMemory.summary.canRedo,true);
    f.export();
    assert.equal(f.focus(),'Export layout');
    assert.equal(f.downloads.length,1);
    assert.equal(f.downloads[0].download,'Metro-Atlas-'+city+'-scenario.json');
    assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),layout);
    assert.match(f.exportNotice.textContent,/not balance or clock/);
    return before;
}

test('compact Build Close leaves pointer, Escape, protected, active Track and stale/current outside focus paths alone',()=>{
    const variants=[
        [{},{detail:1},'BODY'],
        [{},{detail:1,pressed:false},'Close inspector',true],
        [{},{trusted:false},'BODY'],
        [{},{wrongTarget:true},'BODY'],
        [{},{outside:true},'Layers'],
        [{},{escape:true},'BODY'],
        [{},{modal:true},'BODY'],
        [{},{sourceRetired:true},'BODY'],
        [{outsideAfter:true},{},'Layers'],
        [{sameIdReplacement:true},{},'BODY'],
        [{hiddenBuild:true},{},'BODY'],
        [{invisibleBuild:true},{},'BODY'],
        [{disabledBuild:true},{},'BODY'],
        [{lateModal:true},{},'BODY'],
        [{retireInspector:true},{},'BODY'],
        [{terminal:true},{},'BODY'],
    ];
    for(const city of ['bangkok','new-york'])for(const [closeCase,event,after,stillOpen=false] of variants){
        const f=app(390,{city,closeCase});
        stageBuildExportDraft(f,city,3);
        const before=JSON.stringify(f.ctx.blueprintMemory.summary);
        f.close(event);
        assert.equal(f.focus(),after,JSON.stringify({city,closeCase,event}));
        assert.equal(f.ctx.panelOpen,stillOpen);
        assert.equal(JSON.stringify(f.ctx.blueprintMemory.summary),before);
        assert.deepEqual([f.writes.length,f.commands.length,f.downloads.length],[0,0,1]);
    }
    for(const [historical,rush] of [[true,false],[false,true]]){
        const f=app(390,{historical,resumeCase:{rush}});
        f.build();f.close();
        assert.equal(f.focus(),'BODY');assert.equal(f.ctx.panelOpen,false);
    }
    const active=app(390);
    const layout=blueCorridorLayout();
    active.ctx.lines.features=layout.lines;active.ctx.stations.features=layout.stations;
    active.build();active.api.useTool('draw-track');
    for(const stop of layout.stations.slice(0,3))active.click(stop.geometry.coordinates);
    active.api.undo();active.api.show(true);const before=active.draft();
    active.close();
    assert.equal(active.focus(),'Options');
    assert.equal(active.ctx.mode,'draw-track');assert.deepEqual(active.draft(),before);
    assert.deepEqual([active.writes.length,active.commands.length,active.downloads.length],[0,0,0]);
});

test('legacy switch asks again after a paid station reaches the owned save but not the reserved archive',()=>{
    const f=app(1120,{city:'bangkok'}),flow=earlierChoice(f,{current:blueCorridorLayout()});
    const backup='bangkok-transit.pre-consolidation.v1',opening=flow.values.get(DRAFT_KEY);
    flow.values.set(backup,opening);
    flow.button.onclick();
    assert.equal(flow.button.textContent,'Confirm switch');
    f.api.useTool('place-station');f.click([100.5135,13.74]);
    assert.deepEqual(f.commands.map(m=>m.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
    assert.equal(f.budget(),4_975_000_000);
    const built=flow.values.get(DRAFT_KEY);
    assert.equal(loadDraft(flow.storage).layout.stations.length,7);
    flow.writes.length=0;
    flow.button.onclick();
    assert.match(flow.info.textContent,/saved layout changed.*confirming again/);
    assert.equal(flow.values.get(DRAFT_KEY),built);
    assert.equal(flow.values.get(backup),opening);
    assert.deepEqual(flow.writes,[]);assert.deepEqual(flow.reloads,[]);
    flow.button.onclick();
    assert.deepEqual(flow.writes,[DRAFT_KEY,MIGRATION_KEY]);assert.equal(flow.reloads.length,1);
    assert.equal(flow.values.get(backup),opening);
    assert.equal(f.commands.length,2);
});

test('legacy switch retains existing consent for a clock, fare, unsaved build or currently recoverable topology',()=>{
    for(const kind of ['no archive','matching topology archive','only clock and fare','unchanged rebuilt topology','unsaved local build']){
        const f=app(1120,{city:'bangkok'}),flow=earlierChoice(f,{current:blueCorridorLayout()});
        const backup='bangkok-transit.pre-consolidation.v1',initial=flow.values.get(DRAFT_KEY);
        if(kind!=='no archive')flow.values.set(backup,initial);
        flow.button.onclick();
        if(kind==='only clock and fare'){
            f.ctx.simulationProgress={simTime:25212,budget:4_999_999_992,fareCents:240};
            f.ctx.storeLayout();
        }else if(kind==='unchanged rebuilt topology'){
            f.ctx.updateSimulationNetwork(true,false);
        }else{
            if(kind==='unsaved local build'){
                const set=flow.storage.setItem;
                flow.storage.setItem=(key,raw)=>{if(key===DRAFT_KEY)throw Error('synthetic quota');set(key,raw);};
                const save=f.ctx.storeLayout;
                f.ctx.storeLayout=()=>{try{return save();}catch{return {kind:'unavailable'};}};
                f.api.useTool('place-station');f.click([100.5135,13.74]);
                flow.storage.setItem=set;
                assert.equal(flow.values.get(DRAFT_KEY),initial);
            }else{
                f.api.useTool('place-station');f.click([100.5135,13.74]);
                if(kind==='matching topology archive'){
                    const same=JSON.parse(flow.values.get(DRAFT_KEY));
                    same.savedAt--;same.progress.simTime--;
                    flow.values.set(backup,JSON.stringify(same));
                }
            }
        }
        const latest=flow.values.get(DRAFT_KEY),reserved=flow.values.get(backup);
        flow.writes.length=0;
        flow.button.onclick();
        assert.equal(flow.reloads.length,1,kind);
        assert.deepEqual(flow.writes,kind==='no archive'?[backup,DRAFT_KEY,MIGRATION_KEY]:[DRAFT_KEY,MIGRATION_KEY]);
        assert.equal(flow.values.get(backup),kind==='no archive'?latest:reserved);
    }
});

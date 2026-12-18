import {STATION_BUILD_COST} from '../career-stop-command.ts';
/** Actual app event handlers and geometry, disposable DOM/store/simulation-message adapter only. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import maplibregl from 'maplibre-gl';
import vm from 'node:vm';
import {visibleLayerControl as layerVisible} from '../layers-focus.ts';
import {manualSaveKey} from '../save-shortcut.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8'),app=read('index.tsx'),renderer=read('schematic-map.ts'),css=read('index.css');
const slots=[];
for(const career of [false,true]){
    const search='?city=bangkok&map=simple'+(career?'&rules=career':'');
    const original=globalThis.window,originalLocation=globalThis.location;
    try{
        globalThis.window={location:{search},localStorage:{getItem:()=>null,setItem(){}}};globalThis.location=globalThis.window.location;
        slots.push(await import('../scenario-storage.ts?practice='+career));
    }finally{
        if(original===undefined)delete globalThis.window;else globalThis.window=original;
        if(originalLocation===undefined)delete globalThis.location;else globalThis.location=originalLocation;
    }
}
const {CityCamera,fitGroundBox}=await import('../city-camera.ts');
const {CITY_PROFILES}=await import('../city-profile.ts');
const {schematicScaleForZoom}=await import('../map-handoff.ts');
const {editTrackDraft}=await import('../track-blueprint.ts');
const part=(s,a,b)=>{const i=s.indexOf(a),k=s.indexOf(b,i+a.length);assert.ok(i>=0&&k>i,a);return s.slice(i,k);};
const keyStart=app.indexOf("    document.addEventListener('keydown'",app.indexOf('renderJourneyPlannerPanel(); // Initial render'));
const keyEnd=app.indexOf('\n    });',keyStart);
assert.ok(keyStart>0&&keyEnd>keyStart);
const appKeyboard=app.slice(keyStart,keyEnd+'\n    });'.length);
const src=ts.transpile([
    'let ordinaryResetComplete=false,careerStopRequest=0,pendingCareerStop,pendingCareerTrack;',
    `const CAREER_STOP_PENDING='Checking construction funds for this station…';`,
    part(app,'const PRACTICE_SITES =','let demoButton:'),
    `const STATION_BUILD_COST=${STATION_BUILD_COST};`,
    part(app,'function storeLayout(', 'let pendingSandboxFare'),
    part(app,'function payForConstruction(', 'const BANGKOK_STARTER_SAVE_CONFLICT='),
    part(app,'function updateSimulationNetwork(', 'function renderBlueprintMemory('),
    part(app,'function showPanel(', 'function selectStationForInspection('),
    part(app,'function canTransferCanvasFocus(', 'function rememberRetiringCanvasFocus('),
    part(app,'function setLeftPanelMode(', 'function handleFinishLineClick('),
    part(app,'function onMapClick(', 'function showApiConfigPanel('),
    part(app,"    document.getElementById('set-origin-btn').onclick=", '    const clear=container.querySelector'),
    part(app,"    practiceButton.addEventListener('click', togglePracticeSites);", '    if(!RUSH_MODE&&!ARL_MODE)constructionPanel.appendChild'),
    layerVisible.toString(),appKeyboard,
    'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    `class SchematicMap {
      camera=new CityCamera();center=[...CITY.center];scale=CITY.scale;scaleMin=1700;scaleMax=370000;
      pitch=0;bearing=0;routeFitTerminals=null;markers=new Map();canvas=makeCanvas();source={};
      host={append:el=>{el.isConnected=true;mounts.push(el)}};
      draw(){};getCanvas(){return this.canvas;}getSource(){return sourceReady?this.source:undefined}getLayer(){return true}
      constructor(){this.syncCamera();
    `,
    part(renderer,"        this.canvas.addEventListener('keydown'","        this.canvas.addEventListener('pointerup'"),'}',
    part(renderer,'    private syncCamera(){','    unproject('),
    part(renderer,'    setSceneView(v:', '    setCityBuildings('),
    part(renderer,'    private paddedFitRect(', '    private compactServiceCameraBlocker('),
    part(renderer,'    fitBounds(', '    addSource('),'}',
    'map=new SchematicMap();',
    'globalThis.read=()=>({mode,panelOpen,leftPanelMode,progress:simulationProgress,origin:journeyOrigin,dest:journeyDestination,points:drawingLinePoints,stations:stations.features.length,revision:simulationRevision,entries:[...map.markers].map(([el,coord])=>({el,coord,point:map.project(coord)}))});',
    'globalThis.hit=onMapClick;globalThis.arm=setMode;globalThis.workspace=setLeftPanelMode;globalThis.retire=()=>{map=new SchematicMap()};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function replay(action,career,width,height,keyboard,scenario={}){
    const opening=action==='open';
    const saves=slots[Number(career)];
    assert.equal(saves.DRAFT_KEY,career?'metro-atlas.bangkok.career.v1':saves.SANDBOX_DRAFT_KEY);
    const writes=[],debits=[],worker=[],mounts=[],sources=[],nodes=new Map(),noop=()=>{},ledger=new Map(),focus=[],keys=new Map();
    let ctx,modal=!!scenario.modal;
    const body={label:'BODY'},doc={activeElement:body,body,hasFocus:()=>!scenario.unfocused,
        visibilityState:scenario.unfocused?'hidden':'visible',querySelector:()=>modal?body:null,
        addEventListener:(type,listener)=>keys.set(type,listener)};
    function visible(el){return el.isConnected&&!el.hidden&&!el.inert&&!el.disabled&&(!el.parent||visible(el.parent));}
    class Element{
        attributes={};style={};dataset={};classList={toggle(){},add(){}};isConnected=true;inert=false;tabIndex=0;
        constructor(label='practice pin'){this.label=label;}
        setAttribute(k,v){this.attributes[k]=v;}
        addEventListener(k,fn){this[k]=fn;}
        querySelector(){return null;}
        remove(){this.isConnected=false;}
        getClientRects(){return visible(this)?[{width:44,height:44}]:[];}
        closest(selector){return selector==='[hidden],[inert]'&&!visible(this)?this:null;}
        focus(options){if(visible(this)){doc.activeElement=this;focus.push([this.label,options?.preventScroll??false]);}}
    }
    const mk=()=>new Element(),element=id=>{
        if(!nodes.has(id))nodes.set(id,new Element(id));
        return nodes.get(id);
    };
    const makeCanvas=()=>Object.assign(new Element('map canvas'),{clientWidth:width,clientHeight:height,
        getBoundingClientRect:()=>({left:0,top:0,width,height,right:width,bottom:height})});
    const leftPanelContainer=new Element('Build panel'),extern=new Element('Layers');
    const uiContainer=Object.assign(new Element('game UI'),{dataset:{panel:'open',mapReady:scenario.unready?'false':'true'}});
    Object.defineProperty(leftPanelContainer,'hidden',{
        get(){return this.hiddenNow??false;},
        set(yes){
            this.hiddenNow=yes;
            if(yes&&doc.activeElement===element('practice'))doc.activeElement=body;
            if(yes&&scenario.afterFocus)extern.focus();
            if(yes&&scenario.lateModal)modal=true;
        },
    });
    element('practice').parent=leftPanelContainer;
    if(scenario.hiddenSource)element('practice').hidden=true;
    if(scenario.disabled)element('practice').disabled=true;
    if(scenario.closed)leftPanelContainer.hidden=leftPanelContainer.inert=true;
    doc.createElement=mk;doc.getElementById=element;
    const city=scenario.nyc?CITY_PROFILES['new-york']:CITY_PROFILES.bangkok;
    const store={getItem:k=>ledger.get(k)??null,setItem(k,v){writes.push(k);ledger.set(k,v)}};
    const current=saves.createDraftWriteGuard(store);current.load();
    let canvasRef,ownerRef;
    const adapter={...maplibregl,Marker:class{
        constructor({element}){this.node=element;}
        setLngLat(coord){this.coord=coord;return this;}
        addTo(owner){return owner.markerOnFixture(this.node,this.coord);}
    }};
    ctx={...saves,map:null,CityCamera,fitGroundBox,schematicScaleForZoom,CITY:city,
        maplibregl:adapter,matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:q==='(min-width:901px)'?width>=901:false}),
        width,height,mounts,makeCanvas,sourceReady:!scenario.noSource,document:doc,Element,uiContainer,manualSaveKey,
        requestAnimationFrame:noop,closeMapLayers:noop,eraseCohortOverlay:noop,updateRidershipVisibility:noop,draftOptionsOpen:()=>false,
        HTMLButtonElement:Element,
        getComputedStyle:node=>({visibility:node.style.visibility??'visible'}),
        draftWriteGuard:current,draftStatus:{textContent:''},
        localStorage:store,suppressSave:false,lastProgressSave:0,lastSavedTimestamp:0,savedMinute:-1,
        practiceButton:element('practice'),constructionBtn:mk(),plannerBtn:mk(),analyticsBtn:mk(),buildTrackBtn:mk(),buildStationBtn:mk(),deleteBtn:mk(),
        constructionPanel:mk(),journeyPlannerPanel:mk(),routeDetailsPanel:mk(),demandDetailsPanel:mk(),stationDetailsPanel:mk(),leftPanelContainer,
        blueCorridorError:mk(),mapHint:Object.assign(mk(),{dataset:{}}),modeHint:mk(),mode:scenario.armed?'draw-track':'none',ARL_MODE:!!scenario.arl,RUSH_MODE:!!scenario.rush,rushResetErased:false,CAREER_MODE:career,NYC_MODE:!!scenario.nyc,
        updateDraftOptionsToggle:noop,updateDrawingUIState:noop,clearStationService:()=>false,clearStationHover(){
            if(scenario.retired)ctx.retire();
            if(scenario.canvasChanged)ownerRef.canvas=makeCanvas();
            if(scenario.sourceChanged)ownerRef.source={};
            if(scenario.unreadyAfter)uiContainer.dataset.mapReady='false';
            if(scenario.hiddenCanvas)canvasRef.style.visibility='hidden';
            if(scenario.unfocusable)canvasRef.tabIndex=-1;
            if(scenario.cancel)for(const marker of mounts)marker.remove();
        },
        selectStationForInspection:noop,setSelectedLine:noop,renderRouteDetailsPanel:noop,
        pendingDemandTap:null,modeHint:mk(),onPlay:noop,updateProgressDisplay:noop,formatCurrency:String,formatLedger:String,
        simulationProgress:{simTime:25200,budget:5e9,fareCents:120},simulationRevision:0,lines:{features:[]},stations:{features:[]},
        selectedLineId:null,selectedStationId:null,nextStationId:1,drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        panelOpen:!scenario.closed,leftPanelMode:'construction',costDisplay:null,
        blueprintMemory:{summary:scenario.parked?{pointCount:2}:null,suspend:noop,discard:noop},isPlaying:false,
        emptyFareComparison:noop,estimateFare:null,pendingFareReset:undefined,pendingRetainedFare:undefined,
        invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,inspectorWatch:'',watchInspector:noop,renderFirstService:noop,
        replaceStationQueueObservation:noop,stationService:null,stationServiceStop:noop,catchmentDemand:{source:'ready'},
        editTrackDraft,nearestBuildStation:()=>undefined,turfDistance:(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])*100000,refreshDraftEditor:noop,
        resumeTripView:noop,journeyOrigin:null,journeyDestination:null,tripRefreshFocus:false,hideTripMap:noop,
        startNycConstructionSurvey:noop,renderJourneyPlannerPanel:noop,planJourney:()=>{if(ctx.journeyOrigin&&ctx.journeyDestination)worker.push({type:'PLAN_JOURNEY'});},
        removableMapHit:()=>ctx.stations.features.length?{source:'stations',id:ctx.stations.features[0].id}:null,
        updateDataSource:(name,value)=>sources.push([name,value.features.length]),
        simulationWorker:{postMessage:m=>{worker.push(structuredClone(m));if(m.type==='BUILD_INFRASTRUCTURE')debits.push(m.payload.cost);}},
    };
    vm.createContext(ctx);vm.runInContext(src,ctx);
    ownerRef=ctx.map;canvasRef=ownerRef.getCanvas();
    if(scenario.street)ctx.map={
        getSource:ownerRef.getSource.bind(ownerRef),getLayer:ownerRef.getLayer.bind(ownerRef),getCanvas:()=>canvasRef,
        fitBounds:ownerRef.fitBounds.bind(ownerRef),project:ownerRef.project.bind(ownerRef),markers:ownerRef.markers,
        markerOnFixture:ownerRef.addMarker.bind(ownerRef)
    };
    if(scenario.existing){
        for(let i=0;i<scenario.existing;i++)ctx.stations.features.push({type:'Feature',id:i+1,
            geometry:{type:'Point',coordinates:[100.5018+i*.01,13.745]},properties:{id:i+1}});
    }
    if(opening){
        const source=ctx.practiceButton;
        const open=()=>source.click({target:new Element('nested content'),currentTarget:scenario.mismatch?extern:source,
            detail:keyboard?0:1,isTrusted:!scenario.synthetic});
        if(scenario.hide)open();
        doc.activeElement=scenario.beforeOutside?extern:source;
        open();
        const after=ctx.read();
        if(doc.activeElement===canvasRef){
            for(const [key,repeat] of [['Enter',true],['Enter',false],[' ',true],[' ',false]]){
                const event={key,repeat,target:canvasRef,isTrusted:true,defaultPrevented:false,
                    preventDefault(){this.defaultPrevented=true;}};
                canvasRef.keydown(event);
                keys.get('keydown')(event);
                assert.equal(event.defaultPrevented,false);
                assert.equal(doc.activeElement,canvasRef);
            }
        }
        assert.equal(after.stations,scenario.existing??0);
        assert.equal(ctx.read().stations,after.stations);
        assert.equal(ctx.read().progress.budget,5e9);
        assert.deepEqual([worker,debits,writes],[[],[],[]]);
        return {focus,active:doc.activeElement?.label,entries:JSON.parse(JSON.stringify(after.entries.map(row=>[row.coord,row.point]))),
            mode:after.mode,open:after.panelOpen,hidden:leftPanelContainer.hidden,inert:leftPanelContainer.inert,pressed:source.attributes['aria-pressed']};
    }
    ctx.practiceButton.click();assert.equal(ctx.read().mode,'place-station');
    assert.equal(mounts.length,2);
    assert.equal(ctx.practiceButton.attributes['aria-pressed'],'true');
    if(action==='origin'||action==='destination'){
        ctx.workspace('journey-planner');
        element(action==='origin'?'set-origin-btn':'set-dest-btn').onclick();
    }else if(action==='remove')ctx.arm('delete');
    else if(action==='track')ctx.arm('draw-track');
    const before=ctx.read(),[pin]=before.entries,careful=['origin','destination','remove'].includes(action);
    assert.equal(pin.el.type,'button');
    assert.equal(pin.el.isConnected,true);
    assert.equal(pin.el.inert,careful);
    assert.equal(pin.el.attributes['aria-label'],'West practice stop');
    if(width===390)assert.ok(pin.point.x>30&&pin.point.x<width-30&&pin.point.y>140&&pin.point.y<height-200,JSON.stringify(pin.point));
    const calls=[];
    const mockedClick={currentTarget:pin.el,detail:keyboard?0:1,isTrusted:true,stopPropagation(){calls.push('stop');},preventDefault(){calls.push('prevent');}};
    // Call even when native inert would suppress the event. This covers a stale delivered callback.
    pin.el.click(mockedClick);
    if(career&&action==='stop'){
        assert.equal(ctx.read().stations,0);
        const {request,baseRevision,station}=worker.at(-1).payload;
        debits.push(STATION_BUILD_COST);
        ctx.receiveCareerStop(ctx.simulationWorker,{request,baseRevision,stationId:station.id,revision:baseRevision+1,
            result:'accepted',progress:{...before.progress,budget:before.progress.budget-STATION_BUILD_COST}});
    }
    const after=ctx.read();
    if(careful){
        assert.deepEqual(calls,[]);
        assert.equal(after.mode,before.mode);
        assert.equal(after.stations,0);
        assert.equal(after.progress.budget,before.progress.budget);
        assert.equal(after.revision,before.revision);
        assert.equal(after.points.length,0);
        assert.equal(after.origin,null);
        assert.equal(after.dest,null);
        assert.deepEqual(debits,[]);
        assert.deepEqual(worker,[]);
        assert.deepEqual(writes,[]);
        // The old sign doesn't accept a click; the map still uses its ordinary matching tool.
        if(action==='remove'){
            ctx.stations.features.push({type:'Feature',id:29,geometry:{type:'Point',coordinates:[...pin.coord]},properties:{id:29,name:'Ordinary fixture stop',cost:25e6}});
        }
        ctx.hit({point:pin.point,lngLat:{lng:pin.coord[0],lat:pin.coord[1]}});
        const canvas=ctx.read();
        if(action==='remove'){
            assert.equal(canvas.stations,0);
            assert.equal(canvas.mode,'delete');
            assert.equal(pin.el.inert,true);
            assert.deepEqual(worker.map(m=>m.type),['UPDATE_NETWORK']);
            assert.deepEqual(writes,[saves.DRAFT_KEY]);
            ctx.arm('none');
        }else{
            assert.deepEqual([...(action==='origin'?canvas.origin:canvas.dest).coordinates],[...pin.coord]);
            assert.equal(canvas.mode,'none');
            assert.deepEqual(worker,[]);
            assert.deepEqual(writes,[]);
        }
        assert.equal(canvas.progress.budget,before.progress.budget);
        assert.equal(pin.el.inert,false,'normal interactive guide returns when tool is finished');
    }else if(action==='track'){
        assert.deepEqual(calls,['prevent','stop']);
        assert.equal(after.mode,'draw-track');
        assert.equal(after.points.length,1);
        assert.equal(after.stations,0);
        assert.equal(after.progress.budget,before.progress.budget);
        assert.deepEqual(debits,[]);
        assert.deepEqual(writes,[]);
    }else if(action==='stop'){
        assert.deepEqual(calls,['prevent','stop']);
        assert.equal(after.mode,'place-station');
        assert.equal(after.stations,1);
        assert.equal(after.progress.budget,before.progress.budget-25_000_000);
        assert.deepEqual(debits,[25_000_000]);
        assert.deepEqual(worker.map(m=>m.type),career?['BUILD_CAREER_STOP']:['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
        assert.deepEqual(writes,[saves.DRAFT_KEY]);
        // A renderer switch is not authority to replay a construction marker.
        ctx.retire();
        pin.el.click(mockedClick);
        assert.equal(ctx.read().stations,1);
        assert.deepEqual(debits,[25_000_000]);
        assert.deepEqual(writes,[saves.DRAFT_KEY]);
    }
}

test('practice pins remain drawn but are inert and cannot intercept the map while protected',()=>{
    assert.match(css,/\.practice-pin\[inert\]\s*\{[^}]*pointer-events\s*:\s*none/);
    assert.match(css,/\.practice-pin\s*\{[^}]*cursor:pointer/);
});
for(const career of [false,true])for(const [width,height] of [[390,844],[1280,900]]){
    for(const action of ['origin','destination','remove','stop','track'])for(const keyboard of [false,true]){
        test(`BKK ${career?'Career':'Sandbox'} ${width}px ${action} with ${keyboard?'keyboard':'pointer'}`,()=>{
            replay(action,career,width,height,keyboard);
        });
    }
}

for(const career of [false,true])for(const [width,height] of [[390,844],[1280,900]]){
    test(`BKK ${career?'Career':'Sandbox'} ${width}px first practice handoff never activates a paid pin`,()=>{
        const keyboard=replay('open',career,width,height,true),pointer=replay('open',career,width,height,false);
        assert.deepEqual(keyboard.focus,[['map canvas',true]]);
        assert.equal(keyboard.active,'map canvas');
        assert.equal(pointer.active,'BODY');
        assert.deepEqual(pointer.focus,[]);
        assert.equal(keyboard.mode,'place-station');
        assert.equal(keyboard.open,false);
        assert.equal(keyboard.hidden,true);
        assert.equal(keyboard.inert,true);
        assert.equal(keyboard.pressed,'true');
        assert.equal(keyboard.entries.length,2);
        assert.deepEqual(keyboard.entries,pointer.entries,'existing practice fit and markers stay exactly in place');
    });
}

test('one existing stop still yields keyboard map access with no charge, unlike two already built stops',()=>{
    assert.deepEqual(replay('open',false,390,844,true,{existing:1}).focus,[['map canvas',true]]);
    const full=replay('open',false,390,844,true,{existing:2});
    assert.equal(full.active,'practice');
    assert.equal(full.open,true);
    assert.deepEqual(full.focus,[]);
});

test('practice focus never claims a stale, refused, non-ordinary, hidden, or outside action',()=>{
    for(const flag of ['retired','canvasChanged','sourceChanged','unready','unreadyAfter','noSource','cancel','hiddenCanvas',
        'unfocusable','disabled','hiddenSource','modal','lateModal','unfocused','closed','mismatch','synthetic',
        'armed','parked','hide','street','nyc','arl','rush','beforeOutside','afterFocus']){
        const after=replay('open',false,390,844,true,{[flag]:true});
        assert.notEqual(after.active,'map canvas',flag);
        assert.deepEqual(after.focus,flag==='afterFocus'?[['Layers',false]]:[],flag);
        if(flag==='beforeOutside'||flag==='afterFocus')assert.equal(after.active,'Layers',flag);
    }
});

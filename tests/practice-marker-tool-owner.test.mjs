/** Actual app event handlers and geometry, disposable DOM/store/simulation-message adapter only. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import maplibregl from 'maplibre-gl';
import vm from 'node:vm';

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
const src=ts.transpile([
    part(app,'const PRACTICE_SITES =','let demoButton:'),
    app.match(/const STATION_BUILD_COST\s*=[^;]+;/)[0],
    part(app,'function storeLayout(', 'let pendingSandboxFare'),
    part(app,'function payForConstruction(', 'const BANGKOK_STARTER_SAVE_CONFLICT='),
    part(app,'function updateSimulationNetwork(', 'function renderBlueprintMemory('),
    part(app,'function setLeftPanelMode(', 'function handleFinishLineClick('),
    part(app,'function onMapClick(', 'function showApiConfigPanel('),
    part(app,"    document.getElementById('set-origin-btn').onclick=", '    const clear=container.querySelector'),
    part(app,"    practiceButton.addEventListener('click', togglePracticeSites);", '    if(!RUSH_MODE&&!ARL_MODE)constructionPanel.appendChild'),
    'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    `class SchematicMap {
      camera=new CityCamera();center=[...CITY.center];scale=CITY.scale;scaleMin=1700;scaleMax=370000;
      pitch=0;bearing=0;routeFitTerminals=null;markers=new Map();canvas={clientWidth:width,clientHeight:height,style:{}};
      host={append:el=>{el.isConnected=true;mounts.push(el)}};
      draw(){};getCanvas(){return this.canvas;}getSource(){return true}getLayer(){return true}
      constructor(){this.syncCamera()}
    `,
    part(renderer,'    private syncCamera(){','    unproject('),
    part(renderer,'    setSceneView(v:', '    setCityBuildings('),
    part(renderer,'    private paddedFitRect(', '    private compactServiceCameraBlocker('),
    part(renderer,'    fitBounds(', '    addSource('),'}',
    'map=new SchematicMap();',
    'globalThis.read=()=>({mode,panelOpen,leftPanelMode,progress:simulationProgress,origin:journeyOrigin,dest:journeyDestination,points:drawingLinePoints,stations:stations.features.length,revision:simulationRevision,entries:[...map.markers].map(([el,coord])=>({el,coord,point:map.project(coord)}))});',
    'globalThis.hit=onMapClick;globalThis.arm=setMode;globalThis.workspace=setLeftPanelMode;globalThis.retire=()=>{map=new SchematicMap()};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function replay(action,career,width,height,keyboard){
    const saves=slots[Number(career)];
    assert.equal(saves.DRAFT_KEY,career?'metro-atlas.bangkok.career.v1':saves.SANDBOX_DRAFT_KEY);
    const writes=[],debits=[],worker=[],mounts=[],sources=[],nodes=new Map(),noop=()=>{},ledger=new Map();
    const mk=()=>({attributes:{},style:{},classList:{toggle(){},add(){}},isConnected:false,inert:false,
        setAttribute(k,v){this.attributes[k]=v},addEventListener(k,fn){this[k]=fn},
        querySelector:()=>null,remove(){this.isConnected=false}});
    const element=id=>{if(!nodes.has(id))nodes.set(id,mk());return nodes.get(id);};
    const store={getItem:k=>ledger.get(k)??null,setItem(k,v){writes.push(k);ledger.set(k,v)}};
    const current=saves.createDraftWriteGuard(store);current.load();
    const ctx={...saves,map:null,CityCamera,fitGroundBox,schematicScaleForZoom,CITY:CITY_PROFILES.bangkok,
        maplibregl,matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:q==='(min-width:901px)'?width>=901:false}),
        width,height,mounts,document:{createElement:mk,getElementById:element},draftWriteGuard:current,draftStatus:{textContent:''},
        localStorage:store,suppressSave:false,lastProgressSave:0,lastSavedTimestamp:0,savedMinute:-1,
        practiceButton:element('practice'),constructionBtn:mk(),plannerBtn:mk(),analyticsBtn:mk(),buildTrackBtn:mk(),buildStationBtn:mk(),deleteBtn:mk(),
        constructionPanel:mk(),journeyPlannerPanel:mk(),routeDetailsPanel:mk(),demandDetailsPanel:mk(),stationDetailsPanel:mk(),leftPanelContainer:mk(),
        blueCorridorError:mk(),mapHint:mk(),modeHint:mk(),mode:'none',ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:career,NYC_MODE:false,
        updateDraftOptionsToggle:noop,updateDrawingUIState:noop,clearStationService:()=>false,clearStationHover:noop,
        selectStationForInspection:noop,setSelectedLine:noop,renderRouteDetailsPanel:noop,
        pendingDemandTap:null,modeHint:mk(),onPlay:noop,updateProgressDisplay:noop,formatCurrency:String,formatLedger:String,
        simulationProgress:{simTime:25200,budget:5e9,fareCents:120},simulationRevision:0,lines:{features:[]},stations:{features:[]},
        selectedLineId:null,selectedStationId:null,nextStationId:1,drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        panelOpen:true,leftPanelMode:'construction',costDisplay:null,blueprintMemory:{summary:null,suspend:noop,discard:noop},isPlaying:false,
        emptyFareComparison:noop,estimateFare:null,pendingFareReset:undefined,pendingRetainedFare:undefined,
        invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,inspectorWatch:'',watchInspector:noop,renderFirstService:noop,
        replaceStationQueueObservation:noop,stationService:null,stationServiceStop:noop,catchmentDemand:{source:'ready'},
        editTrackDraft,nearestBuildStation:()=>undefined,turfDistance:(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])*100000,refreshDraftEditor:noop,
        showPanel:yes=>{ctx.panelOpen=yes},resumeTripView:noop,journeyOrigin:null,journeyDestination:null,tripRefreshFocus:false,hideTripMap:noop,
        startNycConstructionSurvey:noop,renderJourneyPlannerPanel:noop,planJourney:()=>{if(ctx.journeyOrigin&&ctx.journeyDestination)worker.push({type:'PLAN_JOURNEY'});},
        removableMapHit:()=>ctx.stations.features.length?{source:'stations',id:ctx.stations.features[0].id}:null,
        updateDataSource:(name,value)=>sources.push([name,value.features.length]),
        simulationWorker:{postMessage:m=>{worker.push(structuredClone(m));if(m.type==='BUILD_INFRASTRUCTURE')debits.push(m.payload.cost);}},
    };
    vm.createContext(ctx);vm.runInContext(src,ctx);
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
        assert.deepEqual(worker.map(m=>m.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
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

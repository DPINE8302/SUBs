import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {captureMapView} from '../map-handoff.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function engine(city,layout={lines:[],stations:[]}){
    const pending=new Map(),self={postMessage(m){pending.get(m.type)?.(m.payload);},
        async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));}};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city});send('UPDATE_NETWORK',{revision:1,...layout,persist:false});
    return (type,result,payload)=>new Promise(resolve=>{pending.set(result,resolve);send(type,payload);});
}
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return app.slice(i,j);};
const lifecycle=ts.transpile([
    part('function mapFullWalk(', 'function requestFullWalk('),
    part('function clearDrive(', 'function requestDrive('),
    part('function hideTripMap(', 'function clearJourney('),
    part('function planJourney(', 'function invalidateTrip('),
    part('function resumeTripView(', 'type JourneyFocusMap'),
    part('function showJourneyOnMap(', 'function nearestBuildStation('),
    'function renderJourneyPlannerPanel(){let resultHtml="";const hasBoth=!!journeyOrigin&&!!journeyDestination;',
    part('    if(hasBoth&&journeyResult&&!RUSH_MODE){', '    const example=demoCoordinates'),
    'witness.html=resultHtml;}',
    'function receive(type,payload){if(false){',
    part("        } else if(type==='FULL_WALK_RESULT'){","        } else if(type==='NYC_COHORT_RESULT'){"),'}}',
    'globalThis.harness={hideTripMap,resumeTripView,planJourney,receive};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function view({city,journey,drive,walk,origin,destination,lines=[]}){
    const layers={},witness={},requests=[],ny=city==='new-york';
    const ctx={journeyResult:journey,tripNeedsRefresh:false,tripChecking:false,tripAutoRetry:true,
        journeyRequest:5,dispatchRevision:0,journeyOrigin:{coordinates:origin},journeyDestination:{coordinates:destination},
        driveResult:drive,driveVisible:!!drive,drivePending:false,fullWalk:walk,fullWalkVisible:!!walk,fullWalkPending:false,
        RUSH_MODE:false,NYC_MODE:ny,CITY:{name:ny?'New York':'Bangkok'},WALK_SPEED_MPS:1.4,lines:{features:lines},
        leftPanelMode:'journey-planner',journeyPlannerPanel:{querySelector:()=>null},witness,
        simulationWorker:{postMessage:m=>requests.push(m)},formatJourneyTime:n=>n+'s',
        updateDataSource:(id,fc)=>{layers[id]=fc.features;}};
    vm.runInNewContext(lifecycle,ctx);
    return {...ctx.harness,ctx,witness,layers,requests,counts:()=>({
        road:layers['journey-road']?.length??0,walk:layers['journey-full-walk']?.length??0,rail:layers['journey-route']?.length??0,
    })};
}
async function options(city,origin,destination,network){
    const request=engine(city,network),data={request:5,dispatchRevision:0,origin,destination};
    const journey=await request('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',data);
    const drive=(await request('PLAN_DRIVE','DRIVE_PLAN_RESULT',data)).road;
    const walk=city==='new-york'?(await request('PLAN_FULL_WALK','FULL_WALK_RESULT',data)).walk:null;
    assert.equal(drive.state,'routed');if(city==='new-york')assert.equal(walk.state,'routed');
    return {city,journey,drive,walk,origin,destination,lines:network?.lines};
}
test('both mapped cities remember each separately shown alternative through two returns even with no rail',{timeout:10000},async()=>{
    for(const [city,start,end] of [
        ['bangkok',[100.48708,13.7468],[100.501,13.7489]],
        ['new-york',[-74.002578,40.739777],[-73.99099,40.73448]],
    ]){
        const p=await options(city,start,end);
        assert.equal(p.journey.route,undefined);assert.match(p.journey.reason,/No connected rail trip/);
        const f=view(p),vis={road:1,walk:p.walk?1:0,rail:0};
        for(let i=0;i<2;i++){
            f.hideTripMap();assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});f.resumeTripView();
            assert.deepEqual(f.counts(),vis);
            assert.equal(f.layers['journey-road'][0].geometry.coordinates,p.drive.coords);
            assert.match(f.witness.html,/Hide car route/);
            if(p.walk){
                assert.equal(f.layers['journey-full-walk'][0].geometry.coordinates,p.walk.coords);
                assert.match(f.witness.html,/Hide walking route/);
            }else assert.doesNotMatch(f.witness.html,/WALKING · NEW YORK/);
        }
        if(p.walk){
            f.ctx.driveVisible=false;f.hideTripMap();f.resumeTripView();
            assert.deepEqual(f.counts(),{road:0,walk:1,rail:0},'driving opt-out does not affect the walking layer');
            f.ctx.driveVisible=true;f.ctx.fullWalkVisible=false;f.hideTripMap();f.resumeTripView();
            assert.deepEqual(f.counts(),{road:1,walk:0,rail:0},'walking opt-out does not affect the driving layer');
        }
        f.ctx.driveVisible=false;f.ctx.fullWalkVisible=false;f.hideTripMap();f.resumeTripView();
        assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});
        assert.match(f.witness.html,/Show car route/);
        if(p.walk)assert.match(f.witness.html,/Show walking route/);
        assert.equal(f.requests.length,0,'ordinary reopen never replans');
        f.ctx.driveVisible=true;f.ctx.fullWalkVisible=!!p.walk;f.resumeTripView();
        f.ctx.journeyDestination={coordinates:[end[0]+.001,end[1]]};f.planJourney();
        f.receive('DRIVE_PLAN_RESULT',{request:5,road:p.drive});f.receive('FULL_WALK_RESULT',{request:5,walk:p.walk});
        f.resumeTripView();
        assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});
        assert.equal(f.ctx.journeyRequest,6);assert.equal(f.requests.length,1);
        assert.equal(f.ctx.driveResult,undefined);assert.equal(f.ctx.fullWalk,undefined);
    }
});
test('a real positive Manhattan L trip still redraws its rail, road and walk independently after a return',{timeout:10000},async()=>{
    const L=nycCorridorLayout(),p=await options('new-york',L.stations[0].geometry.coordinates,L.stations.at(-1).geometry.coordinates,L);
    assert.ok(p.journey.route?.legs.length>0);assert.equal(p.journey.route.legs[0].lineId,1);
    const f=view(p);
    f.hideTripMap();f.resumeTripView();
    assert.deepEqual(f.counts(),{rail:1,road:1,walk:1});
    assert.equal(f.requests.length,0);
});

// The real renderer lifecycle creates fresh sources; only its DOM/renderer surfaces are inert.
const rendererLifecycle=ts.transpile([
    'let map=new SchematicMap(document.querySelector("#map")),preferredBasemapLoaded=false,selectedStationId=layout.stations[0]?.id??null,selectedLineId=layout.lines[0]?.id??null;',
    'let mapRidership=false,panelOpen=true,leftPanelMode="journey-planner",cohortOverlayActive=false;',
    'const tracksToggle={checked:!NYC_MODE},stationsToggle={checked:false},depthToggle={checked:true},speedToggle={checked:false},trainsToggle={checked:false},demandToggle={checked:false},buildingsToggle={checked:NYC_MODE};',
    'let stations={features:layout.stations},lines={features:layout.lines},trains={features:[]};',
    app.match(/const DEPTH_COLORS=[^;]+;/)[0],
    part('function updateDataSource(', '// --- LOGIC ---'),
    part('function updateRidershipVisibility()','function addPlaybackControls('),
    part('function mapFullWalk(','function requestFullWalk('),
    part('function mapDrivingRoute(','function requestDrive('),
    part('function hideTripMap(','function clearJourney('),
    part('function resumeTripView(', 'type JourneyFocusMap'),
    part('type JourneyFocusMap', 'function fitJourney()'),
    part('function showJourneyOnMap(', 'function nearestBuildStation('),
    'function renderJourneyPlannerPanel(){const container=journeyPlannerPanel,recheck=null;',
    app.slice(app.lastIndexOf("    if(leftPanelMode==='journey-planner')",app.indexOf('function renderUI()')),app.indexOf('function renderUI()')),
    part('function setupMapLayers()', 'function initSimulationWorker()'),
    'initializeLayers();',
    'globalThis.p={switchMapRenderer,hideTripMap,resumeTripView,get current(){return map;},get camera(){return captureMapView(map);},leave(){hideTripMap();leftPanelMode="construction";},reenter(){leftPanelMode="journey-planner";resumeTripView();},close(){panelOpen=false;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const paths=['journey-road','journey-full-walk','journey-route','journey-walk','journey-points'];
const inactive=['mapped-buildings','lines-main','lines-glow','lines-depth','lines-speed','stations-points','station-selected','station-queues','trains-layer','demand-bubbles'];
function fixture(city,layout,journeyResult,drive,walk,origin,destination,width=768){
    const noop=()=>{},calls=[],native=[],focusMoves=[],fit={dataset:{}};
    const refresh={focus(options){focusMoves.push({...options});document.activeElement=refresh;}};
    const journeyPlannerPanel={querySelector(q){
        if(q==='.journey-map-controls .sf-fit')return journeyResult.route?fit:null;
        if(q==='.journey-map-controls .trip-refresh-button')return refresh;
        return null;
    }};
    class Node { style={};attrs={};children=[];dataset={};className='';append(child){child.parent=this;this.children.push(child);}remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}getContext(){return null;}addEventListener(){} }
    const root=new Node(),uiContainer=new Node(),mapModeButton=new Node(),tilt=new Node();
    class Renderer{
        center=[...CITY_PROFILES[city].center];zoom=11;pitch=0;bearing=0;sources=new Map();layers=new Map();handlers=new Map();features={};surface=new Node();
        constructor(host){this.host=host;host.append(this.surface);}
        addSource(name,{data}){const source={data,setData(d){source.data=d;}};this.sources.set(name,source);}getSource(name){return this.sources.get(name);}
        addLayer(l){this.layers.set(l.id,l);}getLayer(id){return this.layers.get(id);}getStyle(){return {};}
        getCanvas(){return this.surface;}getCenter(){return{lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}getPitch(){return this.pitch;}getBearing(){return this.bearing;}
        jumpTo(v){this.center=[...v.center];this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
        setFeatureState(f,v){this.features[f.source+':'+f.id]={...this.features[f.source+':'+f.id],...v};}
        setLayoutProperty(id,k,v){const layer=this.getLayer(id);assert.ok(layer,id);layer.layout={...layer.layout,[k]:v};}
        on(k,f){this.handlers.set(k,f);}fire(k,e={}){this.handlers.get(k)?.(e);}remove(){this.surface.remove();}
    }
    class SchematicMap extends Renderer{focusJourney(){throw Error('renderer readiness must not fit or move the existing plan');}}
    class Street extends Renderer {constructor(opts){super(opts.container);native.push(this);}}
    const document={activeElement:null,createElement:()=>new Node(),querySelector:k=>k==='#map'?root:null,getElementById:k=>k==='map'?root:k==='atlas-camera-mode'?tilt:null};
    const ctx={SchematicMap,maplibregl:{Map:Street},NYC_MODE:city==='new-york',RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,ACTIVE_CITY:city,CITY:CITY_PROFILES[city],
       captureMapView,nycCorridorLayout,blueCorridorLayout,layout,uiContainer,mapModeButton,
       document,
       localStorage:{getItem:()=>null},location:{search:'?map=simple',href:'https://app.invalid/?map=simple'},URL,URLSearchParams,AbortSignal,OPENFREEMAP_STYLE:'https://source.invalid/',
       fetch:async()=>({ok:true,json:async()=>({version:8,sources:{openmaptiles:{}},layers:[]})}),setTimeout:()=>1,matchMedia:q=>({matches:q==='(max-width:1099px)'&&width<=1099}),
       showBanner:noop,showErrorBanner:noop,showApiConfigPanel:noop,watchNycBuildingViewport:noop,updateDrawingUIState:noop,renderFirstService:noop,
       removePracticeSites:noop,onMapClick:noop,onMapMouseMove:noop,updateApiBanner:noop,fitCityCorridor:noop,refreshSix:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,
       mappedBuildings:null,trackLegend:null,practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},nycDemandState:'ready',journeyPlannerPanel:{},routeDetailsPanel:{querySelector:()=>null},
       journeyResult,driveResult:drive,fullWalk:walk,journeyOrigin:{type:'Point',coordinates:origin},journeyDestination:{type:'Point',coordinates:destination},
       tripNeedsRefresh:false,tripChecking:false,tripRefreshFocus:false,driveVisible:true,fullWalkVisible:false,simulationWorker:{postMessage:m=>calls.push(m.type)}};
    ctx.journeyPlannerPanel=journeyPlannerPanel;
    vm.runInNewContext(rendererLifecycle,ctx);return {p:ctx.p,ctx,native,calls,focusMoves,fit,refresh,document};
}
const snapshot=settings=>Object.fromEntries(inactive.map((id,i)=>[id,settings[i]??null]));

for(const city of ['new-york','bangkok'])test(`${city}: renderer handoff redraws only the open plan without changing camera, inactive layers or worker state`,{timeout:10000},async()=>{
    const ny=city==='new-york',layout=ny?nycCorridorLayout():{stations:[],lines:[]};
    const origin=ny?layout.stations[0].geometry.coordinates:[100.48708,13.7468];
    const destination=ny?layout.stations.at(-1).geometry.coordinates:[100.501,13.7489];
    const plan=await options(city,origin,destination,layout);
    const f=fixture(city,layout,plan.journey,plan.drive,plan.walk,origin,destination);
    const counts=()=>paths.map(id=>f.p.current.getSource(id).data.features.length);
    const visibility=()=>inactive.map(id=>f.p.current.getLayer(id)?.layout?.visibility);
    const camera={center:[...destination],zoom:15.31,pitch:48,bearing:-19};f.p.current.jumpTo(camera);
    const settings=visibility();
    const switchAndRecover=async expected=>{
        await f.p.switchMapRenderer();
        const street=f.native.at(-1);street.fire('style.load');
        const check=()=>{
            assert.deepEqual(counts(),expected);
            assert.deepEqual(f.p.camera,camera);
            assert.deepEqual(visibility(),settings);
        };
        check();street.fire('webglcontextlost');
        assert.equal(f.p.current instanceof f.ctx.SchematicMap,true);check();
    };
    let expected=[1,0,ny?1:0,0,2];
    f.p.resumeTripView();assert.deepEqual(counts(),expected);
    f.p.leave();assert.deepEqual(counts(),[0,0,0,0,0]);
    f.p.reenter();assert.deepEqual(counts(),expected);
    await switchAndRecover(expected);
    assert.strictEqual(f.p.current.getSource('journey-road').data.features[0].geometry.coordinates,plan.drive.coords);
    if(ny){
        f.ctx.fullWalkVisible=true;f.ctx.driveVisible=false;f.p.resumeTripView();
        expected=[0,1,1,0,2];
        await switchAndRecover(expected);
        assert.strictEqual(f.p.current.getSource('journey-full-walk').data.features[0].geometry.coordinates,plan.walk.coords);
        assert.strictEqual(f.p.current.getSource('journey-route').data.features[0].geometry.coordinates,plan.journey.route.legs[0].coords);
    }
    // A real trip invalidation has already withdrawn old results and kept the current endpoints.
    const next=[destination[0]+.0001,destination[1]];
    f.ctx.journeyDestination={type:'Point',coordinates:next};f.ctx.journeyResult=null;
    f.ctx.driveResult=undefined;f.ctx.fullWalk=undefined;f.ctx.tripNeedsRefresh=true;
    await switchAndRecover([0,0,0,0,2]);
    const pins=f.p.current.getSource('journey-points').data.features;
    assert.strictEqual(pins[0].geometry.coordinates,origin);
    assert.strictEqual(pins[1].geometry.coordinates,next);
    assert.equal(f.ctx.tripNeedsRefresh,true);
    f.p.close();await switchAndRecover([0,0,0,0,0]);
    assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'),'renderer hydration must not post a new trip request');
});

test('renderer readiness updates the existing Journey Fit capability without stealing usable or external focus',{timeout:10000},async()=>{
    const city='new-york',layout=nycCorridorLayout(),origin=layout.stations[0].geometry.coordinates,destination=layout.stations.at(-1).geometry.coordinates;
    const plan=await options(city,origin,destination,layout);
    const css=readFileSync(new URL('../station-finder.css',import.meta.url),'utf8');
    assert.match(css,/@media\s*\(max-width:1099px\)\s*\{[^}]*[^]*?\.sf-fit\[data-compact-fit\]/);
    for(const [width,fitFocused] of [[768,true],[768,false],[1120,true]]){
        const f=fixture(city,layout,plan.journey,plan.drive,plan.walk,origin,destination,width);
        f.p.resumeTripView();
        const fit=f.fit,foreign={};
        f.document.activeElement=fitFocused?fit:foreign;
        assert.equal(fit.dataset.compactFit,'true');
        await f.p.switchMapRenderer();
        const street=f.native.at(-1);
        assert.equal(fit.dataset.compactFit,'true','the flag is held until the new renderer is ready');
        street.fire('style.load');
        assert.equal(fit.dataset.compactFit,undefined);
        const moved=width===768&&fitFocused;
        const expected=moved?f.refresh:fitFocused?fit:foreign;
        assert.strictEqual(f.document.activeElement,expected);
        assert.deepEqual(f.focusMoves,moved?[{preventScroll:true}]:[]);
        street.fire('webglcontextlost');
        assert.strictEqual(f.fit,fit);
        assert.equal(fit.dataset.compactFit,'true');
        assert.strictEqual(f.document.activeElement,expected);
        assert.equal(f.focusMoves.length,moved?1:0);
        assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
    }
});

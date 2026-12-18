import {STATION_BUILD_COST} from '../career-stop-command.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import maplibre from 'maplibre-gl';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {renderCohortInspector} from '../atlas-inspector-views.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {STARTER_LOCAL_TRAINS} from '../operating-lab.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {planReply} from '../journey-freshness.ts';
import {fleetSize,MAX_FLEET,departureInterval} from '../service-fleet.ts';
import {connectedStopCount} from '../shared-service.ts';
import {captureMapView,schematicScaleForZoom} from '../map-handoff.ts';
import {CityCamera} from '../city-camera.ts';
import {TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR} from '../track-elevation.ts';
import {TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE,trackSpeedColor} from '../track-speed-style.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function engine(city,layout={lines:[],stations:[]},fetchGraph){
    let tick;
    const pending=new Map(),self={setInterval(run){tick=run;return 1;},clearInterval(){tick=undefined;},postMessage(m){
        if(m.type==='NYC_DATA_STATE'&&m.payload?.state!=='ready')return;
        const key=m.type+':'+m.payload?.request, resolve=pending.get(key);
        if(resolve){pending.delete(key);resolve(m.payload);}
    },async fetch(url){
        assert.equal(url.protocol,'file:');
        const packaged=()=>new Response(gunzipSync(readFileSync(url)));
        return fetchGraph?fetchGraph(url,packaged):packaged();
    }};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city});send('UPDATE_NETWORK',{revision:1,...layout,persist:false});
    return Object.assign((type,result,payload)=>new Promise(resolve=>{pending.set(result+':'+payload.request,resolve);send(type,payload);}),{send,tick(count){while(count-->0)tick();}});
}
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const clearMarkup=app.match(/<button id="clear-journey-btn">Clear<\/button>/)?.[0];
assert.ok(clearMarkup);
const endpointFindMarkup=[...app.matchAll(/<button type="button" class="sf-pick" data-pick-station="(?:origin|destination)"[^>]*>Find<\/button>/g)].map(match=>match[0]).join('');
assert.equal(endpointFindMarkup.match(/<button /g)?.length,2);
const part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return app.slice(i,j);};
const clearBinding=part("    const clear=container.querySelector<HTMLButtonElement>('#clear-journey-btn')", "    const compare=container.querySelector<HTMLButtonElement>('[data-compare-driving]');");
const lifecycle=ts.transpile([
    'let pendingJourneyMap=null;',
    part('function groundComparisonPair(', 'function hideTripMap('),
    part('function hideTripMap(', 'function planJourney('),
    part('function planJourney(', 'function updateJourneyAge('),
    part('function changeFleet(', 'function recordRushResult('),
    part('function changeInterval(', 'function updateFundingDisplay('),
    part('function resumeTripView(', 'type JourneyFocusMap'),
    part('function showJourneyOnMap(', 'function nearestBuildStation('),
    part('function hasDrawableJourneyPath(', 'function renderJourneyPlannerPanel('),
    'function renderJourneyPlannerPanel(){const container=journeyPlannerPanel;let resultHtml="";const hasBoth=!!journeyOrigin&&!!journeyDestination;',
    part('    const comparisonFocus=panelOpen&&leftPanelMode', '    const at=(point:Point|null)'),
    part('    const currentOrdinaryRoadPins=', '    const example=demoCoordinates'),
    'witness.render(resultHtml+'+JSON.stringify(clearMarkup+endpointFindMarkup)+');',clearBinding,
    part("    const compare=container.querySelector<HTMLButtonElement>('[data-compare-driving]');", '    const alternativeFit='),
    part('        const active=document.activeElement;\n        if(comparisonFocus', '        if(refreshFrom?.isConnected'),
    '}',
    'function receive(type,payload){if(false){',
    part("        } else if (type === 'JOURNEY_PLAN_RESULT') {","        } else if(type==='NYC_COHORT_RESULT'){"),'}}',
    'globalThis.harness={hideTripMap,resumeTripView,planJourney,clearJourney,receive,requestDrive,requestFullWalk,changeFleet,changeInterval};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function view({city,journey,drive,walk,origin,destination,lines=[],stations=[]}){
    const layers={},requests=[],ny=city==='new-york';
    const body={name:'body',isConnected:true},focus=[],controls=new Map();
    const document={body,activeElement:body};
    const witness={html:'',render(html){
        this.html=html;
        for(const node of controls.values()){
            node.isConnected=false;
            if(document.activeElement===node)document.activeElement=body;
        }
        controls.clear();
        for(const key of ['#set-origin-btn','#set-dest-btn',...(html.includes(clearMarkup)?['#clear-journey-btn']:[])]){
            controls.set(key,{isConnected:true,label:key,hidden:!!(key==='#clear-journey-btn'&&this.hideClear||key===this.hideEndpoint),
                focus(opts){focus.push(key);this.focusOpts=opts;document.activeElement=this;}});
        }
        for(const match of html.matchAll(/<(button|p) ([^>]+)>([^<]*)<\/(?:button|p)>/g)){
            const [_,tag,attrs,label]=match,node={isConnected:true,tag,label,attrs,dataset:{},focus(options){focus.push(label);this.focusOpts=options;document.activeElement=this;}};
            for(const key of attrs.matchAll(/(data-[\w-]+)(?:="([^"]+)")?/g)){
                const selector='['+key[1]+(key[2]?'="'+key[2]+'"':'')+']';
                if(selector===this.hideEndpoint)node.hidden=true;
                controls.set(selector,node);
            }
        }
        if(this.acquireFocus)document.activeElement=this.acquireFocus;
        this.afterRender?.();
    }};
    const ctx={journeyResult:journey,tripNeedsRefresh:false,tripChecking:false,tripAutoRetry:true,
        journeyRequest:5,dispatchRevision:0,journeyOrigin:{coordinates:origin},journeyDestination:{coordinates:destination},
        ACTIVE_CITY:city,groundPair:JSON.stringify([city,origin,destination]),groundRequest:0,roadRequest:undefined,walkRequest:undefined,
        driveResult:drive,driveVisible:!!drive,drivePending:false,fullWalk:walk,fullWalkVisible:!!walk,fullWalkPending:false,
        RUSH_MODE:false,CAREER_MODE:false,ARL_MODE:false,NYC_MODE:ny,CITY:{name:ny?'New York':'Bangkok'},WALK_SPEED_MPS:1.4,lines:{features:lines},stations:{features:stations},mode:'none',
        connectedStopCount,selectedLineId:lines[0]?.id,fareFleetRequest:0,pendingFareReset:undefined,
        panelOpen:true,leftPanelMode:'journey-planner',journeyPlannerPanel:{querySelector:key=>controls.get(key)??null},witness,document,
        visibleLayerControl:node=>node.isConnected&&!node.hidden&&!node.disabled,
        getComputedStyle:node=>({visibility:node.hidden?'hidden':'visible'}),
        simulationWorker:{postMessage:m=>requests.push(m)},formatJourneyTime:n=>n+'s',
        planReply,fleetSize,MAX_FLEET,departureInterval,rushState:{done:false},serviceCounts:{},fleetChangeMessage:'',estimateFare:null,
        simulationRevision:1,serviceScheduleFeedback:{begin:(revision,id,interval)=>({revision,id,interval,request:1})},
        emptyFareComparison:()=>({}),storeLayout(){},renderRush(){},renderRouteDetailsPanel(){},
        updateDataSource:(id,fc)=>{layers[id]=fc.features;}};
    vm.runInNewContext(lifecycle,ctx);
    return {...ctx.harness,ctx,witness,layers,requests,controls,focus,document,counts:()=>({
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

test('Bangkok Sandbox exposes the existing exact walking comparison, independently of road and rail',{timeout:12000},async()=>{
    const network=blueCorridorLayout(),go=engine('bangkok',network);
    const pins=[3,4,5].map(i=>network.stations[i].geometry.coordinates);
    const walkButton='[data-compare-walk]',driveButton='[data-compare-driving]';
    const showWalk='[data-toggle-fullwalk]',showDrive='[data-toggle-driving]';
    const ready=(origin,destination)=>go('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{origin,destination,request:20,dispatchRevision:0});
    const prepare=async(origin,destination)=>{
        const journey=await ready(origin,destination);
        const f=view({city:'bangkok',origin,destination,journey,lines:network.lines,stations:network.stations});
        f.resumeTripView();return f;
    };
    for(const reverse of [false,true]){
        const origin=pins[reverse?1:0],destination=pins[reverse?0:1];
        const f=await prepare(origin,destination);
        assert.match(f.witness.html,/WALKING · BANGKOK/);
        assert.deepEqual(f.requests,[],'mount alone does not start a walking comparison');
        assert.deepEqual(f.counts(),{rail:1,road:0,walk:0});
        f.controls.get(walkButton).focus();f.controls.get(walkButton).onclick();
        assert.match(f.controls.get(walkButton).attrs,/aria-disabled="true"/);
        assert.equal(f.document.activeElement,f.controls.get(walkButton));
        f.controls.get(driveButton).focus();f.controls.get(driveButton).onclick();
        assert.deepEqual(f.requests.map(x=>x.type),['PLAN_FULL_WALK','PLAN_DRIVE']);
        for(const {payload} of f.requests){
            assert.deepEqual(JSON.parse(JSON.stringify(payload.origin)),origin);
            assert.deepEqual(JSON.parse(JSON.stringify(payload.destination)),destination);
        }
        const [walk,drive]=await Promise.all([
            go('PLAN_FULL_WALK','FULL_WALK_RESULT',f.requests[0].payload),
            go('PLAN_DRIVE','DRIVE_PLAN_RESULT',f.requests[1].payload),
        ]);
        assert.equal(walk.walk.state,'routed');
        assert.equal(walk.walk.coords.length,133);
        assert.ok(Math.abs(walk.walk.meters-2746.03009)<.001);
        assert.ok(Math.abs(drive.road.meters-(reverse?3109.07348:3921.10972))<.001);
        if(reverse){
            f.receive('DRIVE_PLAN_RESULT',drive);assert.equal(f.document.activeElement,f.controls.get(showDrive));
            const foreign={isConnected:true,label:'Layers'};f.document.activeElement=foreign;
            f.receive('FULL_WALK_RESULT',walk);assert.equal(f.document.activeElement,foreign);
        }else{
            f.receive('FULL_WALK_RESULT',walk);assert.equal(f.document.activeElement,f.controls.get(driveButton),'walking does not steal the pending road control');
            f.receive('DRIVE_PLAN_RESULT',drive);assert.equal(f.document.activeElement,f.controls.get(showDrive));
        }
        assert.match(f.witness.html,/2\.75 km on mapped paths/);
        assert.deepEqual(f.counts(),{rail:1,road:0,walk:0},'neither accepted alternative draws until deliberately shown');
        f.controls.get(showDrive).onclick();f.controls.get(showWalk).onclick();
        assert.deepEqual(f.counts(),{rail:1,road:1,walk:1});
        assert.strictEqual(f.layers['journey-full-walk'][0].geometry.coordinates,walk.walk.coords);
        assert.strictEqual(f.layers['journey-road'][0].geometry.coordinates,drive.road.coords);
        f.hideTripMap();f.resumeTripView();
        assert.deepEqual(f.counts(),{rail:1,road:1,walk:1});assert.equal(f.requests.length,2);
    }
    const f=await prepare(pins[0],pins[1]);f.controls.get(walkButton).onclick();
    const old=await go('PLAN_FULL_WALK','FULL_WALK_RESULT',f.requests[0].payload);
    f.ctx.journeyDestination={coordinates:pins[2]};f.planJourney();f.resumeTripView();
    f.receive('FULL_WALK_RESULT',old);
    assert.equal(f.ctx.fullWalk,undefined);assert.equal(f.counts().walk,0);
    const {type,payload}=f.requests.at(-1);
    const next=await go(type,'JOURNEY_PLAN_RESULT',payload);
    f.receive('JOURNEY_PLAN_RESULT',next);f.controls.get(walkButton).onclick();
    const outside=await go('PLAN_FULL_WALK','FULL_WALK_RESULT',f.requests.at(-1).payload);
    assert.equal(outside.walk.state,'uncovered');f.receive('FULL_WALK_RESULT',outside);
    assert.match(f.witness.html,/outside the walk graph or far from a mapped path/);
    assert.equal(f.controls.has(showWalk),false);assert.equal(f.counts().walk,0);
    assert.ok(f.ctx.journeyResult.route,'Tha Phra rail stays usable even with no covered full walk');

    for(const flag of ['CAREER_MODE','RUSH_MODE','ARL_MODE']){
        const controlled=await prepare(pins[0],pins[1]);
        controlled.ctx[flag]=true;controlled.resumeTripView();
        assert.equal(controlled.controls.has(walkButton),false,flag);
        assert.deepEqual(controlled.requests,[]);
    }
});

test('an actual sibling graph reply preserves only the equivalent focused walking or driving toggle',{timeout:15000},async()=>{
    const selector=(kind,type)=>kind==='drive'?
        (type==='toggle'?'[data-toggle-driving]':'[data-compare-driving]'):
        (type==='toggle'?'[data-toggle-fullwalk]':'[data-compare-walk]');
    const command=kind=>kind==='drive'?'PLAN_DRIVE':'PLAN_FULL_WALK';
    const replyType=kind=>kind==='drive'?'DRIVE_PLAN_RESULT':'FULL_WALK_RESULT';
    for(const city of ['new-york','bangkok']){
        const ny=city==='new-york',network=ny?nycCorridorLayout():blueCorridorLayout();
        const origin=network.stations[ny?0:3].geometry.coordinates,destination=network.stations[ny?2:4].geometry.coordinates;
        const go=engine(city,network),journey=await go('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{origin,destination,request:20,dispatchRevision:0});
        assert.ok(journey.route);
        for(const first of ['drive','walk']){
            const second=first==='drive'?'walk':'drive',toggle=selector(first,'toggle');
            const prepare=()=>{
                const f=view({city,origin,destination,journey,lines:network.lines,stations:network.stations});
                f.resumeTripView();
                f.controls.get(selector(second,'compare')).onclick();
                f.controls.get(selector(first,'compare')).focus();
                f.controls.get(selector(first,'compare')).onclick();
                return f;
            };
            const source=prepare();
            const packet=kind=>go(command(kind),replyType(kind),source.requests.find(r=>r.type===command(kind)).payload);
            const [x,y]=await Promise.all([packet(first),packet(second)]);
            assert.equal((x.road??x.walk).state,'routed');
            assert.equal((y.road??y.walk).state,'routed');
            for(const variant of ['Show','Hide','external','external during draw','body','hidden original','hidden replacement','new pins','closed','other workspace']){
                const f=prepare(),message=city+' '+first+' '+variant;
                f.receive(replyType(first),x);
                let owned=f.controls.get(toggle);
                assert.equal(f.document.activeElement,owned,message);
                if(variant==='Hide'){owned.onclick();owned=f.controls.get(toggle);assert.match(owned.label,/^Hide /);}
                const foreign={isConnected:true,label:'Layers'};
                if(variant==='external'||variant==='closed'||variant==='other workspace'||variant==='new pins')f.document.activeElement=foreign;
                if(variant==='external during draw')f.witness.acquireFocus=foreign;
                if(variant==='body')f.document.activeElement=f.document.body;
                if(variant==='hidden original')owned.hidden=true;
                if(variant==='hidden replacement')f.witness.hideEndpoint=toggle;
                if(variant==='closed')f.ctx.panelOpen=false;
                if(variant==='other workspace')f.ctx.leftPanelMode='construction';
                if(variant==='new pins'){
                    f.ctx.journeyDestination={coordinates:[destination[0]+.001,destination[1]]};
                    f.planJourney();f.resumeTripView();
                }
                const before=f.counts();
                const beforeRequests=f.requests.map(m=>JSON.stringify(m));
                const beforeFocusCalls=f.focus.length;
                f.receive(replyType(second),y);
                assert.deepEqual(f.counts(),before,message+' overlays');
                assert.deepEqual(f.requests.map(m=>JSON.stringify(m)),beforeRequests,message+' calls');
                if(variant==='Show'||variant==='Hide'){
                    const now=f.controls.get(toggle);
                    assert.equal(owned.isConnected,false,message);
                    assert.notStrictEqual(now,owned,message);
                    assert.equal(now.label,owned.label,message);
                    assert.strictEqual(f.document.activeElement,now,message);
                    assert.deepEqual({...now.focusOpts},{preventScroll:true},message);
                    assert.equal(f.focus.length,beforeFocusCalls+1,message);
                }else if(variant==='body'){
                    // Without a sibling owner the original first-result
                    // handoff still chooses its own newly available toggle.
                    assert.strictEqual(f.document.activeElement,f.controls.get(selector(second,'toggle')),message);
                    assert.equal(f.focus.length,beforeFocusCalls+1,message);
                }else{
                    const elsewhere=['external','external during draw','closed','new pins','other workspace'].includes(variant);
                    assert.strictEqual(f.document.activeElement,elsewhere?foreign:f.document.body,message);
                    assert.equal(f.focus.length,beforeFocusCalls,message+' did not move focus');
                }
            }
        }
    }
});

// The real renderer lifecycle creates fresh sources; only its DOM/renderer surfaces are inert.
const rendererLifecycle=ts.transpile([
    'let map=new SchematicMap(document.querySelector("#map")),preferredBasemapLoaded=false,selectedStationId=layout.stations[0]?.id??null,selectedLineId=layout.lines[0]?.id??null;',
    'let mapQueueSignature="";let mapRidership=false,panelOpen=true,leftPanelMode="journey-planner",cohortOverlayActive=false,mode="none",layerOpener;',
    'const tracksToggle={checked:!NYC_MODE},stationsToggle={checked:false},depthToggle={checked:true},speedToggle={checked:false},trainsToggle={checked:false},demandToggle={checked:false},buildingsToggle={checked:NYC_MODE};',
    'let stations={features:layout.stations},lines={features:layout.lines},trains={features:[]};',
    part('function updateDataSource(', '// --- LOGIC ---'),
    part('function draftOptionsOpen()', 'function selectStationForInspection('),
    part('    const toggleLayer=(opener:HTMLButtonElement)=>{','    layersTrigger.onclick=()=>toggleLayer(layersTrigger);'),
    part('function updateRidershipVisibility()','function addPlaybackControls('),
    part('function mapFullWalk(','function requestFullWalk('),
    part('function mapDrivingRoute(','function requestDrive('),
    part('function hideTripMap(','function clearJourney('),
    part('function resumeTripView(', 'type JourneyFocusMap'),
    part('type JourneyFocusMap', 'function fitJourney()'),
    part('function showJourneyOnMap(', 'function nearestBuildStation('),
    'function renderJourneyPlannerPanel(){const container=journeyPlannerPanel,recheck=null,comparisonFocus=undefined,refreshFrom=null;',
    app.slice(app.lastIndexOf("    if(leftPanelMode==='journey-planner')",app.indexOf('function renderUI()')),app.indexOf('function renderUI()')),
    part('function setupMapLayers()', 'function initSimulationWorker()'),
    'initializeLayers();',
    'globalThis.p={switchMapRenderer,hideTripMap,resumeTripView,mapJourneyPoints,toggleLayer,setTracks(shown){tracksToggle.checked=shown;handleLayerToggle();},get panelOpen(){return panelOpen;},get panelMode(){return leftPanelMode;},get current(){return map;},get camera(){return captureMapView(map);},leave(){hideTripMap();leftPanelMode="construction";},reenter(){leftPanelMode="journey-planner";resumeTripView();},selectStation(id){selectedStationId=id;},selectLine(id){selectedLineId=id;},close(){panelOpen=false;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const paths=['journey-road','journey-full-walk','journey-route','journey-walk','journey-points'];
const inactive=['mapped-buildings','lines-main','lines-glow','lines-depth','lines-speed','stations-points','station-selected','station-queues','trains-layer','demand-bubbles'];
function fixture(city,layout,journeyResult,drive,walk,origin,destination,width=768){
    const noop=()=>{},calls=[],native=[],focusMoves=[],fetchInputs=[],fit={dataset:{}};
    const refresh={focus(options){focusMoves.push({...options});document.activeElement=refresh;}};
    const journeyPlannerPanel={querySelector(q){
        if(q==='.journey-map-controls .sf-fit')return journeyResult.route?fit:null;
        if(q==='.journey-map-controls .trip-refresh-button')return refresh;
        return null;
    }};
    class Node { style={};attrs={};children=[];dataset={};className='';classes=new Set();classList={contains:k=>this.classes.has(k),add:k=>this.classes.add(k),remove:k=>this.classes.delete(k)};querySelector(){return null;}querySelectorAll(){return [];}append(child){child.parent=this;this.children.push(child);}remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}getContext(){return null;}addEventListener(){} }
    const root=new Node(),uiContainer=new Node(),mapModeButton=new Node(),tilt=new Node(),rightPanel=new Node(),layersTrigger=new Node(),closeLayers=new Node(),leftPanelContainer=new Node();
    class Renderer{
        center=[...CITY_PROFILES[city].center];zoom=11;pitch=0;bearing=0;sources=new Map();layers=new Map();handlers=new Map();features={};surface=new Node();
        constructor(host){this.host=host;host.append(this.surface);}
        addSource(name,{data}){const source={data,writes:0,setData(d){source.writes++;source.data=d;},serialize(){return maplibre.GeoJSONSource.prototype.serialize.call({type:'geojson',_options:{},_data:source.data});}};this.sources.set(name,source);}getSource(name){return this.sources.get(name);}
        addLayer(l){this.layers.set(l.id,l);}getLayer(id){return this.layers.get(id);}getStyle(){return {};}
        getCanvas(){return this.surface;}getCenter(){return{lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}getPitch(){return this.pitch;}getBearing(){return this.bearing;}
        jumpTo(v){this.center=[...v.center];this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
        setFeatureState(f,v){this.features[f.source+':'+f.id]={...this.features[f.source+':'+f.id],...v};}
        setLayoutProperty(id,k,v){const layer=this.getLayer(id);assert.ok(layer,id);layer.layout={...layer.layout,[k]:v};}
        getLayoutProperty(id,k){return this.getLayer(id)?.layout?.[k];}
        on(k,f){this.handlers.set(k,f);}fire(k,e={}){this.handlers.get(k)?.(e);}remove(){this.surface.remove();}
    }
    class SchematicMap extends Renderer{focusJourney(){throw Error('renderer readiness must not fit or move the existing plan');}}
    class Street extends Renderer {
        constructor(opts){super(opts.container);native.push(this);}
        setStyle(_style,options){assert.equal(options.diff,false);this.sources.clear();this.layers.clear();}
    }
    const document={activeElement:null,modal:false,createElement:()=>new Node(),querySelector:k=>k==='#map'?root:k.startsWith('dialog[open]')&&document.modal?{}:null,getElementById:k=>k==='map'?root:k==='atlas-camera-mode'?tilt:null};
    const ctx={SchematicMap,maplibregl:{Map:Street},NYC_MODE:city==='new-york',RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,isPlaying:false,ACTIVE_CITY:city,CITY:CITY_PROFILES[city],
       captureMapView,nycCorridorLayout,blueCorridorLayout,layout,uiContainer,mapModeButton,rightPanel,layersTrigger,closeLayers,leftPanelContainer,TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE,trackSpeedColor,
       document,
       localStorage:{getItem:()=>null},location:{search:'?map=simple',href:'https://app.invalid/?map=simple'},URL,URLSearchParams,AbortSignal,OPENFREEMAP_STYLE:'https://source.invalid/',
       fetch:async url=>{fetchInputs.push(url);return {ok:true,json:async()=>({version:8,sources:{openmaptiles:{}},layers:[]})};},setTimeout:()=>1,matchMedia:q=>({matches:q==='(max-width:1099px)'&&width<=1099||q==='(max-width:700px)'&&width<=700}),
       showBanner:noop,showErrorBanner:noop,showApiConfigPanel:noop,closeMapLayers:noop,watchInspector:noop,eraseCohortOverlay:noop,mapActions:null,constructionBtn:null,pickLayerFocus:noop,visibleLayerControl:noop,watchNycBuildingViewport:noop,updateDrawingUIState:noop,renderFirstService:noop,
       removePracticeSites:noop,onMapClick:noop,onMapMouseMove:noop,updateApiBanner:noop,fitCityCorridor:noop,refreshSix:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,
       mappedBuildings:null,trackLegend:null,practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},nycDemandState:'ready',journeyPlannerPanel:{},routeDetailsPanel:{querySelector:()=>null},
       journeyResult,driveResult:drive,fullWalk:walk,journeyOrigin:{type:'Point',coordinates:origin},journeyDestination:{type:'Point',coordinates:destination},
       tripNeedsRefresh:false,tripChecking:false,tripRefreshFocus:false,journeyRequest:5,driveVisible:true,fullWalkVisible:false,simulationWorker:{postMessage:m=>calls.push(m.type)}};
    ctx.journeyPlannerPanel=journeyPlannerPanel;
    vm.runInNewContext(rendererLifecycle,ctx);return {p:ctx.p,ctx,native,calls,focusMoves,fit,refresh,document,layersTrigger,rightPanel,uiContainer,fetchInputs};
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


function collapseJourneyFromLayers(f){
    f.p.toggleLayer(f.layersTrigger);
    assert.equal(f.rightPanel.classList.contains('open'),true);
    assert.equal(f.uiContainer.dataset.panel,'map');
    assert.equal(f.p.panelOpen,false);
    assert.equal(f.p.panelMode,'journey-planner');
}
const currentTripFeatures=f=>paths.map(id=>f.p.current.getSource(id).data.features);
const countsOnMap=f=>currentTripFeatures(f).map(rows=>rows.length);
function assertSameMapTrip(actual,expected){
    assert.deepEqual(actual.map(rows=>rows.length),expected.map(rows=>rows.length));
    for(let i=0;i<actual.length;i++)if(expected[i].length)assert.strictEqual(actual[i],expected[i]);
}
const visibleWorkerPlans=new Map();
async function visibleWorkerTrip(city='new-york'){
    const ny=city==='new-york',layout=ny?nycCorridorLayout():{lines:[],stations:[]};
    const origin=ny?layout.stations[0].geometry.coordinates:[100.48708,13.7468];
    const destination=ny?layout.stations.at(-1).geometry.coordinates:[100.501,13.7489];
    if(!visibleWorkerPlans.has(city))visibleWorkerPlans.set(city,options(city,origin,destination,layout));
    const plan=await visibleWorkerPlans.get(city);
    const f=fixture(city,layout,plan.journey,plan.drive,plan.walk,origin,destination,390);
    f.ctx.fullWalkVisible=ny;f.p.resumeTripView();
    f.p.current.jumpTo({center:origin.slice(),zoom:13.75,pitch:23,bearing:19});
    assert.deepEqual(countsOnMap(f),ny?[1,1,1,0,2]:[1,0,0,0,2]);
    return f;
}

test('compact Layers preserves already drawn NYC rail, drive, walk and pins through ready Street and later loss',async()=>{
    const f=await visibleWorkerTrip();
    const reference=currentTripFeatures(f),view=f.p.camera;
    assert.deepEqual(reference.slice(0,3).map(rows=>rows[0].geometry.coordinates.length),[295,297,22]);
    const camera=new CityCamera();
    camera.update(view.center,schematicScaleForZoom(view.zoom,view.center[1]),CITY_PROFILES['new-york'].longitudeScale,
        view.pitch,view.bearing,390,740);
    for(const rows of reference.slice(0,3))assert.ok(rows[0].geometry.coordinates.map(p=>camera.project(p))
        .filter(({x,y})=>x>=10&&x<=380&&y>=40&&y<=690).length>1,'the collapsed map has a visible portion of each real trace');
    collapseJourneyFromLayers(f);f.p.setTracks(false);
    assertSameMapTrip(currentTripFeatures(f),reference);
    await f.p.switchMapRenderer();const street=f.native.at(-1);
    street.fire('style.load');
    assertSameMapTrip(currentTripFeatures(f),reference);
    assert.deepEqual(f.p.camera,view);
    street.fire('webglcontextlost');
    assertSameMapTrip(currentTripFeatures(f),reference);
    assert.deepEqual(f.p.camera,view);
    assert.equal(f.p.current.getLayer('lines-main').layout.visibility,'none');
    assert.equal(f.p.current.getLayer('stations-points').layout.visibility,'none');
    assert.equal(f.p.panelOpen,false);
    assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
});

test('compact Layers can keep an accepted Bangkok road-only map at the first fallback before native readiness',async()=>{
    const f=await visibleWorkerTrip('bangkok');
    const reference=currentTripFeatures(f),view=f.p.camera;
    collapseJourneyFromLayers(f);
    await f.p.switchMapRenderer();const street=f.native.at(-1);
    street.fire('webglcontextlost');street.fire('style.load');street.fire('load');
    assertSameMapTrip(currentTripFeatures(f),reference);
    assert.deepEqual(f.p.camera,view);
    assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
});

for(const city of ['bangkok','new-york'])test(city+' collapsed accepted Journey keeps its exact drawn paths during same Street glyph reload',async()=>{
    const f=await visibleWorkerTrip(city),reference=currentTripFeatures(f),view=f.p.camera;
    collapseJourneyFromLayers(f);await f.p.switchMapRenderer();const street=f.native.at(-1);
    street.fire('style.load');assertSameMapTrip(currentTripFeatures(f),reference);
    const sources=paths.map(id=>street.getSource(id)),focusOwner={};f.document.activeElement=focusOwner;
    street.fire('error',{error:{message:'glyph load failed'}});
    assert.ok(paths.every(id=>!street.getSource(id)),'mock represents MapLibre diff:false source rebuild');
    street.fire('style.load');street.fire('load');
    assert.strictEqual(f.p.current,street);assert.equal(f.p.panelOpen,false);
    assert.ok(paths.every((id,i)=>street.getSource(id)!==sources[i]));
    assertSameMapTrip(currentTripFeatures(f),reference);
    assert.deepEqual(paths.map(id=>street.getSource(id).writes),reference.map(rows=>Number(rows.length>0)),'one repaint per previously drawn source');
    assert.deepEqual(f.p.camera,view);assert.strictEqual(f.document.activeElement,focusOwner);
    assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
    assert.deepEqual(f.fetchInputs,['https://source.invalid/']);
});

test('glyph retry before first Street readiness still honors the existing Simple handoff',async()=>{
    const f=await visibleWorkerTrip(),reference=currentTripFeatures(f),view=f.p.camera;
    collapseJourneyFromLayers(f);await f.p.switchMapRenderer();const street=f.native.at(-1);
    assert.ok(paths.every(id=>!street.getSource(id)));
    street.fire('error',{error:{message:'glyph load failed'}});street.fire('style.load');
    assertSameMapTrip(currentTripFeatures(f),reference);
    assert.deepEqual(f.p.camera,view);
    assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
});

test('the same-Street retry cannot restore a relinquished, stale, modal-blocked or retired Journey',async()=>{
    for(const scenario of ['left','clear','selection','line','modal before','modal after','other pins','old request','opt-out','retired']){
        const f=await visibleWorkerTrip(),view=f.p.camera;
        collapseJourneyFromLayers(f);await f.p.switchMapRenderer();const street=f.native.at(-1);
        street.fire('style.load');assert.deepEqual(countsOnMap(f),[1,1,1,0,2]);
        if(scenario==='modal before')f.document.modal=true;
        street.fire('error',{error:{message:'glyph load failed'}});
        if(scenario==='left'){f.p.leave();f.p.reenter();f.p.close();}
        if(scenario==='clear')f.p.hideTripMap();
        if(scenario==='selection')f.p.selectStation(null);
        if(scenario==='line')f.p.selectLine(null);
        if(scenario==='modal before')f.document.modal=false;
        if(scenario==='modal after')f.document.modal=true;
        if(scenario==='other pins')f.ctx.journeyDestination.coordinates=[-73.98,40.721];
        if(scenario==='old request')f.ctx.journeyRequest++;
        if(scenario==='opt-out')f.ctx.driveVisible=false;
        if(scenario==='retired')street.fire('webglcontextlost');
        street.fire('style.load');street.fire('load');
        assert.deepEqual(countsOnMap(f),[0,0,0,0,0],scenario);
        assert.deepEqual(f.p.camera,view);
        assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
    }
});

test('a collapsed Journey handoff cannot resurrect cleared, pending or superseded paths or opted-out comparisons',async()=>{
    for(const scenario of ['pins only','already pending','stale refresh','new pins','same endpoint object moved','other city','departed','returned but collapsed','opted out','new comparison']){
        const f=await visibleWorkerTrip();
        collapseJourneyFromLayers(f);
        if(scenario==='pins only'){f.p.hideTripMap();f.p.mapJourneyPoints();}
        if(scenario==='already pending')f.ctx.tripChecking=true;
        if(scenario==='stale refresh')f.ctx.tripNeedsRefresh=true;
        if(scenario==='opted out'){f.ctx.fullWalkVisible=false;f.p.resumeTripView();}
        const reference=currentTripFeatures(f);
        await f.p.switchMapRenderer();const street=f.native.at(-1);
        if(scenario==='new pins'){
            f.ctx.journeyDestination={type:'Point',coordinates:[-73.98,40.721]};
            f.ctx.journeyRequest++;
        }else if(scenario==='same endpoint object moved'){f.ctx.journeyDestination.coordinates=[-73.98,40.721];}
        else if(scenario==='other city'){f.ctx.ACTIVE_CITY='bangkok';}
        else if(scenario==='departed'){f.p.leave();}
        else if(scenario==='returned but collapsed'){f.p.leave();f.p.reenter();f.p.close();}
        else if(scenario==='new comparison'){f.ctx.driveResult={...f.ctx.driveResult};}
        street.fire('style.load');
        if(scenario==='opted out'){
            assert.deepEqual(countsOnMap(f),[1,0,1,0,2]);
            assertSameMapTrip(currentTripFeatures(f),reference);
        }else assert.deepEqual(countsOnMap(f),[0,0,0,0,0],scenario);
        assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
    }
});


test('native serialization failures and URL-only source descriptions cannot leak or block the map fallback',async()=>{
    for(const bad of ['throws','url','bad features','bad geometry']){
        const f=await visibleWorkerTrip(),view=f.p.camera;
        collapseJourneyFromLayers(f);await f.p.switchMapRenderer();
        const street=f.native.at(-1);street.fire('style.load');
        assert.deepEqual(countsOnMap(f),[1,1,1,0,2]);
        street.getSource('journey-road').serialize=()=>{
            if(bad==='throws')throw Error('renderer retired source');
            return {data:bad==='url'?'https://not-read.invalid/route':{type:'FeatureCollection',features:bad==='bad geometry'?[{geometry:{type:'LineString'}}]:null}};
        };
        street.fire('webglcontextlost');
        assert.deepEqual(countsOnMap(f),[0,0,0,0,0]);
        assert.deepEqual(f.p.camera,view);
        assert.deepEqual(f.fetchInputs,['https://source.invalid/'],'never read a source URL during handoff');
        assert.ok(f.calls.every(type=>type==='GET_DEMAND_GRID'));
    }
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

test('only an explicit failed-graph retry fetches again; same-mode callers join it, healthy graphs stay cached',{timeout:15000},async()=>{
    const point={origin:[-74.002578,40.739777],destination:[-73.99099,40.73448]};
    for(const stillOfflineOnFirstRetry of [false,true]){
        const calls=[];let offline=true;
        const go=engine('new-york',undefined,(url,packaged)=>{
            const graph=/nyc-walk\./.test(url.pathname)?'walk':'drive';
            calls.push([graph,offline?503:200]);
            return offline?new Response(null,{status:503}):packaged();
        });
        const road=(request,retryGraph=false)=>go('PLAN_DRIVE','DRIVE_PLAN_RESULT',{...point,request,retryGraph});
        const walk=(request,retryGraph=false)=>go('PLAN_FULL_WALK','FULL_WALK_RESULT',{...point,request,retryGraph});
        const rail=request=>go('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{...point,request,dispatchRevision:0});
        assert.match((await rail(1)).reason,/No connected rail trip/);
        assert.equal((await road(1)).road,null);assert.equal((await walk(1)).walk,null);
        assert.deepEqual(calls,[['walk',503],['drive',503]]);
        if(stillOfflineOnFirstRetry){
            const dropped=await Promise.all([road(2,true),road(3,true)]);
            assert.ok(dropped.every(p=>p.road===null));
            assert.deepEqual(calls,[['walk',503],['drive',503],['drive',503]]);
        }
        offline=false;
        assert.match((await rail(4)).reason,/No connected rail trip/);
        assert.equal((await road(4)).road,null);assert.equal((await walk(4)).walk,null);
        const previousCount=calls.length;
        const roads=await Promise.all([road(5,true),road(6,true),road(7,true)]);
        assert.ok(roads.every(p=>p.road.state==='routed'));assert.equal(roads[0].road.coords.length,100);
        assert.equal((await walk(7)).walk,null,'road recovery must not touch walking cache');
        assert.deepEqual(calls.slice(previousCount),[['drive',200]]);
        const walks=await Promise.all([walk(8,true),walk(9,true)]);
        assert.ok(walks.every(p=>p.walk.state==='routed'));assert.equal(walks[0].walk.coords.length,48);
        assert.deepEqual(calls.slice(previousCount),[['drive',200],['walk',200]]);
        const outside=await go('PLAN_DRIVE','DRIVE_PLAN_RESULT',{...point,origin:[0,0],request:10,retryGraph:true});
        assert.equal(outside.road.state,'uncovered');
        assert.equal((await walk(10,true)).walk.state,'routed','healthy memo is reused even if caller supplies explicit permission');
        assert.deepEqual(calls.slice(previousCount),[['drive',200],['walk',200]]);
    }
});

test('comparison retry preserves a healthy rail + sibling, retains only owned focus and ignores old pins',{timeout:15000},async()=>{
    const network=nycCorridorLayout(),origin=network.stations[0].geometry.coordinates,destination=network.stations.at(-1).geometry.coordinates;
    const p=await options('new-york',origin,destination,network);
    assert.ok(p.journey.route);
    for(const mode of ['drive','walk']){
        const isRoad=mode==='drive', failed=isRoad?{drive:null}:{walk:null};
        const retry='[data-graph-retry="'+mode+'"]', toggle=isRoad?'[data-toggle-driving]':'[data-toggle-fullwalk]';
        const post=isRoad?'requestDrive':'requestFullWalk', reply=isRoad?'DRIVE_PLAN_RESULT':'FULL_WALK_RESULT';
        const response=request=>({request,[isRoad?'road':'walk']:isRoad?p.drive:p.walk});
        for(const focused of ['retry','external','#set-origin-btn','#set-dest-btn']){
            const f=view({...p,...failed}); f.resumeTripView();
            const sibling=isRoad?f.ctx.fullWalk:f.ctx.driveResult;
            const original=f.ctx.journeyResult;
            assert.equal(f.controls.get(retry).label,isRoad?'Retry mapped driving':'Retry mapped walking');
            assert.match(f.witness.html,isRoad?/The local road graph could not be loaded/:/The walking graph could not be loaded/);
            f.controls.get(retry).focus();f[post]();f[post]();
            assert.match(f.witness.html,isRoad?/Retrying the local road graph/:/Retrying the local walking graph/);
            assert.match(f.controls.get(retry).attrs,/aria-disabled="true"/);
            assert.equal(f.document.activeElement,f.controls.get(retry));
            assert.equal(f.requests.length,1);assert.equal(f.requests[0].payload.retryGraph,true);
            const foreign={isConnected:true,label:'Map layers'};
            if(focused!=='retry')f.document.activeElement=focused==='external'?foreign:f.controls.get(focused);
            const activeRequest=f.requests[0].payload.request;
            f.receive(reply,response(activeRequest+100));
            assert.equal(f.controls.has(toggle),false,'late reply from a different trip changes nothing');
            f.receive(reply,response(activeRequest));
            assert.equal(f.document.activeElement,focused==='retry'?f.controls.get(toggle):focused==='external'?foreign:f.controls.get(focused));
            assert.equal(f.ctx.journeyResult,original);
            assert.equal(isRoad?f.ctx.fullWalk:f.ctx.driveResult,sibling);
            assert.deepEqual(f.counts(),{rail:1,road:isRoad?0:1,walk:isRoad?1:0});
            assert.equal(f.requests.length,1,'a successful retry does not trigger a replan');
        }
        const closed=view({...p,...failed});closed.resumeTripView();closed[post]();
        const hiddenControl={isConnected:true,label:'Map layers'};
        closed.ctx.panelOpen=false;closed.document.activeElement=hiddenControl;
        const painted=closed.counts();
        closed.receive(reply,response(closed.requests[0].payload.request));
        assert.equal(closed.document.activeElement,hiddenControl);
        assert.equal(isRoad?closed.ctx.driveResult:closed.ctx.fullWalk,isRoad?p.drive:p.walk);
        assert.deepEqual(closed.counts(),painted,'a completed comparison never auto-enables its overlay');
        const canceled=view({...p,...failed});canceled.resumeTripView();canceled[post]();
        const freshDestination=[destination[0]+.001,destination[1]];
        canceled.ctx.journeyDestination={coordinates:freshDestination};canceled.planJourney();
        canceled.receive(reply,response(canceled.requests[0].payload.request));
        assert.equal(canceled.ctx.journeyDestination.coordinates,freshDestination);
        assert.equal(canceled.ctx.journeyRequest,6);
        assert.equal(canceled.ctx.driveResult,undefined);assert.equal(canceled.ctx.fullWalk,undefined);
        assert.deepEqual(canceled.counts(),{rail:0,road:0,walk:0});
    }
});

test('same-node mapped comparisons keep real estimates without claiming a drawable line',{timeout:10000},async()=>{
    const origin=[-74.002578,40.739777],roadEnd=[-74.002678,40.739977],walkEnd=[-74.002778,40.739877];
    const ask=engine('new-york');
    const cases=[
        ['drive',roadEnd,'PLAN_DRIVE','DRIVE_PLAN_RESULT','road'],
        ['walk',walkEnd,'PLAN_FULL_WALK','FULL_WALK_RESULT','walk'],
    ];
    for(const [i,[mode,destination,askType,replyType,key]] of cases.entries()){
        const journey=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{origin,destination,request:11+i});
        const graph=(await ask(askType,replyType,{origin,destination,request:11+i}))[key];
        assert.equal(graph.state,'routed');assert.equal(graph.coords.length,1);
        if(mode==='drive'){
            assert.equal(graph.meters,0);assert.equal(graph.seconds,0);
            assert.ok(graph.snapMeters.every(m=>m>0));
        }else assert.ok(graph.meters>20&&graph.meters<21);
        for(const reported of [graph,{...graph,coords:[graph.coords[0],[...graph.coords[0]]]}]){
            const f=view({city:'new-york',journey,origin,destination,[mode]:reported});
            // The comparison result is still trusted; only the map affordance is suppressed.
            f.resumeTripView();
            assert.match(f.witness.html,mode==='drive'?/0\.00 km on mapped roads/:/0\.02 km estimated access/);
            assert.match(f.witness.html,mode==='drive'?/no mapped road segment/:/no mapped walking segment/);
            assert.doesNotMatch(f.witness.html,mode==='drive'?/data-toggle-driving/:/data-toggle-fullwalk/);
        }
    }
    const farther=await options('new-york',origin,[-73.99099,40.73448]);
    assert.ok(farther.drive.coords.length>1&&farther.walk.coords.length>1);
    const shown=view(farther);shown.resumeTripView();
    assert.match(shown.witness.html,/Hide car route/);assert.match(shown.witness.html,/Hide walking route/);
    assert.deepEqual(shown.counts(),{road:1,walk:1,rail:0});
});

test('first focused Compare stays keyboard reachable through 503 and hands to its own Retry, never to another pane',{timeout:15000},async()=>{
    const network=nycCorridorLayout(),origin=network.stations[0].geometry.coordinates,destination=network.stations.at(-1).geometry.coordinates;
    const p=await options('new-york',origin,destination,network);
    assert.ok(p.journey.route);
    for(const mode of ['drive','walk']){
        const isRoad=mode==='drive',compare=isRoad?'[data-compare-driving]':'[data-compare-walk]',retry='[data-graph-retry="'+mode+'"]';
        const sibling=isRoad?'[data-compare-walk]':'[data-compare-driving]';
        const post=isRoad?'requestDrive':'requestFullWalk',reply=isRoad?'DRIVE_PLAN_RESULT':'FULL_WALK_RESULT',key=isRoad?'road':'walk';
        let online=false, fetches=0;
        const actual=engine('new-york',network,(url,packaged)=>{
            if(!/nyc-(walk|drive)\./.test(url.pathname))return packaged();
            fetches++;return online?packaged():new Response(null,{status:503});
        });
        const input={origin,destination,request:5},workerCall=retryGraph=>actual(
            isRoad?'PLAN_DRIVE':'PLAN_FULL_WALK',reply,{...input,retryGraph});
        const failure=await workerCall(undefined);
        assert.equal(failure[key],null);
        for(const focused of ['originating','external','sibling','body','closed','new pins']){
            const f=view({...p,drive:undefined,walk:undefined});
            f.resumeTripView();
            const before=f.controls.get(compare);
            before.focus();f[post]();f[post]();
            assert.equal(before.isConnected,false);
            const waiting=f.controls.get(compare);
            assert.equal(waiting,f.document.activeElement);
            assert.match(waiting.attrs,/aria-disabled="true"/);
            assert.equal(f.requests.length,1);assert.notEqual(f.requests[0].payload.retryGraph,true);
            const outside={isConnected:true,label:'Map layers'};
            if(focused==='external'||focused==='closed')f.document.activeElement=outside;
            if(focused==='closed')f.ctx.panelOpen=false;
            if(focused==='sibling')f.controls.get(sibling).focus();
            if(focused==='body')f.document.activeElement=f.document.body;
            if(focused==='new pins'){
                f.ctx.journeyDestination={coordinates:[destination[0]+.001,destination[1]]};
                f.planJourney();f.resumeTripView();
            }
            f.receive(reply,{...failure,request:f.requests[0].payload.request});
            if(focused==='new pins'){
                assert.equal(f.controls.has(retry),false);
                assert.equal(f.ctx.journeyRequest,6);
                assert.equal(f.document.activeElement,f.document.body);
                continue;
            }
            assert.ok(f.controls.has(retry));assert.match(f.controls.get(retry).attrs,/aria-disabled="false"/);
            assert.equal(f.ctx.journeyResult,p.journey);
            if(focused==='external'||focused==='closed')assert.equal(f.document.activeElement,outside);
            else if(focused==='sibling')assert.equal(f.document.activeElement,f.controls.get(sibling));
            else if(focused==='body')assert.equal(f.document.activeElement,f.document.body);
            else {
                assert.equal(f.document.activeElement,f.controls.get(retry));f[post]();
                assert.equal(f.requests.at(-1).payload.retryGraph,true);
                online=true;
                const success=await workerCall(true);
                assert.equal(success[key].state,'routed');
                f.receive(reply,{...success,request:f.requests.at(-1).payload.request});
                assert.equal(f.document.activeElement,f.controls.get(isRoad?'[data-toggle-driving]':'[data-toggle-fullwalk]'));
            }
        }
        const healthy=view({...p,drive:undefined,walk:undefined});
        healthy.resumeTripView();healthy.controls.get(compare).focus();healthy[post]();
        const available=await workerCall(undefined);
        assert.equal(available[key].state,'routed');
        healthy.receive(reply,{...available,request:healthy.requests[0].payload.request});
        assert.equal(healthy.document.activeElement,healthy.controls.get(isRoad?'[data-toggle-driving]':'[data-toggle-fullwalk]'));
        assert.equal(healthy.controls.has(retry),false);
        assert.equal(fetches,2,'one first request and one explicit Retry only');
    }
});

test('owned same-node success moves to the current non-tab-stop result note, not a fake toggle or another mode',{timeout:15000},async()=>{
    const origin=[-74.002578,40.739777],stable=engine('new-york');
    for(const mode of ['drive','walk']){
        const isRoad=mode==='drive',destination=isRoad?[-74.002678,40.739977]:[-74.002778,40.739877],result=isRoad?'road':'walk';
        const msg=isRoad?'PLAN_DRIVE':'PLAN_FULL_WALK',reply=isRoad?'DRIVE_PLAN_RESULT':'FULL_WALK_RESULT',
            post=isRoad?'requestDrive':'requestFullWalk';
        const retry='[data-graph-retry="'+mode+'"]',compare=isRoad?'[data-compare-driving]':'[data-compare-walk]';
        const note='[data-graph-result-note="'+mode+'"]',toggle=isRoad?'[data-toggle-driving]':'[data-toggle-fullwalk]';
        const journey=await stable('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{origin,destination,request:5});
        const selected=isRoad?/nyc-drive\./:/nyc-walk\./;
        let offline=true;const hits=[];
        const worker=engine('new-york',undefined,(url,packaged)=>{
            if(!selected.test(url.pathname))return packaged();
            hits.push(offline?503:200);
            return offline?new Response(null,{status:503}):packaged();
        });
        const first=await worker(msg,reply,{origin,destination,request:5});assert.equal(first[result],null);
        offline=false;
        const ready=await worker(msg,reply,{origin,destination,request:5,retryGraph:true});
        assert.equal(ready[result].state,'routed');assert.equal(ready[result].coords.length,1);
        assert.deepEqual(hits,[503,200]);
        for(const phase of ['retry','first','external','body','closed','stale','idle']){
            const f=view({city:'new-york',journey,origin,destination});f.resumeTripView();
            f.controls.get(compare).focus();
            if(phase!=='idle')f[post]();
            if(!['first','idle'].includes(phase)){
                f.receive(reply,{...first,request:f.requests[0].payload.request});
                assert.equal(f.document.activeElement,f.controls.get(retry));
                f[post]();
                assert.equal(f.requests.at(-1).payload.retryGraph,true);
            }
            const foreign={label:'Map layers',isConnected:true};
            if(phase==='external'||phase==='closed')f.document.activeElement=foreign;
            if(phase==='body')f.document.activeElement=f.document.body;
            if(phase==='closed')f.ctx.panelOpen=false;
            if(phase==='stale'){
                f.ctx.journeyDestination={coordinates:[destination[0]+.001,destination[1]]};f.planJourney();f.resumeTripView();
            }
            f.receive(reply,{...ready,request:f.requests.filter(m=>m.type===msg).at(-1)?.payload.request??0});
            if(phase==='stale'||phase==='idle'){
                assert.equal(f.ctx.journeyRequest,phase==='stale'?6:5);assert.equal(f.controls.has(note),false);continue;
            }
            const output=f.controls.get(note);
            assert.equal(output.tag,'p');assert.match(output.attrs,/tabindex="-1"/);
            assert.match(output.label,isRoad?/no mapped road segment/:/no mapped walking segment/);
            assert.equal(f.controls.has(toggle),false);assert.equal(f.controls.has(retry),false);
            assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});
            assert.equal(f.document.activeElement,phase==='first'||phase==='retry'?output:
                phase==='external'||phase==='closed'?foreign:f.document.body);
        }
    }
});


test('paused Service edits and Refresh times keep exact mapped comparisons and independent map preferences',{timeout:15000},async()=>{
    const network=nycCorridorLayout(),origin=network.stations[0].geometry.coordinates,destination=network.stations.at(-1).geometry.coordinates;
    const engineRequest=engine('new-york',network);
    let next=40;
    const graph=async(type,event)=>await engineRequest(type,event,{request:next++,origin,destination});
    const p={city:'new-york',origin,destination,lines:structuredClone(network.lines),stations:network.stations,
        journey:await engineRequest('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{request:5,dispatchRevision:0,origin,destination}),
        drive:(await graph('PLAN_DRIVE','DRIVE_PLAN_RESULT')).road,walk:(await graph('PLAN_FULL_WALK','FULL_WALK_RESULT')).walk};
    assert.ok(p.journey.route);assert.equal(p.drive.state,'routed');assert.equal(p.walk.state,'routed');
    const proofs=[];
    for(const action of ['refresh','fleet','interval']){
        const f=view(p);
        f.ctx.fullWalkVisible=false;f.resumeTripView();
        const before={clock:p.journey.plannedAt,rail:p.journey.route.legs[0].lineId,cards:[
            /Hide car route/.test(f.witness.html),/Show walking route/.test(f.witness.html)],map:f.counts()};
        assert.deepEqual(before.cards,[true,true]);assert.deepEqual(before.map,{road:1,walk:0,rail:1});
        if(action==='refresh'){
            f.planJourney();
        }else{
            f.ctx.leftPanelMode='route-details';f.hideTripMap();
            if(action==='fleet')f.changeFleet(f.ctx.lines.features[0],1);
            else f.changeInterval(f.ctx.lines.features[0],240);
            const edit=f.requests.at(-1);assert.equal(edit.type,action==='fleet'?'SET_FLEET':'SET_INTERVAL');
            engineRequest.send(edit.type,edit.payload);
            f.ctx.leftPanelMode='journey-planner';f.resumeTripView();
        }
        const request=f.requests.at(-1);
        assert.equal(request.type,'PLAN_JOURNEY');assert.deepEqual([...request.payload.origin],origin);
        assert.deepEqual([...request.payload.destination],destination);
        assert.equal(f.ctx.journeyResult,null,'old rail plan is never shown as fresh');
        assert.deepEqual(f.counts(),{road:1,walk:0,rail:0});
        assert.equal(f.ctx.driveResult,p.drive);assert.equal(f.ctx.fullWalk,p.walk);
        assert.ok(f.requests.every(m=>m.type!=='PLAN_DRIVE'&&m.type!=='PLAN_FULL_WALK'));
        const plan=await engineRequest('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',request.payload);
        assert.equal(plan.plannedAt,before.clock);assert.ok(plan.route);
        f.receive('JOURNEY_PLAN_RESULT',plan);
        const after={road:f.ctx.driveResult,walk:f.ctx.fullWalk,map:f.counts(),cards:[
            /Hide car route/.test(f.witness.html),/Show walking route/.test(f.witness.html)]};
        assert.deepEqual(after,{road:p.drive,walk:p.walk,map:{road:1,walk:0,rail:1},cards:[true,true]});
        const cmpRoad=(await graph('PLAN_DRIVE','DRIVE_PLAN_RESULT')).road,cmpWalk=(await graph('PLAN_FULL_WALK','FULL_WALK_RESULT')).walk;
        assert.equal(JSON.stringify(cmpRoad),JSON.stringify(p.drive));
        assert.equal(JSON.stringify(cmpWalk),JSON.stringify(p.walk));
        proofs.push({action,before,after:{map:after.map,cards:after.cards},pins:[origin,destination],refetchNeeded:false,
            road:[cmpRoad.meters,cmpRoad.seconds,cmpRoad.coords.length],walk:[cmpWalk.meters,cmpWalk.coords.length]});
    }
    // Even without a rail-state change a changed pin must not inherit either comparison.
    const f=view(p);f.resumeTripView();
    f.ctx.journeyDestination={coordinates:[destination[0]+.004,destination[1]+.001]};
    f.planJourney();
    f.receive('DRIVE_PLAN_RESULT',{request:5,road:p.drive});
    f.receive('FULL_WALK_RESULT',{request:5,walk:p.walk});
    assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});
    assert.equal(f.ctx.driveResult,undefined);assert.equal(f.ctx.fullWalk,undefined);
    assert.equal(proofs.length,3);
});

test('pending comparisons keep their own ordered-pin token through a rail refresh; duplicates, wrong mode and new context do not apply',{timeout:15000},async()=>{
    const network=nycCorridorLayout(),origin=network.stations[0].geometry.coordinates,destination=network.stations.at(-1).geometry.coordinates;
    const p=await options('new-york',origin,destination,network);
    assert.ok(p.journey.route);
    const f=view({...p,drive:undefined,walk:undefined});
    f.resumeTripView();
    const wait={};const requests=[];
    const actual=engine('new-york',network,(url,packaged)=>{
        const mode=url.pathname.includes('-drive.')?'drive':'walk';
        requests.push(mode);
        return new Promise(resolve=>{wait[mode]=()=>resolve(packaged());});
    });
    f.requestDrive();f.requestFullWalk();
    const [roadPost,walkPost]=f.requests;
    assert.notEqual(roadPost.payload.request,walkPost.payload.request);
    const road=actual(roadPost.type,'DRIVE_PLAN_RESULT',roadPost.payload);
    const walk=actual(walkPost.type,'FULL_WALK_RESULT',walkPost.payload);
    f.planJourney();f.resumeTripView();
    assert.match(f.witness.html,/Finding mapped car route/);
    assert.match(f.witness.html,/Finding mapped walking route/);
    assert.equal(f.ctx.journeyResult,null);assert.deepEqual(f.counts(),{rail:0,road:0,walk:0});
    f.requestDrive();f.requestFullWalk();
    assert.deepEqual(f.requests.map(m=>m.type),['PLAN_DRIVE','PLAN_FULL_WALK','PLAN_JOURNEY']);
    f.receive('FULL_WALK_RESULT',{request:roadPost.payload.request,walk:null});
    assert.equal(f.ctx.fullWalk,undefined);assert.equal(f.ctx.fullWalkPending,true);
    const untouched={isConnected:true,label:'external Map layers'};
    f.document.activeElement=untouched;
    wait.walk();const walked=await walk;f.receive('FULL_WALK_RESULT',walked);
    assert.equal(f.ctx.fullWalk,walked.walk);assert.equal(f.ctx.fullWalkPending,false);
    wait.drive();const driven=await road;f.receive('DRIVE_PLAN_RESULT',driven);
    assert.equal(f.ctx.driveResult,driven.road);assert.equal(f.ctx.drivePending,false);
    assert.equal(f.document.activeElement,untouched);
    assert.deepEqual(requests,['drive','walk']);
    assert.deepEqual(f.counts(),{rail:0,road:0,walk:0},'completed checks should not auto-show paths');
    f.receive('DRIVE_PLAN_RESULT',{request:driven.request,road:null});
    f.receive('FULL_WALK_RESULT',{request:walked.request,walk:null});
    assert.equal(f.ctx.driveResult,driven.road);assert.equal(f.ctx.fullWalk,walked.walk);
    const late=f.requests.at(-1).payload;
    f.clearJourney();
    f.receive('JOURNEY_PLAN_RESULT',{...p.journey,...late});f.receive('DRIVE_PLAN_RESULT',driven);f.receive('FULL_WALK_RESULT',walked);
    assert.equal(f.ctx.journeyResult,null);assert.equal(f.ctx.driveResult,undefined);assert.equal(f.ctx.fullWalk,undefined);
    for(const changed of ['swap','city']){
        const next=view(p);next.resumeTripView();next.requestDrive();next.requestFullWalk();
        const [oldRoad,oldWalk]=next.requests.map(m=>m.payload.request);
        if(changed==='swap'){
            next.ctx.journeyOrigin={coordinates:destination};next.ctx.journeyDestination={coordinates:origin};
        }else next.ctx.ACTIVE_CITY='bangkok';
        next.planJourney();
        next.receive('DRIVE_PLAN_RESULT',{...driven,request:oldRoad});
        next.receive('FULL_WALK_RESULT',{...walked,request:oldWalk});
        assert.equal(next.ctx.driveResult,undefined);assert.equal(next.ctx.fullWalk,undefined);
        assert.deepEqual(next.counts(),{rail:0,road:0,walk:0});
    }
});

test('same-pin rail refresh retains an honest graph failure without retrying it; one explicit Retry requests a new token',{timeout:12000},async()=>{
    const network=nycCorridorLayout(),origin=network.stations[0].geometry.coordinates,destination=network.stations.at(-1).geometry.coordinates;
    const p=await options('new-york',origin,destination,network);
    const hits=[];let healthy=false;
    const engineRequest=engine('new-york',network,(url,packaged)=>{
        hits.push(healthy?200:503);return healthy?packaged():new Response(null,{status:503});
    });
    const f=view({...p,drive:undefined});
    f.resumeTripView();f.requestDrive();
    const first=f.requests[0];
    const failure=await engineRequest(first.type,'DRIVE_PLAN_RESULT',first.payload);
    f.receive('DRIVE_PLAN_RESULT',failure);
    assert.equal(f.ctx.driveResult,null);
    f.planJourney();f.resumeTripView();
    assert.match(f.witness.html,/The local road graph could not be loaded/);
    assert.match(f.witness.html,/Retry mapped driving/);
    assert.equal(f.ctx.fullWalk,p.walk);assert.deepEqual(hits,[503]);
    const retry='[data-graph-retry="drive"]';
    f.controls.get(retry).focus();f.requestDrive();
    const retried=f.requests.at(-1);assert.equal(retried.payload.retryGraph,true);
    assert.notEqual(retried.payload.request,first.payload.request);
    f.receive('DRIVE_PLAN_RESULT',failure);
    assert.equal(f.ctx.drivePending,true);
    assert.equal(f.document.activeElement,f.controls.get(retry));
    healthy=true;
    const answer=await engineRequest(retried.type,'DRIVE_PLAN_RESULT',retried.payload);
    f.receive('DRIVE_PLAN_RESULT',answer);
    assert.deepEqual(hits,[503,200]);assert.equal(f.ctx.driveResult.state,'routed');
    assert.equal(f.ctx.fullWalk,p.walk);assert.equal(f.ctx.journeyResult,null);
    assert.equal(f.document.activeElement,f.controls.get('[data-toggle-driving]'));
});

test('the genuine later rail reply leaves focus on the exact owned same-pin ground toggle or result note',{timeout:18000},async()=>{
    const network=nycCorridorLayout(),origin=network.stations[0].geometry.coordinates;
    const end=network.stations.at(-1).geometry.coordinates;
    const cases=[
        ['drive',end,'[data-toggle-driving]'],
        ['walk',end,'[data-toggle-fullwalk]'],
        ['drive',[-74.002678,40.739977],'[data-graph-result-note="drive"]'],
        ['walk',[-74.002778,40.739877],'[data-graph-result-note="walk"]'],
    ];
    const worker=engine('new-york',network);
    for(const [mode,destination,control] of cases){
        const road=mode==='drive',field=road?'road':'walk',compare=road?'[data-compare-driving]':'[data-compare-walk]';
        const older=await worker('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{request:5,dispatchRevision:0,origin,destination});
        for(const circumstance of ['owned','external','new focus after render','closed','different workspace','old reply','changed pins']){
            const f=view({city:'new-york',journey:older,lines:network.lines,origin,destination});
            f.resumeTripView();
            f.controls.get(compare).focus();
            road?f.requestDrive():f.requestFullWalk();
            f.planJourney();f.resumeTripView();
            const [groundPost,railPost]=f.requests;
            const graphEvent=road?'DRIVE_PLAN_RESULT':'FULL_WALK_RESULT';
            const current=await worker('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',railPost.payload);
            const grounded=await worker(groundPost.type,graphEvent,groundPost.payload);
            const result=grounded[field];
            assert.equal(result.state,'routed');
            assert.equal(result.coords.length===1,control.includes('result-note'));
            f.receive(graphEvent,grounded);
            const groundControl=f.controls.get(control);
            assert.equal(f.document.activeElement,groundControl);
            const external={isConnected:true,label:'Map layers'};
            if(circumstance==='external')f.document.activeElement=external;
            if(circumstance==='new focus after render')f.witness.acquireFocus=external;
            if(circumstance==='different workspace'){f.ctx.leftPanelMode='route-details';f.document.activeElement=external;}
            if(circumstance==='closed')f.ctx.panelOpen=false;
            if(circumstance==='old reply'){
                f.receive('JOURNEY_PLAN_RESULT',older);
                assert.equal(groundControl.isConnected,true);
                assert.equal(f.document.activeElement,groundControl);
                assert.equal(f.ctx.journeyResult,null);
            }
            if(circumstance==='changed pins'){
                f.ctx.journeyDestination={coordinates:[destination[0]+.002,destination[1]]};
                f.planJourney();f.resumeTripView();f.document.activeElement=external;
            }
            f.receive('JOURNEY_PLAN_RESULT',current);
            if(circumstance==='changed pins'){
                assert.equal(f.ctx.journeyResult,null);assert.equal(f.controls.has(control),false);
                assert.equal(f.document.activeElement,external);continue;
            }
            assert.equal(f.ctx.journeyResult,current);
            assert.equal(road?f.ctx.driveResult:f.ctx.fullWalk,result);
            if(circumstance==='different workspace')assert.equal(groundControl.isConnected,true);
            else assert.equal(groundControl.isConnected,false);
            if(circumstance==='owned'||circumstance==='old reply'){
                assert.equal(f.document.activeElement,f.controls.get(control));
                assert.notEqual(f.document.activeElement,groundControl);
            }else assert.equal(f.document.activeElement,circumstance==='closed'?f.document.body:external);
        }
    }
});


test('a current packaged rail reply preserves only the focused equivalent Journey endpoint action',{timeout:14000},async()=>{
    for(const [city,network] of [['new-york',nycCorridorLayout()],['bangkok',blueCorridorLayout()]]){
        const origin=network.stations[0].geometry.coordinates,destination=network.stations.at(-1).geometry.coordinates;
        const worker=engine(city,network);
        const earlier=await worker('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{request:5,dispatchRevision:0,origin,destination});
        assert.equal(earlier.route.legs.length,1);
        const initial={city,journey:earlier,lines:network.lines,origin,destination};
        const pending=()=>{
            const f=view(initial);f.resumeTripView();f.planJourney();f.resumeTripView();
            return f;
        };
        const request=pending().requests[0];
        const current=await worker(request.type,'JOURNEY_PLAN_RESULT',request.payload);
        assert.equal(current.route.legs.length,1);
        assert.equal(current.route.legs[0].lineId,network.lines[0].id);
        for(const action of ['#set-origin-btn','#set-dest-btn','[data-pick-station="origin"]','[data-pick-station="destination"]']){
            const player=pending(),old=player.controls.get(action);
            old.focus();
            player.receive('JOURNEY_PLAN_RESULT',earlier);
            assert.equal(player.ctx.journeyResult,null);
            assert.equal(player.document.activeElement,old);assert.equal(old.isConnected,true);
            player.receive('JOURNEY_PLAN_RESULT',current);
            const next=player.controls.get(action);
            assert.equal(old.isConnected,false);assert.notEqual(next,old);
            assert.equal(player.document.activeElement,next);assert.equal(next.focusOpts.preventScroll,true);
            assert.equal(player.ctx.journeyResult,current);assert.equal(player.counts().rail,1);
            assert.equal(player.requests.length,1);
        }
        for(const circumstance of ['outside','acquired','closed','hidden replacement','mismatched pane']){
            const player=pending(),key='[data-pick-station="destination"]',old=player.controls.get(key);
            const external={isConnected:true,label:'Map Layers'};
            old.focus();
            if(circumstance==='outside'||circumstance==='mismatched pane')player.document.activeElement=external;
            if(circumstance==='acquired')player.witness.acquireFocus=external;
            if(circumstance==='closed')player.ctx.panelOpen=false;
            if(circumstance==='hidden replacement')player.witness.hideEndpoint=key;
            if(circumstance==='mismatched pane')player.ctx.leftPanelMode='route-details';
            player.receive('JOURNEY_PLAN_RESULT',current);
            const expected=['closed','hidden replacement'].includes(circumstance)?player.document.body:external;
            assert.equal(player.document.activeElement,expected,circumstance);
            assert.equal(player.focus.length,1,circumstance);
        }
    }
});

test('a current first packaged road or walk answer does not retake the player’s newer Journey endpoint focus',{timeout:22000},async()=>{
    for(const [city,network] of [['new-york',nycCorridorLayout()],['bangkok',blueCorridorLayout()]]){
        const origin=network.stations[0].geometry.coordinates;
        // Stay on a supported road approach as well as the stock Blue rail alignment.
        const destination=network.stations.at(city==='bangkok'?-2:-1).geometry.coordinates;
        const worker=engine(city,network);
        const journey=await worker('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{request:5,dispatchRevision:0,origin,destination});
        assert.ok(journey.route);
        for(const [reply,field,start,compare] of [
            ['DRIVE_PLAN_RESULT','road','requestDrive','[data-compare-driving]'],
            ['FULL_WALK_RESULT','walk','requestFullWalk','[data-compare-walk]'],
        ]){
            if(city==='bangkok'&&field==='walk')continue;
            const pending=()=>{
                const f=view({city,journey,lines:network.lines,origin,destination});f.resumeTripView();
                f.controls.get(compare).focus();f[start]();return f;
            };
            const request=pending().requests[0];
            const current=await worker(request.type,reply,request.payload);
            const stale=await worker(request.type,reply,{...request.payload,request:request.payload.request+19});
            assert.equal(current[field].state,'routed');assert.ok(current[field].coords.length>1);
            const fail=engine(city,network,()=>new Response(null,{status:503}));
            const unavailable=await fail(request.type,reply,request.payload);
            assert.equal(unavailable[field],null);
            const other=city==='new-york'?await worker(field==='road'?'PLAN_FULL_WALK':'PLAN_DRIVE',field==='road'?'FULL_WALK_RESULT':'DRIVE_PLAN_RESULT',request.payload):null;
            for(const key of ['#set-origin-btn','#set-dest-btn','[data-pick-station="origin"]','[data-pick-station="destination"]']){
                const f=pending(),old=f.controls.get(key);
                old.focus();
                f.receive(reply,stale);
                if(other)f.receive(field==='road'?'FULL_WALK_RESULT':'DRIVE_PLAN_RESULT',other);
                assert.equal(old.isConnected,true);assert.equal(f.document.activeElement,old);
                const accepted=key==='#set-origin-btn'?unavailable:current;
                f.receive(reply,accepted);
                assert.equal(old.isConnected,false);
                const next=f.controls.get(key);
                assert.equal(f.document.activeElement,next);assert.equal(next.focusOpts.preventScroll,true);
                assert.equal(f.ctx.journeyResult,journey);assert.equal(f.counts().rail,1);assert.equal(f.requests.length,1);
            }
            for(const circumstance of ['outside','acquired','closed','hidden replacement','revision during render','pins during render']){
                const f=pending(),key='[data-pick-station="destination"]',old=f.controls.get(key);
                const external={isConnected:true,label:'Map Layers'};
                old.focus();
                if(circumstance==='outside')f.document.activeElement=external;
                if(circumstance==='acquired')f.witness.acquireFocus=external;
                if(circumstance==='closed')f.ctx.panelOpen=false;
                if(circumstance==='hidden replacement')f.witness.hideEndpoint=key;
                if(circumstance==='revision during render')f.witness.afterRender=()=>{f.ctx.dispatchRevision++;};
                if(circumstance==='pins during render')f.witness.afterRender=()=>{f.ctx.journeyDestination={coordinates:[destination[0]+.002,destination[1]]};};
                f.receive(reply,current);
                const expected=['outside','acquired'].includes(circumstance)?external:f.document.body;
                assert.equal(f.document.activeElement,expected,circumstance);
                assert.equal(old.isConnected,false);assert.equal(f.ctx.journeyResult,journey);
            }
            const moved=pending();
            moved.ctx.journeyDestination={coordinates:[destination[0]+.002,destination[1]]};moved.planJourney();moved.resumeTripView();
            const now=moved.controls.get('#set-dest-btn');now.focus();
            moved.receive(reply,current);
            assert.equal(moved.document.activeElement,now);assert.equal(now.isConnected,true);
            assert.equal(field==='road'?moved.ctx.driveResult:moved.ctx.fullWalk,undefined);
        }
    }
});

test('native keyboard Clear keeps focus on its visible replacement and never changes external or internal focus',{timeout:10000},async()=>{
    const network=nycCorridorLayout();
    const p=await options('new-york',network.stations[0].geometry.coordinates,network.stations.at(-1).geometry.coordinates,network);
    for(const activation of ['keyboard','pointer','outside','programmatic','internal','hidden successor','moved focus','closed pane']){
        const f=view(p);f.resumeTripView();
        assert.deepEqual(f.counts(),{rail:1,road:1,walk:1});
        const clear=f.controls.get('#clear-journey-btn');
        assert.equal(typeof clear.onclick,'function');
        const external={isConnected:true,label:'outside control'};
        if(activation==='outside'||activation==='internal')f.document.activeElement=external;
        else clear.focus();
        if(activation==='hidden successor')f.witness.hideClear=true;
        if(activation==='moved focus')f.witness.acquireFocus=external;
        if(activation==='closed pane')f.ctx.panelOpen=false;
        if(activation==='internal')f.clearJourney();
        else clear.onclick({detail:['pointer','outside'].includes(activation)?1:0,currentTarget:clear,isTrusted:activation!=='programmatic'});
        assert.equal(clear.isConnected,false);
        const newClear=f.controls.get('#clear-journey-btn');
        assert.ok(newClear.isConnected,'the same Clear action is still available');
        switch(activation){
            case 'keyboard':
                assert.equal(f.document.activeElement,newClear);assert.equal(newClear.focusOpts.preventScroll,true);break;
            case 'outside':case 'internal':case 'moved focus':
                assert.equal(f.document.activeElement,external);break;
            default:assert.equal(f.document.activeElement,f.document.body);
        }
        assert.deepEqual(f.counts(),{rail:0,road:0,walk:0});
        assert.equal(f.ctx.journeyOrigin,null);assert.equal(f.ctx.journeyDestination,null);
        assert.equal(f.ctx.journeyResult,null);assert.equal(f.ctx.driveResult,undefined);assert.equal(f.ctx.fullWalk,undefined);
        assert.equal(f.requests.length,0);
    }
});


const armedPickLifecycle=ts.transpile([
    part('function practicePinsAreDecorative(', 'function togglePracticeSites('),
    part('function openJourneyFromDock(', 'function handleFinishLineClick('),
    part('function nearestBuildStation(', 'function removableMapHit('),
    part('function onMapClick(', 'async function handleSaveApiConfig('),
    'globalThis.armedTest={setMode,setLeftPanelMode,onMapClick,openJourneyFromDock};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function mountedPick(plan,network){
    const f=view(plan),noop=()=>{};
    const node={classList:{toggle(){}},setAttribute(){},scrollTo(){}};
    const canvas={style:{cursor:''}},optionsControl={style:{}};
    const point=([lng,lat])=>({x:lng*100000,y:lat*100000});
    const selected=[],panelShows=[];
    Object.assign(f.ctx,{
        map:{getLayer:()=>true,getCanvas:()=>canvas,project:point,queryRenderedFeatures:()=>[]},
        stations:{features:network.stations},stationsToggle:{checked:true},SNAP_THRESHOLD:15,
        panelOpen:true,leftPanelMode:'journey-planner',ARL_MODE:false,practiceMarkers:[],matchMedia:()=>({matches:false}),
        clearStationService:()=>false,selectStationForInspection:id=>selected.push(id),setSelectedLine:noop,
        clearStationHover:noop,startNycConstructionSurvey:noop,updateDraftOptionsToggle:noop,updateDrawingUIState:noop,
        blueprintMemory:{summary:null},drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,costDisplay:null,
        buildTrackBtn:node,buildStationBtn:node,deleteBtn:node,constructionBtn:node,plannerBtn:node,analyticsBtn:node,
        constructionPanel:node,routeDetailsPanel:node,demandDetailsPanel:node,stationDetailsPanel:node,
        leftPanelContainer:{querySelector:()=>node},renderStationDetails:noop,
        showPanel(open,retain){f.ctx.panelOpen=open;panelShows.push([open,retain]);},
    });
    f.ctx.journeyPlannerPanel.classList=node.classList;
    f.document.getElementById=key=>key==='construction-options'?optionsControl:null;
    vm.runInContext(armedPickLifecycle,f.ctx);
    f.resumeTripView();
    return {...f,...f.ctx.armedTest,canvas,selected,point,panelShows};
}

test('explicit Clear disarms either active Journey map pick for pointer and keyboard; next station click inspects normally',{timeout:10000},async()=>{
    const network=nycCorridorLayout(),first=network.stations[0],last=network.stations.at(-1);
    const p=await options('new-york',first.geometry.coordinates,last.geometry.coordinates,network);
    for(const mode of ['set-origin','set-destination']){
        for(const activation of ['keyboard','pointer','pointer with outside focus','scripted','helper','closed pane']){
            const f=mountedPick(p,network),layout=JSON.stringify([f.ctx.lines.features,f.ctx.stations.features]);
            f.setMode(mode);
            assert.equal(f.ctx.panelOpen,false);
            assert.equal(f.canvas.style.cursor,'crosshair');
            f.setLeftPanelMode('journey-planner'); // Same-workspace fast path leaves the pick armed.
            assert.equal(f.ctx.mode,mode);
            const clear=f.controls.get('#clear-journey-btn'),external={isConnected:true,label:'external'};
            if(activation==='keyboard'||activation==='pointer')clear.focus();else f.document.activeElement=external;
            if(activation==='closed pane')f.ctx.panelOpen=false;
            if(activation==='helper')f.clearJourney();
            else clear.onclick({isTrusted:activation!=='scripted',detail:activation==='keyboard'?0:1,currentTarget:clear});
            const intentional=!['scripted','helper','closed pane'].includes(activation);
            assert.equal(f.ctx.mode,intentional?'none':mode);
            assert.equal(f.canvas.style.cursor,intentional?'':'crosshair');
            assert.equal(f.ctx.panelOpen,activation!=='closed pane');
            assert.equal(f.ctx.journeyOrigin,null);assert.equal(f.ctx.journeyDestination,null);
            assert.deepEqual(f.counts(),{rail:0,road:0,walk:0});assert.equal(f.requests.length,0);
            assert.equal(f.document.activeElement,activation==='keyboard'?f.controls.get('#clear-journey-btn'):
                activation==='pointer'?f.document.body:external);
            const [lng,lat]=last.geometry.coordinates;
            f.onMapClick({point:f.point(last.geometry.coordinates),lngLat:{lng,lat}});
            assert.equal(JSON.stringify([f.ctx.lines.features,f.ctx.stations.features]),layout);
            assert.equal(f.requests.length,0);
            if(intentional){
                assert.equal(f.ctx.leftPanelMode,'station-details');
                assert.ok(f.selected.includes(last.id));assert.equal(f.ctx.journeyOrigin,null);assert.equal(f.ctx.journeyDestination,null);
            }else{
                assert.equal(f.ctx.leftPanelMode,'journey-planner');
                assert.deepEqual([...(mode==='set-origin'?f.ctx.journeyOrigin:f.ctx.journeyDestination).coordinates],last.geometry.coordinates);
            }
        }
    }
    for(const mode of ['draw-track','place-station','delete']){
        const f=mountedPick(p,network);
        f.setMode(mode);f.setLeftPanelMode('journey-planner');
        f.ctx.drawingLinePoints=[[1,2],[3,4]];
        const draft=f.ctx.drawingLinePoints,cursor=f.canvas.style.cursor,clear=f.controls.get('#clear-journey-btn');
        clear.focus();clear.onclick({isTrusted:true,detail:0,currentTarget:clear});
        assert.equal(f.ctx.mode,mode);assert.equal(f.ctx.drawingLinePoints,draft);assert.equal(f.canvas.style.cursor,cursor);
        assert.equal(f.document.activeElement,f.controls.get('#clear-journey-btn'));
        assert.equal(f.requests.length,0);
    }
});
test('Journey dock reopening a hidden pick cancels the invisible map tool without replanning or dropping its old trip',{timeout:15000},async()=>{
    assert.match(app,/openTrip:openJourneyFromDock/);
    for(const [city,layout,a,b] of [
        ['bangkok',blueCorridorLayout(),3,4],['new-york',nycCorridorLayout(),0,5],
    ]){
        const plan=await options(city,layout.stations[a].geometry.coordinates,layout.stations[b].geometry.coordinates,layout);
        assert.ok(plan.journey.route&&plan.drive?.coords.length>1);
        for(const mode of ['set-origin','set-destination'])for(const active of ['dock','outside'])for(const wait of ['settled','needs refresh','pending']){
            const f=mountedPick(plan,layout),ctx=f.ctx;
            const original=[ctx.journeyOrigin,ctx.journeyDestination,ctx.journeyResult,ctx.driveResult,ctx.fullWalk];
            const routes=()=>JSON.stringify(Object.fromEntries(Object.entries(f.layers).filter(([name])=>name.startsWith('journey-'))));
            const rails=routes(),currentOrigin=f.controls.get('#set-origin-btn');
            const revision=ctx.journeyRequest,graph=ctx.groundPair,dock={id:'ac-journey',isConnected:true};
            const owner=active==='dock'?dock:{label:'external focus',isConnected:true};
            f.document.activeElement=owner;
            f.setMode(mode);assert.equal(ctx.panelOpen,false);assert.equal(f.canvas.style.cursor,'crosshair');
            if(wait==='pending')ctx.tripChecking=true;
            if(wait==='needs refresh')ctx.tripNeedsRefresh=true;
            f.openJourneyFromDock();
            assert.equal(ctx.mode,'none');assert.equal(ctx.panelOpen,true);assert.equal(f.canvas.style.cursor,'');
            assert.deepEqual(f.panelShows.at(-1),[true,true]);
            for(const [i,value] of [ctx.journeyOrigin,ctx.journeyDestination,ctx.journeyResult,ctx.driveResult,ctx.fullWalk].entries())
                assert.equal(value,original[i]);
            assert.equal(ctx.journeyRequest,revision);assert.equal(ctx.groundPair,graph);
            assert.equal(routes(),rails);assert.equal(f.document.activeElement,owner);
            assert.equal(f.controls.get('#set-origin-btn'),currentOrigin);assert.deepEqual(f.requests,[]);
            if(wait==='settled'){
                const next=layout.stations[(b+1)%layout.stations.length], [lng,lat]=next.geometry.coordinates;
                f.onMapClick({point:f.point(next.geometry.coordinates),lngLat:{lng,lat}});
                assert.equal(ctx.leftPanelMode,'station-details');
                assert.ok(f.selected.includes(next.id));
                assert.equal(ctx.journeyOrigin,original[0]);assert.equal(ctx.journeyDestination,original[1]);
                assert.deepEqual(f.requests,[]);
            }
        }
        for(const flag of ['ARL_MODE','RUSH_MODE']){
            const f=mountedPick(plan,layout);
            f.setMode('set-origin');f.ctx[flag]=true;f.openJourneyFromDock();
            assert.equal(f.ctx.mode,'set-origin');assert.equal(f.ctx.panelOpen,true);
            assert.deepEqual(f.panelShows.at(-1),[true,undefined]);
        }
        const regular=mountedPick(plan,layout);regular.ctx.panelOpen=false;regular.openJourneyFromDock();
        assert.equal(regular.ctx.mode,'none');assert.deepEqual(regular.panelShows.at(-1),[true,undefined]);
    }
});

test('opt-in roads can finish independently of rail for the current ordinary Journey pins', {timeout:15000}, async()=>{
    const compare='[data-compare-driving]',toggle='[data-toggle-driving]';
    for(const [city,layout,start,end,first] of [
        ['bangkok',blueCorridorLayout(),0,4,'road'],
        ['new-york',nycCorridorLayout(),0,2,'rail'],
    ]){
        const origin=layout.stations[start].geometry.coordinates,destination=layout.stations[end].geometry.coordinates;
        let roads=0,releaseWalk,releaseDrive,walkStarted,roadStarted;
        const didWalkStart=new Promise(resolve=>walkStarted=resolve),didRoadStart=new Promise(resolve=>roadStarted=resolve);
        const isWalk=path=>/(bangkok-walk\.json|nyc-walk\.pack)\.gz$/.test(path);
        const isRoad=path=>/-drive\.json\.gz$/.test(path);
        const worker=engine(city,layout,(url,packaged)=>{
            const path=url.pathname;
            if(isWalk(path)){
                walkStarted();
                if(first==='road')return new Promise(resolve=>{releaseWalk=()=>resolve(packaged());});
            }
            if(isRoad(path)){
                roads++;roadStarted();
                if(first==='rail')return new Promise(resolve=>{releaseDrive=()=>resolve(packaged());});
            }
            return packaged();
        });
        const f=view({city,journey:null,origin,destination,lines:layout.lines,stations:layout.stations}),{ctx}=f;
        ctx.CAREER_MODE=city==='new-york';
        f.planJourney();f.resumeTripView();
        assert.equal(ctx.tripChecking,true);
        assert.equal(roads,0);
        assert.deepEqual(f.requests.map(m=>m.type),['PLAN_JOURNEY']);
        assert.ok(!f.controls.has('[data-compare-walk]'),'full walking keeps its prior availability');
        const railPending=worker('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',f.requests[0].payload);
        await didWalkStart;
        const choice=f.controls.get(compare);
        assert.equal(choice?.label,'Compare a car trip');
        f.document.activeElement=choice;choice.onclick();
        const pending=f.controls.get(compare);
        assert.equal(pending.label,'Finding mapped car route…');
        assert.match(pending.attrs,/aria-disabled="true"/);
        assert.equal(f.document.activeElement,pending);
        pending.onclick();
        assert.deepEqual(f.requests.map(m=>m.type),['PLAN_JOURNEY','PLAN_DRIVE'],'no duplicate request or rail retry');
        const roadPending=worker('PLAN_DRIVE','DRIVE_PLAN_RESULT',f.requests[1].payload);
        await didRoadStart;
        const acceptRoad=async()=>{
            const result=await roadPending;
            assert.equal(result.road.state,'routed');assert.ok(result.road.meters>2000);
            f.receive('DRIVE_PLAN_RESULT',result);
            const show=f.controls.get(toggle);
            assert.equal(f.document.activeElement,show);assert.equal(show.focusOpts.preventScroll,true);
            show.onclick();
            assert.equal(f.layers['journey-road'][0].geometry.coordinates,result.road.coords);
            return result;
        };
        const acceptRail=async()=>{
            const result=await railPending;
            assert.ok(result.route?.legs.length);
            f.receive('JOURNEY_PLAN_RESULT',result);
            assert.equal(ctx.journeyResult,result);assert.equal(ctx.tripChecking,false);
            return result;
        };
        let road,rail;
        if(first==='road'){
            road=await acceptRoad();
            assert.equal(ctx.tripChecking,true,'a road result never marks rail complete');
            assert.equal(f.counts().rail,0);
            releaseWalk();
            rail=await acceptRail();
            assert.equal(f.document.activeElement,f.controls.get(toggle),'rail preserves newer focus on the shown road');
            assert.equal(f.document.activeElement.focusOpts.preventScroll,true);
        }else{
            rail=await acceptRail();
            assert.equal(ctx.drivePending,true);
            assert.equal(f.document.activeElement,f.controls.get(compare),'rail preserves the in-flight road opener');
            assert.equal(f.document.activeElement.focusOpts.preventScroll,true);
            releaseDrive();
            road=await acceptRoad();
        }
        assert.equal(roads,1);
        assert.deepEqual(f.counts(),{rail:1,road:1,walk:0});
        assert.deepEqual(f.requests.map(m=>m.type),['PLAN_JOURNEY','PLAN_DRIVE']);

        // Clear, then submit the same coordinates as a new lineage.
        f.clearJourney();
        assert.ok(!f.controls.has(compare));
        ctx.journeyOrigin={coordinates:origin};ctx.journeyDestination={coordinates:destination};
        f.planJourney();f.resumeTripView();
        f.controls.get(compare).onclick();
        const external={isConnected:true};f.document.activeElement=external;
        f.receive('JOURNEY_PLAN_RESULT',rail);f.receive('DRIVE_PLAN_RESULT',road);
        assert.equal(f.document.activeElement,external);
        assert.equal(ctx.journeyResult,null);assert.equal(ctx.driveResult,undefined);
        assert.equal(ctx.tripChecking,true);assert.equal(ctx.drivePending,true);
        assert.deepEqual(f.counts(),{rail:0,road:0,walk:0});
        assert.deepEqual(f.requests.map(m=>m.type),['PLAN_JOURNEY','PLAN_DRIVE','PLAN_JOURNEY','PLAN_DRIVE']);
    }
});

test('the early road action requires both current owned pins and preserves the ARL and Rush availability rules',()=>{
    const layout=nycCorridorLayout(),origin=layout.stations[0].geometry.coordinates,destination=layout.stations[2].geometry.coordinates;
    const compare='[data-compare-driving]';
    for(const variant of ['partial','foreign pair','closed','historical','rush']){
        const f=view({city:'new-york',journey:null,origin,destination,lines:layout.lines,stations:layout.stations});
        if(variant==='partial')f.ctx.journeyDestination=null;
        if(variant==='foreign pair')f.ctx.groundPair=JSON.stringify(['new-york',destination,origin]);
        if(variant==='closed')f.ctx.panelOpen=false;
        if(variant==='historical')f.ctx.ARL_MODE=true;
        if(variant==='rush')f.ctx.RUSH_MODE=true;
        f.resumeTripView();
        assert.ok(!f.controls.has(compare),variant);
        assert.deepEqual(f.requests,[],variant);
        if(variant==='historical'||variant==='rush'){
            f.ctx.journeyResult={reason:'No connected rail trip.'};
            f.resumeTripView();
            assert.equal(f.controls.has(compare),variant==='historical','only ARL retains its existing post-rail road action');
        }
    }
});

const refreshCode=ts.transpile([
    part('function groundComparisonPair(', 'function hideTripMap('),
    part('function setLeftPanelMode(', 'function setMode('),
    part('let cohortRequest=0;', 'function renderDemandDetailsPanel('),
    part('function hideTripMap(', 'function updateJourneyAge('),
    part('function updateJourneyAge(', 'type JourneyFocusMap'),
    part('type JourneyFocusMap', 'function fitJourney()'),
    part('function showJourneyOnMap(', 'function clearStationHover('),
    part('function escapeHtml(', 'function changeFleet('),
    part('function formatJourneyTime(', 'function renderUI()'),
    'function receiveRefresh(type,payload){if(false){',
    part("        } else if (type === 'JOURNEY_PLAN_RESULT') {","        } else if(type==='FULL_WALK_RESULT'){"),
    '}}globalThis.p={renderJourneyPlannerPanel,planJourney,receiveRefresh,clearJourney,requestCohort,receiveNycCohort};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function mountRefresh(city,network,result,{origin,destination,demoCoordinates=[]}){
    let active,version=0,nextFocus=null,hideTarget=null;
    const reports=[],posts=[],layers=new Map(),c=new Map();
    class Control{
        constructor(key){this.key=key;this.isConnected=true;this.hidden=false;this.disabled=false;this.id=++version;this.dataset={};}
        focus(options){if(this.hidden||this.disabled||!this.isConnected)return;active=this;reports.push({node:this,options});}
        getClientRects(){return this.hidden||!this.isConnected?[]:[{}];}
        closest(){return this.hidden?this:null;}
        setAttribute(){}
        append(...items){this.children=items;}
    }
    const body=new Control('body'),run=new Control('#play-btn');
    active=body;
    const node=key=>{const el=new Control(key);el.hidden=key===hideTarget;c.set(key,el);return el;};
    const scope={
        querySelector:key=>c.get(key)??null,
        querySelectorAll:selector=>selector==='[data-pick-station]'?
            ['[data-pick-station="origin"]','[data-pick-station="destination"]'].map(k=>c.get(k)):[],
        set innerHTML(html){
            for(const el of c.values()){el.isConnected=false;if(active===el)active=body;}
            c.clear();this.markup=html;
            for(const id of ['set-origin-btn','set-dest-btn','clear-journey-btn','example-trip-btn','journey-results-container'])
                if(html.includes('id="'+id+'"'))node('#'+id);
            for(const key of ['.journey-result','[data-trip-checking]','[data-trip-replan]','[data-journey-age]',
                '[data-pick-station="origin"]','[data-pick-station="destination"]','[data-compare-driving]','[data-compare-walk]'])
                if(html.includes(key==='.journey-result'?'class="journey-result"':key.slice(1,-1)))node(key);
            if(c.has('.journey-result')){
                c.get('.journey-result').querySelector=()=>({after(actions,state){mount(actions,state);}});
                c.get('[data-journey-age]').textContent='';
            }
            if(c.has('#journey-results-container'))c.get('#journey-results-container').append=mount;
            if(nextFocus){nextFocus.focus();nextFocus=null;}
        },
    };
    function mount(actions,state){
        for(const control of actions.children){
            const key=control.className.includes('trip-refresh-button')?
                '.trip-refresh-button':'.journey-map-controls .sf-fit';
            control.key=key;control.hidden=key===hideTarget;c.set(key,control);
            if(key==='.trip-refresh-button')c.set('.journey-map-controls '+key,control);
        }
        c.set('[data-journey-fit-state]',state);
    }
    const document={body,get activeElement(){return active;},getElementById:id=>c.get('#'+id)??null,createElement:()=>new Control('new')};
    const f={window:{},document,journeyPlannerPanel:scope,lines:{features:network.lines},stations:{features:network.stations},
        journeyOrigin:origin?{type:'Point',coordinates:origin}:null,journeyDestination:destination?{type:'Point',coordinates:destination}:null,
        journeyResult:result,journeyRequest:21,dispatchRevision:1,tripChecking:false,tripNeedsRefresh:false,tripAutoRetry:true,
        tripRefreshFocus:null,driveResult:undefined,drivePending:false,driveVisible:false,fullWalk:undefined,fullWalkPending:false,
        fullWalkVisible:false,groundPair:origin&&destination?JSON.stringify([city,origin,destination]):undefined,groundRequest:0,roadRequest:undefined,walkRequest:undefined,
        panelOpen:true,leftPanelMode:'journey-planner',mode:'none',ACTIVE_CITY:city,CITY:CITY_PROFILES[city],demoCoordinates,
        NYC_MODE:city==='new-york',CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,WALK_SPEED_MPS:1.4,simulationProgress:{simTime:25200},isPlaying:false,
        elapsedEstimate:()=>'',timingExplanation:()=>null,mappedRouteBadge:()=>null,planReply,fitJourney(){},
        SchematicMap:class {},map:{},getComputedStyle:el=>({visibility:el.hidden?'hidden':'visible'}),
        visibleLayerControl:el=>el.isConnected&&!el.hidden&&!el.disabled,simulationWorker:{postMessage:p=>posts.push(structuredClone(p))},
        updateDataSource:(k,v)=>layers.set(k,structuredClone(v)),finder:{open(){}},setMode(){},resumeTripView(){}};
    vm.createContext(f);vm.runInContext(refreshCode,f);
    f.p.renderJourneyPlannerPanel();
    const btn=key=>c.get(key),spinner=()=>btn('[data-trip-checking]'),refresh=()=>btn('.trip-refresh-button');
    return {f,scope,btn,spinner,refresh,run,posts,reports,layers,get active(){return active;},focusBody(){active=body;},
        hide(key){hideTarget=key;},duringRender(node){nextFocus=node;},render:()=>f.p.renderJourneyPlannerPanel(),
        start(){const control=refresh();assert.ok(control);control.focus();control.onclick({currentTarget:control,isTrusted:true,detail:0});},
        receive:payload=>f.p.receiveRefresh('JOURNEY_PLAN_RESULT',payload)};
}

test('actual rail itineraries keep access walking distinct from modeled station transfer time',{timeout:18000},async()=>{
    const blue=blueCorridorLayout(),l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
    const q=buildQProposal(pack,17,3).layout;
    const blueLine=blue.lines[0],coordinates=blueLine.geometry.coordinates;
    const partOfBlue=(id,points)=>({...blueLine,id,properties:{...blueLine.properties,id},geometry:{...blueLine.geometry,coordinates:points}});
    const split=normalizeLayout({stations:blue.stations,lines:[partOfBlue(1,coordinates.slice(0,20)),partOfBlue(2,coordinates.slice(19))]});
    const ny=normalizeLayout({stations:[...l.stations,...six.stations,...q.stations],lines:[...l.lines,...six.lines,...q.lines]});
    const format=seconds=>{const n=Math.round(seconds);return n<60?n+'s':Math.floor(n/60)+'m '+String(n%60).padStart(2,'0')+'s';};
    for(const [city,layout,cases] of [
        ['bangkok',split,[[1,2,0,[],0],[1,6,0,[45],0],[6,1,0,[45],0],[1,6,-.00035,[45],116]]],
        ['new-york',ny,[[1,6,0,[],0],[6,7,0,[180],0],[7,6,0,[180],0],[6,17,0,[45,180],0],[6,7,-.00035,[180],180]]],
    ]){
        for(const graph of ['mapped','unavailable']){
            const ask=engine(city,layout,(url,packaged)=>graph==='unavailable'&&url.pathname.includes('walk')?new Response('',{status:503}):packaged());
            ask.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
            ask.send('START');ask.tick(20);
            for(const [from,to,offset,transfers,expectedWalk] of cases){
                if(graph==='unavailable'&&!offset)continue;
                const at=id=>layout.stations.find(stop=>stop.id===id).geometry.coordinates;
                const [lng,lat]=at(from),origin=[lng+offset,lat],destination=at(to);
                const request=(id)=>ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{origin,destination,request:id,dispatchRevision:1});
                const accepted=await request(21),superseded=await request(20);
                const {route}=accepted,caseName=JSON.stringify({city,graph,from,to,offset});
                assert.ok(route,caseName);
                assert.deepEqual(Array.from(route.legs.slice(1),leg=>leg.transferTime),transfers,caseName);
                const walk=accepted.walkToStationTime+accepted.walkFromStationTime;
                if(graph==='mapped'){
                    assert.equal(Math.round(walk),expectedWalk,caseName);
                    assert.ok(accepted.walkAccess.every(access=>access.state==='routed'));
                }else{
                    assert.ok(walk>0&&walk<expectedWalk,caseName);
                    assert.equal(accepted.walkAccess[0].state,'uncovered');
                }
                if(transfers.length===2)assert.deepEqual(Array.from(route.legs,leg=>leg.lineId),[1,1,3],'real same-line L reboard before Q');
                const f=mountRefresh(city,layout,null,{origin,destination});f.receive(accepted);
                const html=f.scope.markup;
                const breakdown=html.split('<div class="journey-breakdown">')[1]?.split('</div>')[0];
                assert.ok(breakdown,caseName);
                assert.match(breakdown,new RegExp('<span>Walk '+format(walk)+'</span>'));
                if(transfers.length)assert.match(breakdown,new RegExp('<span>Transfer time '+format(route.transferTime)+'</span>'));
                else assert.doesNotMatch(breakdown,/Transfer time/);
                assert.equal(html.match(/<div class="journey-summary"><strong>([^<]+)/)?.[1],
                    format(route.rideTime+route.waitTime+(route.homeWait??0)+(walk+route.transferTime)),caseName);
                assert.equal(f.layers.get('journey-walk').features.length,graph==='mapped'&&offset?1:0);
                assert.equal(f.layers.get('journey-route').features.length,route.legs.length);
                if(graph==='unavailable')assert.match(html,/straight-line estimates outside mapped coverage/);
                f.receive(superseded);
                assert.equal(f.scope.markup,html);
                assert.equal(f.f.journeyResult,accepted);
                assert.deepEqual(f.posts,[]);
            }
            ask.send('PAUSE');
        }
    }
});

for(const city of ['bangkok','new-york'])test(city+' targeted Refresh restore depends on actual owned waiting node after a genuine mapped Worker reply',{timeout:18000},async()=>{
    const network=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const origin=network.stations[1].geometry.coordinates,destination=network.stations.at(-2).geometry.coordinates;
    const ask=engine(city,network),plan=payload=>ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',payload);
    ask.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    const first=await plan({request:21,dispatchRevision:1,origin,destination});
    assert.ok(first.route?.legs.length);
    assert.equal(first.route.legs[0].fromStationId,2);assert.equal(first.route.legs.at(-1).toStationId,5);
    for(const variation of ['own','live outside','new endpoint','during paint','blurred','hidden result','closed','explicit new pair']){
        const trial=mountRefresh(city,network,first,{origin,destination});trial.start();
        assert.equal(trial.active,trial.spinner());
        const firstSpinner=trial.spinner(),initialCount=trial.reports.length;
        assert.deepEqual(trial.posts[0]?.payload,{origin,destination,request:22,dispatchRevision:1});
        const priorMap=trial.layers.get('journey-points');
        trial.receive(first);
        assert.equal(trial.spinner(),firstSpinner,'old reply cannot repaint current spinner');
        assert.deepEqual(trial.layers.get('journey-points'),priorMap);
        if(variation==='live outside'){trial.run.focus();trial.render();assert.equal(trial.active,trial.run);}
        if(variation==='new endpoint')trial.btn('#set-dest-btn').focus();
        if(variation==='during paint')trial.duringRender(trial.run);
        if(variation==='blurred'){trial.focusBody();trial.render();assert.equal(trial.active.key,'body');}
        if(variation==='hidden result')trial.hide('.trip-refresh-button');
        if(variation==='closed')trial.f.panelOpen=false;
        if(variation==='explicit new pair'){
            trial.f.journeyDestination={type:'Point',coordinates:network.stations[2].geometry.coordinates};
            trial.f.p.planJourney();trial.render();assert.equal(trial.active.key,'body');
        }
        if(variation==='own'){
            trial.render();
            assert.notEqual(firstSpinner,trial.spinner());
            assert.equal(trial.active,trial.spinner());
            assert.equal(trial.reports.length,initialCount+1);
        }
        const tail=trial.posts.at(-1);
        const next=await plan(tail.payload);
        assert.ok(next.route?.legs.length);
        trial.receive(next);
        assert.ok(trial.f.journeyResult.route);
        assert.equal(trial.f.journeyResult.request,tail.payload.request);
        if(variation==='own'){
            assert.equal(trial.active,trial.refresh());assert.equal(trial.reports.at(-1).options.preventScroll,true);
        }else if(variation==='live outside'||variation==='during paint')assert.equal(trial.active,trial.run);
        else if(variation==='new endpoint')assert.equal(trial.active,trial.btn('#set-dest-btn'));
        else assert.equal(trial.active.key,'body',variation);
        assert.equal(trial.posts.length,variation==='explicit new pair'?2:1);
        assert.equal(trial.layers.get('journey-route').features.length,next.route.legs.length);
    }

    // Real stale reply: keep the packed walk graph in flight while the Worker clock changes.
    let release,loading;
    const gate=new Promise(resolve=>{release=resolve;});
    const waiting=new Promise(resolve=>{loading=resolve;});
    const cold=engine(city,network,async(url,packaged)=>{
        assert.match(url.pathname,/walk/);loading();await gate;return packaged();
    });
    cold.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    const retry=mountRefresh(city,network,first,{origin,destination});
    retry.start();const before=retry.spinner();
    const started=cold('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',retry.posts[0].payload);
    await waiting;
    cold.send('RESTORE_PROGRESS',{simTime:25260,budget:5e9,fareCents:60});
    release();
    const stale=await started;
    assert.equal(stale.stale,true);
    retry.receive(stale);
    assert.equal(retry.posts.length,2);
    assert.deepEqual(retry.posts[1].payload,{...retry.posts[0].payload,request:23});
    assert.equal(retry.active,retry.spinner());
    assert.notEqual(retry.active,before);
    assert.match(retry.scope.markup,/Service changed. Checking this trip again/);
    const accepted=await cold('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',retry.posts[1].payload);
    assert.equal(accepted.plannedAt,25260);
    retry.receive(accepted);
    assert.equal(retry.active,retry.refresh());
    assert.equal(retry.reports.at(-1).options.preventScroll,true);
    assert.equal(retry.posts.length,2);
});

for(const city of ['bangkok','new-york'])test(city+' explicit keyboard Recheck hands only its own focus to the current rail check',{timeout:18000},async()=>{
    const network=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const origin=network.stations[1].geometry.coordinates,destination=network.stations.at(-2).geometry.coordinates;
    const shape={origin,destination,dispatchRevision:1};
    const progress=simTime=>({simTime,budget:5e9,fareCents:60});
    const ask=engine(city,network);
    ask.send('RESTORE_PROGRESS',progress(25200));
    const first=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{...shape,request:21});
    assert.ok(first.route?.legs.length);
    async function actualStale(request,clock){
        let release,loading;
        const gate=new Promise(resolve=>{release=resolve;});
        const requested=new Promise(resolve=>{loading=resolve;});
        const cold=engine(city,network,async(url,packaged)=>{
            assert.match(url.pathname,/walk/);loading();await gate;return packaged();
        });
        cold.send('RESTORE_PROGRESS',progress(clock-60));
        const pending=cold('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{...shape,request});
        await requested;
        cold.send('RESTORE_PROGRESS',progress(clock));
        release();
        const reply=await pending;
        assert.equal(reply.stale,true);assert.equal(reply.request,request);
        return reply;
    }
    const initialStale=await actualStale(22,25260),retryStale=await actualStale(23,25320);
    const recheckStale=await actualStale(24,25380);
    ask.send('RESTORE_PROGRESS',progress(25380));
    const next=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{...shape,request:24});
    assert.equal(next.plannedAt,25380);
    assert.equal(next.route.legs[0].fromStationId,2);assert.equal(next.route.legs.at(-1).toStationId,5);

    const activate='[data-trip-replan]';
    for(const state of ['owned','untrusted','pointer','different current target','hidden','closed','foreign already focused',
                        'outside during pending paint','outside during final paint','HUD later','endpoint later','stale once','hidden spinner']){
        const f=mountRefresh(city,network,first,{origin,destination});
        f.start();f.receive(initialStale);f.receive(retryStale);
        const button=f.btn(activate);
        assert.ok(button,state);assert.equal(f.active,button,state);
        if(state==='hidden')button.hidden=true;
        if(state==='closed')f.f.panelOpen=false;
        if(state==='foreign already focused')f.run.focus();
        if(state==='outside during pending paint')f.duringRender(f.run);
        if(state==='hidden spinner')f.hide('[data-trip-checking]');
        const samePins=f.layers.get('journey-points');
        button.onclick({
            isTrusted:state!=='untrusted',detail:state==='pointer'?1:0,
            currentTarget:state==='different current target'?f.run:button,
        });
        const takesOwnFocus=['owned','outside during final paint','HUD later','endpoint later','stale once'].includes(state);
        const spinner=f.spinner();
        assert.ok(spinner,state);
        assert.deepEqual(f.posts.map(({type,payload})=>[type,payload.request]),[['PLAN_JOURNEY',22],['PLAN_JOURNEY',23],['PLAN_JOURNEY',24]],state);
        assert.deepEqual(f.posts[2].payload,{...shape,request:24},state);
        assert.deepEqual(f.layers.get('journey-points'),samePins,state);
        assert.equal(f.active,takesOwnFocus?spinner:
            state==='foreign already focused'||state==='outside during pending paint'?f.run:f.f.document.body,state);
        f.receive(retryStale);
        assert.equal(f.spinner(),spinner,'older real packet never repaints the current check');
        if(state==='outside during final paint')f.duringRender(f.run);
        if(state==='HUD later')f.run.focus();
        if(state==='endpoint later')f.btn('#set-dest-btn').focus();
        if(state==='stale once'){
            f.receive(recheckStale);
            assert.equal(f.active,f.spinner());assert.notEqual(f.active,spinner);
            assert.deepEqual(f.posts[3].payload,{...shape,request:25});
            const afterRetry=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',f.posts[3].payload);
            f.receive(afterRetry);
            assert.equal(f.active,f.refresh());assert.equal(f.posts.length,4);
        }else{
            f.receive(next);
            const target=state==='owned'?f.refresh():
                state==='endpoint later'?f.btn('#set-dest-btn'):
                ['foreign already focused','outside during pending paint','outside during final paint','HUD later'].includes(state)?
                    f.run:f.f.document.body;
            assert.equal(f.active,target,state);
            assert.equal(f.posts.length,3);
        }
        if(state==='owned'||state==='stale once')assert.equal(f.reports.at(-1).options.preventScroll,true);
        assert.equal(f.layers.get('journey-route').features.length,1);
    }
});

const demoGeometry=ts.transpile([
    app.match(/const demoCoordinates=[^;]+;/)?.[0],
    `const STATION_BUILD_COST=${STATION_BUILD_COST};`,
    part('function turfDistance(', 'function updateDataSource('),
    part('function bangkokDemoBuildCost(', 'function fitCompactBangkokOpening('),
    'function stockDemo(express){',
    part("    const sites = [\n        {name:'Wang Burapha'", '    const saved=loadScenario(layout);'),
    'return layout;}globalThis.stockDemo=stockDemo;globalThis.points=demoCoordinates;',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function demoRoute(variant){
    const ctx={normalizeLayout,STARTER_LOCAL_TRAINS,CAREER_MODE:false,setPlaying(){},payForConstruction(){},simulationProgress:{budget:5e9}};
    vm.runInNewContext(demoGeometry,ctx);
    const network=structuredClone(ctx.stockDemo(variant==='express'));
    if(variant==='stops only')network.lines=[];
    return {network,points:structuredClone(ctx.points)};
}
for(const variant of ['local','express','stops only'])test('actual Bangkok '+variant+' example gives only its keyboard owner the current Journey focus',{timeout:16000},async()=>{
    const {network,points}=demoRoute(variant),[origin,middle,destination]=points,city='bangkok';
    assert.deepEqual(network.stations.map(stop=>stop.properties.name),['Wang Burapha','Sam Yan','Lumphini']);
    const plan=engine(city,network);
    plan.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    const run=p=>plan('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',p),shape={origin,destination,dispatchRevision:1};
    const prior=await run({...shape,origin:middle,request:21});
    const current=await run({...shape,request:22});
    if(variant==='stops only')assert.match(current.reason,/No connected rail trip/);
    else assert.deepEqual(Array.from(current.route.legs,l=>l.lineId),variant==='local'?[1,2]:[2]);
    const example='#example-trip-btn';
    for(const situation of ['fresh own','settled own','pointer','synthetic','foreign runs during press','later HUD',
                            'later endpoint','foreign runs during result','hidden wait','retired before newer plan']){
        const fresh=situation==='fresh own';
        const f=mountRefresh(city,network,fresh?null:prior,
            {origin:fresh?null:middle,destination:fresh?null:destination,demoCoordinates:points});
        const btn=f.btn(example);assert.ok(btn,situation);btn.focus();
        if(situation==='foreign runs during press')f.duringRender(f.run);
        if(situation==='hidden wait')f.hide('[data-trip-checking]');
        btn.onclick({currentTarget:btn,isTrusted:situation!=='synthetic',detail:situation==='pointer'?1:0});
        assert.deepEqual(f.posts,[{type:'PLAN_JOURNEY',payload:{...shape,request:22}}],situation);
        const attempt=f.spinner(),body=f.f.document.body;
        assert.ok(attempt);
        const shouldOwn=!['pointer','synthetic','foreign runs during press','hidden wait'].includes(situation);
        assert.equal(f.active,shouldOwn?attempt:situation==='foreign runs during press'?f.run:body,situation);
        f.receive(prior);
        assert.equal(f.spinner(),attempt,'older genuine B→C response cannot move focus or replace the new A→C wait');
        if(situation==='later HUD')f.run.focus();
        if(situation==='later endpoint')f.btn('#set-dest-btn').focus();
        if(situation==='foreign runs during result')f.duringRender(f.run);
        if(situation==='retired before newer plan'){
            f.f.journeyDestination={type:'Point',coordinates:middle};
            f.f.p.planJourney();f.render();
            const replacementWait=f.spinner();f.receive(current);
            assert.equal(f.spinner(),replacementWait);
            const replacement=await run({...shape,destination:middle,request:23});
            f.receive(replacement);assert.equal(f.active,body);
            assert.equal(f.posts.length,2);continue;
        }
        f.receive(current);
        if(situation==='later endpoint')assert.equal(f.active,f.btn('#set-dest-btn'));
        else if(['foreign runs during press','later HUD','foreign runs during result'].includes(situation))assert.equal(f.active,f.run);
        else if(['fresh own','settled own'].includes(situation)){
            const successor=variant==='stops only'?f.btn(example):f.refresh();
            assert.notEqual(successor,btn);assert.equal(f.active,successor);
            assert.equal(f.reports.at(-1).options.preventScroll,true);
        }else assert.equal(f.active,body,situation);
        assert.equal(f.posts.length,1,situation);
        assert.equal(f.layers.get('journey-route').features.length,current.route?.legs.length??0,situation);
        assert.deepEqual(Array.from(f.layers.get('journey-points').features,f=>f.geometry.coordinates),[origin,destination]);
    }
});

test('the existing automatic stale retry carries the same Example owner through a genuine no-route answer', {timeout:18000},async()=>{
    const city='bangkok',{network,points}=demoRoute('stops only'),[origin,,destination]=points;
    let release,loading;
    const gate=new Promise(resolve=>{release=resolve;});
    const started=new Promise(resolve=>{loading=resolve;});
    const cold=engine(city,network,async(url,packaged)=>{
        assert.match(url.pathname,/walk/);loading();await gate;return packaged();
    });
    cold.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    const f=mountRefresh(city,network,null,{origin:null,destination:null,demoCoordinates:points});
    const begin=()=>{const demo=f.btn('#example-trip-btn');demo.focus();demo.onclick({currentTarget:demo,isTrusted:true,detail:0});};
    begin();
    const first=f.spinner();
    assert.equal(f.active,first);
    const pending=cold('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',f.posts[0].payload);
    await started;
    cold.send('RESTORE_PROGRESS',{simTime:25260,budget:5e9,fareCents:60});
    release();
    const stale=await pending;
    assert.equal(stale.stale,true);
    f.receive(stale);
    assert.equal(f.active,f.spinner());assert.notEqual(f.active,first);
    assert.deepEqual(f.posts.map(m=>m.payload.request),[22,23]);
    const accepted=await cold('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',f.posts[1].payload);
    assert.match(accepted.reason,/No connected rail trip/);
    assert.equal(f.posts.length,2);f.receive(accepted);
    assert.equal(f.active,f.btn('#example-trip-btn'));
    assert.equal(f.reports.at(-1).options.preventScroll,true);
    begin();
    assert.equal(f.posts.length,3);
    f.hide('#example-trip-btn');
    const noVisibleExample=await cold('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',f.posts[2].payload);
    f.receive(noVisibleExample);
    assert.equal(f.btn('#example-trip-btn').hidden,true);
    assert.equal(f.active,f.f.document.body);
    assert.equal(f.posts.length,3);
});


function mountCohortJourney(network,data,{reverse=false,variation='',width=390}={}){
    const f=mountRefresh('new-york',network,null,{}),ctx=f.f;
    const noop=()=>{},nodes=new Map();
    const make=key=>{const control=ctx.document.createElement('button');control.key=key;nodes.set(key,control);return control;};
    const demand={
        classList:{toggle(_key,active){
            const source=nodes.get('[data-cohort-journey]');
            if(!active&&source){
                source.hidden=true;
                if(f.active===source)f.focusBody();
                if(variation==='newer foreign')f.run.focus();
            }
        }},
        querySelector(key){if(key.startsWith('[data-cohort-mode='))return {click:noop};return nodes.get(key)??make(key);},
        querySelectorAll:()=>[],
    };
    const buttons=()=>({classList:{toggle:noop},setAttribute:noop});
    const blank=()=>({classList:{toggle:noop}});
    f.scope.classList={toggle:noop};
    ctx.document.querySelector=()=>variation==='modal'?{}:null;
    const setPanel=value=>{ctx.panelOpen=value;};
    Object.assign(ctx,{renderCohortInspector,drawCohortOverlay:noop,eraseCohortOverlay:noop,clearStationService:noop,
        selectStationForInspection:noop,demandDetailsPanel:demand,leftPanelMode:'demand-details',constructionPanel:blank(),
        routeDetailsPanel:blank(),stationDetailsPanel:blank(),showPanel:setPanel,
        leftPanelContainer:{querySelector:()=>({scrollTo:noop})},constructionBtn:buttons(),plannerBtn:buttons(),analyticsBtn:buttons(),
        setSelectedLine:noop,simulationRevision:1,CAREER_MODE:variation==='Career',
        matchMedia:q=>({matches:q==='(max-width:700px)'&&width<=700})});
    ctx.p.requestCohort(data.cohort.home.coords,data.cohort.home.id,data.cohort.work.id,reverse);
    ctx.p.receiveNycCohort({...data,request:1});
    const source=nodes.get('[data-cohort-journey]');
    assert.ok(source&&demand.innerHTML.includes('Show trip options on the map'));
    if(variation==='hidden destination')f.hide('#set-origin-btn');
    if(variation==='already foreign')f.run.focus();else source.focus();
    if(variation==='hidden opener')source.hidden=true;
    if(variation==='newer render')f.duringRender(f.run);
    if(variation==='newer pair'){
        const original=ctx.renderJourneyPlannerPanel;
        let renders=0;
        ctx.renderJourneyPlannerPanel=()=>{original();if(++renders===2)ctx.journeyDestination={type:'Point',coordinates:network.stations[3].geometry.coordinates};};
    }
    source.onclick({
        target:source,currentTarget:variation==='wrong target'?f.run:source,
        isTrusted:variation!=='untrusted',detail:variation==='pointer'?1:0,
    });
    return {f,source};
}

test('a focused visible NYC Census trip button hands off only its own live ordered Journey, including its real rail reply',{timeout:16000},async()=>{
    const network=nycCorridorLayout(),ask=engine('new-york',network),home=[-73.9433572,40.7123628];
    ask.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
    const ready=await ask('GET_DEMAND_GRID','NYC_DATA_STATE',{});
    assert.equal(ready.jobs,124492);
    for(const [i,reverse] of [false,true].entries()){
        const data=await ask('GET_NYC_COHORT','NYC_COHORT_RESULT',{coords:home,request:30+i,reverse});
        assert.deepEqual([data.cohort.home.id,data.cohort.work.id,data.cohort.jobs],['36047049500','36061010100',31]);
        const request={origin:data.cohort.origin,destination:data.cohort.destination,request:23,dispatchRevision:1};
        const stale=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',{...request,request:22});
        const matched=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',request);
        assert.equal(matched.route.legs.length,1);
        for(const [width,variation] of [[390,''],[1120,'Career'],[390,'pointer'],[390,'untrusted'],[1120,'wrong target'],
            [390,'already foreign'],[390,'newer foreign'],[390,'newer render'],[390,'new endpoint'],[390,'newer pair'],[390,'hidden destination'],[390,'hidden opener'],[390,'modal']]){
            const {f,source}=mountCohortJourney(network,data,{reverse,variation,width});
            assert.deepEqual(f.posts.map(m=>m.type),['GET_NYC_COHORT','PLAN_JOURNEY']);
            assert.deepEqual(f.posts[1].payload,request);
            assert.ok(f.spinner(),variation);assert.equal(source.hidden,true);
            const expected=['','Career','new endpoint'].includes(variation)?'#set-origin-btn':
                ['already foreign','newer foreign','newer render'].includes(variation)?'#play-btn':'body';
            assert.equal(f.active.key,expected,variation);
            const pending=f.spinner(),focused=f.active;
            f.receive(stale);assert.equal(f.spinner(),pending);assert.equal(f.active,focused);
            if(variation==='newer pair')continue; // A newer pair is not entitled to the old action’s focus.
            if(variation==='new endpoint')f.btn('#set-dest-btn').focus();
            const settled=variation==='new endpoint'?'#set-dest-btn':expected;
            f.receive(matched);
            assert.equal(f.active.key,settled,variation);
            if(expected==='#set-origin-btn'){
                assert.notEqual(f.active,focused);
                assert.equal(f.active,f.btn(settled));
                assert.deepEqual({...f.reports.at(-1).options},{preventScroll:true});
            }else assert.equal(f.active,focused,variation);
            assert.equal(f.posts.length,2);
        }
    }
});

for(const city of ['bangkok','new-york'])test(city+' existing Journey pins keep visible text and distinguish endpoint names in the actual planner',{timeout:12000},async()=>{
    const network=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const [from,to]=[network.stations[1],network.stations.at(-2)];
    const fresh=['Pick origin on map','Pick destination on map'];
    const clear=mountRefresh(city,network,null,{});
    const match=(f,originText,destText,originLabel,destLabel)=>{
        const clean=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
        assert.ok(f.scope.markup.includes('<button id="set-origin-btn" aria-label="'+clean(originLabel)+'">'+clean(originText)+'</button>'));
        assert.ok(f.scope.markup.includes('<button id="set-dest-btn" aria-label="'+clean(destLabel)+'">'+clean(destText)+'</button>'));
        assert.ok(f.scope.markup.includes('aria-label="Search origin stations"'));
        assert.ok(f.scope.markup.includes('aria-label="Search destination stations"'));
    };
    match(clear,...fresh,...fresh);
    const named=[from.properties.name,to.properties.name];
    const pins=[from.geometry.coordinates,to.geometry.coordinates];
    const mapped=pins.map(([lng,lat])=>[lng+.00003,lat-.00002]);
    const ask=engine(city,network);
    ask.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:city==='bangkok'?60:120});
    for(const [origin,destination,labels] of [
        [...pins,named],
        [...mapped,['Selected on map','Selected on map']],
    ]){
        const f=mountRefresh(city,network,null,{origin,destination});
        const endpointLabels=['Origin: '+labels[0],'Destination: '+labels[1]];
        match(f,...labels,...endpointLabels);
        f.f.p.planJourney();f.render();
        assert.ok(f.spinner());
        match(f,...labels,...endpointLabels);
        f.btn('#set-origin-btn').focus();
        const result=await ask('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',f.posts[0].payload);
        assert.ok(result.route?.legs.length);
        f.receive(result);
        match(f,...labels,...endpointLabels);
        assert.equal(f.active,f.btn('#set-origin-btn'));
        f.f.p.clearJourney();
        match(f,...fresh,...fresh);
        assert.deepEqual(f.posts.map(x=>x.type),['PLAN_JOURNEY']);
    }
    const mixed=mountRefresh(city,network,null,{origin:mapped[0]});
    match(mixed,'Selected on map',fresh[1],'Origin: Selected on map',fresh[1]);
    assert.deepEqual(mixed.posts,[]);
});

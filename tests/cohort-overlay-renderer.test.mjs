import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import maplibre from 'maplibre-gl';
import {DriveGraph} from '../drive-routing.ts';
import {WalkGraph,decodeWalkBytes} from '../walk-routing.ts';
import {createNycCohortIndex} from '../nyc-cohort.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {renderCohortInspector} from '../atlas-inspector-views.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import * as handoff from '../map-handoff.ts';
import * as speed from '../track-speed-style.ts';
import * as depth from '../track-elevation.ts';

const file=n=>new URL('../'+n,import.meta.url),src=readFileSync(file('index.tsx'),'utf8');
const part=(a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return src.slice(start,end);};
const code=ts.transpile([
    'let map,preferredBasemapLoaded=false,selectedStationId=null,selectedLineId=null,panelOpen=true,leftPanelMode="demand-details",mode="none";',
    'let simulationRevision=1,dispatchRevision=0,nycDemandState="ready",mapRidership=false;',
    part('function showPanel(','function selectStationForInspection('),
    part('function updateDataSource(', '// --- LOGIC ---'),
    part('function updateRidershipVisibility()', 'function addPlaybackControls('),
    part('function showJourneyOnMap(', '\nfunction clearStationHover('),
    part('let cohortMapRequest=0', 'function renderDemandDetailsPanel('),
    part('function setupMapLayers()', 'function initSimulationWorker()'),
    'startSchematic();globalThis.p={drawCohortOverlay,receiveCohortPath,switchMapRenderer,showPanel,requestCohort,',
    'get map(){return map;},get view(){return captureMapView(map);},get ready(){return uiContainer.dataset.mapReady;},',
    'eligibility(v){nycDemandState=v;},revise(){simulationRevision++;},setWorkspace(v){leftPanelMode=v;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const read=n=>JSON.parse(gunzipSync(readFileSync(file('assets/cities/NYC/'+n))));
const index=createNycCohortIndex(read('nyc-l-6-job-pairs-2024.json.gz'));
const cohort=index.select('36047000100','36061010400',8);
assert.ok(cohort);
const data={home:cohort.home,work:cohort.work,origin:cohort.origin.coords,destination:cohort.destination.coords,reverse:false};
const road=new DriveGraph(read('nyc-drive.json.gz')).plan(data.origin,data.destination);
assert.equal(road.state,'routed');assert.equal(road.coords.length,420);
const local=nycCorridorLayout(),six=nycSixLayout(7,2);
const journeyIds=['journey-points','journey-road','journey-route','journey-walk','journey-full-walk'];
const bytes=n=>JSON.stringify(n);
function fixture(network={lines:[...local.lines,...six.lines],stations:[...local.stations,...six.stations]}){
    const noop=()=>{},requests=[],fit=[],renderers=[],puts=[],styleCalls=[],notice={textContent:''};
    const empty=()=>({type:'FeatureCollection',features:[]});
    const lines={...empty(),features:network.lines},stations={...empty(),features:network.stations};
    const node=()=>({style:{},dataset:{},children:[],append(c){this.children.push(c);},setAttribute(){},removeAttribute(){},
        addEventListener(){},querySelector(){return null;},getContext(){return null;},remove(){}});
    const root=node(),uiContainer=node(),mapModeButton=node(),focus=node();
    class Renderer{
        surface=node();sources=new Map();layers=new Map();events=new Map();center=[-73.9903,40.735];zoom=12;pitch=0;bearing=0;
        constructor(host){host.append(this.surface);renderers.push(this);}
        getSource(name){return this.sources.get(name);}getLayer(name){return this.layers.get(name);}getCanvas(){return this.surface;}
        addLayer(layer){this.layers.set(layer.id,layer);}setFeatureState(){}setPaintProperty(){}
        addSource(id,{data}){
            if(this instanceof SchematicMap){this.sources.set(id,{data,setData(d){this.data=d;puts.push([id,d]);}});return;}
            this.sources.set(id,Object.assign(Object.create(maplibre.GeoJSONSource.prototype),{
                type:'geojson',_data:data,_options:{},_updateWorkerData(){puts.push([id,this._data]);},
            }));
        }
        setLayoutProperty(id,k,v){const l=this.getLayer(id);l.layout={...l.layout,[k]:v};}
        getLayoutProperty(id,k){return this.getLayer(id)?.layout?.[k]??'visible';}
        getCenter(){return {lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}getPitch(){return this.pitch;}getBearing(){return this.bearing;}
        jumpTo(v){this.center=[...v.center];this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
        fitBounds(b,options){fit.push([b.toArray(),options]);this.center=[b.getCenter().lng,b.getCenter().lat];this.zoom=10;return this;}
        addControl(){}on(e,fn){this.events.set(e,fn);}fire(e,payload={}){this.events.get(e)?.(payload);}
        remove(){this.removed=true;this.sources.clear();this.layers.clear();}
    }
    class SchematicMap extends Renderer{}
    class Street extends Renderer{
        constructor({container,style}){super(container);this.style=style;} getStyle(){return this.style;}
        setStyle(style,options){styleCalls.push([style,options]);this.style=style;this.sources.clear();this.layers.clear();}
    }
    const ctx={...handoff,...speed,...depth,URL,URLSearchParams,AbortSignal,
        lines,stations,trains:empty(),ACTIVE_CITY:'new-york',CITY:{center:[-73.99,40.73]},NYC_MODE:true,CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,isPlaying:false,
        leftPanelContainer:{offsetWidth:285,querySelector:()=>null},demandDetailsPanel:{querySelector:k=>k==='[data-cohort-overlay]'?notice:null},
        SchematicMap,maplibregl:{Map:Street,LngLatBounds:maplibre.LngLatBounds},OPENFREEMAP_STYLE:'https://fixture.invalid/style',
        uiContainer,mapModeButton,simulationWorker:{postMessage:m=>requests.push(m)},localStorage:{getItem:()=>null},location:{search:'?map=simple',href:'https://fixture.invalid/?map=simple'},
        window:{addEventListener:noop},document:{activeElement:focus,querySelector:k=>k==='#map'?root:null,getElementById:k=>k==='map'?root:null,createElement:node},
        fetch:async url=>{assert.equal(url,'https://fixture.invalid/style');return {ok:true,json:async()=>({version:8,glyphs:'fixture',sources:{openmaptiles:{}},layers:[]})};},
        nycCorridorLayout,blueCorridorLayout,mappedBuildings:null,refreshSix:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,watchNycBuildingViewport:noop,updateDrawingUIState:noop,
        practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},renderFirstService:noop,fitCityCorridor:noop,syncJourneyFitCapability:noop,
        demandToggle:{checked:true},tracksToggle:{checked:true},stationsToggle:{checked:true},trainsToggle:{checked:true},buildingsToggle:{checked:false},depthToggle:{checked:false},speedToggle:{checked:false},
        updateApiBanner:noop,showBanner:noop,removePracticeSites:noop,onMapClick:noop,onMapMouseMove:noop,SERVICE_SPEED:22.22,trackLegend:null,routeDetailsPanel:null,
        setTimeout:()=>1,matchMedia:()=>({matches:false}),requestAnimationFrame:noop,mapCurrentJourneyPaths:noop,mapJourneyPoints:noop,initialMapZoom:()=>11,
        updateDraftOptionsToggle:noop,watchInspector:noop,closeMapLayers:noop,constructionBtn:null,
    };
    vm.runInNewContext(code,ctx);const p=ctx.p;
    assert.equal(p.ready,'true');
    const serialized=id=>{const s=p.map.getSource(id);return s&&(s.data??s.serialize().data);};
    const geo=()=>Object.fromEntries(journeyIds.map(id=>[id,bytes(serialized(id))]));
    const count=id=>serialized(id)?.features?.length??0;
    const work=kind=>requests.filter(m=>/^PLAN_/.test(m.type)).filter(m=>!kind||m.type===kind);
    const reply=(override={})=>p.receiveCohortPath('DRIVE_PLAN_RESULT',{request:work('PLAN_DRIVE').at(-1).payload.request,road,...override});
    const switchToStreet=async()=>{await p.switchMapRenderer();assert.equal(p.ready,'false');return p.map;};
    return {p,ctx,notice,requests,fit,renderers,puts,styleCalls,count,geo,work,reply,switchToStreet,focus};
}

test('visible accepted Census map transfers 420 real NYC drive vertices and exact pins across ready, glyph reload and fallback',async()=>{
    const f=fixture();f.p.drawCohortOverlay(data,'car');f.reply();
    const actual=f.geo();assert.equal(f.count('journey-points'),2);assert.equal(f.count('journey-road'),1);
    assert.equal(JSON.parse(actual['journey-road']).features[0].geometry.coordinates.length,420);
    assert.equal(f.notice.textContent,'Mapped driving path shown.');
    f.p.map.jumpTo({center:[-73.98,40.73],zoom:12.5,pitch:41,bearing:-27});const view=f.p.view;
    const street=await f.switchToStreet();street.fire('style.load');assert.equal(f.p.ready,'true');
    assert.deepEqual(f.geo(),actual);assert.deepEqual(f.p.view,view);
    assert.equal(street.getLayoutProperty('demand-bubbles','visibility'),'none');
    street.fire('error',{error:{message:'glyph load failed'}});assert.equal(f.styleCalls.length,1);
    street.fire('style.load');assert.deepEqual(f.geo(),actual);assert.deepEqual(f.p.view,view);
    street.fire('webglcontextlost');assert.deepEqual(f.geo(),actual);assert.deepEqual(f.p.view,view);
    assert.equal(f.work().length,1);assert.equal(f.fit.length,2,'only the initial manual pins and routed line fit');
    assert.equal(f.ctx.document.activeElement,f.focus);
});

for(const arrival of ['before Street style.load','after Street style.load','before early Canvas fallback'])test(`one actual drive result ${arrival} paints once with the exact pending pins`,async()=>{
    const f=fixture();f.p.drawCohortOverlay(data,'car');const before=f.geo(),view=f.p.view;
    const street=await f.switchToStreet();assert.equal(f.count('journey-points'),0);
    if(arrival.startsWith('before'))f.reply();
    assert.equal(f.notice.textContent,'Finding a connected path…');
    if(arrival.includes('fallback'))street.fire('webglcontextlost');else street.fire('style.load');
    if(arrival.startsWith('after')){
        assert.deepEqual(f.geo(),before);assert.equal(f.notice.textContent,'Finding a connected path…');f.reply();
    }
    assert.equal(f.geo()['journey-points'],before['journey-points']);assert.equal(f.count('journey-road'),1);
    assert.equal(f.notice.textContent,'Mapped driving path shown.');assert.deepEqual(f.p.view,view);
    assert.equal(f.puts.filter(([id,data])=>id==='journey-road'&&data.features.length).length,1);
    assert.equal(f.fit.length,1);assert.equal(f.work().length,1);f.reply();assert.equal(f.fit.length,1);
    assert.equal(f.puts.filter(([id,data])=>id==='journey-road'&&data.features.length).length,1);
});

for(const end of ['closed','different cohort','pack unavailable','pins changed','pins not owned'])test(`Census restore does not invent or revive ${end} geometry`,async()=>{
    const f=fixture();f.p.drawCohortOverlay(data,'car');
    if(end==='pins changed')f.p.map.getSource('journey-points').data.features[0].geometry.coordinates=[-74,41];
    if(end==='pins not owned')f.p.map.getSource('journey-points').data='https://outside.invalid/never-read';
    const street=await f.switchToStreet();
    if(end==='closed')f.p.showPanel(false);
    if(end==='different cohort')f.p.requestCohort(data.origin,data.home.id,'36061008300');
    if(end==='pack unavailable')f.p.eligibility('unavailable');
    if(!end.startsWith('pins'))f.reply();
    street.fire('style.load');
    if(end.startsWith('pins')){
        f.reply();assert.match(f.notice.textContent,/Select a travel mode again/);
    }
    for(const id of journeyIds)assert.equal(f.count(id),0);
    assert.equal(f.fit.length,1);assert.equal(f.work().length,1);
    if(end==='closed')assert.equal(street.getLayoutProperty('demand-bubbles','visibility'),'visible');
    if(end==='pack unavailable'){
        f.p.eligibility('ready');street.fire('webglcontextlost');
        for(const id of journeyIds)assert.equal(f.count(id),0,'consumed ineligible snapshot cannot reappear');
    }
});

test('changed line revision cannot revive an accepted rail overlay; matching revision retains that exact geometry',async()=>{
    for(const revise of [false,true]){
        const f=fixture();const coords=local.lines[0].geometry.coordinates;
        f.p.drawCohortOverlay(data,'rail');
        f.p.receiveCohortPath('JOURNEY_PLAN_RESULT',{request:f.work('PLAN_JOURNEY').at(-1).payload.request,route:{legs:[{lineId:1,coords}]}});
        const before=f.geo(),street=await f.switchToStreet();
        if(revise)f.p.revise();street.fire('style.load');
        if(!revise){assert.deepEqual(f.geo(),before);assert.equal(f.count('journey-route'),1);}
        else for(const id of journeyIds)assert.equal(f.count(id),0);
        assert.equal(f.fit.length,1);assert.equal(f.work().length,1);
    }
});


test('reverse-direction Census Walk keeps the real Work and Home places in order and rejects the other mode',async()=>{
    const pair=index.select('36047055500','36061008300',17);
    assert.equal(pair.jobs,91);
    const from=pair.origin.coords,to=pair.destination.coords;
    const graph=new WalkGraph(decodeWalkBytes(gunzipSync(readFileSync(file('assets/cities/NYC/nyc-walk.pack.gz')))));
    const walk=graph.plan(from,[to],false,8000)[0];
    assert.equal(walk.state,'routed');assert.equal(walk.coords.length,279);
    const f=fixture();f.p.drawCohortOverlay({home:pair.home,work:pair.work,origin:from,destination:to,reverse:true},'walk');
    const before=f.geo(),street=await f.switchToStreet(),request=f.work('PLAN_FULL_WALK')[0].payload.request;
    f.p.receiveCohortPath('DRIVE_PLAN_RESULT',{request,road});
    f.p.receiveCohortPath('FULL_WALK_RESULT',{request,walk});street.fire('style.load');
    assert.equal(f.geo()['journey-points'],before['journey-points']);
    assert.deepEqual(JSON.parse(before['journey-points']).features.map(p=>p.properties.cohort),['Work','Home']);
    assert.equal(JSON.parse(f.geo()['journey-full-walk']).features[0].geometry.coordinates.length,279);
    assert.equal(f.count('journey-road'),0);assert.equal(f.notice.textContent,'Mapped walking path shown.');
    assert.equal(f.fit.length,1);assert.equal(f.work().length,1);
});


test('the Census transit row is an estimate even when the exact-pin map cannot take the same route',{timeout:10000},async()=>{
    const q=buildQProposal(read('nyc-brooklyn-broadway-brooklyn.json.gz'),17,3).layout;
    const network={lines:[...local.lines,...six.lines,...q.lines],stations:[...local.stations,...six.stations,...q.stations]};
    const url=file('simulation.worker.ts'),raw=readFileSync(url,'utf8'),deps={};
    for(const {fileName} of ts.preProcessFile(raw).importedFiles)if(fileName.startsWith('.')){
        const dependency=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',url);
        deps[fileName]=await import(dependency.href,dependency.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
    }
    const pending=new Set(),worker={
        postMessage(message){for(const callback of [...pending])callback(message);},
        async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));},
    };
    const compiled=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
    vm.runInNewContext(compiled,{self:worker,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>worker.onmessage({data:{type,payload}});
    const wait=(type,check)=>new Promise(resolve=>{
        const callback=message=>{if(message.type===type&&check(message.payload)){pending.delete(callback);resolve(message.payload);}};
        pending.add(callback);
    });
    const expanded=wait('NYC_DATA_STATE',payload=>payload.state==='ready'&&payload.extended);
    send('SET_CITY',{city:'new-york'});send('UPDATE_NETWORK',{...network,revision:1,persist:false});send('GET_DEMAND_GRID');
    assert.equal((await expanded).jobs,306779);
    const graph=new WalkGraph(decodeWalkBytes(gunzipSync(readFileSync(file('assets/cities/NYC/nyc-walk.pack.gz')))));
    const qStop=q.stations[0].geometry.coordinates;
    const makeView=()=>({innerHTML:'',nodes:new Map(),
        querySelector(key){if(!this.nodes.has(key))this.nodes.set(key,{});return this.nodes.get(key);},
        querySelectorAll:()=>[]});
    const inspect=async(input)=>{
        const c=wait('NYC_COHORT_RESULT',p=>p.request===input.request);send('GET_NYC_COHORT',input);
        const result=await c,data={...result.cohort,plannedAt:result.plannedAt};
        const dom=makeView(),f=fixture(network);
        renderCohortInspector(dom,data,{select(){},overlay(){},plan(){}});
        f.p.drawCohortOverlay(data,'rail');
        const message=f.work('PLAN_JOURNEY').at(-1);
        assert.deepEqual(JSON.parse(JSON.stringify(message.payload.origin)),data.origin);
        assert.deepEqual(JSON.parse(JSON.stringify(message.payload.destination)),data.destination);
        const j=wait('JOURNEY_PLAN_RESULT',p=>p.request===message.payload.request);
        send(message.type,message.payload);
        const plan=await j;assert.equal(plan.plannedAt,result.plannedAt);
        f.p.receiveCohortPath('JOURNEY_PLAN_RESULT',plan);
        assert.equal(f.count('journey-points'),2);
        assert.equal(f.fit.length,1);
        assert.equal(f.work().length,1);
        assert.equal(f.ctx.document.activeElement,f.focus);
        assert.match(dom.innerHTML,new RegExp('Transit estimate</span><strong>'+Math.round(data.railSeconds/60)+' min · 2 trains'));
        return {data,plan,dom,f};
    };
    for(const reverse of [false,true]){
        const miss=await inspect({homeId:'36061011700',workId:'36061011300',reverse,request:reverse?2:1});
        assert.equal(miss.data.jobs,37);
        assert.equal(Math.round(miss.data.railSeconds/60),reverse?52:49);
        const home=reverse?miss.data.destination:miss.data.origin;
        assert.equal(graph.plan(home,[qStop],reverse,1800)[0].state,'disconnected');
        const outside=graph.plan(home,[qStop],reverse,2400)[0];
        assert.equal(outside.state,'routed');assert.equal(outside.coords.length,89);
        assert.ok(Math.abs(outside.meters-2033.557011002327)<1e-6);
        assert.equal(miss.plan.route,undefined);
        assert.match(miss.plan.reason,/No connected rail trip within walking range/);
        assert.equal(miss.f.notice.textContent,'No connected transit path in this network.','this is a label correction, not a result change');
        assert.equal(miss.f.count('journey-route'),0);
    }
    const healthy=await inspect({homeId:'36047051900',workId:'36061008000',request:3});
    assert.equal(Math.round(healthy.data.railSeconds/60),25);
    assert.equal(healthy.plan.route.legs[1].transferTime,180);
    assert.equal(healthy.f.count('journey-route'),2);
    assert.equal(healthy.f.notice.textContent,'Transit path shown · simulated service.');
});

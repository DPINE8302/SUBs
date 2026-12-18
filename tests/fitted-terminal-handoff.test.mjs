import maplibre from 'maplibre-gl';
import Point from '../node_modules/%40mapbox/point-geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import * as handoff from '../map-handoff.ts';
import {CityCamera,fitGroundBox,fitGroundPoints} from '../city-camera.ts';
import {mapLabels,fittedTerminalBottom} from '../schematic-label-layout.ts';
import {serviceFitGeometry,serviceFitInsets} from '../service-fit.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {trackGuidance} from '../track-guidance.ts';
import {surveyCaption,QUOTE_FORMATTER} from '../construction-quote.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import * as elevation from '../track-elevation.ts';
import * as speed from '../track-speed-style.ts';
const file=name=>new URL('../'+name,import.meta.url);
const [L,six,Q]=[nycCorridorLayout(),nycSixLayout(7,2),buildQProposal(JSON.parse(gunzipSync(readFileSync(file('assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz')))),17,3).layout];
const NYC={lines:[...L.lines,...six.lines,...Q.lines],stations:[...L.stations,...six.stations,...Q.stations]};
const app=readFileSync(file('index.tsx'),'utf8'),schematic=readFileSync(file('schematic-map.ts'),'utf8');
const pick=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const part=(a,b)=>pick(app,a,b),schema=(a,b)=>pick(schematic,a,b);
const code=ts.transpile([
    'const HOME=CITY.center,clamp=(v,a,b)=>Math.min(Math.max(v,a),b);',
    schema('const MAP_LABEL_TOP=','type Feature'),schema('const NYC_LABELS:','const RIVER:'),schema('const LABELS:','const routeTints'),
    'class SchematicMap extends Renderer{camera=new CityCamera();scale=CITY.scale;scaleMin=1700;scaleMax=370000;removed=false;draw(){};',
    'labelWidths=new Map();labels=new Map();labelOffsets=new Map();stationLabelTargets=[];markers=new Map();routeFitTerminals=null;zoom=document.createElement("zoom");',
    'constructor(host){super(host);this.canvas=this.surface;this.canvas.clientWidth=frame.width;this.canvas.clientHeight=frame.height;this.labelLayer=document.createElement("labels");const rendererHost=this.host;this.credit=document.createElement("a");',
    schema("        this.credit.className='atlas-credit'","        if(ACTIVE_CITY==='new-york'){\n            parkLoad").replaceAll('host.dataset','rendererHost.dataset'),
    'this.canvas.tabIndex=0;',
    schema("        this.canvas.addEventListener('keydown',e=>{","        this.canvas.addEventListener('pointerup',end);"),
    'this.syncCamera();} moving(){}',
    schema('    invalidateCapturedTap(){','    private relative('),
    schema('    private resetView(){','    setCityBuildings(data:'),
    schema('    private changeZoom(','    focusJourney():'),
    schema('    private consoleObstacles(','    addMarker('),
    schema('    private features(l:Layer)','    queryRenderedFeatures('),
    schema('    private paintLabels(','    remove(){'),
    'setFeatureState(f,v){if(f.source==="lines"&&v.selected===false&&this.routeFitTerminals?.lineId===f.id)this.routeFitTerminals=null;super.setFeatureState(f,v);}',
    'state(l,f){return this.featureState[l.source+":"+f.id]??{};}',
    'captureLabels(){this.paintLabels(metrics,frame.width,frame.height,false,[]);return Array.from(this.labels,([id,n])=>({id,name:n.textContent,left:parseInt(n.style.getPropertyValue("left"))+frame.left,top:parseInt(n.style.getPropertyValue("top"))+frame.top,width:parseInt(n.style.getPropertyValue("width")),height:parseInt(n.style.getPropertyValue("height"))}));}',
    '}',
    'let map=new SchematicMap(document.querySelector("#map")),preferredBasemapLoaded=false,selectedStationId=null,selectedLineId=null,stationService=null;',
    'let panelOpen=true,leftPanelMode=drafting?"construction":"route-details",mode=drafting?"draw-track":"none",mapRidership=false,cohortOverlayActive=false;',
    'let lines={features:layout.lines},stations={features:layout.stations},trains={features:[]};',
    'let simulationRevision=1,elevation=-12,buildMethod="tbm",trackCount="parallel",drawingLinePoints=draftPoints,moveDraftHandle=initialArmedHandle,draftUndo=[],draftRedo=[],fleetChangeMessage="",mapQueueSignature="";',
    'const tracksToggle={checked:true},stationsToggle={checked:true},depthToggle={checked:false},speedToggle={checked:false},trainsToggle={checked:false},demandToggle={checked:false},buildingsToggle={checked:false};',
    part('function updateDataSource(','// --- LOGIC ---'),
    part('const surveyWater=createWaterSurvey(', 'function currentLayout()'),
    part('function updateDrawingUIState(','// --- UI EVENT HANDLERS ---'),
    part('function setSelectedLine(', 'let driveResult:'),
    part('function fitServiceOnMap(', 'function setStarterPreview('),
    part('function selectStationForInspection(', 'function stationServiceStop('),
    'function attachPickerWitness(chooser){const container=routeDetailsPanel,query=container.querySelector.bind(container);',
    'container.querySelector=key=>key.includes("Choose a line")||key===".route-chooser select"?chooser:query(key);',
    part("        const picker = container.querySelector<HTMLSelectElement>('select[aria-label=\"Choose a line\"]');","        const expressAction=container.querySelector"),
    '}',
    'function attachFitWitness(container){',
    part("    const fit=container.querySelector<HTMLButtonElement>('[data-fit-city]');", '    updateFundingDisplay();'),
    '}',
    part('function updateRidershipVisibility()','function addPlaybackControls('),
    part('function escapeHtml(', 'function changeFleet('),
    part('function setupMapLayers()', 'function initSimulationWorker()'),
    'initializeLayers();',
    'globalThis.p={switchMapRenderer,fitServiceOnMap,setSelectedLine,selectStationForInspection,attachFitWitness,attachPickerWitness,postLayoutRevision(){simulationRevision++;},openWorkspace(next){leftPanelMode=next;},closeWorkspace(){panelOpen=false;},replaceReturnContext(){stationService={};},get view(){return captureMapView(map);},get current(){return map;},mode(next){const l=next==="depth"?depthToggle:speedToggle;l.checked=true;if(next==="depth")speedToggle.checked=false;else depthToggle.checked=false;handleLayerToggle();},get draft(){return {points:drawingLinePoints,undo:draftUndo,redo:draftRedo,mode,method:buildMethod,elevation};}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
function fixture(city='new-york',initialArmedHandle=-1,wide=false){
 const ny=city==='new-york',layout=structuredClone(ny?NYC:blueCorridorLayout());
 const noop=()=>{},frame=wide?box(0,0,1360,680):box(296.6,0,640,288),dock=box(0,288,640,390),inspector=box(0,0,290,288),cameraUi=box(588,57,633,149),credit=box(304,57,379,73.4);
 const native=[],calls=[],styleReleases=[],frames=[],focusMoves=[];
 const events=()=>{const entries=new Map();return {
    addEventListener(type,fn){const list=entries.get(type)??new Set();list.add(fn);entries.set(type,list);},
    removeEventListener(type,fn){entries.get(type)?.delete(fn);},
    dispatch(type,event={}){for(const fn of [...(entries.get(type)??[])])fn(event);},
    listenerCount(){return [...entries.values()].reduce((n,list)=>n+list.size,0);}
 };};
 const win=events(),activeWindow={value:true},modal={open:false},streetFailure={value:false};
 class Node{
    style={props:new Map(),getPropertyValue(k){return this.props.get(k);},setProperty(k,v){this.props.set(k,v);}};
    attrs={};children=[];dataset={};className='';events=new Map();
    constructor(box=null){this.rect=box;}
    append(el){el.parent=this;this.children.push(el);}
    contains(el){return this===el||this.children.some(child=>child.contains?.(el));}
    get isConnected(){return this.connected||!!(this.parent?.children.includes(this)&&this.parent.isConnected);}
    closest(selector){return selector==='[inert]'&&this.inert?this:this.parent?.closest(selector)??null;}
    focus(options){focusMoves.push({target:this,options});document.activeElement=this;document.dispatch('focusin',{target:this});}
    remove(){if(this.contains(document.activeElement))document.activeElement=body;
      if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}

    setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}toggleAttribute(){}getContext(){return null;}
    querySelector(k){const value=k==='#map-inspector'?inspector:k==='.transit-dock'?dock:k==='[aria-label="Map camera"]'?cameraUi:null;return value?{getBoundingClientRect:()=>value}:null;}
    querySelectorAll(){return [];}addEventListener(name,fn){this.events.set(name,fn);}
    getBoundingClientRect(){return this.rect??box(0,0,0,0);}
 }
 const fitButton={disabled:false,isConnected:true};let currentFit=fitButton;
 const fitPanel={querySelector:k=>k==='[data-fit-city]'?currentFit:null};
 const body=new Node(),external=new Node();body.connected=true;body.append(external);
 const root=new Node(),uiContainer=new Node(),legend=new Node(),modeBtn=new Node(),tilt=new Node(),status={dataset:{}};
 root.connected=true;uiContainer.dataset={panel:'open',inspector:'route-details'};
 class Renderer{
    center=[-73.9903,40.735];scale=8000;zoom=12;pitch=0;bearing=0;
    sources=new Map();layers=new Map();handlers=new Map();featureState={};paints={};surface=new Node(frame);
    constructor(host){this.host=host;host.append(this.surface);}
    getStyle(){return {};}
    getSource(id){return this.sources.get(id);}addSource(id,{data}){const source={data,setData(d){source.data=d;}};this.sources.set(id,source);}
    getLayer(id){return this.layers.get(id);}addLayer(l){this.layers.set(l.id,l);}getCanvas(){return this.surface;}
    setLayoutProperty(id,k,v){const l=this.getLayer(id);l.layout={...l.layout,[k]:v};}setPaintProperty(id,k,v){this.paints[id+':'+k]=v;}
    setFeatureState(f,v){this.featureState[f.source+':'+f.id]={...this.featureState[f.source+':'+f.id],...v};}
    getCenter(){return {lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}getPitch(){return this.pitch;}getBearing(){return this.bearing;}
    jumpTo(v){this.center=[...v.center];this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
    on(k,f){this.handlers.set(k,f);}fire(k,e={}){this.handlers.get(k)?.(e);}remove(){this.surface.remove();}
 }
 class Street extends Renderer{
    constructor(opts){
       super(opts.container);
       if(streetFailure.value)throw Error('Fixture WebGL unavailable');
       native.push(this);this.surface.tabIndex=0;this.center=[...opts.center];this.zoom=opts.zoom;this.pitch=opts.pitch;
       const owner=this, world=()=>512*2**owner.zoom;
       this.transform={maxZoom:22,padding:{left:0,right:0,bottom:0,top:0},width:frame.width,height:frame.height,
          get scale(){return 2**owner.zoom;},scaleZoom:Math.log2,zoomScale:z=>2**z,
          project(lngLat){const p=maplibre.MercatorCoordinate.fromLngLat(lngLat);return new Point(p.x*world(),p.y*world());},
          unproject(pt){return new maplibre.MercatorCoordinate(pt.x/world(),pt.y/world()).toLngLat();}};
    }
    cameraForBounds(...args){return maplibre.Map.prototype.cameraForBounds.call(this,...args);}
    _cameraForBoxAndBearing(...args){return maplibre.Map.prototype._cameraForBoxAndBearing.call(this,...args);}
    _fitInternal(...args){return maplibre.Map.prototype._fitInternal.call(this,...args);}
    fitBounds(...args){(this.fitCalls??=[]).push(args);return maplibre.Map.prototype.fitBounds.call(this,...args);}
    flyTo(v){assert.equal(v.duration,0);this.jumpTo({...v,center:[v.center.lng,v.center.lat]});this.fire('moveend');return this;}
    setStyle(_style,{diff}){assert.equal(diff,false);this.sources.clear();this.layers.clear();this.featureState={};}
 }
 const document={...events(),body,activeElement:body,visibilityState:'visible',hasFocus:()=>activeWindow.value,
      createElement:tag=>new Node(tag==='a'?credit:null),querySelector:k=>k==='#map'?root:k.includes('dialog[open]')&&modal.open?{}:null,getElementById:k=>k==='map'?root:k==='ui-container'?uiContainer:k==='atlas-camera-mode'?tilt:null};
 root.ownerDocument=document;
 const ctx={Renderer,maplibregl:{Map:Street,LngLatBounds:maplibre.LngLatBounds},ACTIVE_CITY:city,CITY:CITY_PROFILES[city],SERVICE_SPEED,NYC_MODE:ny,RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,isPlaying:false,
   ...elevation,...speed,frame,localAtlas:async()=>({}),CityCamera,fitGroundBox,fitGroundPoints,serviceFitGeometry,serviceFitInsets,...handoff,mapLabels,fittedTerminalBottom,
   nycCorridorLayout,blueCorridorLayout,layout,initialArmedHandle,drafting:initialArmedHandle>=0,
   draftPoints:initialArmedHandle>=0?[[-74.003,40.713],[-73.991,40.701],[-73.988,40.702]]:[],
   prepareTrackAlignment,reviewTrackBlueprint,createWaterSurvey,nycWater:ny?JSON.parse(readFileSync(file('assets/cities/NYC/water.json'))):null,bkkWater:ny?null:JSON.parse(readFileSync(file('assets/cities/BKK/water.json'))),trackGuidance,surveyCaption,QUOTE_FORMATTER,
   constructionSurvey:{set:noop,get:()=> 'unavailable'},costDisplay:new Node(),mapHint:new Node(),modeHint:new Node(),mapPrice:null,finishLineBtn:new Node(),quickFinish:new Node(),undoPointBtn:null,quickUndo:null,blueCorridorCard:null,finder:null,mapActions:null,blueprintMemory:{summary:null},
   simulationProgress:{budget:5e9},simulationWorker:{postMessage:m=>calls.push(m.type)},renderBlueprintMemory:noop,stationPlacementHint:()=>'',
   routeDetailsPanel:{querySelector:k=>k==='[data-fit-service-status]'?status:null},leftPanelContainer:new Node(inspector),
   refreshTrackSpeeds:undefined,renderTrackLegend:undefined,watchInspector:noop,renderRouteDetailsPanel:noop,clearStationService:noop,fitCityCorridor:noop,
   refreshSix:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,watchNycBuildingViewport:noop,renderFirstService:noop,syncJourneyFitCapability:noop,
   mappedBuildings:null,trackLegend:legend,practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},nycDemandState:'ready',
   document,window:win,uiContainer,mapModeButton:modeBtn,localStorage:{getItem:()=>null},location:{search:'?map=simple',href:'https://qa.invalid/?map=simple'},
   fetch(){return new Promise(resolve=>styleReleases.push(()=>resolve({ok:true,json:async()=>({version:8,sources:{openmaptiles:{}},layers:[]})})));},requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},OPENFREEMAP_STYLE:'https://qa.invalid/style',URL,URLSearchParams,AbortSignal,setTimeout:()=>1,matchMedia:()=>({matches:false}),
   onMapClick:noop,onMapMouseMove:noop,updateApiBanner:noop,removePracticeSites:noop,showErrorBanner:noop,showApiConfigPanel:noop,showBanner:noop,
   metrics:{measureText(text){return {width:text==='Atlantic Av-Barclays Ctr'?130:text==='34 St-Herald Sq'?83:text.length*6.2};}}};
 vm.runInNewContext(code,ctx);ctx.p.attachFitWitness(fitPanel);return {p:ctx.p,ctx,layout,native,styleReleases,calls,legend,credit,dock,inspector,frame,fitButton,frames,status,uiContainer,document,external,focusMoves,win,activeWindow,modal,streetFailure,refreshFit(){ctx.p.attachFitWitness(fitPanel);},replaceFit(){currentFit={disabled:false,isConnected:true};ctx.p.attachFitWitness(fitPanel);return currentFit;},key(name){const event={key:name,preventDefault(){this.cancelled=true;}};document.activeElement.events.get('keydown')?.(event);return !!event.cancelled;}};
}

function fitted(f,city){
    const ny=city==='new-york',initial=f.p.current,id=ny?3:1;
    const camera=ny?{center:[-73.99,40.73],zoom:13.5,pitch:0,bearing:15}:{center:[100.49,13.74],zoom:13.5,pitch:0,bearing:15};
    initial.jumpTo(camera);f.p.setSelectedLine(id,true);f.p.fitServiceOnMap();
    return {initial,id,view:f.p.view,stop:f.layout.stations.at(-1)};
}
async function toStreet(f){
    const waiting=f.p.switchMapRenderer();f.styleReleases.shift()();await waiting;
    const street=f.native.at(-1);street.fire('style.load');return street;
}
const label=(renderer,stop)=>renderer.captureLabels().find(x=>x.id==='station:'+stop.id);

test('actual fitted NYC Q caption survives a stationary diagnostic renderer handoff, then expires on user pan',async()=>{
    const f=fixture(),{initial,id,view,stop}=fitted(f,'new-york');
    assert.equal(stop.properties.name,'Atlantic Av-Barclays Ctr');
    const projected=initial.project(stop.geometry.coordinates);
    assert.ok(projected.y>239&&projected.y<241);
    const before=label(initial,stop);assert.ok(before);
    f.p.mode('speed');const street=await toStreet(f);assert.deepEqual(f.p.view,view);
    f.p.mode('depth');assert.equal(street.getLayer('lines-depth').layout.visibility,'visible');
    assert.equal(f.legend.attrs['aria-describedby'],'track-elevation-description');
    street.fire('webglcontextlost');await Promise.resolve();
    const simple=f.p.current;assert.notStrictEqual(simple,initial);
    assert.deepEqual(f.p.view,view);assert.deepEqual(simple.project(stop.geometry.coordinates),projected);
    assert.equal(simple.featureState['lines:'+id].selected,true);
    assert.equal(simple.getLayer('lines-depth').layout.visibility,'visible');
    assert.equal(simple.credit.textContent,'NYC Open Data');
    assert.deepEqual(label(simple,stop),before);
    simple.resize();assert.ok(label(simple,stop));
    simple.setSceneView({center:[view.center[0]+.001,view.center[1]]});
    assert.equal(simple.fittedTerminalPoints(id),null);
});

test('a real Blue terminal fits the same geometry after return without converting the default into a measured height',async()=>{
    const f=fixture('bangkok'),{initial,id,view,stop}=fitted(f,'bangkok');
    assert.equal(stop.properties.name,'BL01 Tha Phra');
    assert.ok(initial.fittedTerminalPoints(id));
    f.p.mode('depth');const street=await toStreet(f);street.fire('webglcontextlost');await Promise.resolve();
    const simple=f.p.current;
    assert.equal(simple.credit.textContent,'© OpenStreetMap');assert.equal(simple.featureState['lines:'+id].selected,true);
    assert.deepEqual(f.p.view,view);assert.ok(simple.fittedTerminalPoints(id));
    assert.ok(simple.routeFitTerminals.restoredTerminals.some(t=>t.id===stop.id));
    assert.match(f.legend.innerHTML,/Zero may be a default/);
});

for(const scenario of ['camera','selection','topology','relocation','new station ID'])test(`return never resurrects terminal priority after changed ${scenario}`,async()=>{
    const f=fixture(),{id,view,stop}=fitted(f,'new-york');
    const street=await toStreet(f);
    if(scenario==='camera'){
        const next={...view,center:[view.center[0]+.001,view.center[1]]};street.jumpTo(next);street.fire('moveend');
        street.jumpTo(view);street.fire('moveend'); // even returning to the old frame must not resurrect old metadata
    }else if(scenario==='selection'){
        f.p.setSelectedLine(2,true);f.p.setSelectedLine(id,true);
    }else if(scenario==='topology'){
        f.layout.lines.find(l=>l.id===id).geometry.coordinates[2][0]+=.0002; // same ID/path object and vertex count
    }else if(scenario==='relocation'){
        stop.geometry.coordinates=[stop.geometry.coordinates[0]+.001,stop.geometry.coordinates[1]];
    }else stop.id+=100;
    street.fire('webglcontextlost');
    assert.deepEqual(f.p.view,view);
    assert.equal(f.p.current.fittedTerminalPoints(id),null);
});


test('a fresh fit expires on an actual Simple camera change before leaving its renderer',async()=>{
    const f=fixture(),{initial,id,view}=fitted(f,'new-york');
    assert.ok(initial.fittedTerminalPoints(id));
    initial.setSceneView({bearing:view.bearing+15});
    assert.equal(initial.fittedTerminalPoints(id),null);
    initial.jumpTo(view);
    const street=await toStreet(f);street.fire('webglcontextlost');
    assert.deepEqual(f.p.view,view);
    assert.equal(f.p.current.fittedTerminalPoints(id),null);
});


test('one passive raw handle marker is rehydrated once on each renderer, not a rounded speed dot or focus target',async()=>{
    const f=fixture('new-york',1),initial=f.p.current;
    const marker='blueprint-armed-handle',raw=f.ctx.draftPoints[1];
    const read=m=>m.getSource(marker).data.features;
    const check=m=>{
        const markers=read(m);assert.equal(markers.length,1);
        assert.deepEqual([...markers[0].geometry.coordinates],raw);
        assert.notDeepEqual([...m.getSource('blueprint-speeds').data.features[0].geometry.coordinates],raw);
        const layer=m.getLayer(marker);assert.equal(layer.type,'circle');
        assert.equal(layer.paint['circle-radius'],7);assert.equal(layer.paint['circle-stroke-width'],2);
        assert.equal(layer.paint['circle-pitch-alignment'],'viewport');assert.equal(layer.paint['circle-pitch-scale'],'viewport');
        assert.equal([...m.layers.keys()].filter(id=>id===marker).length,1);
        assert.equal(JSON.stringify(m.getSource('drawing-line').data.features[0].geometry),geometry);
        assert.equal(f.ctx.costDisplay.dataset.quoteTotal,quote);
    };
    const geometry=JSON.stringify(initial.getSource('drawing-line').data.features[0].geometry),quote=f.ctx.costDisplay.dataset.quoteTotal;
    assert.ok(Number(quote)>0);check(initial);
    const view=f.p.view,street=await toStreet(f);check(street);assert.equal(initial.surface.parent.children.includes(initial.surface),false);
    street.fire('webglcontextlost');const simple=f.p.current;check(simple);
    assert.notStrictEqual(simple,initial);assert.equal(street.surface.parent.children.includes(street.surface),false);
    assert.deepEqual(f.p.view,view);
    const painted=[];const ctx={beginPath(){},arc(x,y,r){painted.push({x,y,r});},fill(){painted.at(-1).fill=this.fillStyle;},stroke(){painted.at(-1).rim=this.strokeStyle;}};
    const parts=schema("                if(l.id==='blueprint-armed-handle'){", "                if(l.id==='starter-preview-rail'){");
    const painter={ctx,protectedSpeedRects:[],w:640,h:390};vm.runInNewContext('function paint(layer,source){for(const l of [layer])for(const f of source){'+parts+'}}',painter);
    painter.paint.call(simple,simple.getLayer(marker),read(simple));
    const point=simple.project(raw);assert.deepEqual(painted,[{...point,r:7,fill:'#19332e',rim:'#ffe581'}]);
    assert.deepEqual(f.calls,['GET_DEMAND_GRID','GET_DEMAND_GRID','GET_DEMAND_GRID']);
});


test('a real route Fit while the public style is fetching still uses the visible Simple map',async()=>{
    const f=fixture('new-york',-1,true),stop=f.layout.stations.find(s=>s.properties.name==='Atlantic Av-Barclays Ctr');
    const original=f.p.current;
    f.p.setSelectedLine(3,true);f.p.selectStationForInspection(stop.id);
    const before=f.p.view,pending=f.p.switchMapRenderer();
    assert.equal(f.uiContainer.dataset.mapReady,'true');
    f.fitButton.onclick();f.frames.shift()();
    const fit=f.p.view;
    assert.notDeepEqual(fit,before);assert.strictEqual(f.p.current,original);
    f.styleReleases.shift()();await pending;
    const street=f.native.at(-1);street.fire('style.load');
    assert.deepEqual(f.p.view,fit);
    assert.equal(street.featureState['stations:'+stop.id].selected,true);
    assert.equal(f.status.textContent,'');
});

for(const outcome of ['style.load','webglcontextlost'])for(const city of ['bangkok','new-york'])
test(city+' Fit requires a fresh press after not-ready Street '+outcome,async()=>{
    for(const first of ['frame','renderer']){
        const f=fixture(city,-1,true),line=city==='bangkok'?1:3;
        const station=f.layout.stations.find(s=>s.id===(city==='bangkok'?4:19));assert.ok(station);
        f.p.current.jumpTo({center:station.geometry.coordinates.slice(),zoom:15.2,pitch:17,bearing:19});
        f.p.setSelectedLine(line,true);f.p.selectStationForInspection(station.id);
        const before=f.p.view,pending=f.p.switchMapRenderer();
        f.styleReleases.shift()();await pending;
        const street=f.native.at(-1),unreadyView=f.p.view;
        assert.strictEqual(f.p.current,street);
        assert.equal(f.uiContainer.dataset.mapReady,'false');assert.equal(f.fitButton.disabled,false);
        assert.equal(street.getSource('lines'),undefined);
        const priorMessages=f.calls.slice(),drain=()=>{while(f.frames.length)f.frames.shift()();};
        f.status.dataset.fitTracksHidden='';
        f.fitButton.onclick();
        const queued=f.frames.length,feedbackAtPress=f.status.textContent;
        assert.deepEqual(f.p.view,unreadyView);
        assert.deepEqual(f.calls,priorMessages);
        if(first==='frame')drain();
        street.fire(outcome);
        assert.deepEqual(f.p.view,before);
        if(outcome!=='style.load'){
            street.fire('style.load');street.fire('load');
            f.p.current.getCanvas().focus();assert.equal(f.key('ArrowRight'),true);
            assert.notDeepEqual(f.p.view,before,'real Simple movement has chosen a new camera');
        }
        const current=f.p.current,keep=f.p.view,paint=f.calls.slice();
        drain();
        assert.deepEqual(f.p.view,keep,first+' preserves the ready or newly panned camera');
        assert.equal(street.fitCalls?.length??0,0);
        assert.deepEqual(f.calls,paint);
        assert.equal(queued,0,'a refused click must never wait for the next frame');
        assert.equal(feedbackAtPress,'Fit didn’t run during the map switch. Try again when the map is ready.');
        assert.equal(f.status.textContent,feedbackAtPress);
        assert.equal('fitTracksHidden' in f.status.dataset,false);
        assert.equal(current.featureState['stations:'+station.id].selected,true);
        assert.equal(current.featureState['lines:'+line].selected,true);
        assert.equal(f.ctx.simulationProgress.budget,5e9);
        f.fitButton.onclick();assert.equal(f.frames.length,1);drain();
        assert.notDeepEqual(f.p.view,keep);
        assert.equal(street.fitCalls?.length??0,outcome==='style.load'?1:0);
        assert.equal(f.status.textContent,'');
        assert.equal(current.featureState['stations:'+station.id].selected,true);
        assert.deepEqual(f.calls,paint);
    }
});

for(const city of ['bangkok','new-york'])
test(city+' queued ready Fit belongs to the same installed map and rail source',async()=>{
    for(const next of ['ready Street','fallback then Arrow','new glyph source','failed Street','same Canvas then Arrow']){
        const f=fixture(city,-1,true),line=city==='bangkok'?1:3;
        const station=f.layout.stations.find(s=>s.id===(city==='bangkok'?4:19));assert.ok(station);
        const simple=f.p.current;simple.jumpTo({center:[...station.geometry.coordinates],zoom:15.2,pitch:17,bearing:19});
        f.p.setSelectedLine(line,true);f.p.selectStationForInspection(station.id);
        const origin=['fallback then Arrow','new glyph source'].includes(next)?await toStreet(f):simple;
        const source=origin.getSource('lines'),pan=()=>{f.p.current.getCanvas().focus();assert.equal(f.key('ArrowRight'),true);};
        f.fitButton.onclick();assert.equal(f.frames.length,1,next);
        if(next==='ready Street')await toStreet(f);
        if(next==='fallback then Arrow'){origin.fire('webglcontextlost');pan();}
        if(next==='new glyph source'){
            origin.fire('error',{error:{message:'Fixture glyph unavailable'}});
            assert.equal(origin.getSource('lines'),undefined);
            f.fitButton.onclick();assert.equal(f.frames.length,1,'a missing ready source cannot admit another click');
            origin.fire('style.load');assert.equal(f.p.current,origin);assert.notEqual(origin.getSource('lines'),source);
        }
        if(next==='failed Street'){
            f.streetFailure.value=true;
            const attempt=f.p.switchMapRenderer();f.styleReleases.shift()();await attempt;
            assert.equal(f.uiContainer.dataset.mapReady,'true');assert.equal(f.p.current,simple);assert.equal(simple.getSource('lines'),source);
        }
        if(next==='same Canvas then Arrow')pan();
        const owner=f.p.current,pose=f.p.view,messages=f.calls.slice(),focus=f.document.activeElement;
        f.frames.shift()();assert.equal(f.frames.length,0,next);
        assert.deepEqual(f.calls,messages,next);assert.equal(f.document.activeElement,focus,next);
        assert.equal(owner.featureState['stations:'+station.id].selected,true,next);
        assert.equal(owner.featureState['lines:'+line].selected,true,next);
        if(['failed Street','same Canvas then Arrow'].includes(next)){
            assert.notDeepEqual(f.p.view,pose,next);assert.equal(f.status.textContent,'',next);
        }else{
            assert.deepEqual(f.p.view,pose,next);assert.match(f.status.textContent,/Fit didn’t run during the map switch/,next);
            assert.equal(owner.fitCalls?.length??0,0,next);
            if(owner!==origin)assert.equal(origin.fitCalls?.length??0,0,next);
            f.fitButton.onclick();assert.equal(f.frames.length,1,next);f.frames.shift()();
            assert.notDeepEqual(f.p.view,pose,next);assert.equal(f.status.textContent,'',next);
            assert.deepEqual(f.calls,messages,next);
        }
    }
});

test('retiring Simple keyboard ownership reaches Street only once it is ready',async()=>{
    const f=fixture('new-york',-1,true),simple=f.p.current;
    const station=f.layout.stations.find(s=>s.properties.name==='Atlantic Av-Barclays Ctr');
    f.p.setSelectedLine(3,true);f.p.selectStationForInspection(station.id);
    simple.getCanvas().focus();const initialView=f.p.view;
    assert.equal(f.key('ArrowRight'),true);
    const view=f.p.view;assert.notDeepEqual(view,initialView);
    const transition=f.p.switchMapRenderer();assert.strictEqual(f.document.activeElement,simple.getCanvas());
    f.styleReleases.shift()();await transition;const street=f.native.at(-1);
    assert.equal(f.uiContainer.dataset.mapReady,'false');
    assert.strictEqual(f.document.activeElement,f.document.body);
    assert.equal(f.focusMoves.length,1);
    street.fire('style.load');street.fire('load');
    assert.strictEqual(f.document.activeElement,street.getCanvas());
    assert.equal(f.focusMoves[1].options.preventScroll,true);
    assert.equal(f.focusMoves.length,2);assert.equal(f.document.listenerCount(),0);assert.equal(f.win.listenerCount(),0);
    assert.deepEqual(f.p.view,view);
    assert.equal(street.featureState['stations:'+station.id].selected,true);
});

for(const when of ['not ready','ready'])test('focused native canvas continues real keyboard panning in fallback: '+when,async()=>{
    const f=fixture('new-york',-1,true),initial=f.p.current,station=f.layout.stations.find(s=>s.properties.name==='Atlantic Av-Barclays Ctr');
    f.p.setSelectedLine(3,true);f.p.selectStationForInspection(station.id);
    initial.jumpTo({center:[...station.geometry.coordinates],zoom:14,pitch:17,bearing:19});
    const view=f.p.view,transition=f.p.switchMapRenderer();
    f.styleReleases.shift()();await transition;const street=f.native.at(-1);
    if(when==='ready')street.fire('style.load');
    street.getCanvas().focus();
    street.fire('webglcontextlost');const replacement=f.p.current;
    street.fire('style.load');street.fire('load');street.fire('webglcontextlost');
    assert.strictEqual(f.document.activeElement,replacement.getCanvas());
    assert.notStrictEqual(replacement,street);assert.notStrictEqual(replacement,initial);
    assert.equal(f.focusMoves.length,2);
    assert.equal(f.focusMoves[1].options.preventScroll,true);
    assert.deepEqual(f.p.view,view);
    assert.equal(replacement.featureState['stations:'+station.id].selected,true);
    assert.equal(f.key('ArrowRight'),true);
    assert.notDeepEqual(f.p.view,view);
    assert.equal(f.document.listenerCount(),0);assert.equal(f.win.listenerCount(),0);
});

test('early loss inherits the focus of the retiring Canvas once, without late old renderer refocus',async()=>{
    const f=fixture('bangkok');
    f.p.current.getCanvas().focus();
    const transition=f.p.switchMapRenderer();f.styleReleases.shift()();await transition;
    const native=f.native.at(-1);
    assert.strictEqual(f.document.activeElement,f.document.body);
    native.fire('webglcontextlost');const replacement=f.p.current;
    assert.strictEqual(f.document.activeElement,replacement.getCanvas());
    assert.equal(f.focusMoves.length,2);
    f.external.focus();
    native.fire('style.load');native.fire('load');native.fire('webglcontextlost');
    assert.strictEqual(f.document.activeElement,f.external);
    assert.equal(f.focusMoves.length,3);assert.equal(f.document.listenerCount(),0);assert.equal(f.win.listenerCount(),0);
});

test('renderer readiness never grants default focus or steals pointer, modal, outside focus or inactive window',async()=>{
    for(const scenario of ['unowned','external retained','external focused then removed','pointer','modal','blur regained','background hidden then visible','inactive on retire','inactive on ready','inert replacement','detached replacement']){
        const f=fixture('bangkok');
        if(scenario==='external retained')f.external.focus();
        else if(scenario!=='unowned')f.p.current.getCanvas().focus();
        const transition=f.p.switchMapRenderer();
        if(scenario==='inactive on retire')f.activeWindow.value=false;
        f.styleReleases.shift()();await transition;
        const street=f.native.at(-1);
        if(scenario==='external focused then removed'){f.external.focus();f.external.remove();}
        if(scenario==='pointer')f.document.dispatch('pointerdown',{target:f.document.body});
        if(scenario==='modal')f.modal.open=true;
        if(scenario==='blur regained'){f.activeWindow.value=false;f.win.dispatch('blur');f.activeWindow.value=true;}
        if(scenario==='background hidden then visible'){
            f.document.visibilityState='hidden';f.document.dispatch('visibilitychange');f.document.visibilityState='visible';
        }
        if(scenario==='inactive on retire')f.activeWindow.value=true;
        if(scenario==='inactive on ready')f.activeWindow.value=false;
        if(scenario==='inert replacement')street.getCanvas().inert=true;
        if(scenario==='detached replacement')street.getCanvas().remove();
        const active=f.document.activeElement,focusCount=f.focusMoves.length;
        street.fire('style.load');street.fire('load');street.fire('webglcontextlost');
        assert.strictEqual(f.document.activeElement,active,scenario);
        assert.equal(f.focusMoves.length,focusCount,scenario);
        assert.equal(f.document.listenerCount(),0,scenario);assert.equal(f.win.listenerCount(),0,scenario);
    }
});


test('a queued named Q Fit cannot fit a newly selected L (or All routes) before paint',()=>{
    for(const select of ['1','']){
        const f=fixture('new-york'),canvas=f.p.current;
        canvas.jumpTo({center:[-73.99116,40.71367],zoom:15.2,pitch:0,bearing:15});
        f.p.setSelectedLine(3);
        const initial=f.p.view;
        f.fitButton.onclick();assert.equal(f.frames.length,1);
        const chooser={value:select,isConnected:true,focus(){}};
        f.p.attachPickerWitness(chooser);chooser.onchange();
        assert.deepEqual(f.p.view,initial,'the actual picker only changes the route before the queued frame');
        f.frames.shift()();assert.deepEqual(f.p.view,initial,'the stale named Q action owns no route');
        assert.equal(canvas.fittedTerminalPoints(1),null);assert.equal(canvas.fittedTerminalPoints(3),null);
        assert.equal(f.frames.length,0);
        const current=f.replaceFit();current.onclick();f.frames.shift()();
        assert.notDeepEqual(f.p.view,initial,'a new explicit Fit action runs once for its current target');
        if(select){
            const l=f.layout.lines.find(l=>l.id===1);
            assert.deepEqual(JSON.parse(JSON.stringify(canvas.fittedTerminalPoints(1))),[l.geometry.coordinates[0],l.geometry.coordinates.at(-1)]);
            assert.equal(canvas.fittedTerminalPoints(3),null);
        }else assert.equal(canvas.fittedTerminalPoints(1),null,'whole network fit has no single line terminals');
    }
});

test('queued Fit uses current owned button, save revision and visible Service context only',()=>{
    const scenarios={
        'new layout revision':f=>f.p.postLayoutRevision(),
        'other workspace':f=>f.p.openWorkspace('journey-planner'),
        'closed workspace':f=>f.p.closeWorkspace(),
        'new station return context':f=>f.p.replaceReturnContext(),
        'replaced rendered Fit':f=>f.replaceFit(),
        'detached Fit':f=>{f.fitButton.isConnected=false;},
    };
    for(const [name,interrupt] of Object.entries(scenarios)){
        const f=fixture('new-york'),p=f.p;
        p.current.jumpTo({center:[-73.99116,40.71367],zoom:15.2,pitch:0,bearing:15});
        p.setSelectedLine(3);const before=p.view;
        f.fitButton.onclick();interrupt(f);f.frames.shift()();
        assert.deepEqual(p.view,before,name);
        assert.equal(p.current.fittedTerminalPoints(3),null);
        assert.equal(f.status.textContent??'','',name+' does not overwrite the newly visible status');
    }
    const stable=fixture('new-york'),p=stable.p;
    p.current.jumpTo({center:[-73.99116,40.71367],zoom:15.2,pitch:0,bearing:15});
    p.setSelectedLine(3);const before=p.view;
    stable.fitButton.onclick();stable.refreshFit();stable.frames.shift()();
    assert.notDeepEqual(p.view,before,'data updates may rebind the same named button without canceling its fit');
    assert.equal(p.current.fittedTerminalPoints(3).length,2);
    assert.equal(p.view.bearing,before.bearing);assert.equal(p.view.pitch,before.pitch);
    const inactive=fixture('new-york');inactive.p.closeWorkspace();inactive.fitButton.onclick();
    assert.equal(inactive.frames.length,0,'a hidden Service control cannot schedule a fit');
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';import {arlCorridorLayout} from '../arl-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';import {normalizeLayout} from '../scenario-storage.ts';
import {captureMapView,currentFittedTerminals,sameHandoffCamera,rememberFittedService} from '../map-handoff.ts';
const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8'),app=read('index.tsx'),renderer=read('schematic-map.ts'),consoleSource=read('atlas-console.ts');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const idSelect=part(app,'function setSelectedLine(', 'let driveResult');
const tabs=part(app,"    const serviceBtn=document.createElement('button');serviceBtn.id='service-dock';","    // HUD");
const realDock=part(consoleSource,' const addTool=',' const inspect=parent.querySelector');
const openBuild=app.match(/openBuild:\(\)=>setLeftPanelMode\('construction'\)/)?.[0];
const openTrip=app.match(/openTrip:\(\)=>setLeftPanelMode\('journey-planner'\)/)?.[0];
assert.ok(openBuild&&openTrip);
const chooser=part(app,"        const picker = container.querySelector<HTMLSelectElement>('select[aria-label=\"Choose a line\"]');","        const expressAction=container.querySelector<HTMLButtonElement>('button[data-express-action]');");
const options=app.match(/        const options = lines\.features\.map\([^\n]+/)[0];
const compile=code=>new vm.Script(ts.transpile(code,{target:ts.ScriptTarget.ES2022}));
const state=part(renderer,'    setFeatureState(target:','    private features(l:Layer)');
const model=compile('globalThis.MapState=class{states=new Map();normalRailRevision=0;routeFitTerminals=null;draw(){}'+state+'}');
const appProgram=compile([
  'let map,preferredBasemapLoaded=false,selectedStationId=null,selectedLineId=null,panelOpen=true,leftPanelMode="route-details";',
  'let constructionBtn,plannerBtn,analyticsBtn,trackAnchorCue,tripRefreshFocus;let inspectorWatch="",inspectorTelemetry=null,stationService=null,fleetChangeMessage="",mapQueueSignature="";',
  'const simulationRevision=3,simulationProgress={simTime:25920,budget:4.8e9};let mode="none",mapRidership=false;',
  'const lines={features:layout.lines},stations={features:layout.stations},journeyResult=null,cohortOverlayActive=false;',
  part(app,'function watchInspector(){','function renderLiveInspector('),
  part(app,'function showPanel(open:boolean){','function focusStationServiceReturn('),
  part(app,'function setLeftPanelMode(','function setMode('),
  idSelect,
  "function makeDock(){const icon=()=>''; const dockItem=(button,label,path,click)=>{button.textContent=label;if(click)button.onclick=click;dock.append(button);};"+tabs+
    "const parent=uiContainer,c={"+openBuild+','+openTrip+"};"+realDock+"return {serviceBtn,plannerBtn};}",
  'function renderRouteDetailsPanel(){const container=routeDetailsPanel;'+options+'container.options=options;'+chooser+'}',
  "function setupMapLayers(){map.addSource('lines',lines);map.addSource('stations',stations);map.addLayer('lines-main');map.addLayer('stations-points');}",
  part(app,'function readMapSetting(', 'function initSimulationWorker('),
  'globalThis.p={startSchematic,switchMapRenderer,setSelectedLine,makeDock,renderRouteDetailsPanel,get map(){return map;}, get selected(){return selectedLineId;},get view(){return leftPanelMode;}, get pending(){return !!pendingFittedService;},get sceneClock(){return simulationProgress.simTime;},get budget(){return simulationProgress.budget;}};',
 ].join('\n'));
const holder={};model.runInNewContext(holder);
function makeMap(city,{zero=false}={}){
 const BKK=city==='bangkok',blue=blueCorridorLayout(),arl=arlCorridorLayout(),l=nycCorridorLayout(),six=nycSixLayout(7,2);
 const newSecond=BKK?{lines:arl.lines.map(f=>({...f,id:2,properties:{...f.properties,id:2}})),stations:arl.stations.map(f=>({...f,id:f.id+20,properties:{...f.properties,id:f.id+20}}))}:six;
 const base=BKK?blue:l;if(zero)base.lines[0].id=base.lines[0].properties.id=0;
 const layout=normalizeLayout({stations:[...base.stations,...newSecond.stations],lines:[...base.lines,...newSecond.lines]});
 const profileCenter=layout.stations[1].geometry.coordinates;
 const location=new URL('https://metro.fixture.invalid/SUBs/?city='+city+'&map=simple');
 const writes=[],workers=[],instances=[],timers=[],snapshots=[],no=()=>{};
 let activeElement=null;
 class El{
   classList={toggle:no,contains:()=>false};attrs={};style={};dataset={};children=[];inert=false;hidden=false;isConnected=true;tabIndex=0;
   append(e){this.children.push(e);e.parent=this;}
   appendChild(e){this.append(e);}
   insertBefore(e){this.append(e);}
   remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
   setAttribute(k,v){this.attrs[k]=String(v);}removeAttribute(k){delete this.attrs[k];}
   querySelector(k){if(k.startsWith('#'))return this.children.find(x=>x.id===k.slice(1))??null;return null;}
   addEventListener(){}focus(){activeElement=this;}closest(){return null;}
 }
 const root=new El(),body=new El(),ui=new El(),dock=new El(),mapModeButton=new El();
 ui.append(dock);const uiQuery=ui.querySelector.bind(ui);
 ui.querySelector=q=>q==='.transit-dock'?dock:uiQuery(q)??dock.querySelector(q);
 const modal=null,document={
  body,documentElement:new El(),visibilityState:'visible',hasFocus:()=>true,
  querySelector:q=>q==='#map'?root:modal,getElementById:k=>k==='map'?root:null,
  createElement:()=>new El(),addEventListener:no,removeEventListener:no,get activeElement(){return activeElement;}
 };
 class View extends holder.MapState{
   constructor(host){super();this.canvas=new El();this.handlers=new Map();this.center=[...profileCenter];this.zoom=15.5;this.pitch=23;this.bearing=17;this.sources=new Map();this.layers=new Map();host.append(this.canvas);}
   getCanvas(){return this.canvas;}
   getCenter(){return {lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}getPitch(){return this.pitch;}getBearing(){return this.bearing;}
   jumpTo(v){this.center=[...v.center];this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
   getSource(k){return this.sources.get(k);}getLayer(k){return this.layers.get(k);}addLayer(k){this.layers.set(k,{});}addSource(k,fc){this.sources.set(k,fc);}
   on(k,f){this.handlers.set(k,f);} fire(k,e={}){this.handlers.get(k)?.(e);}
   remove(){this.canvas.remove();}
 }
 class SchematicMap extends View{}
 class Street extends View {
  constructor(options){super(options.container);instances.push(this);}
  setStyle(){this.sources.clear();this.layers.clear();this.states.clear();}
 }
 let picker=new El();const routeDetailsPanel=new El();
 routeDetailsPanel.querySelector=q=>q.includes('select')?picker:null;
 const ctx={URL,URLSearchParams,AbortSignal,location,layout,CITY:{center:profileCenter},ACTIVE_CITY:city,NYC_MODE:!BKK,ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,
  captureMapView,currentFittedTerminals,sameHandoffCamera,rememberFittedService,SchematicMap,maplibregl:{Map:Street},
  uiContainer:ui,document,mapModeButton,dock,layersTrigger:new El(),inspectorTabs:new El(),routeDetailsPanel,
  constructionPanel:new El(),journeyPlannerPanel:new El(),demandDetailsPanel:new El(),stationDetailsPanel:new El(),leftPanelContainer:new El(),
  practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},nycDemandState:'ready',
  localStorage:{getItem:()=>null,setItem:(...a)=>writes.push(a)},window:{addEventListener:no,removeEventListener:no},
  setTimeout(fn,ms){timers.push({fn,ms});return timers.length;},matchMedia:q=>({matches:q.includes('max-width')}),requestAnimationFrame:no,
  OPENFREEMAP_STYLE:'https://fixture.invalid/public-style',fetch:async()=>({ok:true,json:async()=>({version:8,sources:{openmaptiles:{}},layers:[]})}),
  showBanner:no,showErrorBanner:no,updateApiBanner:no,removePracticeSites:no,refreshSix:no,handleLayerToggle:no,paintStationQueueHalos:no,currentStationQueues:()=>null,
  watchNycBuildingViewport:no,updateDrawingUIState:no,renderFirstService:no,syncJourneyFitCapability:no,mapCurrentJourneyPaths:no,mapJourneyPoints:no,
  onMapClick:no,onMapMouseMove:no,renderStationDetails:no,eraseCohortOverlay:no,updateDraftOptionsToggle:no,closeMapLayers:no,updateRidershipVisibility:no,fitCityCorridor:no,
  setMode:no,hideTripMap:no,resumeTripView:no,activeStationService:()=>null,serviceName:f=>f.id===1?'Current physical line':'Second physical line',escapeHtml:String,
  simulationWorker:{postMessage:m=>workers.push(JSON.parse(JSON.stringify(m)))},
 };
 appProgram.runInNewContext(ctx);const p=ctx.p;
 p.startSchematic();const buttons=p.makeDock();p.renderRouteDetailsPanel();
 const choose=id=>{picker.value=id===null?'':String(id);picker.focus();picker.onchange();};
 const trip=()=>{const btn=dock.querySelector('#ac-journey');btn.focus();btn.onclick({detail:0});return btn;};
 const service=()=>{buttons.serviceBtn.focus();buttons.serviceBtn.onclick({detail:0});};
 const highlight=()=>[...p.map.states.entries()].filter(([,v])=>v.selected===true).map(([k])=>k).sort();
 return {p,ui,choose,trip,service,highlight,workers,writes,instances,location,layout,routeDetailsPanel,replaceChooser(){const old=picker;picker=new El();p.renderRouteDetailsPanel();return old;},get focus(){return activeElement;}};
}

for(const city of ['bangkok','new-york'])for(const which of ['depart','choose','all','retain','glyph retry','retired callback','source only','hidden chooser','Line 0']){
 test(city+' preserves the current Service owner across '+which,async()=>{
   const zero=which==='Line 0',initial=zero?0:1;
   const f=makeMap(city,{zero});
   f.choose(initial);assert.equal(f.p.selected,initial);assert.deepEqual(f.highlight(),['lines:'+initial]);
   const view=captureMapView(f.p.map);
   await f.p.switchMapRenderer();const street=f.instances.at(-1);assert.ok(street);
   assert.equal(f.ui.dataset.mapReady,'false');assert.equal(street.getLayer('lines-main'),undefined);
   // A regular renderer-driven selection call is still unsafe until app layers exist.
   f.p.setSelectedLine(2);assert.equal(f.p.selected,initial);
   if(which==='glyph retry'){
      street.fire('style.load');assert.deepEqual(f.highlight(),['lines:1']);
      street.fire('error',{error:{message:'fixture glyph trouble'}});assert.equal(street.getLayer('lines-main'),undefined);
   }
   if(which==='source only')street.addLayer('lines-main');
   let incomingFocus;
   if(['depart','glyph retry','retired callback'].includes(which))incomingFocus=f.trip();
   if(which==='choose'||which==='source only'){
      f.choose(2);incomingFocus=f.focus;
      const stale=f.replaceChooser();stale.value='1';stale.onchange();
      assert.equal(f.p.selected,2,'an attached-but-retired chooser cannot select');
      stale.isConnected=false;stale.onchange();assert.equal(f.p.selected,2);
   }
   if(which==='all')f.choose(null);
   if(which==='hidden chooser'){f.service();assert.equal(f.ui.dataset.panel,'map');f.choose(2);}
   if(zero){f.choose(1);f.choose(0);}
   const want=which==='choose'||which==='source only'?2:which==='retain'||which==='hidden chooser'||zero?initial:null;
   assert.equal(f.p.selected,want);assert.deepEqual(f.highlight(),[],'no write into absent source');
   if(which==='retired callback'){
     street.fire('webglcontextlost');
     const same=JSON.stringify([captureMapView(f.p.map),f.highlight(),f.p.selected]);
     street.fire('style.load');assert.equal(JSON.stringify([captureMapView(f.p.map),f.highlight(),f.p.selected]),same);
   }else street.fire('style.load');
   assert.deepEqual(JSON.parse(JSON.stringify(view)),JSON.parse(JSON.stringify(captureMapView(f.p.map))));
   assert.equal(f.ui.dataset.mapReady,'true');
   assert.equal(f.p.selected,want);assert.deepEqual(f.highlight(),want===null?[]:['lines:'+want]);
   if(incomingFocus)assert.equal(f.focus,incomingFocus);
   if(f.p.view==='journey-planner'){f.service();assert.equal(f.p.selected,null);assert.doesNotMatch(f.routeDetailsPanel.options,/value="1" selected/);}
   if(want===2)assert.deepEqual(f.workers.at(-1),{type:'WATCH_INSPECTOR',payload:{lineId:2}});
   if(which==='all')assert.deepEqual(f.workers.at(-1),{type:'WATCH_INSPECTOR',payload:{lineId:null}});
   assert.deepEqual(f.writes,[]);assert.equal(f.p.sceneClock,25920);assert.equal(f.p.budget,4.8e9);
 });
}

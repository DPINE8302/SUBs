import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {indexTrackStops} from '../rail-stop-index.ts';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {normalizeLayout,isPersistableExpressParentId} from '../scenario-storage.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {NYC_PLATFORM,samePlatformPoint} from '../nyc-interchanges.ts';
import {departureInterval,estimatedHeadway,MAX_FLEET,INTERVAL_OPTIONS,fleetSize,TRAIN_CREW_PER_HOUR} from '../service-fleet.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {activeStationService,stationServiceContext} from '../station-service-context.ts';
import {CityCamera,fitGroundBox} from '../city-camera.ts';
import {schematicScaleForZoom,streetZoomForScale,captureMapView,sameHandoffCamera} from '../map-handoff.ts';
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8'), consoleSrc=readFileSync(new URL('../atlas-console.ts',import.meta.url),'utf8'), css=readFileSync(new URL('../index.css',import.meta.url),'utf8');
const fn=(source,name)=>{const f=ts.createSourceFile('app.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);const d=f.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===name);assert.ok(d,name);return d.getText(f).replace(/^export /,'');};
assert.match(css,/\.left-panel \.panel-content:not\(\.active\)\{visibility:hidden\}/);
const layerSrc=readFileSync(new URL('../layers-focus.ts',import.meta.url),'utf8');
const mapSource=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const mapAST=ts.createSourceFile('schematic-map.ts',mapSource,ts.ScriptTarget.Latest,true);
const model=mapAST.statements.find(x=>ts.isClassDeclaration(x)&&x.name?.text==='SchematicMap');
assert.ok(model);
const mapMethods=['fitBounds','paddedFitRect','fitScaleLimit','syncCamera','setSceneView','resize','unproject','moving',
 'invalidateCapturedTap','getCenter','getZoom','getBearing','getPitch','zoomIn','zoomOut','changeZoom','resetView'].map(name=>{const m=model.members.find(x=>x.name?.getText(mapAST)===name);assert.ok(m,name);return m.getText(mapAST);}).join('\n');
const mapProgram=ts.transpile("globalThis.MapModel=class {"+mapMethods+"}",{target:ts.ScriptTarget.ES2022});
const keyStart=mapSource.indexOf("        this.canvas.addEventListener('keydown'"),keyEnd=mapSource.indexOf("        this.canvas.addEventListener('pointerup'",keyStart);
assert.ok(keyStart>=0&&keyEnd>keyStart);
const keyboard=ts.transpile("globalThis.installKeys=function(){"+mapSource.slice(keyStart,keyEnd)+"}",{target:ts.ScriptTarget.ES2022});
const program=ts.transpile([
 fn(layerSrc,'visibleLayerControl'),
 ...['showPanel','selectStationForInspection','clearStationService','stationServiceStop','focusStationServiceReturn','renderStationDetails','setLeftPanelMode','setSelectedLine','serviceStopIndex','serviceStopPattern','publishServiceRidership','renderServiceQueues','renderRouteDetailsPanel','turfDistance'].map(name=>fn(app,name)),
 fn(consoleSrc,'attachLineWorkspaces'),
 'globalThis.open=renderRouteDetailsPanel;globalThis.go=setLeftPanelMode;globalThis.selectRoute=setSelectedLine;globalThis.close=()=>showPanel(false);',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function setup(layout,city,width,{detail=0,trusted=true,focusChange='stay',hiddenHeading=false,startsFocused=true,stopsOn=true,quickJump=null,inspectId,initialStation,counts=null}={}){
 const noop=()=>{}, document={activeElement:null}, frames=[], calls=[], resizeCalls=[], state=[], focus=[], keys=new Map();
 class Node{
  constructor(tag='div',panel=null){this.tag=tag;this.ownerDocument=document;this.panel=panel;this.children=[];this.nodes=new Map();this.dataset={};this.style={setProperty:noop};this.attrs={};this.className='';this.markup='';this.presentClass=new Set();this.classList={toggle:(n,on)=>on?this.presentClass.add(n):this.presentClass.delete(n)};}
  set innerHTML(markup){
   this.markup=markup;this.nodes.clear();this.children=[];
   if(this===station&&markup.includes('data-station-heading')){
    if(focusChange==='external')document.activeElement=external;
    else if(focusChange==='body')document.activeElement=document.body;
   }
  }
  get innerHTML(){return this.markup;}
  setAttribute(k,v){this.attrs[k]=v;}
  getAttribute(k){return this.attrs[k];}
  append(...nodes){for(const node of nodes){node.panel=this.panel??this;this.children.push(node);}}
  after(node){this.panel?.append(node);}
  before(node){this.panel?.append(node);}
  querySelector(selector){
   if(selector==='.panel-content.active')return [service,station,journey,build,demand].find(n=>n.presentClass.has('active'));
   if(quickJump&&this.tag==='.fleet-card'&&selector==='.schedule-picker')
    return quickJump.missing?null:this.panel.querySelector(selector);
   if(quickJump&&this.tag==='.schedule-picker'&&selector==='select[aria-label="Departure interval"]')
    return this.panel.querySelector(selector);
   if(selector==='[data-queues-heading]'&&(quickJump?.missing||!this.markup.includes('data-queues-heading')))return null;
   if(selector==='[data-station-heading]'&&!this.markup.includes('data-station-heading'))return null;
   if(selector==='[data-station-return]'&&!this.markup.includes('data-station-return'))return null;
   if(!this.nodes.has(selector))this.nodes.set(selector,new Node(selector,this));
   return this.nodes.get(selector);
  }
  querySelectorAll(sel){
   if(this===station&&sel==='[data-station-service]')
    return [...this.markup.matchAll(/data-station-service="(\d+)"/g)].map(([,id])=>{
     const node=this.querySelector(sel+id);node.dataset.stationService=id;return node;
    });
   return sel==='button[data-fleet]'?[this.querySelector('button[data-fleet="-1"]'),this.querySelector('button[data-fleet="1"]')]:[];
  }
  getBoundingClientRect(){
   const top=({'.fleet-card':400,'.schedule-picker':532,'select[aria-label="Departure interval"]':536,
      '.line-account':820,'[data-queues-heading]':1122,'[data-queues]':1150})[this.tag]??0;
   return {top:top&&(top-(service.scrollTop??0))};
  }
  scrollTo(x,y){this.scrollTop=y;}
  get isConnected(){return true;}
  get visible(){
   if(hiddenHeading&&this.tag==='[data-station-heading]'||
      quickJump?.hidden&&['select[aria-label="Departure interval"]','[data-queues-heading]'].includes(this.tag))return false;
   let owner=this.panel;
   while(owner?.panel&&owner!==owner.panel)owner=owner.panel;
   return !owner||owner.presentClass.has('active');
  }
  closest(){return quickJump?.inert&&['.schedule-picker','[data-queues-heading]'].includes(this.tag)?this:null;}
  getClientRects(){return [{}];}
  focus(options){document.activeElement=this;focus.push([this.tag,this.visible,options]);}
  contains(n){return n?.panel===this;}
  matches(){return false;}
 }
 document.createElement=kind=>new Node(kind);document.body=new Node('body');
 const [service,station,journey,build,demand,left,dock,root,external]=Array.from({length:9},()=>new Node());
 service.presentClass.add('active');
 const camera=new CityCamera(), size=[width,610], base=city==='BKK'?[100.540695,13.7454]:[-73.96,40.73];
 camera.update(base,25000,1,0,0,...size);
 const mapCtx={CITY:{longitudeScale:city==='BKK'?1:.78,scale:city==='BKK'?6300:12200},HOME:base,
  fitGroundBox,schematicScaleForZoom,streetZoomForScale,clamp:(v,a,b)=>Math.max(a,Math.min(b,v)),
  window:{clearTimeout:noop,setTimeout:()=>1},performance:{now:()=>1}};
 vm.runInNewContext(mapProgram,mapCtx);
 const map=new mapCtx.MapModel();
 Object.assign(map,{camera,center:[...base],pitch:0,bearing:0,scale:25000,scaleMin:1700,scaleMax:370000,canvas:{clientWidth:size[0],clientHeight:size[1]},
 getLayer:()=>true,getSource:id=>id==='stations'||id==='lines',setFeatureState:(t,s)=>state.push([t,s]),draw:noop});
 map.canvas.addEventListener=(k,f)=>keys.set(k,f);
 vm.runInNewContext(keyboard,mapCtx);mapCtx.installKeys.call(map);
 const resize=map.resize.bind(map);map.resize=()=>{resizeCalls.push(1);return resize();};
 const fit=map.fitBounds.bind(map);map.fitBounds=(bounds,opts)=>{
  const before=[...map.center], out=fit(bounds,opts);
  calls.push({before,to:[...map.center],scale:map.scale,sw:bounds.sw,ne:bounds.ne});return out;
 };
 const watch=[], toggles=[];
 const ctx={document,servicePanelRender:0,indexTrackStops,isPersistableExpressParentId,activeStationService,stationServiceContext,NYC_PLATFORM,samePlatformPoint,captureMapView,sameHandoffCamera,pendingServiceStopFit:null,HTMLButtonElement:Node,getComputedStyle:n=>({visibility:n.visible?'visible':'hidden'}),lines:{features:layout.lines},stations:{features:layout.stations},selectedLineId:1,selectedStationId:null,stationService:null,
   routePanelSignature:'',stationSignature:'',renderedServiceId:null,simulationRevision:1,mapQueueSignature:'',fleetChangeMessage:'',
   map,nycConnectedChoices:false,mapRidership:false,stationsToggle:{checked:stopsOn},handleLayerToggle:()=>toggles.push('changed'), leftPanelMode:'route-details',panelOpen:true,mode:'none', uiContainer:root,
   routeDetailsPanel:service, stationDetailsPanel:station, journeyPlannerPanel:journey, constructionPanel:build,demandDetailsPanel:demand,leftPanelContainer:left,
   constructionBtn:dock,plannerBtn:dock,analyticsBtn:dock, ARL_MODE:false, CAREER_MODE:false,NYC_MODE:city==='NYC',RUSH_MODE:false,
   simulationProgress:{budget:5e9},fareReceipts:0,operatingSpend:0,stationOverhead:0,servicePayments:0,SANDBOX_SERVICE_PAYMENT:1.50,
   transfersDelivered:0,FARE_PLANS:[],INTERVAL_OPTIONS,fareCents:()=>120,lineAccounts:{},catchmentDemand:{source:'loading'},sandboxModes:{rail:0,car:0,walk:0},
   emptyLineAccount:()=>({revenue:0,support:0,movement:0,crew:0,paidTrips:0}),escapeHtml:String,formatLedger:String,formatNumber:String,formatBudget:String,
   serviceName:l=>'Line '+l.id, mappedRouteBadge:l=>city==='NYC'?'L':null, nycLayoutInterchanges:()=>({transfers:()=>[]}), samePoint:(a,b)=>a[0]===b[0]&&a[1]===b[1],
   confirmedServiceRevision:1,serviceCounts:{},lineRidership:{},isPlaying:false,rushStarted:false,TRAIN_PURCHASE:18e6,TRAIN_CREW_PER_HOUR,MAX_FLEET,
   inspectorTelemetry:null,terminalSummary:()=>'',watchInspector:()=>watch.push([ctx.selectedStationId,ctx.selectedLineId]),updateRidershipVisibility:noop,closeMapLayers:noop,updateDraftOptionsToggle:noop,
   renderFareComparison:noop,renderSandboxFareSaveFailure:noop,renderSelectedReadyQueue:noop,currentStationQueues:()=>counts,renderLiveInspector:noop,updateFundingDisplay:noop,pendingFittedService:null,resumeTripView:noop,setMode:noop,
   fleetSize,departureInterval,estimatedHeadway,formatJourneyTime:String,serviceScheduleFeedback:createServiceScheduleFeedback(),sandboxCrewReadout:()=>null,
   updateDataSource:noop, requestAnimationFrame:f=>frames.push(f),matchMedia:q=>({matches:width<=700&&q.includes('max-width')}),
   maplibregl:{LngLatBounds:class {constructor(sw,ne){this.sw=sw;this.ne=ne;}getWest(){return this.sw[0];}getEast(){return this.ne[0];}getSouth(){return this.sw[1];}getNorth(){return this.ne[1];}}}
 };
 vm.runInNewContext(program,ctx);ctx.open();
 if(initialStation!==undefined){
  ctx.selectStationForInspection(initialStation);
  ctx.go('station-details');
  return {ctx,station,service,document,watch,frames,calls,focus,chips:()=>station.querySelectorAll('[data-station-service]')};
 }
 function descendants(n){return [n,...n.children.flatMap(descendants)];}
 function inspect(target){
  const chip=descendants(service).find(n=>n.attrs['aria-label']==='Inspect '+target.properties.name);
  assert.ok(chip);chip.panel=service;
  document.activeElement=startsFocused?chip:external;
  chip.onclick({isTrusted:trusted,detail,currentTarget:chip});
  return chip;
 }
 if(quickJump){
  const {name='Timetable',locked=false,externalFocus=false,externalOnScroll=false}=quickJump;
  const go=descendants(service).find(n=>n.textContent===name);
  assert.ok(go);assert.match(service.markup,/<label class="fleet-picker schedule-picker">Departures <select aria-label="Departure interval">/);
  const schedule=service.querySelector('select[aria-label="Departure interval"]');
  assert.equal(schedule.disabled,false);schedule.disabled=locked;
  let savedScroll=0;
  Object.defineProperty(service,'scrollTop',{get:()=>savedScroll,set(y){
   savedScroll=y;if(externalOnScroll)document.activeElement=external;
  }});
  document.activeElement=externalFocus?external:go;
  go.onclick({isTrusted:trusted,detail,currentTarget:go});
  assert.equal(frames.length,0);assert.equal(ctx.selectedLineId,1);assert.equal(ctx.simulationRevision,1);
  assert.equal(ctx.panelOpen,true);assert.equal(ctx.leftPanelMode,'route-details');
  return {schedule,go,focus,active:document.activeElement,scroll:savedScroll,external,service};
 }
 const target=inspectId===undefined?layout.stations[2]:layout.stations.find(station=>station.id===inspectId),chip=inspect(target);
 assert.equal(ctx.leftPanelMode,'station-details');assert.equal(ctx.selectedStationId,target.id);assert.equal(ctx.selectedLineId,null);
 assert.ok(station.markup.includes('<h3 tabindex="-1" data-station-heading>'+target.properties.name+'</h3>'));
 assert.equal(chip.visible,false);
 assert.equal(calls.length,0);assert.equal(frames.length,1);
 const heading=station.querySelector('[data-station-heading]');
 assert.equal(toggles.length,stopsOn?0:1);assert.equal(ctx.stationsToggle.checked,true);
 assert.equal(watch.at(-1)[0],target.id);assert.equal(watch.at(-1)[1],null);
 assert.ok(state.some(([feature,value])=>feature.source==='stations'&&feature.id===target.id&&value.selected));
 const key=(name,options={})=>{
  document.activeElement=map.canvas;
  const event={key:name,preventDefault(){this.consumed=true;},...options};
  keys.get('keydown')(event);return event.consumed;
 };
 return {target,frames,calls,resizeCalls,chip,document,focus,heading,external,base,map,ctx,inspect,key,watch,state};
}
test('owning the keyboard stop chip focuses the actual Sam Yot and Union Square headings without scrolling',()=>{
 for(const [city,layout,width] of [['BKK',blueCorridorLayout(),390],['NYC',nycCorridorLayout(),768]]){
  for(const focusChange of ['stay','body']){
   const f=setup(layout,city,width,{focusChange,stopsOn:false});
   assert.equal(f.document.activeElement,f.heading);
   assert.equal(f.focus.length,1);
   assert.equal(f.focus[0][1],true);
   assert.equal(f.focus[0][2].preventScroll,true);
   f.frames.shift()();
   assert.equal(f.calls.length,1);
   assert.ok(f.calls[0].to);
   const baseline=city==='BKK'?[100.50224182430745,13.741035969976016]:[-74.00078972350403,40.73443974550446];
   assert.ok(f.calls[0].to.every((n,i)=>Math.abs(n-baseline[i])<1e-8),'preserve exact normal camera fit');
   assert.ok(Math.abs(f.calls[0].sw[0]-(f.target.geometry.coordinates[0]-.01))<1e-9);
  }
 }
});
test('the owned stop chip opens and fits the actual calling platform regardless of serialized duplicate order',()=>{
 const stock=blueCorridorLayout(),anchor=stock.stations.find(station=>station.id===2);
 const duplicate={...structuredClone(anchor),id:97,properties:{...anchor.properties,id:97,name:'Noncalling legacy platform'}};
 for(const stations of [[...stock.stations,duplicate],[duplicate,...stock.stations]]){
  const layout=normalizeLayout(JSON.parse(JSON.stringify({...stock,stations})));
  const f=setup(layout,'BKK',390,{inspectId:anchor.id,focusChange:'body'});
  assert.equal(f.document.activeElement,f.heading);
  assert.equal(f.focus.length,1);assert.equal(f.focus[0][2].preventScroll,true);
  f.frames.shift()();
  assert.equal(f.calls.length,1);
  assert.ok(Math.abs(f.calls[0].sw[0]-(anchor.geometry.coordinates[0]-.01))<1e-9);
 }
});

test('Station Details lists only the calling Local and Express platform and Back returns to its real chip',()=>{
 const stock=blueCorridorLayout(),line=stock.lines[0];
 const express={...line,id:2,properties:{...line.properties,id:2,sharedWith:1,color:'#C44E25',fleet:2}};
 const dup=(source,id)=>({...structuredClone(source),id,properties:{...source.properties,id,name:'Noncalling platform '+id}});
 const [inner,end]=[dup(stock.stations.find(s=>s.id===2),97),dup(stock.stations.find(s=>s.id===6),98)];
 for(const stations of [[inner,end,...stock.stations],[...stock.stations,inner,end]]){
  const safeLayout=normalizeLayout(JSON.parse(JSON.stringify({...stock,stations,lines:[line,express]})));
  for(const [id,routes] of [[2,['1']],[6,['1','2']],[97,[]],[98,[]]]){
   const f=setup(safeLayout,'BKK',390,{initialStation:id});
   assert.deepEqual(f.chips().map(chip=>chip.dataset.stationService),routes);
   assert.deepEqual(f.watch.at(-1),[id,null]);
   if(!routes.length){
    assert.match(f.station.markup,/No service yet/);
    assert.equal(f.ctx.stationService,null);
    assert.ok(f.station.querySelector('.sf-plan').onclick,'the station is still inspectable/plannable');
    continue;
   }
   const picked=f.chips().at(-1),route=Number(routes.at(-1));
   f.document.activeElement=picked;picked.onclick();
   assert.equal(f.ctx.leftPanelMode,'route-details');
   assert.equal(f.ctx.stationService.stationId,id);
   assert.equal(f.ctx.selectedLineId,route);
   assert.deepEqual(f.watch.at(-1),[id,route]);
   const back=f.service.querySelector('[data-station-return]');
   assert.equal(f.document.activeElement,back);
   assert.ok(f.service.markup.includes('Back to '+safeLayout.stations.find(s=>s.id===id).properties.name));
   back.onclick();
   assert.equal(f.ctx.leftPanelMode,'station-details');
   assert.equal(f.ctx.selectedStationId,id);
   assert.equal(f.document.activeElement,f.chips().at(-1));
   assert.deepEqual(f.watch.at(-1),[id,null]);
   assert.equal(f.calls.length,0);
  }
 }
});

test('pointer, synthetic, a different active control, external focus after repaint and hidden heading do not steal focus',()=>{
 for(const [options,expected] of [
  [{detail:1},'chip'],[{trusted:false},'chip'],[{startsFocused:false},'external'],
  [{focusChange:'external'},'external'],[{hiddenHeading:true},'chip'],
 ]){
  const f=setup(blueCorridorLayout(),'BKK',390,options);
  assert.equal(f.document.activeElement,f[expected]);
  assert.equal(f.focus.length,0);
  f.frames.shift()();assert.equal(f.calls.length,1);
 }
});

test('a queued stop fit cannot move a real same-city camera after Journey, Close, another tool, layout or renderer',()=>{
 for(const [city,layout,width] of [['BKK',blueCorridorLayout(),390],['NYC',nycCorridorLayout(),768]]){
  for(const change of [
   f=>f.ctx.go('journey-planner'),
   f=>f.ctx.close(),
   f=>{f.map.resize=()=>{f.ctx.go('journey-planner');return f.map;};},
   f=>{f.ctx.mode='set-origin';},
   f=>{f.ctx.simulationRevision++;},
   f=>{f.ctx.stations.features=f.ctx.stations.features.map(s=>s===f.target?structuredClone(s):s);},
   f=>{f.ctx.map={getLayer:()=>true, asNewRenderer:true};}
  ]){
   const f=setup(layout,city,width);
   change(f);
   f.frames.shift()();
   assert.equal(f.calls.length,0);
   assert.deepEqual(f.map.center,f.base);
   assert.equal(f.map.scale,25000);
  }
 }
});
test('the latest stop alone fits, including two selections that return to the same station before the next frame',()=>{
 for(const [city,layout,width] of [['BKK',blueCorridorLayout(),390],['NYC',nycCorridorLayout(),768]]){
  const different=setup(layout,city,width);
  different.ctx.go('route-details');different.ctx.selectRoute(1);
  const other=layout.stations[3];different.inspect(other);
  assert.equal(different.ctx.selectedStationId,other.id);
  different.frames.shift()();
  assert.equal(different.calls.length,0);
  different.frames.shift()();
  assert.equal(different.calls.length,1);
  assert.deepEqual([...different.calls[0].sw],[other.geometry.coordinates[0]-.01,other.geometry.coordinates[1]-.007]);
  assert.notDeepEqual(different.map.center,different.base);

  const same=setup(layout,city,width);
  same.ctx.go('route-details');same.ctx.selectRoute(1);same.inspect(other);
  same.ctx.go('route-details');same.ctx.selectRoute(1);same.inspect(same.target);
  same.frames.shift()();same.frames.shift()();
  assert.equal(same.calls.length,0);
  same.frames.shift()();
  assert.equal(same.calls.length,1);
  assert.deepEqual([...same.calls[0].sw],[same.target.geometry.coordinates[0]-.01,same.target.geometry.coordinates[1]-.007]);
  assert.notDeepEqual(same.map.center,same.base);
 }
});

test('compact Timetable aligns the actual departure picker clear of the short stock Service pane',()=>{
 const skin=readFileSync(new URL('../atlas-appearance.css',import.meta.url),'utf8');
 assert.match(skin,/--atlas-sheet-h:clamp\(220px,46dvh,385px\)/);
 assert.match(skin,/--atlas-flow-sheet:min\(clamp\(190px,40dvh,340px\),var\(--atlas-sheet-cap\)\)/);
 assert.match(skin,/html\.atlas-console\{--atlas-flow-sheet:var\(--atlas-sheet-real\)\}/);
 assert.match(skin,/inset:56px 11px 9px/);
 assert.match(skin,/\.fleet-card \.schedule-picker\{[\s\S]*?padding:4px 0/);
 assert.match(css,/\.fleet-picker select \{ min-height:44px/);
 for(const [city,layout,width,height] of [['BKK',blueCorridorLayout(),320,460],['NYC',nycCorridorLayout(),390,550]]){
  const raw=height<=500?Math.max(220,.46*height):Math.max(190,.40*height);
  const scrollport=Math.min(raw,height-102-58)-56-9;
  const f=setup(layout,city,width,{quickJump:{}});
  assert.equal(scrollport,155);assert.equal(f.scroll,528);assert.equal(f.active,f.schedule);
  assert.equal(f.focus.length,1);assert.equal(f.focus[0][2].preventScroll,true);
  const bottom=536+44-f.scroll;
  assert.equal(bottom,52);assert.ok(bottom<scrollport);
 }
});

test('the Timetable jump scrolls for pointer or locked use without taking focus, and never guesses a missing or hidden target',()=>{
 for(const [options,scroll,active] of [
  [{detail:1,quickJump:{}},528,'go'],
  [{trusted:false,quickJump:{}},528,'go'],
  [{quickJump:{locked:true}},528,'go'],
  [{quickJump:{externalFocus:true}},528,'external'],
  [{quickJump:{externalOnScroll:true}},528,'external'],
  [{quickJump:{missing:true}},0,'go'],
  [{quickJump:{hidden:true}},0,'go'],
  [{quickJump:{inert:true}},0,'go'],
 ]){
  const f=setup(blueCorridorLayout(),'BKK',390,options);
  assert.equal(f.scroll,scroll,JSON.stringify(options));
  assert.equal(f.active,f[active],JSON.stringify(options));
  assert.deepEqual(f.focus,[]);
 }
});

test('desktop Timetable and compact Accounts retain their existing targets',()=>{
 for(const [width,name,tag,scroll] of [
  [701,'Timetable','.fleet-card',396],[390,'Accounts','.line-account',816],
 ]){
  const f=setup(nycCorridorLayout(),'NYC',width,{quickJump:{name}});
  assert.equal(f.active.tag,tag);assert.equal(f.scroll,scroll);assert.equal(f.focus[0][2].preventScroll,true);
 }
});

test('Queues reveals the named Station queues heading before the first ordinary row at phone and desktop sizes',()=>{
 const skin=readFileSync(new URL('../atlas-appearance.css',import.meta.url),'utf8');
 assert.match(skin,/inset:56px 11px 9px/);
 for(const [city,layout,width] of [['BKK',blueCorridorLayout(),320],['NYC',nycCorridorLayout(),390],['NYC',nycCorridorLayout(),1120]]){
  const known=Object.fromEntries(layout.stations.map(s=>[s.id,0]));
  const first=layout.stations[0];
  for(const counts of [known,null]){
   const f=setup(layout,city,width,{quickJump:{name:'Queues'},counts});
   assert.match(f.service.markup,/<h4 data-queues-heading tabindex="-1">Station queues · all services<\/h4><div class="list-container" data-queues>/);
   const heading=f.service.querySelector('[data-queues-heading]'),list=f.service.querySelector('[data-queues]');
   assert.equal(f.active,heading);
   assert.equal(f.focus.length,1);assert.equal(f.focus[0][2].preventScroll,true);
   assert.equal(heading.getBoundingClientRect().top,4);
   assert.equal(list.getBoundingClientRect().top,32);
   assert.ok(list.getBoundingClientRect().top+44<155,'modeled first ordinary row remains visible');
   assert.match(list.innerHTML,counts?/<span>0 waiting<\/span>/:/Waiting counts update when the simulation runs/);
   assert.ok(list.innerHTML.includes(first.properties.name));
  }
 }
});

test('Queues pointer and nonowned actions may scroll, but never move keyboard focus to a missing or unavailable heading',()=>{
 for(const [options,active,scroll] of [
  [{detail:1},'go',1118],
  [{trusted:false},'go',1118],
  [{quickJump:{externalFocus:true}},'external',1118],
  [{quickJump:{externalOnScroll:true}},'external',1118],
  [{quickJump:{missing:true}},'go',0],
  [{quickJump:{hidden:true}},'go',0],
  [{quickJump:{inert:true}},'go',0],
 ]){
  const f=setup(blueCorridorLayout(),'BKK',390,{...options,quickJump:{name:'Queues',...options.quickJump}});
  assert.equal(f.active,f[active]);assert.equal(f.scroll,scroll);
  assert.deepEqual(f.focus,[]);
 }
});


for(const [city,layout,width] of [['BKK',blueCorridorLayout(),390],['NYC',nycCorridorLayout(),1120]]){
 for(const key of ['ArrowRight','+'])test(city+' preserves the real newer '+key+' pose before a queued Service stop fit',()=>{
  const f=setup(layout,city,width,{counts:{3:19}});
  const old=captureMapView(f.map),focus=JSON.stringify(f.focus),watch=JSON.stringify(f.watch),states=JSON.stringify(f.state);
  assert.equal(f.document.activeElement,f.heading);
  assert.equal(f.key(key),true);
  const latest=captureMapView(f.map);
  assert.ok(old&&latest&&!sameHandoffCamera(old,latest));
  f.frames.shift()();
  assert.deepEqual(captureMapView(f.map),latest);
  assert.equal(f.resizeCalls.length,0);assert.equal(f.calls.length,0);
  assert.equal(f.ctx.selectedStationId,f.target.id);assert.equal(f.ctx.leftPanelMode,'station-details');
  assert.strictEqual(f.document.activeElement,f.map.canvas);
  assert.equal(JSON.stringify(f.focus),focus);assert.equal(JSON.stringify(f.watch),watch);assert.equal(JSON.stringify(f.state),states);
 });
}

test('the Service stop fit still runs on no change, an equal net pose, or an unreadable camera',()=>{
 for(const reason of ['modified key','equal net pose','unreadable latest']){
  const f=setup(blueCorridorLayout(),'BKK',390);
  const original=captureMapView(f.map),getZoom=f.map.getZoom;
  if(reason==='modified key')assert.equal(f.key('ArrowRight',{ctrlKey:true}),undefined);
  if(reason==='equal net pose'){
   f.key('ArrowRight');
   f.map.setSceneView({center:original.center,zoomScale:25000,bearing:original.bearing,pitch:original.pitch});
   assert.ok(sameHandoffCamera(original,captureMapView(f.map)));
  }
  if(reason==='unreadable latest')f.map.getZoom=()=>NaN;
  const focus=f.document.activeElement;
  f.frames.shift()();f.map.getZoom=getZoom;
  assert.equal(f.resizeCalls.length,1,reason);assert.equal(f.calls.length,1,reason);
  assert.equal(f.ctx.selectedStationId,f.target.id,reason);assert.strictEqual(f.document.activeElement,focus,reason);
 }
});


test('a current Station chip keeps Service Back and its exact route while the replacement source is unready',()=>{
 for(const [city,layout] of [['BKK',blueCorridorLayout()],['NYC',nycCorridorLayout()]])for(const foreign of [false,true]){
   const f=setup(layout,city,1120,{initialStation:3}),c=f.ctx,map=c.map;
   const live=f.chips().find(chip=>chip.dataset.stationService==='1');
   const outside=c.leftPanelContainer.querySelector('foreign-control');
   if(foreign){
      const watch=c.watchInspector;
      c.watchInspector=()=>{watch();if(c.selectedLineId===1)outside.focus();};
   }
   assert.ok(live.visible);
   c.document.querySelector=()=>null;
   map.getLayer=()=>undefined;map.getSource=()=>undefined;c.uiContainer.dataset.mapReady='false';
   live.focus();live.onclick({currentTarget:live,isTrusted:true,detail:0});
   const back=f.service.querySelector('[data-station-return]');
   assert.equal(c.selectedLineId,1);
   assert.equal(c.selectedStationId,3);
   assert.equal(c.leftPanelMode,'route-details');
   assert.equal(f.document.activeElement,foreign?outside:back);
   assert.match(f.service.markup,/ASSIGNED TRAINS/);
   map.getLayer=()=>true;map.getSource=()=>true;c.uiContainer.dataset.mapReady='true';
   c.open();back.onclick();
   assert.equal(c.selectedStationId,3);
   assert.equal(c.selectedLineId,null);
   assert.equal(c.leftPanelMode,'station-details');
   assert.equal(f.document.activeElement,f.chips().find(chip=>chip.dataset.stationService==='1'));
   assert.deepEqual(f.calls,[]);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {corridorMetrics,corridorHitRadius,trackPath,speedPath,speedParent,platformFootprint,STATION_DOT_CORE_RADIUS} from '../city-track-render.ts';

const src=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=ts.createSourceFile('index.tsx',src('index.tsx'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const renderer=ts.createSourceFile('schematic-map.ts',src('schematic-map.ts'),ts.ScriptTarget.Latest,true);
const mapClass=renderer.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='SchematicMap');
const part=(nodes,name)=>{const node=nodes.find(n=>n.name?.getText()===name);assert.ok(node,name);return node.getText();};
const code=ts.transpile([
    'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    part(renderer.statements,'segment'),
    'class SchematicMap {constructor(){this.camera=camera;this.canvas=canvas;this.scale=camera.s;this.pickingPointer=pointer;this.headingIndex=new Map();this.speedParents=new Map();this.sources=sources;this.rebuildHeadings();}',
    'getLayer(id){return layerTable.get(id);} getSource(id){return this.sources.get(id);} getCanvas(){return canvas;} setFeatureState(target,state){featureStates.push([target.id,state.selected]);states.set(target.id,state);} state(l,f){return states.get(f.id)??{};}',
    ...['rebuildHeadings','features','project','displayedStationHeading','renderedStationCoreAt','queryRenderedFeatures'].map(n=>part(mapClass.members,n)),
    '} const map=new SchematicMap();',
    ...['nearestBuildStation','removableMapHit','inspectMapHit','onMapMouseMove','onMapClick'].map(n=>part(app.statements,n)),
    part(app.statements,'selectStationForInspection').replace('selectStationForInspection','recordSelection'),
    part(app.statements,'watchInspector'),
    'globalThis.p={map,onMapMouseMove,onMapClick,recordSelection,watchInspector};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture({views=['normal'],tracks=true,stationsOn=true,demand=false,mode='none',scale=13000,width=1120,height=680,
    pointer='mouse',simple=true,layout=blueCorridorLayout(),cityKey='bangkok',telemetry=false}={}){
    const lines={features:layout.lines},stations={features:layout.stations},line=lines.features[0];
    const city=CITY_PROFILES[cityKey],first=stations.features[0],camera=new CityCamera(),railPoint=line.geometry.coordinates[48]??line.geometry.coordinates[8];
    camera.update(first.geometry.coordinates,scale,city.longitudeScale,0,0,width,height);
    const canvas={clientWidth:width,clientHeight:height,style:{cursor:''}},layerTable=new Map(),effects=[],queries=[],watch=[],featureStates=[],states=new Map();
    const visible=new Set(views.map(n=>({normal:'lines-main',depth:'lines-depth',speed:'lines-speed'}[n])));
    for(const name of ['lines-main','lines-depth','lines-speed','stations-points','blueprint-armed-handle','demand-bubbles']){
        const source=name==='stations-points'?'stations':name==='lines-main'||name==='lines-depth'?'lines':name==='demand-bubbles'?'demand-grid':name,
            show=name==='stations-points'?stationsOn:name==='blueprint-armed-handle'?true:
            name==='demand-bubbles'?demand:tracks&&visible.has(name);
        layerTable.set(name,{id:name,source,layout:{visibility:show?'visible':'none'}});
    }
    const ribbon={type:'Feature',id:'1:3',geometry:line.geometry,properties:{lineId:line.id}};
    const sample={geometry:{type:'Point',coordinates:railPoint},properties:{id:88}};
    const sources=new Map([['lines',{data:lines}],['stations',{data:stations}],
        ['lines-speed',{data:{features:[ribbon]}}],['blueprint-armed-handle',{data:{features:[sample]}}],
        ['demand-grid',{data:{features:[sample]}}]]);
    const ctx={RUSH_MODE:false,CAREER_MODE:false,mode,camera,pointer,canvas,layerTable,sources,lines,stations,CITY:city,DEG_M,corridorMetrics,corridorHitRadius,
      trackPath,speedPath,speedParent,platformFootprint,STATION_DOT_CORE_RADIUS,
      // This map-only fixture mounts neither a dialog nor the compact Layers panel.
      document:{querySelector:selector=>{
          assert.ok(selector==='dialog[open],.modal-backdrop[style*="flex"]'||selector==='#network-layers.open:not([inert],[hidden])');
          return null;
      }},
      matchMedia:()=>({matches:pointer==='touch'}),SNAP_THRESHOLD:15,NYC_MODE:false,panelOpen:false,leftPanelMode:'construction',selectedStationId:null,selectedLineId:null,pendingDemandTap:null,pendingBangkokDemand:null,bangkokDemandSequence:0,
      simulationRevision:1,demandDetailsPanel:{},
      featureStates,states,inspectorWatch:'',inspectorTelemetry:null,selectedReadyQueue:undefined,renderSelectedReadyQueue:()=>{},renderLiveInspector:()=>{},
      tracksToggle:{checked:tracks},stationsToggle:{checked:stationsOn},demandToggle:{checked:demand},
      setLeftPanelMode:m=>{effects.push(['panel',m]);if(telemetry){ctx.leftPanelMode=m;ctx.panelOpen=true;ctx.p.watchInspector();}},setSelectedLine:id=>effects.push(['route',id]),
      selectStationForInspection:id=>{effects.push(['station',id]);if(telemetry)ctx.p.recordSelection(id);},renderStationDetails:()=>{},
      requestAnimationFrame:fn=>fn(0),simulationWorker:{postMessage:x=>{if(telemetry)watch.push(JSON.parse(JSON.stringify(x)));else effects.push(['worker',x.type]);}},selectedDemandPointCoords:null,
      clearStationHover:()=>{},drawingLinePoints:[],moveDraftHandle:-1,hoveredStationId:null,updateDataSource:()=>{},updateSimulationNetwork:()=>{}};
    vm.runInNewContext(code,ctx);
    const {map,onMapMouseMove,onMapClick}=ctx.p;
    if(!simple)map.renderedStationCoreAt=undefined;
    const query=map.queryRenderedFeatures.bind(map);
    map.queryRenderedFeatures=(point,params)=>{queries.push([...params.layers]);return query(point,params);};
    const e=p=>{const [lng,lat]=camera.inverse(p);return {point:p,lngLat:{lng,lat}};};
    return {ctx,map,ribbon,camera,rail:camera.project(railPoint),station:camera.project(first.geometry.coordinates),effects,queries,stations,watch,featureStates,
      hover(p){onMapMouseMove(e(p));return canvas.style.cursor;},click(p){onMapClick(e(p));}};
}

test('actual Bangkok Blue normal, Elevation and Speed rails all advertise the same inspectable route',()=>{
    for(const views of [['normal'],['depth'],['speed'],['depth','speed'],['normal','depth','speed']]){
        const f=fixture({views});
        assert.ok(f.stations.features.every(s=>{const q=f.camera.project(s.geometry.coordinates);return Math.hypot(q.x-f.rail.x,q.y-f.rail.y)>15;}));
        assert.equal(f.hover(f.rail),'pointer',String(views));
        f.click(f.rail);assert.deepEqual(f.effects,[['panel','route-details'],['route',1]],String(views));
        assert.deepEqual(f.queries,[['lines-main','lines-depth','lines-speed','stations-points'],['lines-main','lines-depth','lines-speed']]);
    }
});

test('inspection does not treat a stale Speed owner, tracks-off rails, planning marker, or demand as a rail',()=>{
    const stale=fixture({views:['speed']});stale.ribbon.properties.lineId=999;
    assert.equal(stale.hover(stale.rail),'');stale.click(stale.rail);assert.deepEqual(stale.effects,[]);
    const other=fixture({views:['depth','speed']});other.ribbon.properties.lineId=999;
    assert.equal(other.hover(other.rail),'pointer');other.click(other.rail);assert.deepEqual(other.effects,[['panel','route-details'],['route',1]]);
    const off=fixture({views:['depth','speed'],tracks:false,stationsOn:false});
    assert.equal(off.hover(off.rail),'');off.click(off.rail);assert.deepEqual(off.effects,[]);assert.deepEqual(off.queries,[]);
    const demand=fixture({views:['speed'],tracks:false,demand:true});
    assert.equal(demand.hover(demand.rail),'');demand.click(demand.rail);
    assert.deepEqual(demand.effects,[['panel','demand-details'],['worker','GET_DEMAND_DETAILS']]);
});

test('visible station inspection and non-Inspect tool cursors are unchanged',()=>{
    for(const tracks of [false,true]){
        const f=fixture({views:['speed'],tracks});
        assert.equal(f.hover(f.station),'pointer');f.click(f.station);
        assert.deepEqual(f.effects,[['station',1],['panel','station-details']]);
    }
    const hiddenStop=fixture({views:['speed'],stationsOn:false});assert.equal(hiddenStop.hover(hiddenStop.station),'pointer');
    hiddenStop.click(hiddenStop.station);assert.deepEqual(hiddenStop.effects,[['panel','route-details'],['route',1]]);
    const off=fixture({views:['speed'],tracks:false,stationsOn:false});
    assert.equal(off.hover(off.station),'');off.click(off.station);assert.deepEqual(off.effects,[]);
    const draft=fixture({views:['depth','speed'],mode:'draw-track'});
    assert.equal(draft.hover(draft.rail),'crosshair');
    assert.equal(draft.hover(draft.station),'pointer');
    const remove=fixture({views:['depth','speed'],mode:'delete'});
    assert.equal(remove.hover(remove.rail),'pointer');
    remove.click(remove.rail);
    assert.deepEqual(Array.from(remove.ctx.lines.features),[]);
});

test('Simple idle inspection recognizes the actual Hua Lamphong platform beyond its station anchor',()=>{
    const setups=[
        {width:1120,height:680,pointer:'mouse',p:{x:502.2738479183792,y:323.75992595938476},rail:{x:340.25700000060283,y:241.80200000001065}},
        {width:390,height:760,pointer:'touch',p:{x:137.2738479183792,y:363.75992595938476},rail:{x:30.192750001766626,y:306.3514999996794}},
    ];
    for(const {p,rail,...screen} of setups)for(const tracks of [true,false]){
        const args={...screen,scale:370000,tracks};
        const exact=fixture(args);
        assert.equal(exact.stations.features[0].properties.name,'BL28 Hua Lamphong');
        assert.ok(Math.hypot(p.x-exact.station.x,p.y-exact.station.y)>59);
        assert.equal(exact.map.renderedStationCoreAt(p),1);
        assert.equal(exact.hover(p),'pointer','existing station hover was already visible');
        exact.click(p);assert.deepEqual(exact.effects,[['station',1],['panel','station-details']]);
        const noCapability=fixture({...args,simple:false});noCapability.click(p);
        assert.deepEqual(noCapability.effects,tracks?[['panel','route-details'],['route',1]]:[]);
        const hidden=fixture({...args,stationsOn:false});hidden.click(p);
        assert.deepEqual(hidden.effects,tracks?[['panel','route-details'],['route',1]]:[]);
        const exterior=fixture(args);
        assert.ok(Math.hypot(rail.x-exterior.station.x,rail.y-exterior.station.y)>180);
        assert.equal(exterior.map.renderedStationCoreAt(rail),undefined);
        exterior.click(rail);
        assert.deepEqual(exterior.effects,tracks?[['panel','route-details'],['route',1]]:[],
            'paint exterior retains natural railway action, or no action with Tracks Off');
    }
});

test('an ordinary station snap, a paint-culled deck and a Journey picker retain their original path',()=>{
    const ordinary=fixture();ordinary.map.renderedStationCoreAt=()=>assert.fail('the current nearest station should resolve first');
    ordinary.click(ordinary.station);assert.deepEqual(ordinary.effects,[['station',1],['panel','station-details']]);
    const culled=fixture({width:390,height:760,scale:370000,pointer:'touch'}),threshold={x:349.61565,y:335.3109};
    const far=culled.camera.inverse({x:-60,y:380});
    culled.camera.update(far,370000,CITY_PROFILES.bangkok.longitudeScale,0,0,390,760);
    assert.ok(culled.camera.project(culled.stations.features[0].geometry.coordinates).x>390+40);
    assert.equal(culled.map.renderedStationCoreAt(threshold),undefined);
    culled.click(threshold);assert.deepEqual(culled.effects,[['panel','route-details'],['route',1]]);
    const journey=fixture({width:390,height:760,scale:370000,pointer:'touch',mode:'set-origin'});
    Object.assign(journey.ctx,{setMode:mode=>journey.ctx.mode=mode,showPanel:()=>{},renderJourneyPlannerPanel:()=>{},planJourney:()=>{}});
    const p={x:137.2738479183792,y:363.75992595938476};
    const coord=journey.camera.inverse(p);
    journey.click(p);assert.deepEqual(Array.from(journey.ctx.journeyOrigin.coordinates),coord);
    assert.deepEqual(journey.effects,[],'Journey pick remains a point choice rather than entering Station inspector');
});

const L=nycCorridorLayout(),six=nycSixLayout(7,2);
const Bk=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
const Q=buildQProposal(Bk,17,3).layout;
const connectedNyc={stations:[...L.stations,...six.stations,...Q.stations],lines:[...L.lines,...six.lines,...Q.lines]};
const degree=CITY_PROFILES['new-york'].longitudeScale;
const gap=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
const probes=[
    {drawn:3,expectedName:'14 St-Union Sq',other:11,bearing:120,pitch:25,ratio:.85},
    {drawn:11,expectedName:'14 St-Union Sq (6)',other:3,bearing:240,pitch:59,ratio:.15},
    {drawn:15,expectedName:'Canal St',other:19,bearing:180,pitch:25,ratio:.75},
    {drawn:19,expectedName:'Canal St (Q)',other:15,bearing:60,pitch:49,ratio:.15},
];
const insideDeck=(deck,t)=>{
    const [a,b,c,d]=deck.top;
    return {x:(a.x+b.x)*(1-t)/2+(c.x+d.x)*t/2,y:(a.y+b.y)*(1-t)/2+(c.y+d.y)*t/2};
};
function transferFixture(probe,extra={}){
    const f=fixture({layout:connectedNyc,cityKey:'new-york',width:390,height:740,scale:76000,pointer:'touch',telemetry:true,...extra});
    const target=f.stations.features.find(x=>x.id===probe.drawn),other=f.stations.features.find(x=>x.id===probe.other);
    f.camera.update(target.geometry.coordinates,76000,degree,probe.pitch,probe.bearing,390,740);
    return {f,target,other};
}
test('ambiguous Simple touch selects the one actual Union Square or Canal Street platform drawn at the tap',()=>{
    for(const probe of probes)for(const tracks of [true,false]){
        const {f,target,other}=transferFixture(probe,{tracks});
        assert.equal(target.properties.name,probe.expectedName);
        const deck=platformFootprint(f.camera,target.geometry.coordinates,f.map.displayedStationHeading(target),false);
        const p=insideDeck(deck,probe.ratio),otherPoint=f.camera.project(other.geometry.coordinates),chosen=f.camera.project(target.geometry.coordinates);
        assert.ok(gap(p,otherPoint)<gap(p,chosen)&&gap(p,chosen)<25,'both stop anchors are valid and the other is closer');
        assert.equal(f.map.renderedStationCoreAt(p),target.id);
        assert.equal(f.map.renderedStationCoreAt(p,true),target.id,'only this visible platform contains the point');
        f.ctx.selectedStationId=other.id;
        const before=[f.camera.x,f.camera.y,f.camera.s,f.camera.cs,f.camera.cp];
        f.click(p);
        assert.deepEqual(f.effects,[['station',target.id],['panel','station-details']]);
        assert.deepEqual(f.featureStates.map(row=>Array.from(row)),[[other.id,false],[target.id,true]],'only the intended station gets selected');
        assert.deepEqual(f.watch,[{type:'WATCH_INSPECTOR',payload:{stationId:target.id}}]);
        assert.deepEqual([f.camera.x,f.camera.y,f.camera.s,f.camera.cs,f.camera.cp],before);
    }
});

test('exterior and Street ambiguous clicks retain nearest-anchor behavior; hidden tracks and stops can leave a no-op',()=>{
    const probe=probes[0];
    const {f,target,other}=transferFixture(probe);
    const w=target.geometry.coordinates,x=f.camera.project(w),y=f.camera.project(other.geometry.coordinates),mid={x:(x.x+y.x)/2,y:(x.y+y.y)/2};
    let p;
    for(let a=0;a<360&&!p;a+=10){
        const t=a*Math.PI/180,xy={x:mid.x+12*Math.cos(t),y:mid.y+12*Math.sin(t)};
        if(!f.map.renderedStationCoreAt(xy)&&gap(xy,x)<25&&gap(xy,y)<25)p=xy;
    }
    assert.ok(p,'there is an off-deck point in both snaps');
    const nearest=f.stations.features.map(s=>[s.id,gap(p,f.camera.project(s.geometry.coordinates))]).sort((a,b)=>a[1]-b[1])[0][0];
    f.click(p);assert.deepEqual(f.watch,[{type:'WATCH_INSPECTOR',payload:{stationId:nearest}}]);

    for(const cases of [{simple:false},{stationsOn:false,tracks:false}]){
        const frame=transferFixture(probe,cases),g=frame.f;
        const deck=platformFootprint(g.camera,frame.target.geometry.coordinates,g.map.displayedStationHeading(frame.target),false);
        g.click(insideDeck(deck,probe.ratio));
        assert.deepEqual(g.watch,cases.simple===false?[{type:'WATCH_INSPECTOR',payload:{stationId:probe.other}}]:[]);
    }
});

test('two overlapping drawn platforms keep the preexisting snap choice',()=>{
    const layout=blueCorridorLayout(),known=layout.stations[0],p=known.geometry.coordinates;
    const coarse=fixture({layout,scale:76000,width:390,height:740,pointer:'touch',telemetry:true});
    const bearing=coarse.map.displayedStationHeading(known);
    assert.ok(Number.isFinite(bearing));
    const alternate=coarse.camera.inverse({x:198.5,y:367});
    layout.stations.push({type:'Feature',id:50,geometry:{type:'Point',coordinates:alternate},
        properties:{id:50,name:'Overlapping control platform',bearing:bearing*180/Math.PI}});
    const point={x:197.5,y:368},original=coarse.map.renderedStationCoreAt(point);
    assert.notEqual(original,undefined,'at least one rendered core is physically under the point');
    coarse.map.getSource('stations').data.features=[layout.stations.at(-1)];
    assert.equal(coarse.map.renderedStationCoreAt(point),50);
    coarse.map.getSource('stations').data.features=[known];
    assert.equal(coarse.map.renderedStationCoreAt(point),known.id);
    coarse.map.getSource('stations').data.features=layout.stations;
    assert.equal(coarse.map.renderedStationCoreAt(point,true),undefined);
    assert.equal(gap(point,coarse.camera.project(alternate))<gap(point,coarse.camera.project(p)),true);
    coarse.click(point);
    assert.deepEqual(coarse.watch,[{type:'WATCH_INSPECTOR',payload:{stationId:50}}]);
});

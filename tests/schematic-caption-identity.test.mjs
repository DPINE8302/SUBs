import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {paintPlatform,platformFootprint,paintCorridor,paintSpeedPaths,speedParent,speedPath,STATION_DOT_CORE_RADIUS} from '../city-track-render.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {mapLabels,fittedTerminalBottom,stationLabelTarget} from '../schematic-label-layout.ts';
import {editTrackDraft} from '../track-blueprint.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {trackSpeedColor} from '../track-speed-style.ts';
import {trackElevationColor} from '../track-elevation.ts';

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const app=read('index.tsx'),renderer=read('schematic-map.ts');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    part(renderer,'const MAP_LABEL_TOP=', 'type Feature'),
    part(renderer,'const NYC_LABELS:','const RIVER:'),
    part(renderer,'const LABELS:', 'const routeTints'),
    part(renderer,'const routeTints', 'function segment('),
    'class SchematicMap {',
    part(renderer,'    private consoleObstacles(', '    private paddedFitRect('),
    part(renderer,'    private rebuildHeadings(', '    private drawCityVolumes('),
    part(renderer,'    private displayedStationHeading(', '    /** A solid, painted'),
    part(renderer,'    private paint(){', '    private paintLabels('),
    part(renderer,'    private paintLabels(', '    remove(){'),
    part(renderer,'    private emit(event:', '    private resetView('),
    '}',
    part(app,'let selectedReadyQueue:','function renderLiveInspector('),
    part(app,'function selectStationForInspection(','function stationServiceStop('),
    part(app,'function nearestBuildStation(','function onMapMouseMove('),
    part(app,'function refreshTrackSpeeds(){','function renderTrackLegend('),
    part(app,'function handleLayerToggle(','function addPlaybackControls('),
    part(app,'function onMapClick(e: any)','// --- INITIALIZATION ---'),
    'const make=()=>new SchematicMap();globalThis.p={make,onMapClick,watchInspector,handleLayerToggle};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const rect=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
const node=()=>({style:{values:new Map(),getPropertyValue(k){return this.values.get(k);},setProperty(k,v){this.values.set(k,v);}},
    dataset:{},append(){},remove(){},toggleAttribute(){}});
const noop=()=>{};
function fixture(reverse=false,option={}){
    const stock=nycCorridorLayout(),six=nycSixLayout(7,2),active=stock.stations.find(s=>s.id===3);
    const alias=structuredClone(active);alias.id=103;alias.properties.id=103;alias.properties.name='Dormant Union Sq alias';
    const same=reverse?[alias,active]:[active,alias];
    const layout=option.layout??normalizeLayout({stations:[...stock.stations.filter(s=>s.id!==3),...six.stations,...same],lines:[...stock.lines,...six.lines]});
    const {w=390,h=740,city:cityId='new-york',top=57,pitch=0,bearing=0,scale=370000}=option;
    const city=CITY_PROFILES[cityId],cam=new CityCamera(),frame=rect(0,0,w,h),credit=rect(7,top,74.8,top+16.4);
    const controls=rect(w-51,top,w-7,top+188);
    const ui={dataset:{tool:'none',panel:'map',inspector:'construction'},querySelector:k=>k.includes('camera')?{getBoundingClientRect:()=>controls}:null};
    const context={RUSH_MODE:false,map:null,CITY:city,CAREER_MODE:false,ACTIVE_CITY:cityId,mode:'none',SNAP_THRESHOLD:15,matchMedia:()=>({matches:true}),
        planJourney(){calls.push('plan');},renderJourneyPlannerPanel:noop,showPanel:o=>{context.panelOpen=o;},
        setMode:m=>{context.mode=m;ui.dataset.tool=m;},
        stations:{features:layout.stations},lines:{features:layout.lines},selectedLineId:null,selectedStationId:null,pendingDemandTap:null,
        inspectorTelemetry:null,inspectorWatch:'',renderLiveInspector:noop,
        tracksToggle:{checked:!!option.corridors},stationsToggle:{checked:true},demandToggle:{checked:false},
        speedToggle:{checked:false},depthToggle:{checked:false},trainsToggle:{checked:false},buildingsToggle:{checked:false},
        routeDetailsPanel:null,renderTrackLegend:noop,updateRidershipVisibility:noop,cohortOverlayActive:false,
        SERVICE_SPEED,trackSpeedColor,trackElevationColor,speedPath,paintSpeedPaths,paintCorridor,platformFootprint,leftPanelMode:'construction',panelOpen:false,
        simulationWorker:{postMessage:m=>watch.push(JSON.parse(JSON.stringify(m)))},setLeftPanelMode:m=>{
            calls.push(m);context.leftPanelMode=m;context.panelOpen=true;context.p.watchInspector();
        },
        renderStationDetails:noop,editTrackDraft,turfDistance:(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])*111320,
        drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        refreshDraftEditor:noop,updateDataSource:(name,data)=>{if(name==='lines-speed')speedData=data;else calls.push('source');},
        updateSimulationNetwork:()=>calls.push('network'),
        fittedTerminalBottom,document:{createElement:node},mapLabels,stationLabelTarget,paintPlatform,speedParent,STATION_DOT_CORE_RADIUS,
        window:{devicePixelRatio:option.dpr??1,clearTimeout:noop,setTimeout:()=>0},darkAtlas:()=>!!option.night};
    const calls=[],watch=[],events=[],featureStates=[];let speedData={features:[]};
    vm.runInNewContext(code,context);
    const map=context.p.make(),s=layout.stations.find(f=>f.id===3),layer={id:'stations-points',source:'stations',layout:{visibility:'visible'}};
    const center=option.center??s.geometry.coordinates,painted=[],paintedDecks=[],railColors=new Set();
    const corridorLayers=['lines-glow','lines-main','lines-depth','lines-speed'].map(id=>({id,
        source:id==='lines-speed'?'lines-speed':'lines',layout:{visibility:id==='lines-main'&&option.corridors?'visible':'none'}}));
    const visibleLayers=option.corridors?[...corridorLayers,layer]:[layer];
    const byId=new Map([...corridorLayers,layer].map(l=>[l.id,l]));
    cam.update(center,scale,city.longitudeScale,pitch,bearing,w,h);
    let arc,polygon;
    const ink=new Proxy({
        measureText:text=>({width:option.widths?.[text]??text.length*6.2}),
        beginPath(){arc=undefined;polygon=[];},
        arc(x,y,radius){arc={x,y,radius};},moveTo(x,y){polygon.push({x,y});},lineTo(x,y){polygon.push({x,y});},
        fill(){if(this.fillStyle==='#fffdf5'&&arc)painted.push({...arc});},
        stroke(){
            if(this.strokeStyle==='#1a3441'&&arc&&painted.length)painted.at(-1).rim=this.lineWidth;
            if((this.strokeStyle==='#597ba4'||this.strokeStyle==='#c1d9ff')&&polygon.length===4)paintedDecks.push(polygon);
            if(!arc&&polygon.length>1)railColors.add(this.strokeStyle);
        },
    },{get:(o,k)=>o[k]??noop});
    Object.assign(map,{canvas:{clientWidth:w,clientHeight:h,width:w,height:h,getBoundingClientRect:()=>frame},
        host:{ownerDocument:{getElementById:()=>ui,querySelector:()=>null,defaultView:{innerWidth:w}}},
        ctx:ink,camera:cam,atlas:{},paintAtlas:noop,drawCityVolumes:noop,syncCamera:noop,scale,pitch,bearing,center,
        speedParents:new Map(),headingIndex:new Map(),normalRailRevision:0,layers:visibleLayers,states:new Map(),
        getLayer:id=>byId.get(id),
        setLayoutProperty:(id,k,v)=>{const layer=byId.get(id);if(layer)layer.layout[k]=v;},
        getSource:id=>id==='stations'?{data:context.stations}:id==='lines'?{data:context.lines}:id==='lines-speed'?{data:speedData}:undefined,
        features:l=>l.source==='stations'?context.stations.features:l.source==='lines'?context.lines.features:speedData.features,
        project:p=>cam.project(p),unproject:p=>cam.inverse(p),
        state:(_l,feature)=>({selected:feature.id===option.selected}),setFeatureState:(f,v)=>featureStates.push([f.id,v.selected]),queryRenderedFeatures:()=>[],
        zoom:{getBoundingClientRect:()=>rect(0,0,0,0)},credit:{hidden:false,getBoundingClientRect:()=>credit},
        routeFitTerminals:null,labels:new Map(),labelWidths:new Map(),labelOffsets:new Map(),markers:new Map(),labelLayer:node(),
        listeners:new Map([['click',[e=>{events.push(e);context.p.onMapClick(e);}]]])});
    context.map=map;
    if(option.actual)map.rebuildHeadings();
    const paint=()=>{
        if(option.actual){painted.length=0;paintedDecks.length=0;railColors.clear();map.paint();}
        else map.paintLabels(ink,w,h,false,[]);
    };
    const location=id=>{
        const label=map.labels.get('station:'+id);assert.ok(label);
        return {x:parseInt(label.style.getPropertyValue('left')),y:parseInt(label.style.getPropertyValue('top'))};
    };
    paint();
    return {map,context,cam,layer,layout,paint,location,calls,watch,featureStates,events,active:s,painted,paintedDecks,railColors,frame,controls,credit,
        alias:layout.stations.find(f=>f.id===103),click(p){map.emit('click',p);},mode:m=>context.setMode(m),
        diagnostic:{change(){context.p.handleLayerToggle();},speedCount:()=>speedData.features.length}};
}

test('two real co-located station names each inspect their own exact station in either feature order; the raw icon still uses the existing tie',()=>{
    for(const reverse of [false,true]){
        const f=fixture(reverse),anchor=f.cam.project(f.active.geometry.coordinates);
        assert.notDeepEqual(f.location(3),f.location(103));
        for(const [id,name] of [[3,'14 St-Union Sq'],[103,'Dormant Union Sq alias']]){
            assert.equal(f.map.labels.get('station:'+id).textContent,name);
            f.click(f.location(id));
            assert.equal(f.context.selectedStationId,id);
            assert.equal(f.watch.at(-1).payload.stationId,id);
            assert.equal(f.featureStates.at(-1)[0],id);
        }
        f.click(anchor);
        assert.equal(f.context.selectedStationId,reverse?3:103);
        const watchCount=f.watch.length;
        f.click({x:20,y:160});assert.equal(f.watch.length,watchCount,'an unrelated map body click does not acquire caption identity');
    }
});

test('a stale caption cannot turn into another platform or route action before a fresh paint',()=>{
    for(const scenario of ['rename','in-place move','same-id clone','removed','stations toggle','layout hidden','retired owner']){
        const f=fixture(),point=f.location(103);
        if(scenario==='rename')f.alias.properties.name='New local name';
        if(scenario==='in-place move')f.alias.geometry.coordinates[0]+=.00018;
        if(scenario==='same-id clone')f.context.stations.features=f.context.stations.features.map(s=>s.id===103?structuredClone(s):s);
        if(scenario==='removed')f.context.stations.features=f.context.stations.features.filter(s=>s.id!==103);
        if(scenario==='stations toggle')f.context.stationsToggle.checked=false;
        if(scenario==='layout hidden')f.layer.layout.visibility='none';
        if(scenario==='retired owner')f.context.map=Object.create(f.map);
        f.click(point);
        assert.equal(f.context.selectedStationId,null,scenario);
        assert.deepEqual(f.watch,[],scenario);assert.deepEqual(f.calls,[],scenario);assert.deepEqual(f.featureStates,[],scenario);
        if(['rename','in-place move','same-id clone'].includes(scenario)){
            f.paint();f.click(f.location(103));assert.equal(f.context.selectedStationId,103);
        }
    }
});

test('the named caption still sets the identical physical Journey point and no edit or deletion gains identity from it',()=>{
    const journey=fixture();
    journey.mode('set-origin');journey.click(journey.location(103));
    assert.deepEqual(Array.from(journey.context.journeyOrigin.coordinates),journey.active.geometry.coordinates);
    journey.mode('set-destination');journey.click(journey.location(3));
    assert.deepEqual(Array.from(journey.context.journeyDestination.coordinates),journey.active.geometry.coordinates);
    assert.deepEqual(journey.calls,['plan','plan']);assert.deepEqual(journey.watch,[]);
    assert.ok(journey.events.every(event=>!event.stationCaption));
    const work=fixture(),point=work.location(103);point.x+=39;
    work.mode('draw-track');work.click(point);
    const expected=work.cam.inverse(point);
    assert.deepEqual(Array.from(work.context.drawingLinePoints[0]),expected);
    assert.equal(work.context.selectedStationId,null);assert.equal(work.events[0].stationCaption,undefined);
    const remove=fixture(),count=remove.context.stations.features.length,caption=remove.location(103);
    remove.mode('delete');remove.click(caption);
    assert.equal(remove.context.stations.features.length,count);
    assert.deepEqual(remove.calls,[]);assert.deepEqual(remove.watch,[]);assert.equal(remove.events[0].stationCaption,undefined);
});


const bank={
    bangkok:blueCorridorLayout(),
    'new-york':{lines:[...nycCorridorLayout().lines,...nycSixLayout(7,2).lines],
        stations:[...nycCorridorLayout().stations,...nycSixLayout(7,2).stations]},
};
const projectedBoxes={
    'BL28 Hua Lamphong':128,'BL29 Wat Mangkon':119,'23 St-Baruch College':131,
    '14 St-Union Sq (6)':114,'14 St-Union Sq':95,
};
const dotBoxDistance=(dot,b)=>Math.hypot(Math.max(b.left-dot.x,dot.x-b.right,0),Math.max(b.top-dot.y,dot.y-b.bottom,0));
for(const [city,expected] of [['bangkok',2],['new-york',11]])test(city+' real painted low-zoom stop dots cannot be covered by another built station caption',()=>{
    for(const [w,h,top,scale] of [[320,640,57,4000],[390,740,57,4000],[390,740,109,4000],[768,740,57,8000]]){
        for(const night of [false,true]){
            const board=bank[city],plan=fixture(false,{layout:board,city,w,h,top,scale,
                actual:true,night,center:CITY_PROFILES[city].center,widths:projectedBoxes});
            const {map,cam,painted}=plan;
            assert.ok(painted.length>=board.stations.length);
            assert.ok(painted.every(dot=>dot.rim===2&&dot.radius===4.6),'exact existing Canvas dot and rim were painted');
            const stop=board.stations.find(s=>s.id===expected),p=cam.project(stop.geometry.coordinates);
            assert.ok(painted.some(dot=>dot.x===p.x&&dot.y===p.y));
            assert.ok(map.stationLabelTargets.length>=Math.ceil(board.stations.length/3), 'retain readable built names');
            for(const t of map.stationLabelTargets){
                assert.ok(painted.every(dot=>dotBoxDistance(dot,t.bounds)>=dot.radius+dot.rim/2-1e-6));
                assert.ok(t.bounds.left>=9&&t.bounds.right<=w-9&&t.bounds.top>=62&&t.bounds.bottom<=h-Math.min(120,Math.floor(h*.21)));
                for(const occupied of [plan.controls,plan.credit]){
                    const b=t.bounds;
                    assert.ok(b.left>=occupied.right||b.right<=occupied.left||b.top>=occupied.bottom||b.bottom<=occupied.top);
                }
            }
            plan.click(p);
            assert.equal(plan.context.selectedStationId,expected);
            assert.equal(plan.events.at(-1).stationCaption,undefined,'the actual stop dot is not hijacked by another name');
            for(const t of map.stationLabelTargets){
                const p={x:(t.bounds.left+t.bounds.right)/2,y:(t.bounds.top+t.bounds.bottom)/2};
                plan.click(p);assert.equal(plan.context.selectedStationId,t.caption.id);
                assert.equal(stationLabelTarget(p,map.stationLabelTargets,'draw-track'),undefined);
                assert.equal(stationLabelTarget(p,map.stationLabelTargets,'delete'),undefined);
                assert.deepEqual(stationLabelTarget(p,map.stationLabelTargets,'set-origin').station,t.station);
            }
            assert.ok(plan.calls.every(call=>call==='station-details'));
        }
    }
});

test('true co-located captions retain individual ownership at low zoom, and hidden dots and physical decks keep their own paint',()=>{
    const stock=bank['new-york'],stop=stock.stations.find(s=>s.id===3),copy=structuredClone(stop);
    copy.id=103;copy.properties.id=103;copy.properties.name='Dormant alias';
    const aliasBoard={lines:stock.lines,stations:[stop,copy]};
    const options={layout:aliasBoard,city:'new-york',w:390,h:740,actual:true,center:stop.geometry.coordinates};
    const low=fixture(false,{...options,scale:4000});
    assert.equal(low.painted.length,2);
    assert.ok(low.map.stationLabelTargets.some(t=>t.caption.id===3)&&low.map.stationLabelTargets.some(t=>t.caption.id===103));
    for(const id of [3,103]){
        low.click(low.location(id));
        assert.equal(low.context.selectedStationId,id);
    }
    low.layer.layout.visibility='none';low.paint();
    assert.equal(low.painted.length,0);assert.equal(low.map.stationLabelTargets.length,0);

    const high=fixture(false,{...options,scale:370000,pitch:32,bearing:19});
    assert.equal(high.painted.length,0);assert.equal(high.paintedDecks.length,2);
    const decks=high.paintedDecks.map(p=>JSON.stringify(p));assert.equal(decks[0],decks[1]);
    assert.ok(high.map.stationLabelTargets.some(t=>t.caption.id===3)&&high.map.stationLabelTargets.some(t=>t.caption.id===103));
    for(const id of [3,103]){
        high.click(high.location(id));
        assert.equal(high.context.selectedStationId,id);
    }
});

// A second clipper independent of placement's separating-axis test.
function deckOverlapArea(top,bounds){
    let path=top;
    for(const distance of [p=>p.x-bounds.left,p=>bounds.right-p.x,p=>p.y-bounds.top,p=>bounds.bottom-p.y]){
        if(!path.length)return 0;
        const next=[];
        for(let i=0;i<path.length;i++){
            const a=path[i],b=path[(i+1)%path.length],da=distance(a),db=distance(b);
            if(da>=0)next.push(a);
            if((da>=0)!==(db>=0)){
                const t=da/(da-db);next.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
            }
        }
        path=next;
    }
    return Math.abs(path.reduce((sum,p,i)=>{const n=path[(i+1)%path.length];return sum+p.x*n.y-p.y*n.x;},0))/2;
}

const q=buildQProposal(JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',
    import.meta.url)))),Math.max(...bank['new-york'].stations.map(s=>s.id))+1,3).layout;
const packedNy={
    lines:[...bank['new-york'].lines,...q.lines],
    stations:[...bank['new-york'].stations,...q.stations],
};
// Stored 11px bold Advance widths from the two Cloud font files, not native snapshots.
const denseFonts=[
    {'14 St-Union Sq':92.43,'14 St-Union Sq (6)':113.97,'14 St-Union Sq (Q)':115.67,'Canal St':51.53,'Canal St (Q)':74.77},
    {'14 St-Union Sq':78.22,'14 St-Union Sq (6)':94.72,'14 St-Union Sq (Q)':97.16,'Canal St':44.00,'Canal St (Q)':62.95},
];
const named=(fixture)=>Array.from(fixture.map.stationLabelTargets,t=>t.caption.id).sort((a,b)=>a-b);
const snapshot=(value)=>JSON.parse(JSON.stringify(value));
function deckFor(f,station,selected){
    const {camera}=f.map;
    return platformFootprint(camera,station.geometry.coordinates,f.map.displayedStationHeading(station),
        selected===station.id,station.properties.platformLengthM).top;
}
test('packed NYC transfer captions preserve each name and leave the other painted platform inspectable',()=>{
    for(const [w,h,scale,pitch,bearing,station,other,point,names] of [
        [390,740,230000,0,0,3,11,{x:222,y:397},[3,11,18]],
        [390,740,370000,59,122,15,19,{x:291,y:361},[15,19]],
        [667,395,122000,49,-31,3,11,{x:342,y:214},[3,11,18]],
    ]){
        const center=packedNy.stations.find(s=>s.id===station).geometry.coordinates;
        for(const widths of denseFonts){
            const base={layout:packedNy,w,h,scale,pitch,bearing,center,actual:true,corridors:true,widths};
            const a=fixture(false,{...base,dpr:1}),b=fixture(false,{...base,dpr:2});
            assert.deepEqual(named(a),names);
            assert.deepEqual(named(b),names);
            assert.deepEqual(snapshot(a.map.stationLabelTargets),snapshot(b.map.stationLabelTargets),'CSS label bounds unchanged by backing DPR');
            assert.equal(b.map.canvas.width,w*2);
            for(const f of [a,b]){
                const decks=packedNy.stations.map(s=>({s,top:deckFor(f,s)}))
                    .filter(({top})=>f.paintedDecks.some(p=>JSON.stringify(top)===JSON.stringify(p)));
                assert.ok(decks.some(({s})=>s.id===station));
                for(const target of f.map.stationLabelTargets){
                    assert.ok(target.bounds.left>=9&&target.bounds.right<=w-9);
                    for(const {s,top} of decks)if(s.id!==target.caption.id){
                        assert.equal(deckOverlapArea(top,target.bounds),0,'another genuine visible top cannot be covered');
                    }
                }
                assert.equal(f.map.renderedStationCoreAt(point,true),station);
                f.click(point);
                const caption=f.events.at(-1).stationCaption;
                assert.ok(!caption||caption.id===station,'the raw deck or its own name, but never the adjacent platform');
                assert.equal(f.context.selectedStationId,station);
                assert.equal(f.watch.at(-1).payload.stationId,station);
                f.click(f.location(other));
                assert.equal(f.watch.at(-1).payload.stationId,other,'the moved caption still activates its own original station');
                const captionPoint=f.location(other);
                assert.equal(stationLabelTarget(captionPoint,f.map.stationLabelTargets,'draw-track'),undefined);
                assert.equal(stationLabelTarget(captionPoint,f.map.stationLabelTargets,'delete'),undefined);
                assert.equal(stationLabelTarget(captionPoint,f.map.stationLabelTargets,'set-origin').caption.id,other);
            }
        }
    }
});
test('mapped Day/Night Simple diagnostics and Stations visibility preserve the same visible caption owners',()=>{
    const center=packedNy.stations.find(s=>s.id===3).geometry.coordinates;
    for(const night of [false,true]){
        const f=fixture(false,{layout:packedNy,center,w:667,h:395,dpr:2,scale:122000,pitch:49,bearing:-31,
            actual:true,corridors:true,widths:denseFonts[0],night});
        const placement=()=>f.map.stationLabelTargets.map(t=>[t.caption.id,t.bounds]);
        const baseline=snapshot(placement());
        assert.deepEqual(named(f),[3,11,18]);
        const original=Array.from(f.railColors);
        f.context.depthToggle.checked=true;f.diagnostic.change();f.paint();
        assert.equal(f.map.getLayer('lines-depth').layout.visibility,'visible');
        const elevation=Array.from(f.railColors);
        assert.notDeepEqual(elevation,original);
        assert.deepEqual(snapshot(placement()),baseline);
        f.context.depthToggle.checked=false;f.context.speedToggle.checked=true;f.diagnostic.change();f.paint();
        assert.equal(f.map.getLayer('lines-speed').layout.visibility,'visible');
        assert.ok(f.diagnostic.speedCount()>=3);
        assert.notDeepEqual(Array.from(f.railColors),elevation);
        assert.deepEqual(snapshot(placement()),baseline);
        f.context.tracksToggle.checked=false;f.diagnostic.change();f.paint();
        assert.equal(f.map.getLayer('lines-speed').layout.visibility,'none');
        assert.deepEqual(snapshot(placement()),baseline);
        f.context.stationsToggle.checked=false;f.diagnostic.change();f.paint();
        assert.equal(f.paintedDecks.length,0);
        assert.deepEqual(named(f),[]);
        f.context.stationsToggle.checked=true;f.diagnostic.change();f.paint();
        assert.deepEqual(snapshot(placement()),baseline);
    }
});
test('an empty corner of a tilted platform bounds does not displace an unrelated caption',()=>{
    const label={key:'safe',text:'An existing name',kind:'station-label',width:52,height:20,priority:50,
        center:{x:215,y:90},station:[1,1]};
    const bounds={left:9,right:381,top:62,bottom:620};
    const diag={station:[0,0],top:[{x:65,y:62},{x:75,y:54},{x:232,y:181},{x:222,y:190}]};
    const baseline=mapLabels([label],bounds);
    assert.equal(baseline.length,1);
    assert.deepEqual(mapLabels([label],bounds,[],new Map(),[],[diag]),baseline);
});

test('dense spatial buckets agree with exact unsplit deck predicates across cell edges and fitted bottom extension',()=>{
    const view={left:9,right:381,top:62,bottom:286};
    const candidate=(key,x,y)=>({key,center:{x,y},width:74,height:20,text:key,kind:'station-label',
        station:[x,y],priority:50,bottomLimit:376});
    const captions=[candidate('bottom-leaf',123,296),candidate('cross-boundary',205,145),candidate('off-edge',348,239)];
    const shape=(x,y,w,h)=>({station:[0,0],top:[{x,y:y+8},{x:x+8,y},{x:x+w,y:y+h-8},{x:x+w-8,y:y+h}]});
    const left=shape(9,263,215,82),cross=shape(157,125,80,35),right=shape(330,193,52,90);
    const irrelevant=Array.from({length:30},(_,i)=>shape(750+i*4,100+i,80,28));
    const local=[left,cross,right],plain=mapLabels(captions,view,[],new Map(),[],local);
    const bag=mapLabels(captions,view,[],new Map(),[],[...irrelevant,...local]);
    assert.ok(plain.length>=2);
    assert.deepEqual(bag,plain);
    for(const label of bag)for(const deck of local)assert.equal(deckOverlapArea(deck.top,label.bounds),0);
});

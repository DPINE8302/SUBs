import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {corridorHitRadius,corridorMetrics,paintCorridor,paintPlatform,paintSpeedPaths,platformFootprint,
    speedParent,speedPath,trackPath,STATION_DOT_CORE_RADIUS} from '../city-track-render.ts';
import {connectedTrackCount} from '../first-service.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {normalizeLayout,isPersistableExpressParentId} from '../scenario-storage.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {connectedStopCount} from '../shared-service.ts';
import {trackElevationColor} from '../track-elevation.ts';
import {DRAFT_EDIT_SPEED_DOT,trackSpeedColor} from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const ast=name=>ts.createSourceFile(name,read(name),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const app=ast('index.tsx'),atlas=ast('schematic-map.ts');
const model=atlas.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='SchematicMap');
const select=(file,members,name)=>members.find(m=>m.name?.getText(file)===name)?.getText(file)??'';
const compiled=new vm.Script(ts.transpile([
    'let nextLineId=2;',select(atlas,atlas.statements,'segment'),
    'class SchematicMap{draw(){} paintAtlas(){} drawCityVolumes(){} paintLabels(){} paintBuildings(){}',
    ...['getCanvas','getSource','addSource','rebuildHeadings','addLayer','getLayer','setLayoutProperty','setFeatureState','state','features',
        'expressRibbonRemovalIntent','queryRenderedFeatures','displayedStationHeading','renderedStationCoreAt','syncCamera','project','unproject','paint']
        .map(name=>select(atlas,model.members,name)),
    '}',
    ...['createExpress','refreshTrackSpeeds','handleLayerToggle','removableMapHit','inspectMapHit','onMapClick','onMapMouseMove']
        .map(name=>select(app,app.statements,name)),
    'globalThis.subject={Simple:SchematicMap,createExpress,onMapClick,onMapMouseMove,removableMapHit,inspectMapHit,handleLayerToggle};',
].join('\n'),{target:ts.ScriptTarget.ES2022}));
const noop=()=>{},clamp=(n,a,b)=>Math.max(a,Math.min(n,b)),orange='#C44E25';
const profiles={touch:{w:390,h:760,scale:28000,bearing:19,pitch:30},mouse:{w:1120,h:680,scale:18500,bearing:-10,pitch:0}};
const anchors={bangkok:{touch:{x:133.64949096886636,y:368.075543810396},mouse:{x:172.22995816262016,y:99.95850541146112}},
    'new-york':{touch:{x:265.62319819387653,y:397.39071799064004},mouse:{x:737.5024656773651,y:489.65538636864704}}};
const ids=fc=>fc.features.map(f=>f.id),plain=o=>JSON.parse(JSON.stringify(o));
function pathDistance(p,points){
    let best=Infinity;
    for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
        const k=len?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/len,0,1):0;
        best=Math.min(best,Math.hypot(p.x-a.x-k*dx,p.y-a.y-k*dy));
    }
    return best;
}
function scene(city,pointer,{view='normal',native=false}={}){
    const {w,h,scale,bearing,pitch}=profiles[pointer],CITY=CITY_PROFILES[city];
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const camera=new CityCamera(),canvas={clientWidth:w,clientHeight:h,width:w,height:h,style:{}};
    const lines={type:'FeatureCollection',features:layout.lines},stations={type:'FeatureCollection',features:layout.stations};
    let strokes=[],path=[];
    const painter={beginPath(){path=[];},moveTo(x,y){path.push({x,y});},lineTo(x,y){path.push({x,y});},
        stroke(){strokes.push({points:path,width:this.lineWidth,color:this.strokeStyle});}};
    const ctx=new Proxy(painter,{get:(o,k)=>o[k]??noop});
    const updates=[],modelPackets=[];
    const env={CITY,ACTIVE_CITY:city,NYC_MODE:city==='new-york',ctx,connectedStopCount,isPersistableExpressParentId,
        window:{devicePixelRatio:1,setTimeout:()=>0,clearTimeout:noop},darkAtlas:()=>false,clamp,
        DEG_M,corridorHitRadius,corridorMetrics,paintCorridor,paintPlatform,paintSpeedPaths,platformFootprint,speedParent,speedPath,trackPath,
        STATION_DOT_CORE_RADIUS,trackElevationColor,RUSH_MODE:false,CAREER_MODE:false,ARL_MODE:false,isPlaying:false,
        mode:'delete',tracksToggle:{checked:true},stationsToggle:{checked:true},setSelectedLine:noop,lines,stations,
        SERVICE_SPEED,trackSpeedColor,DRAFT_EDIT_SPEED_DOT,depthToggle:{checked:false},speedToggle:{checked:false},
        trainsToggle:{checked:true},demandToggle:{checked:false},buildingsToggle:{checked:false},cohortOverlayActive:false,
        routeDetailsPanel:null,renderTrackLegend:noop,updateRidershipVisibility:noop,
        updateDataSource(id,data){env.map.getSource(id)?.setData(data);updates.push(id);},
        updateSimulationNetwork(){modelPackets.push(plain({layout:{lines:lines.features,stations:stations.features},
            connected:connectedTrackCount({lines:lines.features,stations:stations.features})}));}};
    compiled.runInNewContext(env);
    const {Simple,createExpress,onMapClick,onMapMouseMove,removableMapHit,inspectMapHit,handleLayerToggle}=env.subject;
    const map=env.map=Object.assign(new Simple(),{ctx,canvas,camera,
        center:[...stations.features[0].geometry.coordinates],scale,bearing,pitch,pickingPointer:pointer,
        sources:new Map(),layers:[],states:new Map(),headingIndex:new Map(),speedParents:new Map(),
        markers:new Map(),listeners:new Map(),atlas:{},normalRailRevision:0,
        host:{ownerDocument:{querySelector:()=>null}}});
    map.addSource('lines',{data:lines});map.addSource('stations',{data:stations});
    map.addSource('lines-speed',{data:{type:'FeatureCollection',features:[]}});
    const active=view==='normal'?'lines-main':'lines-depth';
    for(const id of ['lines-glow','lines-main','lines-depth','lines-speed','stations-points'])
        map.addLayer({id,source:id==='stations-points'?'stations':id==='lines-speed'?'lines-speed':'lines',
            layout:{visibility:[active,'stations-points'].includes(id)?'visible':'none'}});
    createExpress(lines.features[0]);assert.deepEqual(ids(lines),[1,2]);
    if(native)map.expressRibbonRemovalIntent=undefined;
    const stripe=anchors[city][pointer],base=lines.features[0];
    const paint=()=>{strokes=[];map.paint();return strokes;};
    const event=point=>{const [lng,lat]=map.unproject(point);return {point,lngLat:{lng,lat}};};
    paint();updates.length=0;modelPackets.length=0;
    return {city,env,map,canvas,base,stripe,lines,stations,updates,modelPackets,paint,
        query:point=>Array.from(map.queryRenderedFeatures(point,{layers:['lines-main','lines-depth','lines-speed','stations-points']})),
        setView(next,tracks=true){
            env.tracksToggle.checked=tracks;env.depthToggle.checked=next==='depth';env.speedToggle.checked=next==='speed';
            handleLayerToggle();
        },
        inspect:point=>plain(inspectMapHit(point,true)),
        hit:point=>{const hit=removableMapHit(point);return hit?plain(hit):undefined;},
        hover:point=>{onMapMouseMove(event(point));return canvas.style.cursor;},
        click:point=>onMapClick(event(point)),
        addIndependent(delta){
            const points=[map.unproject({x:stripe.x+delta,y:stripe.y-80}),map.unproject({x:stripe.x+delta,y:stripe.y+80})];
            const third={type:'Feature',id:3,geometry:{type:'LineString',coordinates:points},
                properties:{id:3,color:'#8844EE',trackCount:2,fleet:2,cost:0}};
            const lastId=Math.max(...ids(stations));
            stations.features.push(...points.map((p,i)=>({type:'Feature',id:lastId+i+1,geometry:{type:'Point',coordinates:p},
                properties:{id:lastId+i+1,name:'QA transfer '+i,cost:0}})));
            lines.features.push(third);
            map.getSource('lines').setData(lines);map.getSource('stations').setData(stations);paint();
            return third;
        },
    };
}

test('Normal Simple removes the exact, separately painted Express, keeping packed parent and stations operable',()=>{
    for(const city of Object.keys(anchors))for(const pointer of Object.keys(profiles)){
        const f=scene(city,pointer),stops=plain(f.stations),base=plain(f.base);
        const paint=f.paint(),ribbon=paint.find(s=>s.color===orange),root=paint.find(s=>s.color===f.base.properties.color);
        assert.ok(pathDistance(f.stripe,ribbon.points)<1e-9);
        assert.ok(pathDistance(f.stripe,root.points)>7.15);
        assert.equal(ribbon.width,3.1);
        assert.deepEqual(f.query(f.stripe).map(h=>h.id),[2,1]);
        assert.deepEqual(f.inspect(f.stripe),{source:'lines',id:2});
        assert.deepEqual(f.hit(f.stripe),{source:'lines',id:2});
        assert.equal(f.hover(f.stripe),'pointer');f.click(f.stripe);
        assert.deepEqual(plain(f.lines.features),[base]);assert.deepEqual(plain(f.stations),stops);
        assert.deepEqual(f.updates,['lines']);assert.equal(f.modelPackets.length,1);
        assert.equal(f.modelPackets[0].connected,1);
        assert.deepEqual(f.modelPackets[0].layout,{lines:[base],stations:stops.features});
        assert.equal(connectedStopCount(stops.features,base),6);
    }
});

test('switching away from an actually painted Normal Express cannot erase its parent before the new diagnostic paints',()=>{
    for(const city of Object.keys(anchors))for(const diagnostic of ['depth','speed']){
        const f=scene(city,'touch');
        assert.equal(f.hit(f.stripe).id,2);
        f.setView(diagnostic);
        assert.equal(f.map.getLayer('lines-main').layout.visibility,'none');
        assert.equal(f.map.getLayer('lines-'+diagnostic).layout.visibility,'visible');
        assert.deepEqual(f.query(f.stripe).map(h=>h.source),Array(2).fill(diagnostic==='speed'?'lines-speed':'lines'));
        assert.equal(f.hit(f.stripe),undefined,city+':'+diagnostic+' before paint');
        assert.equal(f.hover(f.stripe),'');f.click(f.stripe);
        assert.deepEqual(ids(f.lines),[1,2]);assert.deepEqual(f.modelPackets,[]);
        f.paint();
        assert.deepEqual(f.hit(f.stripe),{source:'lines',id:1});f.click(f.stripe);
        assert.deepEqual(ids(f.lines),[]);assert.equal(f.modelPackets.length,1);
    }
});

test('newly revealed Normal waits for its paint while an exact station still works during a layer change',()=>{
    for(const city of Object.keys(anchors)){
        for(const origin of ['depth','hidden','rapid hide/reveal']){
            const f=scene(city,'touch');
            f.setView(origin==='depth'?'depth':'normal',origin==='depth');
            if(origin!=='rapid hide/reveal')f.paint();
            f.setView('normal');
            assert.equal(f.hit(f.stripe),undefined,city+':'+origin+' unpainted');
            f.click(f.stripe);assert.deepEqual(ids(f.lines),[1,2]);assert.deepEqual(f.modelPackets,[]);
            f.paint();assert.deepEqual(f.hit(f.stripe),{source:'lines',id:2});
            f.click(f.stripe);assert.deepEqual(ids(f.lines),[1]);
        }
        const stop=scene(city,'touch'),point=stop.map.project(stop.stations.features[0].geometry.coordinates);
        const before=stop.stations.features.length,id=stop.stations.features[0].id;
        stop.setView('depth');
        assert.deepEqual(stop.hit(point),{source:'stations',id});
        stop.click(point);assert.equal(stop.stations.features.length,before-1);assert.deepEqual(ids(stop.lines),[1,2]);
    }
});

test('a different route overlapping or merely within its fuzzy halo cannot be deleted from an actual Express core',()=>{
    for(const city of Object.keys(anchors))for(const delta of [0,4.5,36]){
        const f=scene(city,'touch'),cross=f.addIndependent(delta),before=plain(f.lines);
        const truePaint=f.paint().find(s=>s.color===cross.properties.color);
        assert.ok(Math.abs(pathDistance(f.stripe,truePaint.points)-delta)<1e-8);
        const hits=f.query(f.stripe).map(h=>h.id);
        if(delta===36){
            assert.deepEqual(hits,[2,1]);
            assert.deepEqual(f.hit(f.stripe),{source:'lines',id:2});
            f.click(f.stripe);assert.deepEqual(ids(f.lines),[1,3]);assert.equal(f.modelPackets[0].connected,2);
        }else{
            assert.deepEqual([...hits].sort(),[1,2,3]);
            assert.equal(f.hit(f.stripe),undefined);assert.equal(f.hover(f.stripe),'');f.click(f.stripe);
            assert.deepEqual(plain(f.lines),before);assert.deepEqual(f.modelPackets,[]);assert.deepEqual(f.updates,[]);
        }
    }
});

test('two separately owned Express ribbons painted on the same pixel are not a Remove target',()=>{
    for(const city of Object.keys(anchors)){
        const f=scene(city,'touch'),third=f.addIndependent(corridorMetrics(profiles.touch.scale,2,true).center);
        f.lines.features.push({...third,id:4,properties:{...third.properties,id:4,sharedWith:3,color:'#DD2299'}});
        const loaded=normalizeLayout({lines:f.lines.features,stations:f.stations.features});
        assert.deepEqual(loaded.lines.map(line=>[line.id,line.properties.sharedWith]),[[1,undefined],[2,1],[3,undefined],[4,3]]);
        f.lines.features=loaded.lines;f.stations.features=loaded.stations;
        f.map.getSource('lines').setData(f.lines);f.map.getSource('stations').setData(f.stations);
        const paths=f.paint(),orangeStroke=paths.find(s=>s.color===orange),pinkStroke=paths.find(s=>s.color==='#DD2299');
        assert.ok(pathDistance(f.stripe,orangeStroke.points)<1e-9);
        assert.ok(pathDistance(f.stripe,pinkStroke.points)<1e-9);
        assert.equal(f.hit(f.stripe),undefined);f.click(f.stripe);
        assert.deepEqual(ids(f.lines),[1,2,3,4]);assert.deepEqual(f.modelPackets,[]);
    }
});

test('an unpainted or retired Express cannot turn into a destructive parent click while new sources or view settle',()=>{
    for(const city of Object.keys(anchors))for(const change of ['remove','same id source','unpublished owner','different geometry owner','camera','selection']){
        const f=scene(city,'touch');
        if(change==='remove'){
            f.lines.features=f.lines.features.filter(l=>l.id!==2);
            f.map.getSource('lines').setData(f.lines);
        }
        if(change==='same id source')f.map.addSource('lines',{data:structuredClone(f.lines)});
        if(change==='unpublished owner')f.env.lines.features=f.env.lines.features.map(l=>l.id===2?{...l,properties:{...l.properties}}:l);
        if(change==='different geometry owner')f.env.lines.features=f.env.lines.features.map(l=>l.id===2?structuredClone(l):l);
        if(change==='camera'){
            f.map.center=f.map.unproject({x:f.canvas.clientWidth/2+4,y:f.canvas.clientHeight/2});f.map.syncCamera();
        }
        if(change==='selection')f.map.setFeatureState({source:'lines',id:1},{selected:true});
        const old=ids(f.lines);f.click(f.stripe);assert.deepEqual(ids(f.lines),old,city+':'+change);
        assert.deepEqual(f.modelPackets,[]);
        if(change==='same id source'){
            f.paint();f.click(f.stripe);assert.deepEqual(ids(f.lines),old,'a painted noncanonical source still must not delete');
            f.map.getSource('lines').setData(f.lines);
        }
        if(change==='remove'){
            f.paint();assert.equal(f.hit(f.stripe)?.id,1,'a truly repainted parent-only map keeps its ordinary fuzzy Remove target');
        }else if(change==='different geometry owner'){
            f.paint();assert.equal(f.hit(f.stripe),undefined,'a noncanonical physical relation remains non-destructive after paint');
        }else if(change!=='camera'){
            f.paint();assert.equal(f.hit(f.stripe)?.id,2,city+':'+change+' fresh exact');
        }else{
            const next=f.paint().find(s=>s.color===orange),midpoints=next.points.slice(1).map((b,i)=>{
                const a=next.points[i];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
            });
            const fresh=midpoints.find(p=>p.x>25&&p.x<f.canvas.clientWidth-25&&p.y>70&&p.y<f.canvas.clientHeight-100&&
                f.query(p).map(h=>h.id).join(',')==='2,1'&&!f.query(p).some(h=>h.source==='stations'));
            assert.ok(fresh);assert.equal(f.hit(fresh)?.id,2,'a genuine fresh painted ribbon remains targetable after camera movement');
        }
    }
});

test('the physical parent, exact station, native stand-in and non-Normal diagnostics keep their own targeting',()=>{
    for(const city of Object.keys(anchors)){
        const root=scene(city,'touch'),physical=root.paint().find(s=>s.color===root.base.properties.color);
        const near=physical.points.slice(1).map((b,i)=>({x:(b.x+physical.points[i].x)/2,y:(b.y+physical.points[i].y)/2}))
            .find(p=>p.x>25&&p.x<root.canvas.clientWidth-25&&p.y>70&&p.y<root.canvas.clientHeight-100&&
                !root.query(p).some(h=>h.source==='stations'));
        assert.ok(near);
        assert.deepEqual(root.hit(near),{source:'lines',id:1});root.click(near);assert.deepEqual(ids(root.lines),[]);
        const station=scene(city,'touch'),point=station.map.project(station.stations.features[0].geometry.coordinates);
        assert.deepEqual(station.hit(point),{source:'stations',id:station.stations.features[0].id});
        const count=station.stations.features.length;station.click(point);
        assert.deepEqual(ids(station.lines),[1,2]);assert.equal(station.stations.features.length,count-1);
        for(const options of [{native:true},{view:'depth'}]){
            const legacy=scene(city,'touch',options);
            assert.deepEqual(legacy.hit(legacy.stripe),{source:'lines',id:1});legacy.click(legacy.stripe);
            assert.deepEqual(ids(legacy.lines),[]);
        }
    }
});

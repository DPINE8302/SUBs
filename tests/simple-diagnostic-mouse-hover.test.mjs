import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import {gunzipSync} from 'node:zlib';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {corridorMetrics,corridorHitRadius,speedParent,speedPath,trackPath} from '../city-track-render.ts';
import {stationLabelTarget} from '../schematic-label-layout.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {trackSpeedColor} from '../track-speed-style.ts';

const file=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const app=file('index.tsx'),renderer=file('schematic-map.ts');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    cut(renderer,'const clamp=','export class SchematicMap'),
    'class Simple{draw(){}',
    cut(renderer,'    private relative(','    private resetView('),
    cut(renderer,'    private syncCamera(){','    getBounds(){'),
    cut(renderer,'    private rebuildHeadings(){','    private drawCityVolumes('),
    cut(renderer,'    addSource(','    private displayedStationHeading('),
    cut(renderer,'    queryInspectionHover(','    private draw(){'),
    'register(){',cut(renderer,"        this.canvas.addEventListener('pointermove'",'        const end='),'}}',
    'let map,mode="none",hoveredStationId=null,drawingLinePoints=[],moveDraftHandle=-1,pendingDemandTap=null;',
    'function clearStationHover(){hoveredStationId=null;}',
    cut(app,'function nearestBuildStation(','function requestCareerStop('),
    cut(app,'function refreshTrackSpeeds(){','function renderTrackLegend('),
    cut(app,'function handleLayerToggle(','function addPlaybackControls('),
    'return {start(){map=new Simple();return map},inspectMapHit,onMapMouseMove,onMapClick,handleLayerToggle,tool(value){mode=value}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const noop=()=>{};
const packedQ=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
const B=blueCorridorLayout(),L=nycCorridorLayout(),six=nycSixLayout(7,2),Q=buildQProposal(packedQ,17,3).layout;
function addServices(layout){
    let n=Math.max(...layout.lines.map(r=>r.id))+1;
    const physical=layout.lines.map(f=>{const r=structuredClone(f),m=r.geometry.coordinates.length;
        r.properties.speedZones=[{fromIndex:1,toIndex:Math.floor(m/2),speedKph:38},
            {fromIndex:Math.floor(m/2),toIndex:m-2,speedKph:55}];return r;});
    return normalizeLayout({lines:[...physical,...physical.map(r=>({...r,id:n,properties:{...r.properties,id:n++,sharedWith:r.id}}))],
        stations:layout.stations});
}
const cities=[
    ['bangkok',addServices(B)],
    ['new-york',addServices({stations:[...L.stations,...six.stations,...Q.stations],lines:[...L.lines,...six.lines,...Q.lines]})],
];

function fixture(city,input,{w=390,h=740,pitch=33,bearing=-21,scale=26000}={}){
    const layout=structuredClone(input),lines={type:'FeatureCollection',features:layout.lines},
        stations={type:'FeatureCollection',features:layout.stations};
    const CITY=CITY_PROFILES[city],events=new Map(),camera=new CityCamera(),pr=camera.project.bind(camera);
    let projections=0,colonies=[],memoUses=[],uiTool='none',clicked=null;
    camera.project=(...args)=>{projections++;return pr(...args);};
    const tracksToggle={checked:true},stationsToggle={checked:true},speedToggle={checked:false},depthToggle={checked:false},off={checked:false};
    let map;
    const env={RUSH_MODE:false,CITY,CityCamera,STATION_DOT_CORE_RADIUS:4.6,stationLabelTarget,DEG_M,corridorMetrics,corridorHitRadius,
        speedParent,speedPath,trackPath,SERVICE_SPEED,trackSpeedColor,SNAP_THRESHOLD:15,matchMedia:()=>({matches:w<=700}),
        tracksToggle,stationsToggle,speedToggle,depthToggle,buildingsToggle:off,trainsToggle:off,demandToggle:off,
        routeDetailsPanel:null,cohortOverlayActive:false,renderTrackLegend:noop,updateRidershipVisibility:noop,lines,stations,
        setSelectedLine:id=>{clicked=id;},setLeftPanelMode:noop,selectStationForInspection:id=>{clicked=id;},renderStationDetails:noop,
        updateDataSource(id,data){map.getSource(id).setData(data);}};
    const applet=Function(...Object.keys(env),code)(...Object.values(env));
    map=applet.start();
    const canvas={clientWidth:w,clientHeight:h,style:{},getBoundingClientRect:()=>({left:13,top:17,width:canvas.clientWidth,height:canvas.clientHeight}),
        addEventListener(name,fn){events.set(name,fn);}};
    Object.assign(map,{canvas,host:{ownerDocument:{getElementById:()=>({dataset:{tool:uiTool}})}},
        center:[...layout.stations[2].geometry.coordinates],camera,pitch,bearing,scale,
        stationLabelTargets:[],routeFitTerminals:null,headingIndex:new Map(),speedParents:new Map(),
        inspectionPathsEpoch:{},normalRailRevision:0,layers:[],sources:new Map(),states:new Map(),gesture:new Map(),pickingPointer:'',
        getCanvas:()=>canvas,listeners:new Map([['mousemove',[applet.onMapMouseMove]],['click',[applet.onMapClick]]])});
    map.addSource('lines',{data:lines});map.addSource('lines-speed',{data:{features:[]}});map.addSource('stations',{data:stations});
    for(const [id,source] of [['lines-main','lines'],['lines-depth','lines'],['lines-speed','lines-speed'],['stations-points','stations']]){
        map.addLayer({id,source,layout:{visibility:'none'}});
    }
    map.syncCamera();
    const actual=map.queryRenderedFeatures.bind(map);
    map.queryRenderedFeatures=(point,options,memo)=>{
        const hits=actual(point,options,memo);
        colonies.push(Array.from(hits,x=>[x.source,x.id,x.properties?.lineId,x.distance]));
        memoUses.push(!!memo);
        return hits;
    };
    map.register();
    const trace=(points,pointerType)=>{
        projections=0;colonies=[];memoUses=[];
        const cursor=[];
        for(const {x,y} of points){
            events.get('pointermove')({pointerType,pointerId:9,clientX:x+13,clientY:y+17});
            cursor.push(canvas.style.cursor);
        }
        return {projections,cursor,hits:colonies,memoUses};
    };
    const show=(mode,tracks=true,stops=true,refresh=true)=>{
        tracksToggle.checked=tracks;stationsToggle.checked=stops;
        speedToggle.checked=mode==='Speed';depthToggle.checked=mode==='Elevation';
        applet.handleLayerToggle(refresh);
    };
    const traceAt=(p,type='mouse')=>trace([p],type);
    return {map,layout,lines,stations,show,trace,traceAt,applet,
        resetLayout(next){
            // Mirrors full Import publishing a current collection even though its outer object stays the same.
            lines.features=structuredClone(next.lines);stations.features=structuredClone(next.stations);
            map.getSource('lines').setData(lines);map.getSource('stations').setData(stations);
            applet.handleLayerToggle();
        },
        tool(mode){uiTool=mode;applet.tool(mode);},
        click(point){
            clicked=null;memoUses=[];colonies=[];
            map.emit('click',point);
            return {clicked,memoUses};
        },
        resize(w,h,commit=true){canvas.clientWidth=w;canvas.clientHeight=h;if(commit)map.syncCamera();},
        view(next){Object.assign(map,next);map.syncCamera();},
    };
}
const identical=(a,b)=>{assert.deepEqual(a.hits,b.hits);assert.deepEqual(a.cursor,b.cursor);};
const replay=(scene)=>{
    const positions=Array.from({length:72},(_,i)=>({x:22+i*4.6,y:315+44*Math.sin(i*.17)}));
    for(const s of scene.stations.features){
        const p=scene.map.project(s.geometry.coordinates);
        if(p.x>=9&&p.x<=381&&p.y>=9&&p.y<=731)positions.push(p);
    }
    return positions;
};

for(const [city,layout] of cities){
    test(city+' diagnostic mouse hover keeps exact hits, ties and cursor while reusing live stable paths',()=>{
        const f=fixture(city,layout),points=replay(f);
        for(const mode of ['Speed','Elevation']){
            f.show(mode);
            const old=f.trace(points,'pen'),first=f.trace(points,'mouse'),warm=f.trace(points,'mouse');
            identical(old,first);identical(old,warm);
            assert.ok(old.cursor.includes('pointer')&&old.cursor.includes(''));
            assert.ok(first.memoUses.every(Boolean)&&warm.memoUses.every(Boolean));
            assert.ok(old.memoUses.every(v=>v===false));
            assert.ok(f.map.inspectionHoverPaths.count>=layout.lines.length);
            assert.ok(warm.projections<old.projections*.4,'only unchanged diagnostic rail paths are reused; stations still project normally');
            const before=f.map.inspectionHoverPaths;
            const raw=points[3];
            const clicked=f.applet.inspectMapHit(raw);
            assert.equal(f.map.inspectionHoverPaths,before);
            assert.equal(f.traceAt(raw,'touch').memoUses[0],false);
            f.tool('delete');assert.equal(f.traceAt(raw).memoUses[0],false);
            f.tool('draw-track');assert.deepEqual(f.traceAt(raw).memoUses,[]);
            assert.equal(f.map.inspectionHoverPaths,before);
            f.tool('none');
            assert.deepEqual(f.applet.inspectMapHit(raw),clicked);
            // Actual idle click resolution on a rail, not a synthetic cache command.
            f.show(mode,true,false,false);
            const result=f.trace(points,'mouse');
            const rail=result.hits.findIndex(hits=>hits.length>0);
            assert.ok(rail>=0);
            const p=points[rail],owner=f.applet.inspectMapHit(p);
            assert.equal(owner?.source,'lines');
            assert.deepEqual(f.click(p),{clicked:owner.id,memoUses:[false]});
        }
        f.show('Normal');
        assert.ok(f.trace(points,'mouse').memoUses.every(v=>v===false));
        f.show('Speed',false,false);
        assert.deepEqual(f.traceAt(points[0]).memoUses,[]);
    });

    test(city+' retired view, changed source epoch and actual toggles cannot retain a diagnostic hover path',()=>{
        const f=fixture(city,layout),points=replay(f).slice(0,20);
        f.show('Elevation');f.trace(points,'mouse');
        const before=f.map.inspectionHoverPaths;
        f.resize(667,395,false);
        assert.ok(f.trace(points,'mouse').memoUses.every(v=>v===false),'prepaint resize stays on the exact original query');
        f.resize(667,395);
        f.view({pitch:59,bearing:122,scale:42000});
        identical(f.trace(points,'mouse'),f.trace(points,'pen'));
        assert.notStrictEqual(f.map.inspectionHoverPaths,before);
        for(const mode of ['Speed','Elevation']){
            f.show(mode);f.trace(points,'mouse');
            const before=f.map.inspectionHoverPaths;
            const next=structuredClone(layout);
            for(const route of next.lines)route.geometry.coordinates=route.geometry.coordinates.map(([x,y])=>[x+.011,y-.008]);
            f.resetLayout(next);
            assert.equal(f.map.inspectionHoverPaths,undefined);
            identical(f.trace(points,'mouse'),f.trace(points,'pen'));
            assert.notStrictEqual(f.map.inspectionHoverPaths,before);
            const source=f.map.getSource(mode==='Speed'?'lines-speed':'lines');
            const same=source.data;
            // The same Feature and coordinate-array objects can be republished by a source owner.
            same.features[0].geometry.coordinates[0][0]+=.00019;
            source.setData(same);
            assert.equal(f.map.inspectionHoverPaths,undefined);
            identical(f.trace(points,'mouse'),f.trace(points,'pen'));
            f.show(mode,true,false,false);
            assert.equal(f.map.inspectionHoverPaths,undefined);
            identical(f.trace(points,'mouse'),f.trace(points,'pen'));
            f.show(mode,true,true,false);
            assert.equal(f.map.inspectionHoverPaths,undefined);
        }
        const retired=f.map;
        const active=fixture(city,layout);active.show('Speed');
        for(const p of points)active.applet.onMapMouseMove({point:p,inspectionHoverOwner:retired});
        assert.equal(active.map.inspectionHoverPaths,undefined);
        active.trace(points,'mouse');assert.ok(active.map.inspectionHoverPaths);
    });
}

test('synthetic normalized dense rail and speed-section caps fall through to the ordinary full-precision query',()=>{
    const c=L.stations[2].geometry.coordinates,city='new-york';
    const stress=normalizeLayout({stations:L.stations,lines:Array.from({length:55},(_,i)=>{
        const id=i+1,coordinates=Array.from({length:500},(_,j)=>[c[0]-.003+j*.000014,c[1]+i*.000028+Math.sin(j*.013)*.0006]);
        const speedZones=Array.from({length:32},(_,j)=>({fromIndex:j*14+3,toIndex:j*14+8,speedKph:j%2?35:60}));
        return {type:'Feature',id,geometry:{type:'LineString',coordinates},properties:{id,trackCount:'parallel',speedZones}};
    })});
    const f=fixture(city,stress),points=[{x:195,y:370},{x:211,y:367},{x:30,y:110}];
    for(const mode of ['Speed','Elevation']){
        f.show(mode);
        const old=f.trace(points,'pen'),next=f.trace(points,'mouse');
        identical(old,next);
        const paths=f.map.inspectionHoverPaths;
        assert.ok(paths.vertices<=24000&&paths.count<=2048);
        assert.ok(mode==='Speed'?paths.count===2048:paths.vertices===24000);
        assert.ok(f.trace(points,'mouse').projections>0,'uncached paths still take the ordinary query');
    }
});

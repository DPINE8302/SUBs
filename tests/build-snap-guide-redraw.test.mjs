import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import maplibre from 'maplibre-gl';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';

const file=name=>new URL('../'+name,import.meta.url);
const appText=readFileSync(file('index.tsx'),'utf8');
const app=ts.createSourceFile('index.tsx',appText,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const renderer=ts.createSourceFile('schematic-map.ts',readFileSync(file('schematic-map.ts'),'utf8'),ts.ScriptTarget.Latest,true);
const mapClass=renderer.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='SchematicMap');
const named=(nodes,name)=>{const part=nodes.find(n=>n.name?.getText()===name);assert.ok(part,name);return part.getText();};
const leave=appText.indexOf("    map.getCanvas().addEventListener('pointerleave',");
assert.ok(leave>0);
const listener=appText.slice(leave,appText.indexOf('\n    });',leave)+8);
const code=ts.transpile([
    'let mode="draw-track",hoveredStationId=null,drawingLinePoints=[previous],moveDraftHandle=-1;',
    'class Simple{frame=0;states=new Map();sources=new Map();camera=camera;canvas=canvas;',
    'paint(){painted();} getLayer(){return {};} getCanvas(){return this.canvas;} rebuildHeadings(){}',
    ...['project','draw','getSource','getFeatureState','setFeatureState','addSource'].map(n=>named(mapClass.members,n)),
    '} let map; function use(next){map=next??new Simple();',
    'map.addSource("stations",{data:stations});map.addSource("drawing-guide",{data:empty()});',
    listener,
    'return map;}',
    ...['updateDataSource','clearStationHover','nearestBuildStation','onMapMouseMove'].map(n=>named(app.statements,n)),
    'globalThis.p={use,hover:onMapMouseMove,guide:()=>map.getSource("drawing-guide"),point(p){drawingLinePoints=[p];},',
    'arm(handle){moveDraftHandle=handle;if(handle>=0)updateDataSource("drawing-guide",empty());},',
    'mode(next){clearStationHover();mode=next;if(mode!=="draw-track")updateDataSource("drawing-guide",empty());}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const L=nycCorridorLayout(),six=nycSixLayout(7,2);
const Q=buildQProposal(JSON.parse(gunzipSync(readFileSync(file('assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz')))),17,3).layout;
const real=city=>city==='bangkok'?blueCorridorLayout():{stations:[...L.stations,...six.stations,...Q.stations],lines:[...L.lines,...six.lines,...Q.lines]};
const empty=()=>({type:'FeatureCollection',features:[]});
const line=(a,b)=>({type:'Feature',geometry:{type:'LineString',coordinates:[a,b]}});
function fixture(city,street=false){
    const {lines,stations:stops}=structuredClone(real(city)),stations={...empty(),features:stops};
    const stop=stops.find(s=>city==='bangkok'?s.properties.name.includes('Sam Yot'):s.properties.name==='14 St-Union Sq');
    const previous=lines[0].geometry.coordinates[0];
    const camera=new CityCamera(),leaveEvents=new Map(),frames=[],counts={paint:0,hover:[],guide:[]};
    const w=city==='bangkok'?390:1120,h=city==='bangkok'?740:680;
    const center=(p,scale=city==='bangkok'?58000:68000)=>camera.update(p,scale,CITY_PROFILES[city].longitudeScale,41,-28,w,h);
    center(stop.geometry.coordinates);
    const canvas={clientWidth:w,clientHeight:h,style:{},addEventListener:(event,fn)=>leaveEvents.set(event,fn)};
    const ctx={camera,canvas,stations,previous,empty,painted(){counts.paint++;},requestAnimationFrame(fn){frames.push(fn);return frames.length;},
        matchMedia:()=>({matches:false}),SNAP_THRESHOLD:15,inspectMapHit:()=>null};
    vm.runInNewContext(code,ctx);
    const p=ctx.p,flush=()=>{while(frames.length)frames.shift()();};
    const read=()=>{flush();const r={...counts};counts.paint=0;counts.hover=[];counts.guide=[];return r;};
    // Use installed Street GeoJSON setData/serialize; only its worker dispatch and map state table are mocked.
    const native={sources:new Map(),states:new Map(),getLayer:()=>({}),getCanvas:()=>canvas,project:g=>camera.project(g),
        getSource:id=>native.sources.get(id),getFeatureState:({id})=>native.states.get(id)??{},
        addSource(id,{data}){native.sources.set(id,Object.assign(Object.create(maplibre.GeoJSONSource.prototype),{
            type:'geojson',_options:{},_data:data,_updateWorkerData(){if(id==='drawing-guide')counts.guide.push(JSON.stringify(this._data));},
        }));},
        setFeatureState({id},data){native.states.set(id,{...native.states.get(id),...data});counts.hover.push([id,data.hover]);},
    };
    const use=(asStreet=street)=>{
        if(asStreet)native.states.clear();
        const simple=p.use(asStreet?native:undefined);
        if(!asStreet){
            const orig=simple.setFeatureState.bind(simple);simple.setFeatureState=(f,d)=>{counts.hover.push([f.id,d.hover]);orig(f,d);};
            const guide=p.guide(),set=guide.setData.bind(guide);guide.setData=d=>{counts.guide.push(JSON.stringify(d));set(d);};
        }
        read();return simple;
    };
    const map=use();
    const pointer=(x=0,y=0)=>{
        const a=camera.project(stop.geometry.coordinates),point={x:a.x+x,y:a.y+y},[lng,lat]=camera.inverse(point);
        p.hover({point,lngLat:{lng,lat}});flush();
    };
    return {p,map,read,pointer,stop,previous,canvas,native,use,center,leave:()=>leaveEvents.get('pointerleave')(),
        data:()=>JSON.stringify(p.guide().data??p.guide().serialize().data)};
}
const within=f=>{for(let n=0;n<12;n++)f.pointer(-4+n*.7,(n%3-1)*2);};
const quiet={paint:0,hover:[],guide:[]};
for(const city of ['bangkok','new-york'])test(`${city}: identical Build snap stays painted without 12 redundant Simple draws`,()=>{
    const f=fixture(city),guide=JSON.stringify(line(f.previous,f.stop.geometry.coordinates));
    f.pointer(-5,-4);assert.deepEqual(f.read(),{paint:1,hover:[[f.stop.id,true]],guide:[guide]});
    within(f);assert.deepEqual(f.read(),quiet);assert.equal(f.data(),guide);
    assert.equal(f.canvas.style.cursor,'pointer');
    for(let n=0;n<3;n++)f.pointer(75+n*4,65);
    const away=f.read();assert.equal(away.paint,3);assert.deepEqual(away.hover,[[f.stop.id,false]]);
    assert.equal(new Set(away.guide).size,3);assert.equal(f.canvas.style.cursor,'crosshair');
});

test('the actual pointerleave clear, armed Move and explicit tool reset do not suppress a future guide',()=>{
    const f=fixture('bangkok'),target={source:'stations',id:f.stop.id};
    f.map.setFeatureState(target,{selected:true,queueSize:7});f.read();
    f.pointer();f.read();f.leave();const cleared=f.read();
    assert.deepEqual(cleared.hover,[[f.stop.id,false]]);assert.equal(f.data(),JSON.stringify(empty()));
    assert.deepEqual(JSON.parse(JSON.stringify(f.map.getFeatureState(target))),{selected:true,queueSize:7,hover:false});
    f.p.arm(0);f.read();f.pointer();assert.deepEqual(f.read(),{paint:1,hover:[[f.stop.id,true]],guide:[]});
    within(f);assert.deepEqual(f.read(),quiet);assert.equal(f.data(),JSON.stringify(empty()));
    f.p.arm(-1);f.pointer();assert.equal(f.read().guide.length,1);
    f.p.mode('none');f.read();f.pointer();assert.deepEqual(f.read(),quiet);
    f.p.mode('draw-track');f.pointer();assert.deepEqual(f.read().hover,[[f.stop.id,true]]);
    assert.equal(f.data(),JSON.stringify(line(f.previous,f.stop.geometry.coordinates)));
});

test('an edited raw tail, relocated same-ID snap, or replacement source is never deduped',()=>{
    const f=fixture('new-york');f.pointer();f.read();
    const nextTail=[f.previous[0]+.001,f.previous[1]];
    f.p.point(nextTail);f.pointer();assert.deepEqual(f.read().guide,[JSON.stringify(line(nextTail,f.stop.geometry.coordinates))]);
    const moved=[f.stop.geometry.coordinates[0]+.002,f.stop.geometry.coordinates[1]];
    f.stop.geometry.coordinates=moved;f.center(moved);f.pointer();assert.deepEqual(f.read().guide,[JSON.stringify(line(nextTail,moved))]);
    f.use();f.pointer();assert.deepEqual(f.read(),{paint:1,hover:[[f.stop.id,true]],guide:[JSON.stringify(line(nextTail,moved))]});
});

test('current installed Street source dedupes worker-bound guide data but rehydrates after same renderer style swap',()=>{
    const f=fixture('new-york',true),guide=JSON.stringify(line(f.previous,f.stop.geometry.coordinates));
    f.pointer();assert.deepEqual(f.read(),{paint:0,hover:[[f.stop.id,true]],guide:[guide]});
    within(f);assert.deepEqual(f.read(),quiet);
    const old=f.p.guide();assert.equal(f.use(),f.native);assert.notEqual(f.p.guide(),old);
    f.pointer();assert.deepEqual(f.read(),{paint:0,hover:[[f.stop.id,true]],guide:[guide]});
    f.p.guide().serialize=()=>{throw Error('source temporarily unavailable');};
    f.pointer();assert.deepEqual(f.read(),{paint:0,hover:[],guide:[guide]},'unreadable adapter is never a reason to drop the guide');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {STATION_DOT_CORE_RADIUS} from '../city-track-render.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),renderer=read('schematic-map.ts');
const zones=['station-queues','station-selected','stations-halo'];
const stationLayers=zones.map(id=>({id,source:'stations'}));
const setup=app.slice(app.indexOf('function setupMapLayers()'),app.indexOf('function readMapSetting('));
assert.ok(zones.every((id,i)=>setup.indexOf("'"+id+"'")>=0&&(!i||setup.indexOf("'"+id+"'")>setup.indexOf("'"+zones[i-1]+"'"))));
const code=ts.transpile('class Renderer {'+renderer.slice(renderer.indexOf('    private paint(){'),renderer.indexOf('    private paintLabels('))+'} globalThis.map=new Renderer();',{target:ts.ScriptTarget.ES2022});
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b)),noop=()=>{};

function witness(city,makeLayout,settings){
    const atlas=makeLayout(),camera=new CityCamera(),position=atlas.stations[0].geometry.coordinates;
    const projectLog=[],drawLog=[];
    const {longitudeScale}=CITY_PROFILES[city];
    camera.update(position,8500,longitudeScale,31,25,390,740);
    const ctx={setTransform:noop,fillRect:noop,beginPath:noop,arc(x,y,r){drawLog.push([x,y,r]);},
        fill(){drawLog.at(-1).push(this.fillStyle);},stroke(){drawLog.at(-1).push(this.strokeStyle,this.lineWidth);}};
    const env={ACTIVE_CITY:city,darkAtlas:()=>settings.night,clamp,STATION_DOT_CORE_RADIUS,window:{devicePixelRatio:1,setTimeout:()=>0,clearTimeout:noop}};
    vm.runInNewContext(code,env);
    let activeLayer;
    const renderer=env.map,cells=new Map();
    const source=atlas.stations;
    const identify=new Map(source.map(stop=>[stop.geometry.coordinates,stop.id]));
    const paintState=(i,value)=>cells.set(source[i].id,value);
    const report=()=>{
        projectLog.length=drawLog.length=0;renderer.paint();
        return {projections:projectLog.slice(),draws:drawLog.map(d=>[...d])};
    };
    Object.assign(renderer,{canvas:{clientWidth:390,clientHeight:740,width:390,height:740},ctx,center:position,scale:8500,pitch:31,bearing:25,atlas:{},
        layers:stationLayers,markers:new Map(),lastView:'',host:{ownerDocument:{querySelector:()=>null}},getSource:()=>undefined,
        getLayer:id=>stationLayers.find(l=>l.id===id),paintAtlas:noop,drawCityVolumes:noop,paintLabels:noop,syncCamera:noop,
        features(l){activeLayer=l.id;return source;},state(_l,f){return cells.get(f.id)??{};},
        project(p){projectLog.push([activeLayer,identify.get(p)]);return camera.project(p);}});
    const screen=(i)=>{const p=camera.project(source[i].geometry.coordinates);return [p.x,p.y];};
    return {paintState,report,screen,source};
}
for(const [city,layout] of [['bangkok',blueCorridorLayout],['new-york',nycCorridorLayout]]){
    test(city+' empty station overlay states do not project or paint any old station',()=>{
        const f=witness(city,layout,{night:false});
        f.paintState(0,{queueSize:0,hover:false,selected:false});
        f.paintState(1,{queueSize:null});f.paintState(2,{queueSize:undefined});
        assert.deepEqual(f.report(),{projections:[],draws:[]});
    });
    test(city+' real visible queue, selected and hover strokes keep their exact geometry, fill and order',()=>{
        const f=witness(city,layout,{night:true});
        f.paintState(0,{queueSize:30,selected:true,hover:true});
        f.paintState(1,{queueSize:200,selected:false,hover:false});
        const [first,second]=f.source;
        assert.deepEqual(f.report(),{
            projections:[['station-queues',first.id],['station-queues',second.id],['station-selected',first.id],['stations-halo',first.id]],
            draws:[
                [...f.screen(0),10.6,'#dfab5470'],[...f.screen(1),21,'#dfab5470'],
                [...f.screen(0),11,'#7dd6bd99','#277861',2],
                [...f.screen(0),10,'#7dd6bd99','#1a3441',2],
            ],
        });
        f.paintState(0,{queueSize:0,selected:false,hover:true});
        f.paintState(1,{queueSize:1,selected:true});
        assert.deepEqual(f.report(),{
            projections:[['station-queues',second.id],['station-selected',second.id],['stations-halo',first.id]],
            draws:[
                [...f.screen(1),8,'#dfab5470'],
                [...f.screen(1),11,'#7dd6bd99','#277861',2],
                [...f.screen(0),10,'#7dd6bd99','#1a3441',2],
            ],
        });
    });
}

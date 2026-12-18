import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {paintCorridor,speedParent} from '../city-track-render.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {trackElevationColor} from '../track-elevation.ts';

const source=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const cut=(from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a+from.length);assert.ok(a>=0&&b>a,from);return source.slice(a,b);};
const model=new vm.Script(ts.transpile([
    cut('const routeTints=', 'const clamp='),
    'class Renderer {',cut('    private paint(){','    private paintLabels('),'}',
    'globalThis.renderer=new Renderer();',
].join('\n'),{target:ts.ScriptTarget.ES2022}));
const stop=()=>{},stateKey=(f,l)=>l.source+':'+f.id;
const packed=city=>city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
function painting({city,directory='Normal',width=390,height=740,noReuse=false,reference='shared',withIndependent=false}){
    const atlas=packed(city),base=atlas.lines[0],coordinates=base.geometry.coordinates;
    const express={...base,id:2,properties:{...base.properties,id:2,sharedWith:1,color:'#C44E25'}};
    const inputLines=reference==='none'?[base]:[base,express];
    if(withIndependent)inputLines.push({...base,id:3,properties:{...base.properties,id:3,color:'#C84322'}});
    const {lines}=normalizeLayout({lines:inputLines,stations:atlas.stations});
    if(reference==='cloned')lines[1].geometry=structuredClone(lines[1].geometry);
    if(lines[1])assert.equal(lines[0].geometry.coordinates===lines[1].geometry.coordinates,reference==='shared');
    if(withIndependent){
        assert.notStrictEqual(lines[0].geometry.coordinates,lines.at(-1).geometry.coordinates);
        assert.deepEqual(lines[0].geometry.coordinates,lines.at(-1).geometry.coordinates);
    }
    assert.deepEqual(lines[0].geometry.coordinates,coordinates);
    const columns=directory==='Normal'?['lines-glow','lines-main']:['lines-depth'];
    const layers=columns.map(id=>({id,source:'lines',layout:{visibility:'visible'}}));
    const owned=lines.map(f=>new Set(f.geometry.coordinates)),camera=new CityCamera(),project=camera.project.bind(camera);
    const commandLog=[],marks=[],states=new Map();
    camera.project=(lonLat,...args)=>{
        for(let i=0;i<owned.length;i++)if(owned[i].has(lonLat)){marks.push(i);break;}
        return project(lonLat,...args);
    };
    const ctx=new Proxy({}, {
        get(target,key){return target[key]??((...args)=>commandLog.push([String(key),...args]));},
        set(target,key,value){target[key]=value;commandLog.push(['set',String(key),value]);return true;}
    });
    // Reference drops only the shared projection cache, not the daylight backing flag.
    const draw=(...args)=>noReuse?paintCorridor(...args.slice(0,8),undefined,args[9]):paintCorridor(...args);
    const env={paintCorridor:draw,trackElevationColor,darkAtlas:()=>false,ACTIVE_CITY:city,
        window:{devicePixelRatio:2,setTimeout:()=>0,clearTimeout:stop}};
    model.runInNewContext(env);
    const r=env.renderer;
    Object.assign(r,{camera,ctx,atlas:{},layers,lastView:'',markers:new Map(),listeners:new Map(),normalRailRevision:0,
        canvas:{clientWidth:width,clientHeight:height,width:width*2,height:height*2},host:{ownerDocument:{querySelector:()=>null}},
        features:()=>lines,state:(l,f)=>states.get(stateKey(f,l))??{},getLayer:id=>layers.find(l=>l.id===id),
        getSource:()=>undefined,paintAtlas:stop,drawCityVolumes:stop,paintLabels:stop,syncCamera:()=>
            camera.update(r.center,r.scale,CITY_PROFILES[city].longitudeScale,r.pitch,r.bearing,width,height),
        project:pos=>camera.project(pos),speedParents:new Map(lines.map(f=>[String(f.id),
            speedParent(f.geometry.coordinates,f.properties.trackCount,Boolean(f.properties.sharedWith))]))});
    return {points:coordinates.length,render({zoom=28000,pitch=29,bearing=-19,selected,night=false}={}){
        commandLog.length=0;marks.length=0;states.clear();env.darkAtlas=()=>night;
        if(selected)states.set('lines:'+selected,{selected:true});
        Object.assign(r,{center:[...atlas.stations[0].geometry.coordinates],scale:zoom,pitch,bearing});r.paint();
        return {bytes:JSON.stringify(commandLog),count:marks.length,unique:marks.filter(i=>i===2).length};
    }};
}

test('packed shared rail projects only once per painted Normal or Elevation frame with exactly the same Canvas commands',t=>{
    for(const city of ['bangkok','new-york'])for(const directory of ['Normal','Elevation']){
        const options={city,directory,width:390,height:740,withIndependent:true},subject=painting(options),reference=painting({...options,noReuse:true});
        for(const frame of [{},{zoom:74000,bearing:31,pitch:34,selected:1},{zoom:74000,bearing:-25,pitch:1,selected:2,night:true},{}]){
            const a=subject.render(frame),b=reference.render(frame);
            const extraBackings=directory==='Elevation'&&!frame.night?3-Number(Boolean(frame.selected)):0;
            assert.equal(b.count-a.count,(1+extraBackings)*subject.points,city+directory+JSON.stringify(frame));
            assert.equal(a.unique,subject.points,'distinct literal alignment gets its own full projection');
            assert.equal(a.bytes,b.bytes,'selection, swatch, casing, rail strokes, geometry and order must all match');
        }
        t.diagnostic(city+' '+directory+': '+subject.points+' fewer screen projections per actual packed physical+Express paint');
    }
});

test('a standalone route and equal-but-different coordinate arrays do not share projections',()=>{
    for(const city of ['bangkok','new-york'])for(const directory of ['Normal','Elevation'])for(const reference of ['none','cloned']){
        const options={city,directory,reference,width:1120,height:680};
        const a=painting(options),b=painting({...options,noReuse:true});
        for(const frame of [{zoom:18500,pitch:0,bearing:0},{zoom:100000,pitch:25,bearing:19,selected:reference==='none'?1:2}]){
            const actual=a.render(frame),old=b.render(frame);
            const paths=reference==='none'?1:2;
            const extraBackings=directory==='Elevation'?paths-Number(Boolean(frame.selected)):0;
            assert.equal(old.count-actual.count,extraBackings*a.points,
                'each daylight backing reuses its own route samples, not a different coordinate array');
            assert.equal(actual.bytes,old.bytes);
        }
    }
});

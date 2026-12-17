import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {schematicScaleForZoom,streetZoomForScale} from '../map-handoff.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const units={pixel:0,line:1,page:2};
const source=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
const renderer=ts.transpile([
    'const HOME=CITY.center,clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    'class SchematicMap{camera=new CityCamera();center=[...HOME];scale=CITY.scale;scaleMin=1700;scaleMax=370000;pitch=0;bearing=0;',
    'routeFitTerminals=null;motionTimer=0;motionUntil=0;draw(){}',
    'constructor(){this.canvas=canvas;',
    part("        this.canvas.addEventListener('wheel'","        this.canvas.addEventListener('pointerdown'"),'}',
    part('    private moving(){','    private observer:ResizeObserver'),
    part('    private relative(e:MouseEvent)','    private emit(event:'),
    part('    private resetView(){','    setCityBuildings(data:'),
    part('    private changeZoom(','    focusJourney():'),
    '}globalThis.map=new SchematicMap();',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function run(city,frame,anchorCoords,deltaMode,deltaY,zoomScale){
    const events=new Map(),timers=new Map(),reads=[];
    const canvas={clientWidth:frame.width,clientHeight:frame.height,getBoundingClientRect:()=>frame,
        addEventListener(name,fn,options){events.set(name,{fn,options});}};
    let preventCount=0,timer=0,now=100;
    const ctx={CITY:CITY_PROFILES[city],canvas,CityCamera,schematicScaleForZoom,streetZoomForScale,
        performance:{now:()=>now},window:{setTimeout(fn){timers.set(++timer,fn);return timer;},clearTimeout(n){timers.delete(n);}}};
    vm.runInNewContext(renderer,ctx);
    const map=ctx.map,offset=zoomScale===undefined ? .004 : .0001;
    map.jumpTo({center:[anchorCoords[0]-offset,anchorCoords[1]+offset/2],zoom:13.5,pitch:29,bearing:-17});
    if(zoomScale!==undefined)map.setSceneView({zoomScale});
    const clicked=map.project(anchorCoords),start=map.scale;
    assert.ok(clicked.x>0&&clicked.x<frame.width&&clicked.y>0&&clicked.y<frame.height);
    const wheel=events.get('wheel');assert.equal(wheel.options.passive,false);
    wheel.fn({get deltaMode(){reads.push('mode');return deltaMode;},get deltaY(){reads.push('value');return deltaY;},
        clientX:frame.left+clicked.x,clientY:frame.top+clicked.y,preventDefault(){preventCount++;}});
    assert.equal(preventCount,1);
    assert.equal(timers.size,1);assert.ok(map.motionUntil>now);
    now+=122;for(const f of timers.values())f();
    assert.equal(map.motionUntil,0);assert.equal(map.getPitch(),29);assert.equal(map.getBearing(),-17);
    const after=map.project(anchorCoords);
    assert.ok(Math.hypot(after.x-clicked.x,after.y-clicked.y)<1e-8,'the same real anchor stays under the wheel pointer');
    return {scale:map.scale,ratio:map.scale/start,center:{...map.getCenter()},reads};
}

const fixtures=[
    ['bangkok',blueCorridorLayout(),'Sam Yot',{left:17,top:40,width:390,height:740}],
    ['new-york',nycCorridorLayout(),'14 St-Union Sq',{left:38,top:22,width:1360,height:780}],
];
for(const [city,layout,name,frame] of fixtures)test(city+': signed line and pixel wheel input produce the same anchored zoom',()=>{
    const stop=layout.stations.find(s=>s.properties.name.includes(name));assert.ok(stop);
    for(const sign of [-1,1]){
        const pixel=run(city,frame,stop.geometry.coordinates,units.pixel,sign*120);
        const line=run(city,frame,stop.geometry.coordinates,units.line,sign*3);
        assert.ok(Math.abs(pixel.ratio-Math.exp(-sign*.18))<1e-12);
        assert.deepEqual(line,pixel);
        assert.deepEqual(line.reads,['mode','value']);
    }
});

test('page, missing and unknown wheel codes keep raw magnitude; line input still obeys both existing zoom clamps',()=>{
    const [city,layout,name,frame]=fixtures[0],coords=layout.stations.find(s=>s.properties.name.includes(name)).geometry.coordinates;
    for(const sign of [-1,1]){
        const pixel=run(city,frame,coords,units.pixel,sign*3);
        for(const unchanged of [units.page,undefined,-1,7,'1'])assert.deepEqual(run(city,frame,coords,unchanged,sign*3),pixel);
    }
    assert.equal(run(city,frame,coords,units.line,0).ratio,1);
    for(const [start,sign,limit] of [[369900,-1,370000],[1800,1,1700]]){
        const line=run(city,frame,coords,units.line,sign*3,start);
        assert.deepEqual(line,run(city,frame,coords,units.pixel,sign*120,start));
        assert.equal(line.scale,limit);
    }
});

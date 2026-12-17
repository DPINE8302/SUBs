import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {mapLabels,fittedTerminalBottom,stationLabelTarget} from '../schematic-label-layout.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
const source=read('schematic-map.ts');
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
assert.match(read('atlas-appearance.css'),/atlas-credit\{\s*left:7px;right:auto;top:calc\(max\(7px,env\(safe-area-inset-top\)\) \+ 50px\)/);
const code=ts.transpile([
    part('const MAP_LABEL_TOP=', 'type Feature'),part('const NYC_LABELS:', 'const RIVER:'),part('const LABELS:', 'const routeTints'),
    'class Simple {',part('    private consoleObstacles(', '    private paddedFitRect('),
    part('    private paintLabels(', '    remove(){'),'} globalThis.map=new Simple();',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const rect=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
const node=()=>({style:{values:new Map(),getPropertyValue(k){return this.values.get(k);},setProperty(k,v){this.values.set(k,v);}},
    dataset:{},append(){},remove(){},toggleAttribute(){}});
const cities={
    bangkok:{layout:blueCorridorLayout(),name:'BL30 Sam Yot',creditRight:81.6},
    'new-york':{layout:nycCorridorLayout(),name:'14 St-Union Sq',creditRight:74.8},
};
function fixture(city,{selected=false,hidden=false,compact=true,fitted=false,empty=false,top=57,anchor={x:77,y:92}}={}){
    const {layout,name,creditRight}=cities[city],stop=layout.stations.find(f=>f.properties.name===name),pos=stop.geometry.coordinates;
    const w=390,h=740,camera=new CityCamera(),profile=CITY_PROFILES[city];
    camera.update(pos,58000,profile.longitudeScale,25,-22,w,h);
    const target=camera.inverse(anchor),center=empty?[0,0]:pos.map((v,i)=>v+(v-target[i]));
    camera.update(center,58000,profile.longitudeScale,25,-22,w,h);
    // Width and line height measured on compact Metro Atlas. The current stylesheet anchors it at 57px.
    const frame=rect(0,0,w,h),controls=rect(339,57,383,245),credit=rect(7,top,creditRight,top+16.4);
    const ui={dataset:selected?{panel:'open',inspector:'station-details'}:{panel:'map'},querySelector(k){
        const r=k.includes('camera')?controls:k==='#map-inspector'?rect(8,422,382,636):k==='.transit-dock'?rect(0,640,w,680):null;
        return r?{getBoundingClientRect:()=>r}:null;
    }};
    let placed,obstacles,creditReads=0;
    const ctx={ACTIVE_CITY:city,fittedTerminalBottom,document:{createElement:node},mapLabels:(p,v,o,previous)=>{
        obstacles=o;return placed=mapLabels(p,v,o,previous);
    }};
    vm.runInNewContext(code,ctx);
    const map=ctx.map;
    Object.assign(map,{canvas:{getBoundingClientRect:()=>frame},host:{ownerDocument:{getElementById:()=>ui,defaultView:{innerWidth:compact?w:1120}}},
        getLayer:id=>id==='stations-points'?{id}:undefined,features:()=>layout.stations,project:p=>camera.project(p),
        state:(l,f)=>({selected:selected&&f.id===stop.id}),zoom:{getBoundingClientRect:()=>rect(0,0,0,0)},
        credit:{hidden,getBoundingClientRect:()=>{creditReads++;return credit;}},routeFitTerminals:fitted?{points:[pos]}:null,
        labels:new Map(),labelWidths:new Map(),labelOffsets:new Map(),labelLayer:node(),markers:new Map()});
    map.paintLabels({measureText:text=>({width:text.length*6.2})},w,h,false,[]);
    return {credit,pos,caption:placed.find(p=>p.text===name),creditReads,obstacles,stationTargets:map.stationLabelTargets,placed};
}

for(const city of Object.keys(cities))test(`${city}: compact regular and selected stop captions avoid visible attribution without moving their anchor`,()=>{
    for(const selected of [false,true]){
        const known=fixture(city,{selected,hidden:true}),current=fixture(city,{selected});
        assert.ok(overlap(known.caption.bounds,known.credit)>460);
        assert.equal(overlap(current.caption.bounds,current.credit),0);
        assert.equal(current.creditReads,1);assert.equal(known.creditReads,0);
        assert.deepEqual(current.caption.center,known.caption.center);
        assert.equal(Math.round(known.caption.bounds.top),63);assert.equal(Math.round(current.caption.bounds.top),101);
        const p=current.caption.at;
        assert.deepEqual(stationLabelTarget(p,current.stationTargets,'none').station,current.pos);
        assert.deepEqual(stationLabelTarget(p,current.stationTargets,'set-origin').station,current.pos);
        assert.equal(stationLabelTarget(p,current.stationTargets,'draw-track'),undefined);
        const old=known.caption.at;
        assert.equal(stationLabelTarget(old,current.stationTargets,'none'),undefined,'there is no leftover rectangular text target');
    }
});

test('unobstructed, hidden, empty, and non-compact regular captions retain their original geometry',()=>{
    const anchor={x:77,y:104};
    const notCovering=fixture('bangkok',{anchor});
    assert.deepEqual(notCovering.placed,fixture('bangkok',{anchor,hidden:true}).placed);
    const hidden=fixture('bangkok',{hidden:true});assert.equal(hidden.creditReads,0);
    const lateMap=fixture('bangkok',{empty:true});assert.equal(lateMap.placed.length,0);assert.equal(lateMap.creditReads,0);
    const desktop=fixture('bangkok',{compact:false});assert.equal(desktop.creditReads,0);assert.deepEqual(desktop.placed,hidden.placed);
    const below=fixture('bangkok',{top:700});assert.deepEqual(below.placed,hidden.placed);
});

test('existing fitted credit spacing remains unchanged even on a wide host',()=>{
    const f=fixture('new-york',{fitted:true,compact:false});
    assert.equal(f.creditReads,1);
    assert.ok(f.obstacles.some(r=>r.left===f.credit.left+3&&r.top===f.credit.top+2&&r.right===f.credit.right-3&&r.bottom===f.credit.bottom-2));
    assert.equal(overlap(f.caption.bounds,f.credit),0);
});

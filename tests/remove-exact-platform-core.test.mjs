import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {corridorMetrics,corridorHitRadius,trackPath,speedParent,speedPath,
    STATION_DOT_CORE_RADIUS,paintPlatform,platformFootprint} from '../city-track-render.ts';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=ts.createSourceFile('index.tsx',read('index.tsx'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const renderer=ts.createSourceFile('schematic-map.ts',read('schematic-map.ts'),ts.ScriptTarget.Latest,true);
const cls=renderer.statements.find(s=>ts.isClassDeclaration(s)&&s.name.text==='SchematicMap');
const byName=(members,name)=>{const n=members.find(x=>x.name?.getText()===name);assert.ok(n,name);return n.getText();};
const city=CITY_PROFILES.bangkok;
const code=ts.transpile([
    'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    byName(renderer.statements,'segment'),
    'class SchematicMap{constructor(){this.camera=camera;this.canvas=canvas;this.scale=sample.scale;this.pickingPointer=sample.pointer;this.headingIndex=headings;this.speedParents=parents;this.sources=sources;this.layers=layers;}',
    'getLayer(id){return this.layers.get(id);}getCanvas(){return canvas;}state(){return sample.stationSelected?{selected:true}:{};}',
    ...['features','project','displayedStationHeading','renderedStationCoreAt','queryRenderedFeatures'].map(n=>byName(cls.members,n)),
    '}',
    'const map=new SchematicMap();if(sample.native)map.renderedStationCoreAt=undefined;',
    ...['removableMapHit','onMapClick','onMapMouseMove'].map(n=>byName(app.statements,n)),
    'globalThis.probe={map,removableMapHit,onMapClick,onMapMouseMove};'
].join('\n'),{target:ts.ScriptTarget.ES2022});
const wdesktop={w:1120,h:680,scale:13000,pointer:'mouse'},wmobile={w:390,h:760,scale:28000,pointer:'touch'};
const defaultSample={...wmobile,bearing:0,pitch:0,view:'normal',stations:true,tracks:true};
function board(options={}){
    const sample={...defaultSample,...options},layout=blueCorridorLayout(),lines={features:layout.lines},stations={features:layout.stations};
    const local=lines.features[0],shared=structuredClone(local),geom=local.geometry.coordinates;
    shared.id=2;Object.assign(shared.properties,{id:2,sharedWith:1,fleet:2,interval:0});lines.features.push(shared);
    const stop=stations.features[0],anchor=stop.geometry.coordinates;
    assert.equal(stop.properties.name,'BL28 Hua Lamphong');
    assert.deepEqual(anchor,geom[0]);
    const camera=new CityCamera();
    camera.update(anchor,sample.scale,city.longitudeScale,sample.pitch,sample.bearing,sample.w,sample.h);
    const headings=new Map(),parents=new Map();for(const f of lines.features){
        const v=f.geometry.coordinates;parents.set(String(f.id),speedParent(v,f.properties.trackCount,!!f.properties.sharedWith));
        for(let i=0;i<v.length;i++){
            const a=v[Math.max(0,i-1)],b=v[Math.min(v.length-1,i+1)];
            headings.set(v[i].map(n=>n.toFixed(5)).join(','),Math.atan2((b[0]-a[0])*city.longitudeScale,b[1]-a[1]));
        }
    }
    const layers=new Map(),sources=new Map([['lines',{data:lines}],['stations',{data:stations}],['lines-speed',{data:{features:lines.features.map(f=>({
      id:f.id+':0',geometry:f.geometry,properties:{lineId:f.id}}))}}]]);
    const active={normal:'lines-main',depth:'lines-depth',speed:'lines-speed'}[sample.view];
    for(const id of ['lines-main','lines-depth','lines-speed','stations-points']){
        const source=id==='stations-points'?'stations':id==='lines-speed'?'lines-speed':'lines';
        const visible=id===active&&sample.tracks||id==='stations-points'&&sample.stations;
        layers.set(id,{source,layout:{visibility:visible?'visible':'none'}});
    }
    const canvas={clientWidth:sample.w,clientHeight:sample.h,style:{}},effects=[];
    const push=(source,data)=>effects.push([source,data.features.map(s=>s.properties.id)]);
    const ctx={CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,sample,camera,headings,parents,layers,sources,lines,stations,CITY:city,NYC_MODE:false,DEG_M,canvas,
        corridorMetrics,corridorHitRadius,trackPath,speedPath,STATION_DOT_CORE_RADIUS,platformFootprint,
        tracksToggle:{checked:sample.tracks},stationsToggle:{checked:sample.stations},mode:'delete',
        updateDataSource:push,updateSimulationNetwork(){effects.push(['network',lines.features.length,stations.features.length]);}};
    vm.runInNewContext(code,ctx);
    const {map,onMapMouseMove,onMapClick,removableMapHit}=ctx.probe;
    const event=point=>{const [lng,lat]=camera.inverse(point);return {point,lngLat:{lng,lat}};};
    const center=camera.project(anchor);
    return {map,effects,center,camera,geom,anchor,lines,stations,sample,active,headings,layers,stop,
      hover(p){onMapMouseMove(event(p));return canvas.style.cursor;},click(p){onMapClick(event(p));},
      hit(p){return json(removableMapHit(p));},raw(p){return Array.from(map.queryRenderedFeatures(p,{layers:[active,'stations-points']}));}};
}
const json=v=>v?JSON.parse(JSON.stringify(v)):v;
const offset=(c,x,y)=>({x:c.x+x,y:c.y+y});
function captureDeck(f){
    const fills=[];let path=[];
    const ctx={beginPath(){path=[];},closePath(){},moveTo(x,y){path.push({x,y});},lineTo(x,y){path.push({x,y});},
        fill(){fills.push(path);},stroke(){}};
    const heading=f.headings.get(f.anchor.map(n=>n.toFixed(5)).join(','));
    assert.equal(paintPlatform(ctx,f.camera,f.anchor,heading,false,!!f.sample.stationSelected,f.stop.properties.platformLengthM),true);
    return fills.at(-1);
}
const inside=(p,path)=>{
    const sides=path.map((a,i)=>{const b=path[(i+1)%path.length];return Math.sign((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x));});
    return sides.every(x=>x>0)||sides.every(x=>x<0);
};
const core=(p,c)=>Math.hypot(p.x-c.x,p.y-c.y)<STATION_DOT_CORE_RADIUS;
const ids=a=>a.features.map(f=>f.properties.id);

test('actual shared Bangkok terminal tap removes the visible stop, not the two overlapping services',()=>{
 for(const sample of [wdesktop,wmobile]){
   const f=board(sample),ground=f.raw(f.center);
   assert.deepEqual(ground.slice(0,2).map(x=>[x.source,x.properties.id,x.distance]),[['lines',1,0],['stations',1,0]]);
   assert.equal(ground[2].properties.id,2);assert.ok(Math.abs(ground[2].distance-7.2)<1e-7);
   assert.equal(f.map.renderedStationCoreAt(f.center),1);
   assert.deepEqual(f.hit(f.center),{source:'stations',id:1});
   assert.equal(f.hover(f.center),'pointer');f.click(f.center);
   assert.deepEqual(ids(f.lines),[1,2]);assert.deepEqual(ids(f.stations),[2,3,4,5,6]);
   assert.deepEqual(f.effects,[['stations',[2,3,4,5,6]],['network',2,5]]);
 }
});

test('Remove protects only painted dot fill or exact projected top deck, not wide touch/mouse station halo',()=>{
 for(const s of [wdesktop,wmobile,{...wmobile,bearing:19,pitch:42},{...wdesktop,stationSelected:true}]){
   const f=board(s),useDeck=f.sample.scale>=18000||f.sample.stationSelected;
   const poly=useDeck?captureDeck(f):null;
   if(poly){
      const heading=f.headings.get(f.anchor.map(n=>n.toFixed(5)).join(','));
      assert.deepEqual(poly,platformFootprint(f.camera,f.anchor,heading,!!f.sample.stationSelected,f.stop.properties.platformLengthM).top);
   }
   let testedInside=0,railOutside=0;
   for(let x=-21;x<=21;x+=.5)for(let y=-21;y<=21;y+=.5){
      const p=offset(f.center,x,y),inCore=poly?inside(p,poly):core(p,f.center);
      if(inCore){
         assert.equal(f.map.renderedStationCoreAt(p),1);testedInside++;
         assert.deepEqual(f.hit(p),{source:'stations',id:1});
      }else if(Number.isInteger(x)&&Number.isInteger(y)){
         const raw=f.raw(p),first=raw[0];
         if(first?.source!=='lines'||first.properties.id!==1||!raw.some(h=>h.source==='stations'))continue;
         // Boundary points are deliberately excluded from the dot lattice witness.
         if(!poly&&Math.abs(Math.hypot(x,y)-STATION_DOT_CORE_RADIUS)<1e-7)continue;
         assert.equal(f.map.renderedStationCoreAt(p),undefined);
         assert.deepEqual(f.hit(p),{source:'lines',id:1});railOutside++;
      }
   }
   console.info('visible core witness',{scale:f.sample.scale,pitch:f.sample.pitch,bearing:f.sample.bearing,selected:!!f.sample.stationSelected,testedInside,railOutside});
   assert.ok(testedInside>=(f.sample.stationSelected?100:210)&&railOutside>=40);
 }
});

test('hidden station, Tracks off, ordinary rail/draft no-op and no Simple capability retain stock semantics',()=>{
 const hidden=board({stations:false});assert.equal(hidden.map.renderedStationCoreAt(hidden.center),undefined);
 hidden.click(hidden.center);assert.deepEqual(ids(hidden.lines),[]);assert.equal(hidden.stations.features.length,6);
 const street=board({native:true});street.click(street.center);assert.deepEqual(ids(street.lines),[]);assert.equal(street.stations.features.length,6);
 const tracksOff=board({tracks:false});tracksOff.click(tracksOff.center);
 assert.deepEqual(ids(tracksOff.lines),[1,2]);assert.equal(tracksOff.stations.features.length,5);
 for(const view of ['normal','depth','speed']){
  const f=board({view});f.click(f.center);assert.equal(f.lines.features.length,2,view);
  const rail=f.camera.project(f.geom[48]),quiet={x:9,y:98};
  assert.equal(f.hit(quiet),undefined);assert.equal(f.hover(quiet),'');f.click(quiet);
  assert.equal(f.effects.length,2);
  assert.deepEqual(f.hit(rail),{source:'lines',id:1});assert.equal(f.hover(rail),'pointer');f.click(rail);
  assert.deepEqual(ids(f.lines),[]);assert.deepEqual(f.effects.at(-1),['network',0,5]);
 }
});

test('a projected deck crossing the viewport whose station painter culls cannot replace a visible rail hit',()=>{
 const f=board({scale:370000}),pan=f.camera.inverse({x:-60,y:380});
 f.camera.update(pan,370000,city.longitudeScale,0,0,f.sample.w,f.sample.h);
 const out=f.camera.project(f.anchor),tap={x:349.61565,y:335.3109};
 assert.ok(Math.abs(out.x-450)<.01&&Math.abs(out.y-380)<.01);
 assert.ok(out.x>f.sample.w+40,'the existing painter omits this ground station center');
 assert.ok(inside(tap,captureDeck(f)),'the deck projection alone would cover the tap');
 const hits=f.raw(tap);assert.equal(hits[0].source,'lines');assert.equal(hits[0].properties.id,1);
 assert.ok(hits.some(x=>x.source==='stations'),'broad picking also overlaps the offscreen platform');
 assert.equal(f.map.renderedStationCoreAt(tap),undefined);
 assert.deepEqual(f.hit(tap),{source:'lines',id:1});f.click(tap);
 assert.deepEqual(ids(f.lines),[]);assert.equal(f.stations.features.length,6);
});

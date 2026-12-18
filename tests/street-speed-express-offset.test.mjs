import test from 'node:test';
import assert from 'node:assert/strict';
import {isPersistableExpressParentId} from '../scenario-storage.ts';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import Point from '@mapbox/point-geometry';
import maplibre from 'maplibre-gl';
import {latest,createExpression} from '@maplibre/maplibre-gl-style-spec';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {connectedStopCount} from '../shared-service.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {trackSpeedColor} from '../track-speed-style.ts';
import {TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR} from '../track-elevation.ts';
const raw=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const read=f=>readFileSync(new URL('../node_modules/maplibre-gl/src/'+f,import.meta.url),'utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=(b?s.indexOf(b,i+a.length):s.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const vendor=ts.transpile([
 cut(read('style/query_utils.ts'),'export function offsetLine').replace('export ',''),
 cut(read('util/intersection_tests.ts'),'function polygonIntersectsBufferedMultiLine(','// point in polygon ray casting algorithm'),
 read('style/style_layer/line_style_layer.ts').slice(read('style/style_layer/line_style_layer.ts').indexOf('function getLineWidth(')),
 'function polygonContainsPoint(){throw Error("point query expected")};',
 'const isCounterClockwise=()=>{throw Error("point query expected")};',
 'function queryIntersectsFeature(', cut(read('style/style_layer/line_style_layer.ts'),'        queryGeometry: Array<Point>,','    isTileClipped()').trimEnd(),
 'globalThis.offsetLine=offsetLine;globalThis.queryIntersectsFeature=queryIntersectsFeature;',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const native={Point,translate:p=>p};vm.runInNewContext(vendor,native);

function getPaint(marker,following){
 const capture={TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,map:{addLayer(l){capture.style=l.paint;}}};
 vm.runInNewContext(cut(raw,marker,following),capture);
 return capture.style;
}
const main=getPaint("map.addLayer({\n        id: 'lines-main'","    map.addLayer({\n        id: 'lines-depth'");
const speed=getPaint("map.addLayer({id:'lines-speed',type:","    map.addLayer({\n        id: 'station-queues'");
const stage=ts.transpile([
 'let nextLineId=4;',
 cut(raw,'function createExpress(','function removeExpress('),
 cut(raw,'function refreshTrackSpeeds(){','function renderTrackLegend('),
 cut(raw,'function removableMapHit(','type InspectMapHit'),
 'globalThis.p={createExpress,refreshTrackSpeeds,removableMapHit};'
].join('\n'),{target:ts.ScriptTarget.ES2022});
const cfg=(style,key,feature)=>{
 const ex=createExpression(style[key]??latest.paint_line[key].default,latest.paint_line[key]);assert.equal(ex.result,'success',JSON.stringify(ex.errors));return ex.value.evaluate({zoom:13.6},feature);
};
const mercator=([lng,lat])=>maplibre.MercatorCoordinate.fromLngLat([lng,lat]);
const noop=()=>{};
const depth=getPaint("map.addLayer({\n        id: 'lines-depth'","    map.addLayer({id:'lines-speed',type:");
for(const [city,layout] of [['bangkok',blueCorridorLayout()],['new-york',nycCorridorLayout()]])test(city+' differentiates a real Express service from its home track in the native Speed query',()=>{
 const form={lines:{features:layout.lines},stations:{features:layout.stations},connectedStopCount,isPersistableExpressParentId,trackSpeedColor,SERVICE_SPEED,
    RUSH_MODE:false,CAREER_MODE:false,isPlaying:false,setSelectedLine:noop,speedToggle:{checked:true},tracksToggle:{checked:true},stationsToggle:{checked:false},
    updateDataSource(i,d){if(i==='lines-speed')forms=d.features;},updateSimulationNetwork:noop,
    map:{getSource:()=>({}),getLayer:id=>id==='lines-speed'?{}:null}};
 let forms;
 vm.runInNewContext(stage,form);
 form.p.createExpress(form.lines.features[0]);
 const canonical=JSON.stringify(form.lines);
 form.p.refreshTrackSpeeds();
 const [base,express]=forms;assert.equal(forms.length,2);assert.equal(express.properties.lineId,4);
 assert.deepEqual(express.geometry.coordinates,base.geometry.coordinates);
 assert.deepEqual(express.geometry.coordinates,layout.lines[0].geometry.coordinates);
 assert.deepEqual(form.lines.features.map(f=>cfg(main,'line-offset',f)),[0,4]);
 assert.deepEqual(form.lines.features.map(f=>cfg(depth,'line-offset',f)),[0,0]);
 assert.deepEqual(Array.from(forms,f=>cfg(speed,'line-width',f)),[3,3]);
 assert.equal(cfg(speed,'line-color',base).toString(),cfg(speed,'line-color',express).toString());
 assert.deepEqual(Array.from(forms,f=>cfg(speed,'line-offset',f)),[0,4]);
 assert.equal(cfg(speed,'line-offset',{properties:{}}),0);
 assert.equal(JSON.stringify(form.lines),canonical,'diagnostic source refresh does not change the canonical network');

 const view=mercator(base.geometry.coordinates[Math.floor(base.geometry.coordinates.length/2)]);
 const scale=512*Math.pow(2,13.6);
 const line=base.geometry.coordinates.map(p=>{const m=mercator(p);return new Point(195+(m.x-view.x)*scale,370+(m.y-view.y)*scale);});
 const shifted=native.offsetLine([line],4)[0];
 const query=(point,feature)=>native.queryIntersectsFeature.call({
     paint:{get(k){return {evaluate:()=>cfg(speed,k,feature)};}},
 },[point],feature,{},[line],13.6,{angle:0},1);
 const hit=point=>{
     form.map.queryRenderedFeatures=()=>forms.filter(f=>query(point,f)).map(f=>({...f,source:'lines-speed'}));
     return form.p.removableMapHit(point)?.id;
 };
 const midpoint=(a,b)=>new Point((a.x+b.x)/2,(a.y+b.y)/2);
 let sampleCount=0;
 for(let i=1;i<line.length;i++){
     if(line[i].dist(line[i-1])<12)continue;
     const local=midpoint(line[i-1],line[i]),shared=midpoint(shifted[i-1],shifted[i]);
     if(local.x<35||local.x>350||local.y<90||local.y>630)continue;
     if(hit(local)===1&&hit(shared)===4)sampleCount++;
 }
 assert.ok(sampleCount>=2,'multiple real projected sections have separately identifiable base and Express line cores');
 assert.equal(JSON.stringify(form.lines),canonical,'the query test never mutates or removes any track');
});

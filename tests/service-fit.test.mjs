import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {serviceBounds,serviceFitGeometry,serviceFitInsets} from '../service-fit.ts';
import {CityCamera,fitGroundBox,fitGroundPoints} from '../city-camera.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
const route=(id,coordinates)=>({id,geometry:{coordinates}});
const tracks=[route('L',[[-74,40.7],[-73.94,40.72]]),route('6',[[-73.98,40.73],[-73.96,40.79]])];
test('selecting the 6 does not use the first route or include its other town bounds',()=>{
 assert.deepEqual(serviceBounds(tracks,'6'),{west:-73.98,south:40.73,east:-73.96,north:40.79,features:1});
 assert.deepEqual(serviceBounds(tracks,null),{west:-74,south:40.7,east:-73.94,north:40.79,features:2});
 assert.equal(serviceBounds([tracks[1]],'L'),null);
 assert.equal(serviceBounds([],null),null);
});
test('desktop side panel and phone bottom sheet reserve their actual covered regions',()=>{
 const desktop={left:0,top:0,right:1363,bottom:936,width:1363,height:936};
 assert.deepEqual(serviceFitInsets(desktop,{left:9,top:9,right:335,bottom:749,width:326,height:740}),{top:62,right:56,bottom:48,left:353});
 const phone={left:0,top:0,right:390,bottom:844,width:390,height:844};
 assert.deepEqual(serviceFitInsets(phone,{left:8,top:420,right:382,bottom:740,width:374,height:320}),{top:62,right:56,bottom:442,left:28});
 assert.equal(serviceFitInsets(phone,{left:8,top:90,right:382,bottom:740,width:374,height:650}),null);
});

test('service geometry includes only actual usable vertices, and never fills the space between routes',()=>{
 const bad=route('bad',[[0,0],[0,0],[NaN,10],[181,20]]),curved=route('Q',[[-74,40.748],[-73.98,40.733],[-73.978,40.69]]);
 const actual=serviceFitGeometry([bad,curved,...tracks],'Q');
 assert.deepEqual(actual.points,curved.geometry.coordinates);
 assert.strictEqual(actual.points[1],curved.geometry.coordinates[1]);
 assert.equal(serviceFitGeometry([bad],null),null);
 assert.deepEqual(serviceFitGeometry([bad,...tracks],null).points,tracks.flatMap(line=>line.geometry.coordinates));
});

test('the actual MTA Q fits the 320×223 rotated map at the real zoom floor when its cardinal box cannot',()=>{
 const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
 const layout=buildQProposal(pack,17,3).layout;
 const fitted=compareRouteGeometry(layout.lines,3,.78,0,15);
 assert.equal(fitted.points.length,174);
 assert.equal(fitted.box,null);
 assert.ok(fitted.path.zoomScale>1850&&fitted.path.zoomScale<1880);
 assert.ok(fitted.projected.every(p=>p.x>=28&&p.x<=264&&p.y>=62&&p.y<=175));
});

test('the real Bangkok Blue Line occupies over 30% more camera scale without crossing the same tilted viewport insets',()=>{
 const fitted=compareRouteGeometry(blueCorridorLayout().lines,1,1,49,150);
 assert.equal(fitted.points.length,90);
 assert.ok(fitted.path.zoomScale/fitted.box.zoomScale>1.30);
 assert.ok(fitted.projected.every(p=>p.x>=28&&p.x<=264&&p.y>=62&&p.y<=175));
});

function compareRouteGeometry(lines,id,longitudeScale,pitch,bearing){
 const {bounds:g,points}=serviceFitGeometry(lines,id),c=new CityCamera();
 c.update(points[0],12200,longitudeScale,pitch,bearing,320,223);
 const rect={left:28,top:62,right:264,bottom:175};
 const box=fitGroundBox(c,[g.west,g.south,g.east,g.north],rect,1700,125000);
 const path=fitGroundPoints(c,points,rect,1700,125000);
 assert.ok(path);
 c.update(path.center,path.zoomScale,longitudeScale,pitch,bearing,320,223);
 return {box,path,points,projected:points.map(p=>c.project(p))};
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {CityCamera} from '../city-camera.ts';
for(const [pitch,bearing] of [[0,0],[0,90],[48,-24],[59,178]]){
 test('screen picks round trip at pitch '+pitch+' bearing '+bearing,()=>{
  const c=new CityCamera();c.update([-74.009,40.707],36500,.76,pitch,bearing,1440,900);
  for(const p of [{x:25,y:10},{x:1100,y:799},{x:720,y:410},{x:120,y:755}]){
   const lnglat=c.inverse(p),again=c.project(lnglat);assert.ok(Math.hypot(p.x-again.x,p.y-again.y)<1e-7);
   const b=c.bounds();assert.ok(lnglat[0]>=b[0]&&lnglat[1]>=b[1]&&lnglat[0]<=b[2]&&lnglat[1]<=b[3]);
  }
 });
}
test('measured roof height and near/far distance independently move roofs',()=>{
 const c=new CityCamera();c.update([-74.009,40.707],67000,.76,49,20,1280,800);
 const ground=c.project([-74.008,40.707]),top=c.project([-74.008,40.707],160);
 assert.ok(ground.y-top.y>55);assert.ok(Math.abs(ground.x-top.x)>.2);
 const front=c.inverse({x:640,y:680}),back=c.inverse({x:640,y:100});
 assert.ok(Math.abs(c.project(front,40).y-c.project(front).y-(c.project(back,40).y-c.project(back).y))>1);
});

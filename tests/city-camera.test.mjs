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

test('clear camera region excludes sheet and tools instead of fitting behind them',async()=>{
 const {clearGroundRect}=await import('../city-camera.ts');
 const view={left:19,top:56,right:371,bottom:718};
 const panel={left:8,top:410,right:382,bottom:720},tools={left:338,top:230,right:382,bottom:425};
 const r=clearGroundRect(view,[panel,tools]);
 assert.deepEqual(r,{left:19,top:56,right:338,bottom:410});
 assert.equal(clearGroundRect(view,[{left:-1,top:-1,right:450,bottom:900}]),null);
});

test('all real trip points fit an inset map at phone and desktop including pitched, rotated views',async()=>{
 const {fitGroundPoints}=await import('../city-camera.ts');
 const cities=[
  {origin:[100.528,13.737],s:1,points:[[100.478,13.724],[100.511,13.741],[100.529,13.736],[100.531,13.732]]},
  {origin:[-73.992,40.735],s:.78,points:[[-74.002,40.739],[-73.99,40.735],[-73.981,40.731],[-73.956,40.717]]}
 ];
 for(const city of cities)for(const [w,h,rect] of [[320,730,{left:28,top:65,right:278,bottom:355}],[390,820,{left:37,top:74,right:320,bottom:486}],[1363,936,{left:330,top:83,right:1288,bottom:816}]]){
  for(const [pitch,bearing] of [[0,0],[30,90],[45,-19],[59,152]]){
   const c=new CityCamera();c.update(city.origin,10000,city.s,pitch,bearing,w,h);
   const fit=fitGroundPoints(c,city.points,rect,1700,125000);assert.ok(fit);
   c.update(fit.center,fit.zoomScale,city.s,pitch,bearing,w,h);
   for(const loc of city.points){
    const p=c.project(loc);
    assert.ok(p.x>=rect.left-.001&&p.x<=rect.right+.001&&p.y>=rect.top-.001&&p.y<=rect.bottom+.001,JSON.stringify({city,w,pitch,bearing,p,rect}));
   }
   if(fit.zoomScale<124999)assert.equal(fitGroundPoints(c,city.points,rect,fit.zoomScale*1.001,fit.zoomScale*1.001),null);
  }
 }
});

test('complete bundled Bangkok Blue and New York L tracks both fit typical mobile planner openings',async()=>{
 const {fitGroundPoints}=await import('../city-camera.ts');
 const bkk=(await import('../assets/bangkok-blue-corridor.json',{with:{type:'json'}})).default.track;
 const nyc=(await import('../assets/cities/NYC/nyc-l-14st-bedford.json',{with:{type:'json'}})).default.track;
 for(const [points,longitudeScale] of [[bkk,1],[nyc,.78]])for(const [w,pitch,bearing] of [[320,0,0],[390,45,-19],[390,59,142]]){
    const camera=new CityCamera(),rect={left:38,right:w-63,top:71,bottom:407};
    camera.update(points[0],20000,longitudeScale,pitch,bearing,w,820);
    const fit=fitGroundPoints(camera,points,rect,1700,125000);assert.ok(fit);
    camera.update(fit.center,fit.zoomScale,longitudeScale,pitch,bearing,w,820);
    for(const loc of points){
        const p=camera.project(loc);assert.ok(p.x>=rect.left-.001&&p.x<=rect.right+.001&&p.y>=rect.top-.001&&p.y<=rect.bottom+.001);
    }
 }
});

test('fitting the real NYC 6 beside an inspector cannot clip after an asymmetric perspective translation',async()=>{
 const {fitGroundBox}=await import('../city-camera.ts');
 const points=(await import('../assets/cities/NYC/nyc-6-grand-central-brooklyn-bridge.json',{with:{type:'json'}})).default.track;
 const west=Math.min(...points.map(p=>p[0])),east=Math.max(...points.map(p=>p[0]));
 const south=Math.min(...points.map(p=>p[1])),north=Math.max(...points.map(p=>p[1]));
 const corners=[[west,south],[west,north],[east,south],[east,north]],mid=[(west+east)/2,(south+north)/2];
 for(const [w,h,bearing,rect,minOldClip] of [[1363,936,36,{left:310,right:1307,top:62,bottom:888},83],[320,415,-19,{left:28,right:264,top:62,bottom:295},8.4]]){
    const c=new CityCamera(),pitch=49;
    // Reproduce the legacy centred fit followed by a screen shift.
    let lo=1700,hi=125000;
    for(let i=0;i<14;i++){
        const scale=(lo+hi)/2;c.update(mid,scale,.78,pitch,bearing,w,h);
        const projected=corners.map(p=>c.project(p));
        const span=k=>Math.max(...projected.map(x=>x[k]))-Math.min(...projected.map(x=>x[k]));
        if(span('x')<=rect.right-rect.left&&span('y')<=rect.bottom-rect.top)lo=scale;else hi=scale;
    }
    c.update(mid,lo,.78,pitch,bearing,w,h);
    const shift=c.inverse({x:(rect.left+rect.right)/2,y:(rect.top+rect.bottom)/2});
    c.update([2*mid[0]-shift[0],2*mid[1]-shift[1]],lo,.78,pitch,bearing,w,h);
    const clip=()=>Math.max(...points.map(loc=>{const p=c.project(loc);return Math.max(rect.left-p.x,p.x-rect.right,rect.top-p.y,p.y-rect.bottom,0);}));
    assert.ok(clip()>minOldClip,clip());
    const revised=fitGroundBox(c,[west,south,east,north],rect,1700,125000);assert.ok(revised);
    c.update(revised.center,revised.zoomScale,.78,pitch,bearing,w,h);
    assert.ok(clip()<.001,clip());
    const bounded=fitGroundBox(c,[west,south,east,north],rect,1700,6500);assert.ok(bounded&&bounded.zoomScale<=6500);
 }
});

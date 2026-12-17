import assert from 'node:assert/strict';
import test from 'node:test';
import {fittedTerminalBottom,mapLabels,stationLabelTarget} from '../schematic-label-layout.ts';
import {corridorMetrics,corridorHitRadius,trackPath,paintCorridor,DETAILED_TRACK_SCALE} from '../city-track-render.ts';
import {CityCamera} from '../city-camera.ts';
const viewport={left:9,top:62,right:366,bottom:560};
const item=(key,x,y,width=84,priority=50,kind='station-label')=>({key,text:key,center:{x,y},width,height:20,priority,kind});
const intersects=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;

test('label rectangles do not overlap or cross the viewport edge on a 375 px map',()=>{
 const obstacles=[{left:10,right:54,top:70,bottom:208},{left:220,right:310,top:300,bottom:324}];
 const points=Array.from({length:80},(_,i)=>item('Station '+i,22+(i*29)%335,80+(i*71)%460,42+(i*17)%90));
 points.push(item('priority station',155,255,102,90),item('CHAO PHRAYA',159,258,58,28,'river-label'));
 const result=mapLabels(points,viewport,obstacles);
 assert.ok(result.length>12);assert.equal(result[0].key,'priority station');
 for(const [i,p] of result.entries()){
  const b=p.bounds;
  assert.ok(b.left>=viewport.left&&b.right<=viewport.right&&b.top>=viewport.top&&b.bottom<=viewport.bottom,p.key);
  assert.ok(!result.slice(i+1).some(q=>intersects(b,q.bounds)),p.key);
  assert.ok(!obstacles.some(o=>intersects(o,b)),p.key);
 }
});
test('selected stop wins placement; existing placement is retained while it still fits',()=>{
 const pin=item('Selected',195,190,84,90), district=item('OLD TOWN',195,171,74,25,'district-label');
 const first=mapLabels([district,pin],viewport);
 assert.equal(first[0].offsetIndex,0);assert.equal(first.length,1);
 const recalled=mapLabels([district,pin],viewport,[],new Map([['Selected',1]]));
 assert.equal(recalled[0].offsetIndex,1);assert.equal(recalled.length,2);
});
test('civic labels cannot be pulled on-map if their actual anchor is out of view',()=>{
 const result=mapLabels([item('New York',3,220,50,25,'district-label'),item('East River',360,420,70,28,'river-label'),
  item('A stop by the edge',357,200,98)],viewport);
 assert.deepEqual(result.map(p=>p.key),['A stop by the edge']);
 assert.equal(result[0].offsetIndex,3);
});
test('centerline and tolerance cover every rendered colour band/rail at all track counts',()=>{
 const camera=new CityCamera();const coords=[[-73.9810,40.73],[-73.9790,40.73]];
 for(const scale of [6300,12200,85000,370000])for(const n of ['single','parallel','quad',3])for(const shared of [false,true]){
  camera.update([-73.98,40.73],scale,.78,0,0,375,670);
  const m=corridorMetrics(scale,n,shared),center=trackPath(camera,coords,m.center);
  assert.equal(m.center>0,shared);assert.ok(corridorHitRadius(m,true)>corridorHitRadius(m,false));
  for(let rail=0;rail<m.paintTracks;rail++){
   const edge=trackPath(camera,coords,m.center+(rail-(m.paintTracks-1)/2)*m.step);
   assert.ok(Math.abs(center[0].y-edge[0].y)+m.size/2<=corridorHitRadius(m,false));
  }
 }
});
test('same four-track geometry paints 2 strokes at overview, 5 in detail; express is always a distinct ribbon',()=>{
 const camera=new CityCamera(),path=[[100.52,13.750],[100.536,13.758]];
 for(const [scale,expected] of [[6300,2],[12200,2],[DETAILED_TRACK_SCALE-1,2],[DETAILED_TRACK_SCALE,5],[240000,5]]){
   camera.update([100.53,13.75],scale,1,45,-22,390,700);
   const ctx={painted:0,beginPath(){},lineTo(){},moveTo(){},stroke(){this.painted++}};
   paintCorridor(ctx,camera,path,'#CC5620','quad',false,false,true);
   assert.equal(ctx.painted,expected);
   const base=corridorMetrics(scale,'quad',false),express=corridorMetrics(scale,'quad',true);
   assert.ok(express.center-express.halfWidth>=base.halfWidth+1.99);
   paintCorridor(ctx,camera,path,'#EC3683','quad',true,false,true);
   assert.equal(ctx.painted-expected,2);
 }
});

test('built stop labels return the exact recorded coordinates for inspecting and planning; editing is unchanged',()=>{
 const target={bounds:{left:99,top:95,right:251,bottom:115},anchor:{x:175,y:133},station:[100.5198438,13.7361029]};
 const edge={x:245,y:105}; // 75 px from the symbol: far outside normal click proximity
 for(const tool of ['none','set-origin','set-destination'])assert.strictEqual(stationLabelTarget(edge,[target],tool).station,target.station);
 assert.equal(stationLabelTarget({x:251.1,y:105},[target],'none'),undefined);
 for(const tool of ['place-station','draw-track','delete',undefined])
   assert.equal(stationLabelTarget(edge,[target],tool),undefined,tool);
});
test('a selected detailed quad corridor projects each vertex once without changing drawn rail or picker coordinates',()=>{
 const camera=new CityCamera(),coords=Array.from({length:120},(_,i)=>[-74.01+.00015*i,40.713+Math.sin(i/12)*.004]);
 camera.update([-74.001,40.715],95000,.78,45,-12,390,820);
 const baseProject=camera.project.bind(camera);let calls=0;
 camera.project=(...args)=>{calls++;return baseProject(...args);};
 const traces=[],ctx={current:[],beginPath(){this.current=[]},moveTo(x,y){this.current.push([x,y])},lineTo(x,y){this.current.push([x,y])},stroke(){traces.push(this.current)}};
 paintCorridor(ctx,camera,coords,'#007B6B','quad',false,true,true);
 assert.equal(traces.length,6);
 assert.equal(calls,120); // previously 720: 120 points × 6 traces
 const m=corridorMetrics(camera.s,'quad',false);
 for(let i=0;i<m.paintTracks;i++){
   const pick=trackPath(camera,coords,m.center+(i-(m.paintTracks-1)*.5)*m.step).map(p=>[p.x,p.y]);
   assert.deepEqual(traces[i+2],pick);
 }
});

test('selected route has a visible double edge at overview and close-up in day and night without more rail traces',()=>{
 const cam=new CityCamera(),path=[[100.52,13.75],[100.54,13.76]];
 const L=color=>{const [r,g,b]=color.slice(1,7).match(/../g).map(t=>parseInt(t,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
 for(const night of [false,true])for(const scale of [6300,74000]){
    cam.update([100.53,13.755],scale,1,39,-17,320,740);
    const strokes=[],ctx={beginPath(){},lineTo(){},moveTo(){},stroke(){strokes.push({paint:this.strokeStyle,width:this.lineWidth})}};
    paintCorridor(ctx,cam,path,'#225BB1','quad',false,true,night);
    assert.equal(strokes.length,scale===6300?3:6);
    assert.ok(strokes[0].width-strokes[1].width>6);
    const lr=[L(strokes[0].paint),L(strokes[1].paint)].sort((a,b)=>a-b);
    assert.ok((lr[1]+.05)/(lr[0]+.05)>5.5);
 }
});

test('speed filters preserve distinct local and express hit geometry across normal, wide and platform zoom',async()=>{
 const {speedParent,speedPath} = await import('../city-track-render.ts');
 const bkk=(await import('../assets/bangkok-blue-corridor.json',{with:{type:'json'}})).default.track;
 const cam=new CityCamera();
 for(const [scale,bearing,pitch] of [[6300,0,0],[38000,-19,49],[120000,62,49]]){
    cam.update([100.514,13.746],scale,1,pitch,bearing,390,820);
    const base=speedParent(bkk,'parallel',false),express=speedParent(bkk,'parallel',true),adjacentAt=40;
    const offset=corridorMetrics(scale,'parallel',true).center;
    const first=speedPath(cam,bkk.slice(0,adjacentAt+1),express),second=speedPath(cam,bkk.slice(adjacentAt),express);
    assert.deepEqual(first.at(-1),second[0]);
    assert.deepEqual(first.concat(second.slice(1)),trackPath(cam,bkk,offset));
    const local=speedPath(cam,bkk,base);
    assert.ok(Math.hypot(local[adjacentAt].x-first.at(-1).x,local[adjacentAt].y-first.at(-1).y)>6.9);
 }
});
test('speed strokes preserve quantitative colors, mark shared segments differently, and keep selected outline separate',async()=>{
 const {paintSpeedPaths}=await import('../city-track-render.ts');
 const pts=[{x:15,y:70},{x:60,y:90}],ribbons=[
   {points:pts,color:'#65ca64',selected:false,shared:false},
   {points:pts.map(p=>({...p,y:p.y-8})),color:'#dfd436',selected:true,shared:true}
 ],strokes=[],ctx={beginPath(){},lineTo(){},moveTo(){},setLineDash(d){this.dash=d},stroke(){strokes.push([this.strokeStyle,this.dash,this.lineWidth])}};
 paintSpeedPaths(ctx,ribbons,true);
 assert.deepEqual(strokes,[['#a9eed3',[],8.4],['#15191e',[],4.8],['#65ca64',[],3],['#dfd436',[5,3.5],3]]);
 assert.deepEqual(ctx.dash,[]);
});

test('landscape fitted terminal can use the actual map below the normal caption cutoff without entering other controls',()=>{
 const frame={left:297,top:0,right:640,bottom:288},inspector={left:8,top:57,right:290,bottom:283},
       dock={left:8,top:293,right:632,bottom:342};
 const pane={left:9,top:62,right:334,bottom:228};
 const camera={left:244,top:57,right:336,bottom:149},credit={left:7,top:56,right:75,bottom:73};
 const terminal=item('Atlantic Av-Barclays Ctr',193,240,144,70);
 assert.equal(fittedTerminalBottom(frame,inspector,dock,pane.bottom),279);
 assert.equal(fittedTerminalBottom(frame,inspector,{...dock,top:269},pane.bottom),228);
 assert.equal(fittedTerminalBottom({...frame,left:0},inspector,dock,pane.bottom),228);
 assert.equal(mapLabels([terminal],pane,[camera,credit]).length,0);
 const [caption]=mapLabels([{...terminal,bottomLimit:279}],pane,[camera,credit]);
 assert.equal(caption.key,terminal.key);
 assert.ok(caption.bounds.bottom<frame.bottom-9);
 assert.ok(![camera,credit].some(overlay=>intersects(overlay,caption.bounds)));
 const [selected]=mapLabels([{...terminal,priority:90,bottomLimit:279},item('Any nearby stop',193,220)],pane,[camera,credit]);
 assert.equal(selected.key,terminal.key);
 assert.deepEqual(selected.bounds,caption.bounds);
});

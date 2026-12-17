import {CityCamera,DEG_M} from './city-camera.ts';
type XY={x:number;y:number}; type Pair=readonly number[];
const lim=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));
type PathSample=XY&{normalX:number;normalY:number};
function sampleTrack(cam:CityCamera,coords:Pair[]):PathSample[]{
    const points=coords.map(c=>cam.project(c)),out:PathSample[]=[];let normalX=0,normalY=1;
    for(let i=0;i<points.length;i++){
        const p=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
        if(d>.001){normalX=-dy/d;normalY=dx/d;}out.push({x:p.x,y:p.y,normalX,normalY});
    }
    return out;
}
export function trackPath(cam:CityCamera,coords:Pair[],side:number):XY[]{
    return sampleTrack(cam,coords).map(p=>({x:p.x+p.normalX*side,y:p.y+p.normalY*side}));
}
// Independent schematic policy: one readable service band in the city view;
// when close enough, the civil alignment resolves to its actual number of tracks.
// An express overlay remains a service ribbon, never a second set of physical rails.
export const DETAILED_TRACK_SCALE=58000;
export function corridorMetrics(scale:number,count:number|string,shared:boolean){
    const tracks=count==='single'?1:count==='quad'?4:count==='parallel'?2:Math.round(lim(Number(count)||2,1,4));
    const step=lim(scale/DEG_M*4.0,1.65,9);
    const detail=scale>=DETAILED_TRACK_SCALE;
    const size=lim(scale/DEG_M*1.5,1.1,3.6);
    const paintTracks=detail&&!shared?tracks:1;
    const paintSize=shared?3.1:detail?size:4.1;
    const physicalHalfWidth=(detail?((tracks-1)*step+size+1.6):5.7)/2;
    const halfWidth=((paintTracks-1)*step+paintSize+1.6)/2;
    return {tracks,step,size:paintSize,paintTracks,center:shared?physicalHalfWidth+halfWidth+2:0,halfWidth};
}
export function corridorHitRadius(corridor:ReturnType<typeof corridorMetrics>,touch:boolean){
    return corridor.halfWidth+(touch?11:6);
}
export function paintCorridor(ctx:CanvasRenderingContext2D,cam:CityCamera,coords:Pair[],color:string,count:number|string,shared:boolean,selected:boolean,night:boolean){
    if(!coords||coords.length<2)return;
    const {paintTracks,step,size,center:mid,halfWidth}=corridorMetrics(cam.s,count,shared);
    // A route can need a selection halo, casing and four rails. They share one projection.
    const samples=sampleTrack(cam,coords);
    const trace=(width:number,col:string,offset:number)=>{
        ctx.beginPath();
        for(let i=0;i<samples.length;i++){const p=samples[i],x=p.x+p.normalX*offset,y=p.y+p.normalY*offset;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}
        ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke();
    };
    // Two distinct edges remain legible against basemap details and beneath multiple rails.
    if(selected)trace(halfWidth*2+6.4,night?'#a9eed3':'#145746',mid);
    trace(halfWidth*2,night?'#15191ed9':'#faf8f5cd',mid);
    for(let i=0;i<paintTracks;i++)trace(size,color,mid+(i-(paintTracks-1)*.5)*step);
}
export function paintPlatform(ctx:CanvasRenderingContext2D,cam:CityCamera,anchor:Pair,heading:number,night:boolean,selected:boolean,lengthM=102){
    if(cam.s<18000&&!selected)return false;
    const mx=Math.sin(heading),my=Math.cos(heading),half=lim(lengthM,30,280)*.5;
    // Platform length is a visual/design assumption unless the station provides platformLengthM.
    const width=lim(7.5,3.8/(cam.s/DEG_M),16),corners=([[-half,-width],[-half,width],[half,width],[half,-width]] as const).map(([l,w])=>[
        anchor[0]+(mx*l+my*w)/DEG_M/cam.lonRatio,
        anchor[1]+(my*l-mx*w)/DEG_M
    ]);
    const top=corners.map(c=>cam.project(c,cam.sp?4:0)),base=corners.map(c=>cam.project(c));
    const poly=(pts:XY[],paint:string,stroke?:string)=>{ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=paint;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=selected?1.6:1;ctx.stroke();}};
    if(cam.sp)for(let i=0;i<4;i++)poly([top[i],top[(i+1)%4],base[(i+1)%4],base[i]],night?'#4976a7bb':'#4976a3b8');
    poly(top,selected?'#8fc9fdcb':night?'#7fa8edab':'#90b8e7bd',night?'#c1d9ff':'#597ba4');
    ctx.beginPath();const a=cam.project([anchor[0]-mx*half*.93/DEG_M/cam.lonRatio,anchor[1]-my*half*.93/DEG_M],cam.sp?4:0);
    const b=cam.project([anchor[0]+mx*half*.93/DEG_M/cam.lonRatio,anchor[1]+my*half*.93/DEG_M],cam.sp?4:0);
    ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineWidth=1;ctx.strokeStyle=night?'#e4eaff':'#eef6ff';ctx.stroke();
    return true;
}

import {CityCamera,DEG_M} from './city-camera';
type XY={x:number;y:number}; type Pair=readonly number[];
const lim=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));
export function trackPath(cam:CityCamera,coords:Pair[],side:number):XY[]{
    const pts=coords.map(c=>cam.project(c)),out:XY[]=[];let lastX=1,lastY=0;
    for(let i=0;i<pts.length;i++){
        const p=pts[i],a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
        if(d>.001){lastX=dx/d;lastY=dy/d;}out.push({x:p.x-lastY*side,y:p.y+lastX*side});
    }return out;
}
export function paintCorridor(ctx:CanvasRenderingContext2D,cam:CityCamera,coords:Pair[],color:string,count:number|string,shared:boolean,selected:boolean,night:boolean){
    if(!coords||coords.length<2)return;count=count==='single'?1:count==='quad'?4:count==='parallel'?2:Math.round(lim(Number(count)||2,1,4));
    const step=lim(cam.s/DEG_M*4.0,1.65,9),mid=shared?(step*(count+1)):0;
    const trace=(width:number,col:string,offset:number)=>{
        const pts=trackPath(cam,coords,offset);ctx.beginPath();for(let i=0;i<pts.length;i++)i?ctx.lineTo(pts[i].x,pts[i].y):ctx.moveTo(pts[i].x,pts[i].y);
        ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke();
    };
    const size=lim(cam.s/DEG_M*1.5,1.1,3.6);
    if(selected){ctx.globalAlpha=.35;trace((count-1)*step+size+6,color,mid);ctx.globalAlpha=1;}
    trace((count-1)*step+size+1.6,night?'#15191ed9':'#faf8f5cd',mid);
    for(let i=0;i<count;i++)trace(size,color,mid+(i-(count-1)*.5)*step);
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

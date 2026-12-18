import {CityCamera,DEG_M} from './city-camera.ts';
type XY={x:number;y:number}; type Pair=readonly number[];
const lim=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));
type PathSample=XY&{normalX:number;normalY:number};
export type SharedCorridorSamples=Map<Pair[],PathSample[]|null>;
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
export function paintCorridor(ctx:CanvasRenderingContext2D,cam:CityCamera,coords:Pair[],color:string,count:number|string,shared:boolean,selected:boolean,night:boolean,
                              frameSamples?:SharedCorridorSamples,backingOnly=false){
    if(!coords||coords.length<2)return;
    const {paintTracks,step,size,center:mid,halfWidth}=corridorMetrics(cam.s,count,shared);
    // A route can need a selection halo, casing and four rails. They share one projection.
    const seeded=frameSamples?.get(coords);
    const samples=seeded??sampleTrack(cam,coords);
    if(seeded===null)frameSamples?.set(coords,samples);
    const trace=(width:number,col:string,offset:number)=>{
        ctx.beginPath();
        for(let i=0;i<samples.length;i++){const p=samples[i],x=p.x+p.normalX*offset,y=p.y+p.normalY*offset;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}
        ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke();
    };
    if(backingOnly){
        // Add .75px on each edge, leaving space between the two shared corridor bands.
        trace(halfWidth*2+1.5,'#183120',mid);return;
    }
    // Two distinct edges remain legible against basemap details and beneath multiple rails.
    if(selected)trace(halfWidth*2+6.4,night?'#a9eed3':'#145746',mid);
    trace(halfWidth*2,night?'#15191ed9':'#faf8f5cd',mid);
    for(let i=0;i<paintTracks;i++)trace(size,color,mid+(i-(paintTracks-1)*.5)*step);
}
type SpeedParent={coords:Pair[];indices:Map<string,number[]>;trackCount:number|string;shared:boolean};
const pairKey=(p:Pair)=>p[0]+','+p[1];
export function speedParent(coords:Pair[],trackCount:number|string,shared:boolean):SpeedParent{
    const indices=new Map<string,number[]>();
    if(shared)coords.forEach((p,i)=>{const key=pairKey(p),hits=indices.get(key);if(hits)hits.push(i);else indices.set(key,[i]);});
    return {coords,indices,trackCount,shared};
}
export function speedPath(cam:CityCamera,coords:Pair[],parent?:SpeedParent):XY[]{
    if(!parent?.shared||coords.length<2)return coords.map(p=>cam.project(p));
    const {center}=corridorMetrics(cam.s,parent.trackCount,true);
    const start=parent.indices.get(pairKey(coords[0]))?.find(i=>i+coords.length<=parent.coords.length&&
        coords.every((q,n)=>q[0]===parent.coords[i+n][0]&&q[1]===parent.coords[i+n][1]));
    if(start===undefined)return trackPath(cam,coords,center);
    // Neighbour vertices must survive segmentation so adjacent speed bands meet on a bend.
    const startWith=Math.max(0,start-1),from=start-startWith;
    return trackPath(cam,parent.coords.slice(startWith,start+coords.length+1),center).slice(from,from+coords.length);
}
type PaintedSpeedPath={points:XY[];color:string;shared:boolean;selected:boolean};
export function paintSpeedPaths(ctx:CanvasRenderingContext2D,ribbons:PaintedSpeedPath[],night:boolean){
    const subpath=(points:XY[])=>{
        points.forEach(({x,y},i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    };
    const trace=(points:XY[],width:number,color:string,dash:number[]=[])=>{
        if(points.length<2)return;
        ctx.beginPath();subpath(points);
        ctx.setLineDash(dash);ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
    };
    const list=ribbons.filter(r=>!r.selected).concat(ribbons.filter(r=>r.selected));
    if(!night){
        // Light Day paper and water can swallow the pale bands.
        // Give each shared dash its own backing without painting over its gaps.
        let hasCasing=false;
        for(const r of list)if(!r.selected&&!r.shared&&r.points.length>=2){
            if(!hasCasing){ctx.beginPath();hasCasing=true;}
            subpath(r.points);
        }
        if(hasCasing){ctx.setLineDash([]);ctx.lineWidth=5.2;ctx.strokeStyle='#183120';ctx.stroke();}
        let cap:CanvasLineCap|undefined;
        for(const r of list)if(!r.selected&&r.shared&&r.points.length>=2){
            if(cap===undefined){cap=ctx.lineCap;ctx.lineCap='butt';}
            // Leave one dark pixel on each side of the original pale 4.4px casing.
            // Draw it under all existing highlights and limits.
            trace(r.points,6.4,'#183120',[5,3.5]);
        }
        if(cap!==undefined)ctx.lineCap=cap;
    }
    // Paint outlines before coloured limits so the cap of one segment cannot erase the next.
    for(const r of list)if(r.selected)trace(r.points,8.4,night?'#a9eed3':'#145746');
    for(const r of list)if(r.selected||r.shared)trace(r.points,r.selected?4.8:4.4,night?'#15191e':'#faf8f5');
    for(const r of list)trace(r.points,3,r.color,r.shared?[5,3.5]:[]);
    ctx.setLineDash([]);
}
export function platformFootprint(cam:CityCamera,anchor:Pair,heading:number,selected:boolean,lengthM=102){
    if(cam.s<18000&&!selected)return null;
    const mx=Math.sin(heading),my=Math.cos(heading),half=lim(lengthM,30,280)*.5;
    // Platform length is a visual/design assumption unless the station provides platformLengthM.
    const width=lim(7.5,3.8/(cam.s/DEG_M),16),corners=([[-half,-width],[-half,width],[half,width],[half,-width]] as const).map(([l,w])=>[
        anchor[0]+(mx*l+my*w)/DEG_M/cam.lonRatio,
        anchor[1]+(my*l-mx*w)/DEG_M
    ]);
    const top=corners.map(c=>cam.project(c,cam.sp?4:0)),base=corners.map(c=>cam.project(c));
    const a=cam.project([anchor[0]-mx*half*.93/DEG_M/cam.lonRatio,anchor[1]-my*half*.93/DEG_M],cam.sp?4:0);
    const b=cam.project([anchor[0]+mx*half*.93/DEG_M/cam.lonRatio,anchor[1]+my*half*.93/DEG_M],cam.sp?4:0);
    return {top,base,a,b};
}
export const STATION_DOT_CORE_RADIUS=4.6;
export function paintPlatform(ctx:CanvasRenderingContext2D,cam:CityCamera,anchor:Pair,heading:number,night:boolean,selected:boolean,lengthM=102,
                              paintedTop?:(top:readonly XY[])=>void){
    const footprint=platformFootprint(cam,anchor,heading,selected,lengthM);
    if(!footprint)return false;
    const {top,base,a,b}=footprint;
    const poly=(pts:XY[],paint:string,stroke?:string)=>{ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=paint;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=selected?1.6:1;ctx.stroke();}};
    if(cam.sp)for(let i=0;i<4;i++)poly([top[i],top[(i+1)%4],base[(i+1)%4],base[i]],night?'#4976a7bb':'#4976a3b8');
    poly(top,selected?'#8fc9fdcb':night?'#7fa8edab':'#90b8e7bd',night?'#c1d9ff':'#597ba4');
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineWidth=1;ctx.strokeStyle=night?'#e4eaff':'#eef6ff';ctx.stroke();
    paintedTop?.(top);
    return true;
}

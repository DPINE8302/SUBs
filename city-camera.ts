// Ground and vertical metres share a single camera. Coordinates are metric locally;
// perspective diminishes with distance rather than simply shearing polygons on screen.
export type LonLat=readonly number[];
export type ScreenPoint={x:number;y:number};
export const DEG_M=111320;
const rad=Math.PI/180;
export class CityCamera{
    x=0;y=0;s=1;cs=1;sn=0;cp=1;sp=0;f=1000;cx=0;cy=0;lonRatio=1;
    update(center:LonLat,scale:number,lonRatio:number,pitch:number,bearing:number,width:number,height:number){
        this.x=center[0];this.y=center[1];this.s=scale;this.lonRatio=lonRatio;
        this.cs=Math.cos(bearing*rad);this.sn=Math.sin(bearing*rad);
        this.cp=Math.cos(pitch*rad);this.sp=Math.sin(pitch*rad);
        this.f=Math.max(500,height*1.56);this.cx=width*.5;this.cy=height*.5;
    }
    project(c:LonLat,heightM=0):ScreenPoint{
        const x=(c[0]-this.x)*this.s*this.lonRatio,y=(this.y-c[1])*this.s;
        const rx=x*this.cs+y*this.sn,ry=y*this.cs-x*this.sn,h=heightM*this.s/DEG_M;
        const k=this.f/Math.max(this.f*.08,this.f-ry*this.sp-h*this.cp);
        return {x:this.cx+rx*k,y:this.cy+(ry*this.cp-h*this.sp)*k};
    }
    inverse(p:ScreenPoint):[number,number]{
        const x=p.x-this.cx,y=p.y-this.cy;
        const ry=y*this.f/Math.max(.025*this.f,this.f*this.cp+y*this.sp),rx=x*(1-ry*this.sp/this.f);
        return [this.x+(rx*this.cs-ry*this.sn)/(this.s*this.lonRatio),this.y-(rx*this.sn+ry*this.cs)/this.s];
    }
    bounds():[number,number,number,number]{
        const pts=[this.inverse({x:0,y:0}),this.inverse({x:2*this.cx,y:0}),this.inverse({x:0,y:2*this.cy}),this.inverse({x:2*this.cx,y:2*this.cy})];
        return [Math.min(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[1]))];
    }
}

export type GroundRect={left:number;top:number;right:number;bottom:number};
type GroundFit={center:[number,number];zoomScale:number};
export function clearGroundRect(view:GroundRect,overlays:readonly GroundRect[]):GroundRect|null{
    // Camera rail, sheet and briefing are rectangles. A maximal clear rectangle
    // has each edge on one of these rectangles or on the original viewport.
    const clipped=overlays.map(r=>({left:Math.max(view.left,r.left),top:Math.max(view.top,r.top),
        right:Math.min(view.right,r.right),bottom:Math.min(view.bottom,r.bottom)}))
        .filter(r=>r.right>r.left&&r.bottom>r.top);
    const xs=[view.left,view.right,...clipped.flatMap(r=>[r.left,r.right])],ys=[view.top,view.bottom,...clipped.flatMap(r=>[r.top,r.bottom])];
    let best:GroundRect|null=null,bestArea=0;
    for(const left of xs)for(const right of xs)for(const top of ys)for(const bottom of ys){
        const width=right-left,height=bottom-top,area=width*height;
        if(width<88||height<68||area<=bestArea)continue;
        if(clipped.some(r=>left<r.right&&right>r.left&&top<r.bottom&&bottom>r.top))continue;
        best={left,top,right,bottom};bestArea=area;
    }
    return best;
}

/** Fit actual ground coordinates into an inset screen rectangle without flattening the camera. */
export function fitGroundPoints(cam:CityCamera,points:readonly LonLat[],rect:GroundRect,minScale:number,maxScale:number):GroundFit|null{
    const origin=points.find(p=>Number.isFinite(p[0])&&Number.isFinite(p[1]));
    const lx=rect.left-cam.cx,rx=rect.right-cam.cx,top=rect.top-cam.cy,bottom=rect.bottom-cam.cy;
    if(!origin||!Number.isFinite(minScale)||!Number.isFinite(maxScale)||minScale<=0||maxScale<minScale||rx<=lx||bottom<=top)return null;
    const horizonTop=cam.f*cam.cp+top*cam.sp,horizonBottom=cam.f*cam.cp+bottom*cam.sp;
    if(horizonTop<=0||horizonBottom<=0)return null;
    const yMin=top*cam.f/horizonTop,yMax=bottom*cam.f/horizonBottom,ratio=cam.sp/cam.f;
    let minY=Infinity,maxY=-Infinity,maxR=-Infinity,minL=Infinity;
    for(const p of points){
        if(!Number.isFinite(p[0])||!Number.isFinite(p[1]))continue;
        const x=(p[0]-origin[0])*cam.lonRatio,y=origin[1]-p[1];
        const u=x*cam.cs+y*cam.sn,v=y*cam.cs-x*cam.sn;
        minY=Math.min(minY,v);maxY=Math.max(maxY,v);
        maxR=Math.max(maxR,u+rx*v*ratio);minL=Math.min(minL,u+lx*v*ratio);
    }
    // Inverse projection turns screen y bounds into a permitted ground translation
    // interval. The left/right perspective terms are affine in that translation,
    // so checking a scale is constant work once the input extrema are measured.
    function at(scale:number):GroundFit|null{
        const a=maxR*scale-rx,b=minL*scale-lx,gap=rx-lx;
        let lo=maxY*scale-yMax,hi=minY*scale-yMin;
        if(ratio>1e-12)lo=Math.max(lo,(a-b)/(gap*ratio));
        else if(a>b+1e-8)return null;
        if(lo>hi+1e-8)return null;
        const ty=(lo+hi)/2,tx=((a-rx*ty*ratio)+(b-lx*ty*ratio))/2;
        return {center:[origin![0]+(tx*cam.cs-ty*cam.sn)/(scale*cam.lonRatio),
            origin![1]-(tx*cam.sn+ty*cam.cs)/scale],zoomScale:scale};
    }
    const largest=at(maxScale);if(largest)return largest;
    let low=minScale,high=maxScale,result=at(minScale);if(!result)return null;
    for(let i=0;i<20;i++){
        const middle=(low+high)/2,next=at(middle);
        if(next){low=middle;result=next;}else high=middle;
    }
    return result;
}

export function fitGroundBox(cam:CityCamera,box:readonly [number,number,number,number],rect:GroundRect,minScale:number,maxScale:number):GroundFit|null{
    const [west,south,east,north]=box;
    if(box.some(n=>!Number.isFinite(n))||west>east||south>north||
        west< -180||east>180||south< -90||north>90)return null;
    return fitGroundPoints(cam,[[west,south],[west,north],[east,south],[east,north]],rect,minScale,maxScale);
}

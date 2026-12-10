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

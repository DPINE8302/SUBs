import type {CityCamera} from './city-camera';

type Paths=readonly number[][][];
type Camera=Pick<CityCamera,'x'|'y'|'s'|'lonRatio'|'cs'|'sn'|'cp'|'sp'|'f'|'cx'|'cy'>;
// The loaded background packs are immutable. Retain only four integers per path.
const packedBounds=new WeakMap<Paths,Int32Array>();
function boundsFor(paths:Paths){
    let bounds=packedBounds.get(paths);
    if(bounds)return bounds;
    bounds=new Int32Array(paths.length*4);
    let i=0;
    for(const path of paths){
        let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
        for(let j=0;j<path.length;j++){
            const p=path[j],x=p[0],y=p[1];
            if((x|0)!==x||(y|0)!==y){
                x0=Infinity;break;
            }
            if(x<x0)x0=x;if(y<y0)y0=y;if(x>x1)x1=x;if(y>y1)y1=y;
        }
        if(x0===Infinity){bounds[i]=1;bounds[i+2]=0;}
        else {bounds[i]=x0;bounds[i+1]=y0;bounds[i+2]=x1;bounds[i+3]=y1;}
        i+=4;
    }
    packedBounds.set(paths,bounds);
    return bounds;
}
/** Omit only whole packed road strokes known to lie beyond a common canvas edge. */
export function visibleAtlasRoads(paths:Paths,c:Camera,origin:readonly number[],w:number,h:number,dpr:number){
    const [ox,oy]=origin,{x,y,s,lonRatio,cs,sn,cp,sp,f,cx,cy}=c;
    // City-wide views usually retain nearly every road. The short side at ground
    // scale is a work heuristic only, not part of the visibility decision.
    if(!Number.isInteger(ox)||!Number.isInteger(oy)||Math.abs(ox)>18000000||Math.abs(oy)>9000000||
        ![x,y,s,lonRatio,cs,sn,cp,sp,f,w,h,dpr].every(Number.isFinite)||
        Math.abs(x)>180||Math.abs(y)>90||s<=3300||s>370000||lonRatio<=0||lonRatio>1||
        cp<=0||sp<0||f<500||w<=0||h<=0||cx!==w/2||cy!==h/2||dpr<.5||Math.min(w,h)>s*.1)return paths;
    // Pad for the 1.85px maximum round stroke, antialiasing and backing-store rounding.
    const hx=cx+4,hy=cy+4,depthFloor=f*.08;
    const bounds=boundsFor(paths),kept:number[][][]=[];
    for(let i=0,j=0;i<bounds.length;i+=4,j++){
        if(bounds[i]>bounds[i+2]){kept.push(paths[j]);continue;}
        const x0=((ox+bounds[i])/1e5-x)*s*lonRatio,x1=((ox+bounds[i+2])/1e5-x)*s*lonRatio;
        const y0=(y-(oy+bounds[i+3])/1e5)*s,y1=(y-(oy+bounds[i+1])/1e5)*s;
        const u0=(cs>=0?x0:x1)*cs+(sn>=0?y0:y1)*sn;
        const u1=(cs>=0?x1:x0)*cs+(sn>=0?y1:y0)*sn;
        const v0=(cs>=0?y0:y1)*cs-(sn>=0?x1:x0)*sn;
        const v1=(cs>=0?y1:y0)*cs-(sn>=0?x0:x1)*sn;
        // At pitch, the largest possible denominator gives a conservative common-side test.
        // This includes the camera's floor near/behind it. Canvas joins projected vertices
        // with straight chords, so no chord can re-enter from a common outside half-plane.
        const depth=f-v0*sp, inverseZoom=(depth>depthFloor?depth:depthFloor)/f;
        if(u0>hx*inverseZoom || u1 < -hx*inverseZoom ||
           v0*cp>hy*inverseZoom || v1*cp < -hy*inverseZoom)continue;
        kept.push(paths[j]);
    }
    return kept.length===paths.length?paths:kept;
}

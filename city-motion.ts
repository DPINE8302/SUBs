import {CityCamera} from './city-camera';
type P={x:number;y:number};
// Reproject the last fully painted atlas during a pan/zoom, without re-tessellating
// thousands of roof facets at pointer frequency. Rail and selection overlays stay live.
// Ground follows the camera homography. Roof parallax is redrawn when the pointer rests.
export function reprojectBackdrop(ctx:CanvasRenderingContext2D,image:HTMLCanvasElement,previous:CityCamera,current:CityCamera,w:number,h:number){
    // A responsive resize changes the CSS coordinate space of the old raster.
    // Use the exact paint rather than stretching the stale ground and roofs.
    if(previous.cx!==current.cx||previous.cy!==current.cy)return false;
    if(!image.width||!image.height||previous.s<=0||current.s/previous.s<.82||current.s/previous.s>1.22||
        Math.abs(current.cp-previous.cp)>.15||Math.abs(current.sn-previous.sn)+Math.abs(current.cs-previous.cs)>.32)return false;
    const delta=current.project([previous.x,previous.y]);if(Math.abs(delta.x-w/2)>w*.16||Math.abs(delta.y-h/2)>h*.16)return false;
    const target=(x:number,y:number)=>current.project(previous.inverse({x,y}));
    // For fixed camera orientation/scale, a ground translation is a homography.
    // Small screen-space movement is indistinguishable in one affine blit; larger
    // near/far parallax uses a sparse texture mesh. Bounds are repainted on release.
    if(Math.abs(delta.x-w/2)+Math.abs(delta.y-h/2)<10&&Math.abs(current.s/previous.s-1)<.006&&
       Math.abs(current.sn-previous.sn)<.006&&Math.abs(current.sp-previous.sp)<.006){
        ctx.drawImage(image,delta.x-w/2,delta.y-h/2,w,h);return true;
    }
    const transform=(s0:P,s1:P,s2:P,t0:P,t1:P,t2:P)=>{
        const x1=s1.x-s0.x,y1=s1.y-s0.y,x2=s2.x-s0.x,y2=s2.y-s0.y,det=x1*y2-y1*x2;
        const ax=t1.x-t0.x,bx=t2.x-t0.x,ay=t1.y-t0.y,by=t2.y-t0.y;
        const a=(ax*y2-bx*y1)/det,b=(ay*y2-by*y1)/det,c=(bx*x1-ax*x2)/det,d=(by*x1-ay*x2)/det;
        ctx.save();ctx.beginPath();ctx.moveTo(t0.x,t0.y);ctx.lineTo(t1.x,t1.y);ctx.lineTo(t2.x,t2.y);ctx.closePath();ctx.clip();
        ctx.transform(a,b,c,d,t0.x-a*s0.x-c*s0.y,t0.y-b*s0.x-d*s0.y);ctx.drawImage(image,0,0,w,h);ctx.restore();
    };
    const cols=2,rows=3;
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const x=w*i/cols,X=w*(i+1)/cols,y=h*j/rows,Y=h*(j+1)/rows;
        const a={x,y},b={x:X,y},c={x:X,y:Y},d={x,y:Y},A=target(x,y),B=target(X,y),C=target(X,Y),D=target(x,Y);
        transform(a,b,d,A,B,D);transform(b,c,d,B,C,D);
    }
    return true;
}

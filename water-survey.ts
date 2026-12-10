/** Offline geographic construction survey for small city packs. Uses positive polygon interiors,
 * not colored basemap pixels, drainage centerlines, or inferred river widths. */
export type WaterPack={meta:{bbox:readonly number[];originE6:readonly number[]};polygons:readonly (readonly (readonly (readonly number[])[])[])[]};
type P=[number,number];type Box=[number,number,number,number];type Span=[number,number];
type Geo=readonly number[];
type Indexed={rings:P[][];bounds:Box};
const EPS=1e-9,TAU=Math.PI/180;
export type WaterSurvey={coverage:'inside'|'partial'|'outside'|'unavailable'; routeMeters:number;coveredMeters:number;wetMeters:number;spans:Span[]};
const invalid=():WaterSurvey=>({coverage:'unavailable',routeMeters:0,coveredMeters:0,wetMeters:0,spans:[]});
const ok=(p:Geo)=>p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<85.1;
const cross=(x:number,y:number,x2:number,y2:number)=>x*y2-y*x2;
function length(a:Geo,b:Geo){
    const dLat=(b[1]-a[1])*TAU,dLon=(b[0]-a[0])*TAU;
    const h=Math.sin(dLat/2)**2+Math.cos(a[1]*TAU)*Math.cos(b[1]*TAU)*Math.sin(dLon/2)**2;
    return 12742000*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
function extent(ring:P[]):Box{
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const p of ring){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);}
    return [x0,y0,x1,y1];
}
function clip(a:P,b:P,box:Box):Span|null{
    let lo=0,hi=1;
    for(let axis=0;axis<=1;axis++){
        const d=b[axis]-a[axis];
        if(Math.abs(d)<EPS){if(a[axis]<box[axis]-EPS||a[axis]>box[axis+2]+EPS)return null;continue;}
        const t0=(box[axis]-a[axis])/d,t1=(box[axis+2]-a[axis])/d;
        lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));if(lo>=hi)return null;
    }
    return [lo,hi];
}
function positionInRing(x:number,y:number,ring:P[]){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [ax,ay]=ring[j],[bx,by]=ring[i],dx=bx-ax,dy=by-ay;
        if(Math.abs(cross(x-ax,y-ay,dx,dy))<=1e-6*(1+Math.hypot(dx,dy))&&
            x>=Math.min(ax,bx)-EPS&&x<=Math.max(ax,bx)+EPS&&y>=Math.min(ay,by)-EPS&&y<=Math.max(ay,by)+EPS)return 'edge';
        if((ay>y)!==(by>y)&&x<ax+(y-ay)*dx/dy)inside=!inside;
    }
    return inside?'in':'out';
}
function segmentCuts(a:P,b:P,c:P,d:P,lo:number,hi:number,ts:number[]){
    const ax=b[0]-a[0],ay=b[1]-a[1],bx=d[0]-c[0],by=d[1]-c[1],qx=c[0]-a[0],qy=c[1]-a[1];
    const det=cross(ax,ay,bx,by);
    const add=(n:number)=>{if(n>=lo-EPS&&n<=hi+EPS)ts.push(Math.max(lo,Math.min(hi,n)));};
    if(Math.abs(det)>1e-9){const u=cross(qx,qy,ax,ay)/det;if(u>=-EPS&&u<=1+EPS)add(cross(qx,qy,bx,by)/det);}
    else if(Math.abs(cross(qx,qy,ax,ay))<=1e-6*(1+Math.hypot(ax,ay))){
        const len=ax*ax+ay*ay;if(len){add((qx*ax+qy*ay)/len);add(((d[0]-a[0])*ax+(d[1]-a[1])*ay)/len);}
    }
}
function join(spans:Span[],a:number,b:number,tol:number){
    const last=spans.at(-1);if(last&&a<=last[1]+tol)last[1]=Math.max(last[1],b);else if(b>a)spans.push([a,b]);
}
export function createWaterSurvey(pack:WaterPack){
    const bounds=pack.meta.bbox,origin=pack.meta.originE6;
    if(bounds.length!==4||!ok(bounds.slice(0,2))||!ok(bounds.slice(2))||bounds[0]>=bounds[2]||bounds[1]>=bounds[3]||
       bounds[2]-bounds[0]>5||bounds[3]-bounds[1]>5||origin.length!==2||!origin.every(Number.isSafeInteger))throw new Error('Invalid city water bounds');
    const local=(p:Geo):P=>[p[0]*1e6-origin[0],p[1]*1e6-origin[1]];
    const box=[...local(bounds.slice(0,2)),...local(bounds.slice(2))] as Box;
    if (!Array.isArray(pack.polygons)||!pack.polygons.length) throw new Error('No source polygons in water survey');
    const indexed:Indexed[]=pack.polygons.map(poly=>{
        if(!poly.length||poly.some(r=>r.length<3||r.some(p=>p.length!==2||!p.every(Number.isSafeInteger))))throw new Error('Malformed water polygon');
        const rings=poly.map(r=>r.map(p=>[p[0],p[1]] as P));
        return {rings,bounds:extent(rings[0])};
    });
    return (points:readonly Geo[]):WaterSurvey=>{
        if(points.length<2||!points.every(ok))return invalid();
        let total=0,covered=0;
        const spans:Span[]=[];
        for(let i=1;i<points.length;i++){
            const from=points[i-1],to=points[i];if(Math.abs(to[0]-from[0])>180)return invalid();
            const m=length(from,to);if(m<1e-5)continue;
            const start=total;total+=m;const a=local(from),b=local(to),window=clip(a,b,box);if(!window)continue;
            covered+=(window[1]-window[0])*m;
            const segs:Span[]=[];
            for(const poly of indexed){
                const insideBounds=clip(a,b,poly.bounds);if(!insideBounds)continue;
                const lo=Math.max(insideBounds[0],window[0]),hi=Math.min(insideBounds[1],window[1]);if(hi<=lo)continue;
                const cuts=[lo,hi];
                for(const ring of poly.rings)for(let k=0,j=ring.length-1;k<ring.length;j=k++)segmentCuts(a,b,ring[j],ring[k],lo,hi,cuts);
                cuts.sort((x,y)=>x-y);
                for(let k=1;k<cuts.length;k++){
                    if(cuts[k]-cuts[k-1]<=EPS)continue;
                    const mid=(cuts[k]+cuts[k-1])/2,x=a[0]+mid*(b[0]-a[0]),y=a[1]+mid*(b[1]-a[1]);
                    if(positionInRing(x,y,poly.rings[0])==='in'&&poly.rings.slice(1).every(r=>positionInRing(x,y,r)==='out'))segs.push([cuts[k-1],cuts[k]]);
                }
            }
            for(const [v,w] of segs.sort((x,y)=>x[0]-y[0]))join(spans,start+v*m,start+w*m,1e-5);
        }
        if(total<=0)return invalid();
        return {coverage:covered<1e-5?'outside':total-covered>1e-4?'partial':'inside',routeMeters:total,coveredMeters:covered,
            wetMeters:spans.reduce((n,s)=>n+s[1]-s[0],0),spans};
    };
}
export type WaterMethod='cut-and-cover'|'tbm'|'viaduct';
/** Uses documented water multipliers atop our game's (different) civil rate; NOT an engineering clearance check. */
export function waterQuote(s:WaterSurvey|undefined,method:WaterMethod,elevation:number,civilPerMeter:number){
    if(!Number.isFinite(elevation)||!(civilPerMeter>=0&&Number.isFinite(civilPerMeter)))throw new Error('Invalid construction policy');
    const known=s&&s.coverage!=='unavailable'&&s.coverage!=='outside';
    const wet=known?s.wetMeters:0;
    const blocked=wet>.001&&((method==='viaduct'&&elevation<=0)||(method!=='viaduct'&&elevation>=0));
    const factor=method==='cut-and-cover'?3:method==='tbm'?(elevation<=-24?1.44444:1.5):(elevation>=5?2.5:2);
    return {blocked,wetMeters:wet,waterFactor:factor,surcharge:Math.round(wet*civilPerMeter*(factor-1)),
        completeArea:s?.coverage==='inside',unknownMeters:s?Math.max(0,s.routeMeters-s.coveredMeters):null};
}

/** Shared preview/checkout guard: null means no construction and no debit.
 * baseCivilCost excludes buildings and water. Unmapped terrain is never certified dry. */
export function settleWaterBlueprint(s:WaterSurvey|undefined, method:WaterMethod, elevation:number,
    baseCivilCost:number, buildingMitigation:number) {
    if (![baseCivilCost,buildingMitigation].every(n=>Number.isFinite(n)&&n>=0)) throw new Error('Invalid base price');
    const wet=waterQuote(s,method,elevation,s&&s.routeMeters>0?baseCivilCost/s.routeMeters:0);
    const total=wet.blocked?null:Math.round(baseCivilCost)+Math.round(buildingMitigation)+wet.surcharge;
    return {...wet,total, coverage:s?.coverage??'unavailable'};
}

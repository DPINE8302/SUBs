// Modeled curve limits for a game consist, not agency or signaling data.
// Saved bounds are tangent-vertex indices on this exact LineString. A consuming
// line always recomputes metres from geometry; imported distances are not trusted.
export type SpeedZone={fromIndex:number;toIndex:number;speedKph:number};
export type SpeedSpan={fromMeters:number;toMeters:number;mps:number};
export function normalizeSpeedZones(raw:unknown,pointCount:number):SpeedZone[]{
    if(raw===undefined)return [];
    if(!Array.isArray(raw)||raw.length>500)throw Error('Invalid track speed zone list (maximum 500).');
    return raw.map((z,i)=>{
        if(!z||!Number.isInteger(z.fromIndex)||!Number.isInteger(z.toIndex)||z.fromIndex<0||
            z.toIndex<=z.fromIndex||z.toIndex>=pointCount||!Number.isFinite(z.speedKph)||z.speedKph<=0||z.speedKph>500)
            throw Error('Invalid track speed zone '+(i+1)+': check vertex range and speed (0 to 500 km/h, exclusive of 0).');
        return {fromIndex:z.fromIndex,toIndex:z.toIndex,speedKph:z.speedKph};
    });
}
// Return non-overlapping spans sorted by chainage. The more restrictive limit
// wins in an overlap; equal adjacent limits are a single physical restriction.
export function makeSpeedSpans(zones:readonly SpeedZone[],chainage:readonly number[]):SpeedSpan[]{
    if(!zones.length)return [];
    const caps=new Array<number>(chainage.length-1).fill(Infinity);
    for(const z of zones)for(let i=z.fromIndex;i<z.toIndex;i++)caps[i]=Math.min(caps[i],z.speedKph/3.6);
    const result:SpeedSpan[]=[];
    for(let i=0;i<caps.length;i++){
        const mps=caps[i],fromMeters=chainage[i],toMeters=chainage[i+1];
        if(mps===Infinity||toMeters<=fromMeters)continue;
        const prev=result[result.length-1];
        if(prev?.mps===mps&&prev.toMeters===fromMeters)prev.toMeters=toMeters;
        else result.push({fromMeters,toMeters,mps});
    }
    return result;
}
// Every simulation tick advances by v*dt (semi-implicit Euler). To enter a
// slower span at cap c, reserve this tick's travel plus the braking distance
// from v to c. Far from the turn, the normal acceleration law remains untouched.
// In the last approach step it is always safe to cross at <=c; this explicit
// floor also prevents asymptotically stopping short of a very short curve.
export function curveSpeed(requested:number,nose:number,dir:1|-1,spans:readonly SpeedSpan[],dt:number,a:number,trainLength:number){
    if(!spans.length||requested<=0)return requested;
    const look=requested*dt+requested*requested/(2*a);
    const lower=dir===1?nose-trainLength:nose-look,upper=dir===1?nose+look:nose+trainLength;
    let lo=0,hi=spans.length;
    while(lo<hi){const m=(lo+hi)>>>1;if(spans[m].toMeters<=lower)lo=m+1;else hi=m;}
    let v=requested;
    for(let i=lo;i<spans.length;i++){
        const s=spans[i];if(s.fromMeters>=upper)break;
        const c=s.mps;if(c>=v)continue;
        const before=dir===1?s.fromMeters-nose:nose-s.toMeters;
        if(before<=0){v=c;continue;}
        // If v>c we must still be able to brake before the near vertex at the
        // end of this tick. Rationalized quadratic root is stable near zero.
        const b=a*dt,k=c*c+2*a*before,approach=k/(Math.sqrt(b*b+k)+b);
        v=Math.min(v,Math.max(c,approach));
    }
    return v;
}

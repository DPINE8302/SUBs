import type {StopId} from './transit-routing.ts';
type StopAnchor={id:StopId;coords:readonly number[]};
const key=(point:readonly number[])=>point[0]+','+point[1];
/** Keep exact original-layout identity (first saved platform if duplicated).
 * Snap is an editor operation; routing never infers a stop from proximity. */
export function indexTrackStops(stations:readonly StopAnchor[]){
    const anchors=new Map<string,StopAnchor>();
    for(const s of stations){
        const k=key(s.coords);
        if(!anchors.has(k))anchors.set(k,s);
    }
    return anchors;
}
export function walkTrackChainage(coords:readonly number[][],anchors:ReadonlyMap<string,StopAnchor>,
    meters:(a:number[],b:number[])=>number){
    const chainage:number[]=[],seen=new Set<StopId>();
    const stops:{id:StopId;distance:number;index:number}[]=[];
    let distance=0;
    for(let i=0;i<coords.length;i++){
        if(i)distance+=meters(coords[i-1],coords[i]);
        chainage.push(distance);
        const s=anchors.get(key(coords[i]));
        if(!s||seen.has(s.id))continue;
        seen.add(s.id);stops.push({id:s.id,distance,index:i});
    }
    return {distance,chainage,stops};
}

/** Sample the same immutable alignment used by stops/curves, without walking
 * and recalculating its segment lengths for every rendered train. */
export function sampleTrackChainage(coords:readonly number[][],chainage:readonly number[],distance:number):number[]|null {
    const last=coords.length-1;
    if(last<0)return null;
    if(distance<=0||last===0)return coords[0];
    if(!(distance<chainage[last]))return coords[last];
    // First vertex at/after the requested metre. At a repeated chainage this
    // chooses the earlier coincident endpoint, not a zero-length segment.
    let lo=1,hi=last;
    while(lo<hi){
        const mid=(lo+hi)>>>1;
        if(chainage[mid]<distance)lo=mid+1;
        else hi=mid;
    }
    const start=coords[lo-1],end=coords[lo],span=chainage[lo]-chainage[lo-1];
    const t=(distance-chainage[lo-1])/span;
    return [start[0]+(end[0]-start[0])*t,start[1]+(end[1]-start[1])*t];
}

/** Strictly ahead of the train in its running direction. A stop exactly
 * under the nose has already been processed (arrival/dwell owns it).
 * On coincident chainages the earliest authored stop is the canonical stop,
 * including when running in reverse, as in the original worker scan. */
export function nextTrackStopIndex(stops:readonly {distance:number}[],point:number,direction:1|-1):number {
    if(!Number.isFinite(point)||!stops.length)return -1;
    let lo=0,hi=stops.length;
    while(lo<hi){
        const mid=(lo+hi)>>>1,meters=stops[mid].distance;
        if(meters<point||(direction===1&&meters===point))lo=mid+1;
        else hi=mid;
    }
    if(direction===1)return lo<stops.length?lo:-1;
    if(lo===0)return -1;
    const last=lo-1;
    if(last===0||stops[last-1].distance!==stops[last].distance)return last;
    const meters=stops[last].distance;
    lo=0;hi=last;
    while(lo<hi){
        const mid=(lo+hi)>>>1;
        if(stops[mid].distance<meters)lo=mid+1;
        else hi=mid;
    }
    return lo;
}

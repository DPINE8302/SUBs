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

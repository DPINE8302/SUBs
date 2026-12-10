// An express is an operating pattern on existing track, not new infrastructure.
export type ServiceStop={id:number|string;distance:number;index:number};
export function servedStops<T extends ServiceStop>(stops:T[],isExpress:boolean):T[] {
    if(!isExpress||stops.length<3)return stops;
    return [stops[0],stops[stops.length-1]];
}
export function connectedStopCount(stations:{geometry:{coordinates:number[]}}[],track:{geometry:{coordinates:number[][]}}){
    const keys=new Set(stations.map(s=>s.geometry.coordinates.join(',')));
    return new Set(track.geometry.coordinates.map(c=>c.join(',')).filter(c=>keys.has(c))).size;
}

import type {StopId,TransfersFrom} from './transit-routing.ts';

export const NYC_PLATFORM={
    L03:[-73.99073,40.734789],
    '635':[-73.989951,40.734673],
    '639':[-74.000193,40.718803],
    R20:[-73.990568,40.735736],
    Q01:[-74.00046,40.718383]
} as const;
type Platform=keyof typeof NYC_PLATFORM;
/** MTA regular weekday GTFS transfers.txt, in both directions. No link is
 * created merely because station names match or the geometry looks close. */
const transferRows:readonly (readonly [Platform,Platform,number])[]=[
    ['L03','635',180],['L03','R20',180],['635','R20',180],['639','Q01',180],
];
export type NycServedAnchor={id:StopId;coords:readonly number[];served:boolean};
export const samePlatformPoint=(a:readonly number[],b:readonly number[])=>Math.abs(a[0]-b[0])<1e-7&&Math.abs(a[1]-b[1])<1e-7;
export function nycInterchanges(stations:readonly NycServedAnchor[]){
    const anchored=new Map<Platform,NycServedAnchor>();
    for(const key of Object.keys(NYC_PLATFORM) as Platform[]){
        const matched=stations.filter(s=>s.served&&samePlatformPoint(s.coords,NYC_PLATFORM[key]));
        // Ambiguous duplicates must not let imported or damaged layouts pick a
        // platform arbitrarily. A station with no working line gets no link.
        if(matched.length===1)anchored.set(key,matched[0]);
    }
    const arcs=new Map<StopId,{to:StopId;seconds:number}[]>(),links:{a:NycServedAnchor;b:NycServedAnchor;seconds:number}[]=[];
    const insert=(from:StopId,to:StopId,seconds:number)=>{
        const list=arcs.get(from)??[];list.push({to,seconds});arcs.set(from,list);
    };
    for(const [ka,kb,seconds] of transferRows){
        const a=anchored.get(ka),b=anchored.get(kb);
        if(!a||!b||a.id===b.id)continue;
        insert(a.id,b.id,seconds);insert(b.id,a.id,seconds);links.push({a,b,seconds});
    }
    const transfers:TransfersFrom=id=>arcs.get(id)??[];
    return {transfers,links,hasOriginalPair:anchored.has('L03')&&anchored.has('635')};
}

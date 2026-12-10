/** Offline MTA published timetable sample; never presented as live or actual service. */
export type BrooklynGroup='lexington-brooklyn'|'broadway-brooklyn';
type Point=[number,number];
type Dir=0|1;
export type PublishedPattern={route:string;direction:Dir;shapeIds:string[];platforms:string[];xyE6:number[];stopVertices:number[];stopOffsetM:number[];lengthM:number};
export type PublishedTrip={id:string;pattern:number;shape:string;heads:string;start:number;callsDeltaS:number[]};
export type BrooklynPack={v:1;id:BrooklynGroup;source:{publisher:string;url:string;feedVersion:string;archiveSHA256:string;localDate:string;timeZone:string;serviceIds:string[];entrySeconds:[number,number]};
    routes:Record<string,{name:string;color:string}>;stations:Record<string,[string,number,number]>;platforms:Record<string,[string,number,number]>;
    patterns:PublishedPattern[];trips:PublishedTrip[];transfers:[string,string,number][]};
/** Same shape for shared services does not establish which physical track, switch, or level trains use. */
export function publishedTrack(pattern:PublishedPattern):Point[]{
    const xy=pattern.xyE6;if(xy.length<4||xy.length%2)throw Error('Invalid published transit shape');
    const coords:Point[]=[];let x=0,y=0;
    for(let i=0;i<xy.length;i+=2){
        if(!Number.isSafeInteger(xy[i])||!Number.isSafeInteger(xy[i+1]))throw Error('Invalid GTFS coordinate');
        x+=xy[i];y+=xy[i+1];coords.push([x/1e6,y/1e6]);
    }
    return coords;
}
export type PublishedDeparture={trip:string;route:string;direction:Dir;platform:string;nextPlatform:string;departS:number;nextArrivalS:number;heads:string;segmentLastPlatform:string};
/** Times are MTA GTFS seconds since midnight in New York for the pack date, not wall-clock game time. */
export function publishedDepartures(pack:BrooklynPack,fromParent:string,afterS:number,route?:string,direction?:Dir):PublishedDeparture[]{
    if(!Number.isFinite(afterS))throw Error('Invalid service day time');
    const result:PublishedDeparture[]=[];
    for(const t of pack.trips){
        const p=pack.patterns[t.pattern];if(route!==undefined&&p.route!==route||direction!==undefined&&p.direction!==direction)continue;
        for(let i=0;i<p.platforms.length-1;i++){
            const pid=p.platforms[i],depart=t.start+t.callsDeltaS[i*2+1];
            if(pack.platforms[pid]?.[0]!==fromParent||depart<afterS)continue;
            result.push({trip:t.id,route:p.route,direction:p.direction,platform:pid,nextPlatform:p.platforms[i+1],departS:depart,
                nextArrivalS:t.start+t.callsDeltaS[(i+1)*2],heads:t.heads,segmentLastPlatform:p.platforms.at(-1)!});
        }
    }
    return result.sort((a,b)=>a.departS-b.departS||a.trip.localeCompare(b.trip));
}
export function minimumPublishedTransfer(packs:readonly BrooklynPack[],from:string,to:string):number|null{
    const values=packs.flatMap(p=>p.transfers.filter(r=>r[0]===from&&r[1]===to).map(r=>r[2]));
    if(!values.length)return null;
    if(!values.every(v=>Number.isFinite(v)&&v>=0&&v===values[0]))throw Error('Conflicting published transfer rule');
    return values[0];
}
/** Find a permissible connection without silently assuming zero walking time between a shared name. */
export function nextPublishedTransfer(inbound:BrooklynPack,inboundTrip:string,alightParent:string,outbound:BrooklynPack,boardParent:string,route?:string,direction?:Dir){
    const t=inbound.trips.find(v=>v.id===inboundTrip);if(!t)return null;
    const pat=inbound.patterns[t.pattern],idx=pat.platforms.findIndex(x=>inbound.platforms[x]?.[0]===alightParent);if(idx<1)return null;
    const walkS=minimumPublishedTransfer([inbound,outbound],alightParent,boardParent);if(walkS===null)return null;
    const alightS=t.start+t.callsDeltaS[idx*2];
    const d=publishedDepartures(outbound,boardParent,alightS+walkS,route,direction).find(v=>v.trip!==inboundTrip);
    if(!d)return null;
    return {alightS,minimumWalkS:walkS,waitAfterWalkS:d.departS-alightS-walkS,departure:d};
}
function check(pack:BrooklynPack,id:BrooklynGroup){
    if(pack.v!==1||pack.id!==id||pack.source.timeZone!=='America/New_York'||!pack.trips.length||!pack.patterns.length)throw Error('Bad local MTA Brooklyn pack');
    for(const p of pack.patterns){
        const coords=publishedTrack(p);
        if(!pack.routes[p.route]||(p.direction!==0&&p.direction!==1)||p.platforms.length!==p.stopVertices.length||p.stopOffsetM.length!==p.platforms.length||
           !p.stopVertices.every((v,i)=>Number.isInteger(v)&&v>=0&&v<coords.length&&(i===0||v>p.stopVertices[i-1]))||
           !p.platforms.every(pid=>pack.stations[pack.platforms[pid]?.[0]]))throw Error('Invalid published transit calls');
    }
    for(const t of pack.trips){
        const p=pack.patterns[t.pattern];if(!p||!p.shapeIds.includes(t.shape)||t.callsDeltaS.length!==2*p.platforms.length||
           !Number.isInteger(t.start)||!t.callsDeltaS.every((s,i)=>Number.isInteger(s)&&(!i||s>=t.callsDeltaS[i-1])))throw Error('Invalid MTA timetable entry');
    }
    return pack;
}
const cache=new Map<string,Promise<BrooklynPack>>();
export async function loadNycBrooklynService(id:BrooklynGroup):Promise<BrooklynPack>{
    if(id!=='lexington-brooklyn'&&id!=='broadway-brooklyn')throw Error('Unknown published corridor');
    let next=cache.get(id);if(next)return next;
    next=(async()=>{
        const response=await fetch(new URL(`./assets/cities/NYC/nyc-brooklyn-${id}.json.gz`,import.meta.url));
        if(!response.ok)throw Error('MTA sample unavailable ('+response.status+')');
        const b=await response.arrayBuffer(),a=new Uint8Array(b);
        const p=a[0]===31&&a[1]===139?await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(b));
        return check(p,id);
    })().catch(e=>{cache.delete(id);throw e;});
    cache.set(id,next);return next;
}

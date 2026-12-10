import {normalizeLayout} from './scenario-storage.ts';
import {NYC_STATION_COST} from './nyc-corridor.ts';
import {publishedTrack, type BrooklynPack,minimumPublishedTransfer} from './nyc-brooklyn-services.ts';
import {NYC_PLATFORM,samePlatformPoint} from './nyc-interchanges.ts';

export const NYC_Q_HEADER=[-73.98795,40.749567] as const;
const NYC_Q_TERMINAL=[-73.97689,40.68446] as const;
export function buildQProposal(pack:BrooklynPack,firstStationId:number,lineId:number){
    if(pack.id!=='broadway-brooklyn')throw Error('The Q corridor needs the published Broadway sample.');
    const p=pack.patterns.find(p=>p.route==='Q'&&p.direction===1);
    if(!p)throw Error('No downtown Q geometry was published in the selected sample.');
    if([['L03','R20'],['635','R20'],['639','Q01']].some(([a,b])=>
        minimumPublishedTransfer([pack],a,b)!==180||minimumPublishedTransfer([pack],b,a)!==180))
        throw Error('The Q interchange data differ from the recorded MTA stop connections.');
    const track=publishedTrack(p);
    const stops=['R17','R20','Q01','R30','D24'];
    const stations=stops.map((stop,i)=>{
        if(pack.platforms[p.platforms[i]]?.[0]!==stop)throw Error('Unexpected stop order on the published downtown Q.');
        const id=firstStationId+i,name=pack.stations[stop][0];
        return {type:'Feature',id,geometry:{type:'Point',coordinates:track[p.stopVertices[i]]},
            properties:{id,name:stop==='R20'||stop==='Q01'?name+' (Q)':name,cost:NYC_STATION_COST}};
    });
    const coords=track.slice(p.stopVertices[0],p.stopVertices[4]+1);
    if(!samePlatformPoint(coords[0],NYC_Q_HEADER)||!samePlatformPoint(coords.at(-1)!,NYC_Q_TERMINAL)||
       !samePlatformPoint(stations[1].geometry.coordinates,NYC_PLATFORM.R20)||
       !samePlatformPoint(stations[2].geometry.coordinates,NYC_PLATFORM.Q01))throw Error('The Q anchors must follow the published coordinates.');
    // Economy coefficients, fleet and dispatch used by the game, not a statement of construction costs or current service.
    const radians=Math.PI/180;
    let meters=0;
    for(let i=1;i<coords.length;i++){
        const a=coords[i-1],b=coords[i],lat=(a[1]+b[1])/2*radians;
        meters+=6371000*radians*Math.hypot(b[1]-a[1],(b[0]-a[0])*Math.cos(lat));
    }
    const civil=Math.round(meters*5000*1.8),cost=civil+stations.length*NYC_STATION_COST;
    const layout=normalizeLayout({stations,lines:[{type:'Feature',id:lineId,geometry:{type:'LineString',coordinates:coords},
        properties:{id:lineId,color:'#e6b140',cost:civil,buildMethod:'tbm',elevation:-18,trackCount:'parallel',fleet:5,interval:360}}]});
    return {layout,cost,meters};
}

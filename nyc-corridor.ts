import data from './assets/cities/NYC/nyc-l-14st-bedford.json' with {type:'json'};
import six from "./assets/cities/NYC/nyc-6-grand-central-brooklyn-bridge.json" with {type:"json"};
import {normalizeLayout} from './scenario-storage.ts';
export const NYC_STATION_COST=25000000;
export const NYC_TRACK_COST=Math.round(data.meta.lengthMeters*5000*1.8);
export const NYC_CORRIDOR_COST=NYC_TRACK_COST+data.stations.length*NYC_STATION_COST;
export const NYC_OPENING_HOUR=7*3600;
export function nycCorridorLayout(){
    return normalizeLayout({stations:data.stations.map((s,i)=>({type:'Feature',id:i+1,
        geometry:{type:'Point',coordinates:data.track[s.vertex]},properties:{id:i+1,name:s.name,cost:NYC_STATION_COST}})),
        lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:data.track},properties:{id:1,color:'#506883',
            cost:NYC_TRACK_COST,buildMethod:'tbm',elevation:-18,trackCount:'parallel',fleet:3,interval:360}}]});
}

export const NYC_SIX_TRACK_COST=Math.round(six.meta.lengthMeters*5000*1.8);
export const NYC_SIX_COST=NYC_SIX_TRACK_COST+six.stations.length*NYC_STATION_COST;
export function nycSixLayout(firstStation:number,lineId:number){
    return normalizeLayout({stations:six.stations.map((s,i)=>({type:'Feature',id:firstStation+i,
        geometry:{type:'Point',coordinates:six.track[s.vertex]},properties:{id:firstStation+i,name:s.id==='635'?'14 St-Union Sq (6)':s.name,cost:NYC_STATION_COST}})),
        lines:[{type:'Feature',id:lineId,geometry:{type:'LineString',coordinates:six.track},properties:{id:lineId,color:'#158658',
            cost:NYC_SIX_TRACK_COST,buildMethod:'tbm',elevation:-18,trackCount:'parallel',fleet:4,interval:300}}]});
}

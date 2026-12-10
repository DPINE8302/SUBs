import asset from './assets/bangkok-blue-corridor.json' with {type:'json'};
import {normalizeLayout} from './scenario-storage.ts';

// Mapped horizontal alignment only. All costs, speed, fleet and headway are game values.
const STATION_COST = 25_000_000;
const TRACK_COST = Math.round(asset.source.lengthMeters * 5000);
export const BLUE_CORRIDOR_COST = TRACK_COST + asset.stations.length * STATION_COST;
export const BLUE_CORRIDOR_INTERVAL = 240;

export function blueCorridorLayout() {
    return normalizeLayout({
        stations: asset.stations.map(({id,name,vertex},i)=>({
            type:'Feature',id:i+1,geometry:{type:'Point',coordinates:asset.track[vertex]},
            properties:{id:i+1,name:id+' '+name,cost:STATION_COST}
        })),
        lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:asset.track},
            properties:{id:1,color:'#225BB1',cost:TRACK_COST,fleet:4,interval:BLUE_CORRIDOR_INTERVAL}}]
    });
}

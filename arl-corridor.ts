import asset from './assets/bangkok-arl-alignment.json' with {type:'json'};
import {normalizeLayout} from './scenario-storage.ts';
export const ARL_BASE_BUDGET=100_000_000;
export function arlCorridorLayout(fleet=4,interval=360){
    return normalizeLayout({
        stations:asset.stations.map(({id,name,vertex},i)=>({
            type:'Feature',id:i+1,geometry:{type:'Point',coordinates:asset.track[vertex]},
            properties:{id:i+1,name:id+' '+name,cost:0}
        })),
        lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:asset.track},
            properties:{id:1,color:'#994441',cost:0,fleet,interval}}]
    });
}

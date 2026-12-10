type Coords=readonly number[];
export type GroundNetworkPack={
    meta:{points:number;pairs:number};
    rows:readonly (readonly [number,number,number,number,number])[];
    stationAccess:readonly (readonly [Coords,readonly number[],readonly number[]])[];
};
const coordKey=(p:Coords)=>p.map(v=>Math.round(v*1e7)).join(',');
export function nycGroundCosts(data:GroundNetworkPack) {
    const size=data.meta.points;
    if(!Number.isInteger(size)||size<1||size>500||data.rows.length!==data.meta.pairs)throw Error('Invalid NYC ground counts');
    const path=new Int32Array(size*size*3).fill(-1);
    const known=new Set<number>();
    for(const [from,to,driveMeters,driveSeconds,walkMeters] of data.rows){
        if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||from>=size||to<0||to>=size||
            !Number.isInteger(driveMeters)||driveMeters<-1||!Number.isInteger(driveSeconds)||driveSeconds<-1||
            !Number.isInteger(walkMeters)||walkMeters<-2)throw Error('Invalid NYC ground option');
        const i=(from*size+to)*3;
        if(known.has(i))throw Error('Duplicate NYC ground option');
        known.add(i);
        path[i]=driveMeters;path[i+1]=driveSeconds;path[i+2]=walkMeters;
    }
    const stations=new Map(data.stationAccess.map(([coord,from,to])=>{
        if(coord.length!==2||from.length!==size||to.length!==size)throw Error('Invalid NYC platform catchment');
        return [coordKey(coord),[from,to]] as const;
    }));
    return {
        between(a:number,b:number){
            const i=(a*size+b)*3,w=path[i+2];
            return {driveMeters:path[i]>=0?path[i]:undefined,driveSeconds:path[i+1]>=0?path[i+1]:undefined,
                walkMeters:w===-2?Infinity:w>=0?w:undefined};
        },
        access(tract:number,station:Coords,egress:boolean):number|undefined{
            const distance=stations.get(coordKey(station))?.[Number(egress)][tract];
            return distance===-2?Infinity:distance===undefined||distance<0?undefined:distance;
        }
    };
}

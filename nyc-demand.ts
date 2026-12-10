export type NycJobPack={meta:{primaryJobs:number;year:number};tracts:readonly (readonly [string,number,number])[];jobs:readonly (readonly [number,number,number])[]};
type Coord=[number,number];
export const NYC_MODELED_SAMPLE_SCALE=.22; // Simulated sample share, not measured ridership.
const AM=[0,0,0,0,0,.02,.10,.24,.32,.20,.08,.04];
const PM=[0,0,0,.04,.12,.23,.27,.20,.09,.04,.01,0];
export function nycTripIntake(hour:number,tickSeconds:number,total:number){
    const h=((hour%24)+24)%24;
    const ratio=h<12?AM[h]:PM[h-12];
    return Math.min(84,total*NYC_MODELED_SAMPLE_SCALE*ratio*tickSeconds/3600);
}
export function buildNycDemand(pack:NycJobPack){
    const tractList=pack.tracts.map(([id,x,y])=>{
        if(!/^360(05|47|61|81|85)\d{6}$/.test(id)||!Number.isFinite(x)||!Number.isFinite(y)||x> -73||x< -75||y<40||y>41)
            throw new Error('Invalid NYC tract coordinates');
        return [x,y] as Coord;
    });
    const running:number[]=[],home=new Float64Array(tractList.length);
    let total=0;
    for(const [from,to,count] of pack.jobs){
        if(!tractList[from]||!tractList[to]||!(Number.isSafeInteger(count)&&count>0))
            throw new Error('Invalid NYC job count');
        total+=count;home[from]+=count;running.push(total);
    }
    if(total!==pack.meta.primaryJobs||total<1||pack.meta.year!==2024)throw new Error('NYC job sample total mismatch');
    const homes=tractList.map(([x,y],i)=>[x,y,home[i]] as [number,number,number]).filter(p=>p[2]>0);
    return {total,homes,draw(fraction:number,hour:number):[Coord,Coord,number,number,number]{
        const target=Math.max(0,Math.min(.99999999999,fraction))*total;
        let lo=0,hi=running.length-1;
        while(lo<hi){const m=(lo+hi)>>1;if(running[m]<=target)lo=m+1;else hi=m;}
        const [a,b]=pack.jobs[lo];
        const reverse=hour%24>=12;
        const from=reverse?b:a,to=reverse?a:b;
        const h=((hour%24)+24)%24;
        // Simplified first-entry passenger-car E-ZPass baseline for a local
        // destination in the district. No credits, exemptions, or live traffic.
        const enterManhattan=!pack.tracts[from][0].startsWith('36061')&&pack.tracts[to][0].startsWith('36061')&&tractList[to][1]<40.765;
        const toll=enterManhattan?(h>=5&&h<21?9:2.25):0;
        return [tractList[from],tractList[to],toll,from,to];
    }};
}

import type { WalkGraph } from './walk-routing.ts';
import { localMeters } from './walk-routing.ts';
import { districtAt } from './bangkok-population.ts';
type Coordinates=[number,number];
export type OSMPlace=[number,number,number,string?];
export type PlacePack={meta:{bbox:number[];counts:Record<string,number>;source:string};homes:OSMPlace[];destinations:OSMPlace[];roads?:[string,Coordinates[]][];footprints?:Coordinates[][]};
type Stop={id:string|number;coords:Coordinates};
type Candidate={coords:Coordinates;meters:number;weight:number};
type StopPlaces={id:string|number,homes:Candidate[],destinations:Candidate[]};
export type BuildingTrip={from:Coordinates;to:Coordinates;fromId:string|number;toId:string|number;walkIn:number;walkOut:number};
export function prepareBuildingCatchments(places:PlacePack,walk:WalkGraph,stops:Stop[]):StopPlaces[]{
    const near=(point:Coordinates,list:OSMPlace[],reverse:boolean)=>{
        const closest=list.flatMap(([x,y,weight])=>{
            const coords:Coordinates=[x,y];
            const meters=localMeters(point,coords);
            return meters<=720?[{coords,meters,weight:Math.max(1,weight)}]:[];
        }).sort((a,b)=>a.meters-b.meters).slice(0,28);
        const paths=walk.plan(point,closest.map(x=>x.coords),reverse);
        return closest.flatMap((p,i)=>paths[i].state==='routed'&&paths[i].meters<=1200?
            [{...p,meters:paths[i].meters,weight:p.weight*(reverse?(districtAt(p.coords)?.registeredThai??100_000)/100_000:1)}]:[]);
    };
    return stops.flatMap(stop=>{
        if(!walk.covered(stop.coords))return [];
        const homes=near(stop.coords,places.homes,true);
        const destinations=near(stop.coords,places.destinations,false);
        return homes.length||destinations.length?[{id:stop.id,homes,destinations}]:[];
    });
}
function weighted<T extends {weight:number}>(items:T[],random:()=>number):T|undefined{
    let n=items.reduce((a,b)=>a+b.weight,0)*random();
    for(const item of items)if((n-=item.weight)<0)return item;
    return items.at(-1);
}
export function sampleBuildingTrip(groups:StopPlaces[],random:()=>number):BuildingTrip|null{
    const destinations=groups.filter(g=>g.destinations.length);
    const origins=groups.filter(g=>g.homes.length&&destinations.some(d=>d.id!==g.id));
    if(!origins.length)return null;
    const a=origins[Math.floor(random()*origins.length)];
    const possible=destinations.filter(g=>g.id!==a.id);
    const b=possible[Math.floor(random()*possible.length)];
    const from=weighted(a.homes,random)!,to=weighted(b.destinations,random)!;
    return {from:from.coords,to:to.coords,fromId:a.id,toId:b.id,walkIn:from.meters,walkOut:to.meters};
}

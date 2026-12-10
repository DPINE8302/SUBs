import {districtAt} from './bangkok-population.ts';

type Coordinates=[number,number];
export type CatchmentStop={id:string|number;coords:Coordinates};
type Cell={coords:Coordinates;cumulative:number};
type Catchment={id:string|number;cells:Cell[];weight:number;cumulative:number};
export const LOCAL_TRIP_SHARE=.60;
const CELL_RECIPROCAL=600; // approximate 180 m, fixed cells across overlapping stops
const MAX_WALK_SQUARED=.0053**2;
// Sample districts within walking distance of actual served stops. A shared cell
// belongs to the nearest stop once, so stacking stops cannot multiply demand.
export function buildStationCatchments(stops:CatchmentStop[]):Catchment[]{
    const cells=new Map<string,{coords:Coordinates;index:number;distance:number}>();
    for(let i=0;i<stops.length;i++){
        const [x,y]=stops[i].coords,cx=Math.round(x*CELL_RECIPROCAL),cy=Math.round(y*CELL_RECIPROCAL);
        for(let dx=-3;dx<=3;dx++)for(let dy=-3;dy<=3;dy++){
            const coords:Coordinates=[(cx+dx)/CELL_RECIPROCAL,(cy+dy)/CELL_RECIPROCAL];
            const d=((coords[0]-x)*.976)**2+(coords[1]-y)**2;
            if(d>MAX_WALK_SQUARED)continue;
            const key=(cx+dx)+','+(cy+dy);
            if(d<(cells.get(key)?.distance??Infinity))cells.set(key,{coords,index:i,distance:d});
        }
    }
    const groups=stops.map(({id})=>({id,cells:[] as Cell[],weight:0,cumulative:0}));
    for(const value of cells.values()){
        const district=districtAt(value.coords);if(!district)continue;
        const group=groups[value.index];
        group.weight+=district.registeredThai/district.areaKm2;
        group.cells.push({coords:value.coords,cumulative:group.weight});
    }
    let total=0;
    return groups.filter(g=>g.weight>0).map(g=>({...g,cumulative:total+=g.weight}));
}
export function sampleCatchmentTrip(groups:Catchment[],random:()=>number):[Coordinates,Coordinates]|null {
    if(groups.length<2)return null;
    const total=groups.at(-1)!.cumulative;
    function groupAt(target:number){
        let low=0,high=groups.length-1;
        while(low<high){
            const mid=(low+high)>>>1;
            if(target<groups[mid].cumulative)high=mid;else low=mid+1;
        }
        return groups[low];
    }
    function point(g:Catchment){
        const target=random()*g.weight;
        return (g.cells.find(c=>target<c.cumulative)??g.cells.at(-1)!).coords;
    }
    const a=groupAt(total*random());
    const second=(total-a.weight)*random();
    const b=groupAt(second<a.cumulative-a.weight?second:second+a.weight);
    return [point(a),point(b)];
}

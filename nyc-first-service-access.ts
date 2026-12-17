// Negative-only first-service diagnostic. Geometry is a necessary bound on
// modeled rail access, not evidence of a connected trip or available service.
type Point = [number,number];
type ServedStop = {id:number|string;coords:number[]};
type EndpointGrid = ReadonlyMap<string,readonly Point[]>;
const CELL_DEGREES=.03;
const MAX_TRACTS=500;
export const NYC_FIRST_SERVICE_MAX_LAYOUT=1000;
const MAX_DISTANCE_CHECKS=8192;

function validPoint(p:number[]){
    return Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Math.abs(p[0])<=180&&Number.isFinite(p[1])&&Math.abs(p[1])<=90;
}
const cell=(c:number)=>Math.floor(c/CELL_DEGREES);
export function indexNycSampleEndpoints(points:readonly Point[]|undefined):EndpointGrid|undefined{
    if(!points?.length||points.length>MAX_TRACTS)return;
    const grid=new Map<string,Point[]>();
    for(const point of points){
        if(!Array.isArray(point)||point.length!==2)return;
        const [x,y]=point;
        // Keep this envelope equivalent to the validated NYC job packs.
        if(!(x>=-75&&x<=-73&&y>=40&&y<=41))return;
        const key=cell(x)+':'+cell(y),list=grid.get(key)??[];
        list.push([x,y]);grid.set(key,list);
    }
    return grid;
}
export function nycSampleAccessUpperBound(grid:EndpointGrid|undefined,served:readonly ServedStop[],
    distance:(a:number[],b:number[])=>number,limit:number):0|1|undefined {
    // 0.03° is larger than either angular component of a <=1800 m arc
    // touching [40°,41°] N. If the model's access limit changes, stay unknown.
    if(!grid||served.length<2||served.length>NYC_FIRST_SERVICE_MAX_LAYOUT||limit!==1800)return;
    let first:ServedStop['id']|undefined,checks=0;
    for(const stop of served){
        if(!validPoint(stop.coords)||(typeof stop.id!=='string'&&!Number.isSafeInteger(stop.id)))return;
        if(first===stop.id)continue;
        const [x,y]=stop.coords;
        if(x< -75-CELL_DEGREES||x> -73+CELL_DEGREES||y<40-CELL_DEGREES||y>41+CELL_DEGREES)continue;
        const u=cell(x),v=cell(y);
        let found=false;
        within:for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
            for(const endpoint of grid.get((u+i)+':'+(v+j))??[]){
                if(++checks>MAX_DISTANCE_CHECKS)return;
                if(distance(stop.coords,endpoint)<=limit){found=true;break within;}
            }
        }
        if(!found)continue;
        if(first!==undefined)return;
        first=stop.id;
    }
    return first===undefined?0:1;
}

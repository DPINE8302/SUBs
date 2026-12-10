import rawDistricts from './assets/bma-2025-districts.json' with {type:'json'};
type Coordinate=readonly [number,number];
type Polygon=Coordinate[][];
type DistrictRow=[string,string,string,number,number,[number,number,number,number],Polygon[]];
const rows=rawDistricts as DistrictRow[];
export const POPULATION_YEAR=2025;
export const BMA_POPULATION_SOURCE='https://webportal.bangkok.go.th/public/user_files_editor/130/BMA%20STATISTIC/BMA_Stat_68.pdf#page=44';
export const BMA_BOUNDARY_SOURCE='https://data.go.th/dataset/district';
export const BMA_REGISTERED_THAI_TOTAL=5_319_580;
export type DistrictPopulation={code:string;thai:string;name:string;registeredThai:number;areaKm2:number};
export function bangkokDistricts():DistrictPopulation[]{
    return rows.map(([code,thai,name,registeredThai,areaKm2])=>({code,thai,name,registeredThai,areaKm2}));
}
function ringContains(ring:Coordinate[],x:number,y:number){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [ax,ay]=ring[i],[bx,by]=ring[j];
        if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
    }
    return inside;
}
export function districtAt(coords:readonly number[]):DistrictPopulation|null {
    const [x,y]=coords;
    for(const [code,thai,name,registeredThai,areaKm2,[west,south,east,north],polygons] of rows){
        if(x<west||x>east||y<south||y>north)continue;
        if(polygons.some(([outside,...holes])=>ringContains(outside,x,y)&&!holes.some(r=>ringContains(r,x,y)))){
            return {code,thai,name,registeredThai,areaKm2};
        }
    }
    return null;
}
export function sandboxPopulationGrid(){
    // Keep the existing central-Bangkok game area and total demand budget.
    // The distribution, not the number of simulated trips, follows district densities.
    const cells:{coords:[number,number];density:number}[]=[];
    for(let i=0;i<20;i++)for(let j=0;j<20;j++){
        const coords:[number,number]=[100.4+(i+.5)*.01,13.7+(j+.5)*.005];
        const district=districtAt(coords);
        if(district)cells.push({coords,density:district.registeredThai/district.areaKm2});
    }
    const total=cells.reduce((n,c)=>n+c.density,0);
    return cells.map(c=>({coords:c.coords,weight:Math.max(1,Math.round(c.density/total*27629))}));
}

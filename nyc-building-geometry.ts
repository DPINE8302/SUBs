/** NYC public roof-height/footprint data, not building or tunnel engineering clearance.
 * Fetch and decode selected local tiles on demand. Standard WGS84 GeoJSON for any renderer. */
import type {Feature,FeatureCollection,MultiPolygon,Polygon,Position} from 'geojson';
import manifest from './assets/cities/NYC/nyc-building-manifest.json' with {type:'json'};

export type NycBuildingProperties={id:string;heightM:number|null;heightSource:'nyc-roof'|'unreported';
    groundElevationM:number|null;minTunnelDepthM:null};
export type NycBuildings=FeatureCollection<Polygon|MultiPolygon,NycBuildingProperties>;
type Box=[number,number,number,number];
type PackedRow=[number,number|null,number|null,number[][][]];
type Tile={v:number;origin:number[];rows:PackedRow[]};
type Entry={box:Box;row:PackedRow;feature?:Feature<Polygon|MultiPolygon,NycBuildingProperties>};
type IndexedTile={origin:number[];entries:Entry[]};
const intersects=(a:readonly number[],b:readonly number[])=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const boxOk=(b:readonly number[])=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]<=b[2]&&b[1]<=b[3];
export const NYC_BUILDING_COVERAGE=manifest.tiles.map(t=>({name:t.name,bbox:t.bbox,features:t.count,reportedHeights:t.heights}));
export const NYC_BUILDING_SOURCE=manifest.dataset;
export const NYC_BUILDING_ATTRIBUTION=manifest.attribution;

export function selectNycBuildingTiles(box?:readonly number[]) {
    if(box!==undefined&&!boxOk(box))throw Error('Invalid building viewport');
    return NYC_BUILDING_COVERAGE.filter(t=>!box||intersects(t.bbox,box));
}
function indexTile(pack:Tile):IndexedTile {
    if(pack.v!==1||pack.origin.length!==2||!pack.origin.every(Number.isSafeInteger)||!Array.isArray(pack.rows))throw Error('Invalid NYC building pack');
    const [ox,oy]=pack.origin, ids=new Set<number>();
    const entries=pack.rows.map(row=>{
        const [id,h,g,polygons]=row;
        if(!Number.isSafeInteger(id)||ids.has(id)||h!==null&&(!Number.isSafeInteger(h)||h<0)||
           g!==null&&!Number.isSafeInteger(g)||!Array.isArray(polygons)||!polygons.length)throw Error('Invalid NYC building attributes');
        ids.add(id);
        const bounds:Box=[Infinity,Infinity,-Infinity,-Infinity];
        for(const poly of polygons){
            if(!poly.length)throw Error('Empty footprint polygon');
            for(const ring of poly){
                if(ring.length%2||ring.length<6)throw Error('Invalid footprint ring');
                let x=ox,y=oy;
                for(let i=0;i<ring.length;i+=2){
                    const dx=ring[i],dy=ring[i+1];if(!Number.isSafeInteger(dx)||!Number.isSafeInteger(dy))throw Error('Invalid footprint delta');
                    x+=dx;y+=dy;bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
                    bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
                }
            }
        }
        return {row,box:bounds.map(v=>v/1e6) as Box};
    });
    return {origin:pack.origin,entries};
}
function unpack(entry:Entry,origin:number[]):Feature<Polygon|MultiPolygon,NycBuildingProperties>{
    if(entry.feature)return entry.feature;
    const [raw,height,ground,polys]=entry.row,id='nyc-oti-'+raw;
    const shapes=polys.map(poly=>poly.map(r=>{
        let x=origin[0],y=origin[1];const pts:Position[]=[];
        for(let i=0;i<r.length;i+=2){x+=r[i];y+=r[i+1];pts.push([x/1e6,y/1e6]);}
        pts.push(pts[0]);return pts;
    }));
    const geometry:Polygon|MultiPolygon=shapes.length===1?{type:'Polygon',coordinates:shapes[0]}:{type:'MultiPolygon',coordinates:shapes};
    return entry.feature={type:'Feature',id,bbox:entry.box,geometry,properties:{id,heightM:height===null?null:height/10,
        heightSource:height===null?'unreported':'nyc-roof',groundElevationM:ground===null?null:ground/10,minTunnelDepthM:null}};
}
function include(tile:IndexedTile,box:readonly number[]|undefined,seen:Set<number>,out:NycBuildings){
    for(const e of tile.entries){
        const id=e.row[0];if(seen.has(id)||box&&!intersects(e.box,box))continue;
        seen.add(id);out.features.push(unpack(e,tile.origin));
    }
}
/** Decoder also available outside the browser for offline map builds and tests. */
export function decodeNycBuildings(pack:Tile,viewport?:readonly number[]):NycBuildings{
    if(viewport!==undefined&&!boxOk(viewport))throw Error('Invalid building viewport');
    const out:NycBuildings={type:'FeatureCollection',features:[]};include(indexTile(pack),viewport,new Set<number>(),out);return out;
}
async function loadTile(name:string){
    const url=new URL(`./assets/cities/NYC/nyc-building-${name}.json.gz`,import.meta.url);
    const response=await fetch(url);if(!response.ok)throw Error('Unable to load NYC footprint survey ('+response.status+')');
    const bytes=await response.arrayBuffer(),a=new Uint8Array(bytes);
    const data=a[0]===31&&a[1]===139?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():
        JSON.parse(new TextDecoder().decode(a));
    return indexTile(data);
}
const tileCache=new Map<string,Promise<IndexedTile>>();
/** Pass visible map bounds to avoid fetching out-of-view districts. Unknown area returns no fabricated geometry.
 * Propagates errors: do not mislabel a failed fetch as surveyed empty land. */
export async function loadNycBuildings(viewport?:readonly number[]):Promise<NycBuildings>{
    const tiles=await Promise.all(selectNycBuildingTiles(viewport).map(({name})=>{
        let q=tileCache.get(name);
        if(!q){q=loadTile(name).catch(err=>{tileCache.delete(name);throw err;});tileCache.set(name,q);}
        return q;
    }));
    const out:NycBuildings={type:'FeatureCollection',features:[]},seen=new Set<number>();
    for(const tile of tiles)include(tile,viewport,seen,out);return out;
}

/** Union coverage along every leg of a blueprint, not its endpoints or one city-wide envelope.
 * "inside" says the source tile(s) were surveyed; it does NOT mean an obstacle-free route. */
export function getNycBuildingCoverage(points:readonly (readonly number[])[]):'inside'|'partial'|'outside'|'unavailable'{
    if(!Array.isArray(points)||points.length<2||points.some(p=>!Array.isArray(p)||p.length!==2||
        !p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>90))return 'unavailable';
    let covered=false,gap=false,nonzero=false;
    for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1];
        if(Math.abs(dx)>180)return 'unavailable';
        if(!dx&&!dy)continue;
        nonzero=true;const ranges:number[][]=[];
        for(const {bbox} of NYC_BUILDING_COVERAGE){
            let lo=0,hi=1;
            for(let axis=0;axis<2;axis++){
                const delta=axis===0?dx:dy;
                if(delta===0){if(a[axis]<bbox[axis]||a[axis]>bbox[axis+2]){hi=0;break;}continue;}
                const s=(bbox[axis]-a[axis])/delta,t=(bbox[axis+2]-a[axis])/delta;
                lo=Math.max(lo,Math.min(s,t));hi=Math.min(hi,Math.max(s,t));
            }
            if(hi-lo>1e-10)ranges.push([lo,hi]);
        }
        ranges.sort((s,t)=>s[0]-t[0]);let edge=0;
        for(const [u,v] of ranges){if(u>edge+1e-10)gap=true;edge=Math.max(edge,v);covered=true;}
        if(edge<1-1e-10)gap=true;
        if(covered&&gap)return 'partial';
    }
    return !nonzero?'unavailable':!covered?'outside':gap?'partial':'inside';
}

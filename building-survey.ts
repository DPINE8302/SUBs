/** Approximate construction alignment survey against real, sampled OSM footprints. */
type Point = [number, number];
type Box = [number, number, number, number];
type Coverage = 'within-bounds' | 'partial' | 'outside' | 'unavailable';
export type BuildingMethod = 'cutAndCover' | 'viaduct' | 'deepBore';
type SurfaceMethod = Exclude<BuildingMethod, 'deepBore'>;

type Settings = { halfWidthMeters?: number; gameUnitsPerExposedFootprint?: number };
export type BuildingSurveyPolicy = Partial<Record<SurfaceMethod, Settings>>;
export type BuildingSurveyOptions = {sourceSampled?:boolean;
  /** Availability masks for non-contiguous city packs, not one falsely continuous box. */
  coverageBoxes?:readonly (readonly number[])[];
};
export interface MethodImpact {
  coverage: Coverage;
  corridorHalfWidthMeters: number;
  footprintsExposed: number;
  modeledExtraCapitalCost: number | null;
}
type GeographicRing = readonly (readonly number[])[];
type PolygonInput = {geometry:{type:string;coordinates:unknown}; id?:string|number;properties?:Record<string,unknown>};
export type BuildingSurveyShape = GeographicRing | PolygonInput;
export interface BuildingHit {
  /** Input array position, not an OSM/municipal parcel ID. id is authoritative only when supplied. */
  index:number; id:string; anchor:Point; ring:Point[]; holes:Point[][]; distanceMeters:number; direct:boolean;
  heightMeters:number|null; heightSource:string|null; minTunnelDepthM:number|null;
}
export interface BuildingSurveyResult {
  sourceKind?:'osm'|'nyc-oti'|'mapped';
  /** Only positively observed features within the widest modeled surface exposure band. */
  hits?:BuildingHit[];
  coverage: Coverage;
  sourceSampled: boolean;
  routeLengthMeters: number;
  surveyedCenterlineMeters: number;
  exactFootprintsCrossed: number;
  indexedFootprints: number;
  methods: Record<BuildingMethod, MethodImpact>;
}

const METERS_PER_DEGREE = Math.PI / 180 * 6371008.8;
const GRID_METERS = 160;
const EPS_METERS = 0.00001;
const EPS_SQ = EPS_METERS ** 2;
const DEFAULT_HALF_WIDTH = { cutAndCover: 16, viaduct: 8 } as const;
const MAX_WIDTH = 500;

function isGeoPoint(p: readonly number[]): boolean {
  return p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
      && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
}

function validBox(p: readonly number[]): p is Box {
  return p.length === 4 && isGeoPoint(p.slice(0, 2)) && isGeoPoint(p.slice(2, 4))
      && p[0] < p[2] && p[1] < p[3] && p[2] - p[0] < 2 && p[3] - p[1] < 2;
}

function contains(b: Box, a: Point, padding = 0): boolean {
  return a[0] >= b[0] + padding && a[0] <= b[2] - padding
      && a[1] >= b[1] + padding && a[1] <= b[3] - padding;
}

function overlap(a: Box, b: Box): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function segmentBox(a: Point, b: Point, padding = 0): Box {
  return [Math.min(a[0], b[0]) - padding, Math.min(a[1], b[1]) - padding,
          Math.max(a[0], b[0]) + padding, Math.max(a[1], b[1]) + padding];
}

function clip(a: Point, b: Point, box: Box): [Point, Point] | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, a[0]-box[0]], [dx, box[2]-a[0]], [-dy, a[1]-box[1]], [dy, box[3]-a[1]]]) {
    if (p === 0 && q < 0) return null;
    if (p < 0) t0 = Math.max(t0, q / p);
    else if (p > 0) t1 = Math.min(t1, q / p);
    if (t0 > t1) return null;
  }
  return [[a[0]+dx*t0,a[1]+dy*t0], [a[0]+dx*t1,a[1]+dy*t1]];
}

function distSq(a: Point, b: Point): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
}

function pointSegmentDistSq(p: Point, a: Point, b: Point): number {
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const d2 = dx*dx + dy*dy;
  if (d2 <= EPS_SQ) return distSq(p, a);
  const t = Math.max(0, Math.min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d2));
  return distSq(p, [a[0]+t*dx, a[1]+t*dy]);
}

function cross(a: Point, b: Point, c: Point): number {
  return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
}

function properCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const ac = cross(a,b,c), ad = cross(a,b,d), ca = cross(c,d,a), cb = cross(c,d,b);
  return ((ac > 0 && ad < 0) || (ac < 0 && ad > 0)) && ((ca > 0 && cb < 0) || (ca < 0 && cb > 0));
}

function insidePolygon(p: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i-1], b = ring[i];
    if ((a[1] > p[1]) !== (b[1] > p[1]) &&
      p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function segmentBoundaryDistanceSq(a: Point, b: Point, ring: Point[]): number {
  let best = Infinity;
  const box = segmentBox(a,b);
  for (let i = 1; i < ring.length; i++) {
    const c = ring[i-1], d = ring[i];
    if (overlap(box, segmentBox(c,d)) && properCross(a,b,c,d)) return 0;
    best = Math.min(best, pointSegmentDistSq(c,a,b), pointSegmentDistSq(d,a,b),
      pointSegmentDistSq(a,c,d), pointSegmentDistSq(b,c,d));
    if (best <= EPS_SQ) return 0;
  }
  return best;
}

function polygonDistanceSq(a:Point,b:Point,rings:Point[][]):number {
  const inside=(p:Point)=>insidePolygon(p,rings[0])&&!rings.slice(1).some(r=>insidePolygon(p,r));
  if(inside(a)||inside(b))return 0;
  let best=Infinity;
  for(const r of rings){best=Math.min(best,segmentBoundaryDistanceSq(a,b,r));if(best<=EPS_SQ)return 0;}
  return best;
}
// Anchor labels in filled polygon space, including concave outlines and courtyard polygons.
function labelPoint(rings:Point[][],box:Box):Point{
  const y=box[1]+(box[3]-box[1])*.499999; const crossings:number[]=[];
  for(const ring of rings)for(let i=1;i<ring.length;i++){
    const a=ring[i-1],b=ring[i];
    if((a[1]>y)!==(b[1]>y))crossings.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
  }
  crossings.sort((a,b)=>a-b);let best=0,point=rings[0][0];
  for(let j=1;j<crossings.length;j+=2)if(crossings[j]-crossings[j-1]>best){
    best=crossings[j]-crossings[j-1];point=[(crossings[j]+crossings[j-1])/2,y];
  }
  return point;
}

function gridKeys(box: Box, visit: (key: string) => void): void {
  for (let x = Math.floor(box[0] / GRID_METERS); x <= Math.floor(box[2] / GRID_METERS); x++)
    for (let y = Math.floor(box[1] / GRID_METERS); y <= Math.floor(box[3] / GRID_METERS); y++)
      visit(x + ',' + y);
}

function width(value: number | undefined, fallback: number) {
  return value != null && Number.isFinite(value) && value >= 0 && value <= MAX_WIDTH ? value : fallback;
}

function constructionCost(rate: number | undefined, count: number, coverage: Coverage, sampled: boolean): number | null {
  // Unknown input pricing or unverified coverage must never display as free.
  if (coverage !== 'within-bounds' || (sampled && count === 0) ||
      rate == null || !Number.isFinite(rate) || rate < 0) return null;
  const cost = rate * count;
  return Number.isFinite(cost) ? cost : null;
}

/**
 * Build this once per footprint dataset, not at each pointer event.
 * Local equirectangular projection is for city-scale data only.
 */
export function createBuildingSurvey(
    footprints: readonly BuildingSurveyShape[],
    bounds: readonly number[],
    options: BuildingSurveyOptions = {},
) {
  const sourceSampled = options.sourceSampled ?? true;
  // Legacy rings are the original OSM survey pack; named NYC municipal features must never
  // inherit the Bangkok OSM attribution in the UI. Arbitrary sources are labeled generically.
  const sourceKind=footprints.length&&footprints.every(shape=>!Array.isArray(shape)&&
    String((shape as PolygonInput).properties?.id??(shape as PolygonInput).id??'').startsWith('nyc-oti-'))?'nyc-oti':
    footprints.every(Array.isArray)?'osm':'mapped';
  const hasBounds = validBox(bounds);
  const centerLon = (bounds[0] + bounds[2]) / 2, centerLat = (bounds[1] + bounds[3]) / 2;
  const sx = METERS_PER_DEGREE * Math.cos(centerLat * Math.PI / 180);
  const project = (p: readonly number[]): Point => [(p[0]-centerLon)*sx, (p[1]-centerLat)*METERS_PER_DEGREE];
  const low = project(bounds.slice(0,2)), high = project(bounds.slice(2));
  const box: Box = [...low,...high];
  const tileBoxes:Box[]=(options.coverageBoxes??(hasBounds?[bounds]:[])).filter(validBox).map(b=>[...project(b.slice(0,2)),...project(b.slice(2))] as Box);
  // Parameter intervals for the union of covered boxes. Overlaps are counted once; a gap remains unknown.
  const coverageSpans=(a:Point,b:Point,pad:number)=>{
    const intervals:[number,number][]=[];const dx=b[0]-a[0],dy=b[1]-a[1];
    const t=(p:Point)=>Math.abs(dx)>=Math.abs(dy)?(p[0]-a[0])/dx:(p[1]-a[1])/dy;
    for(const tile of tileBoxes){
      const inset:Box=[tile[0]+pad,tile[1]+pad,tile[2]-pad,tile[3]-pad];
      if(inset[0]>=inset[2]||inset[1]>=inset[3])continue;
      const hit=clip(a,b,inset);if(hit)intervals.push([t(hit[0]),t(hit[1])]);
    }
    const merged:[number,number][]=[];
    for(const z of intervals.sort((l,r)=>l[0]-r[0])){
      const last=merged.at(-1);
      if(last&&z[0]<=last[1]+1e-10)last[1]=Math.max(last[1],z[1]);
      else if(z[1]>z[0])merged.push(z);
    }
    return merged;
  };
  const complete=(spans:[number,number][])=>spans.length===1&&spans[0][0]<=1e-9&&spans[0][1]>=1-1e-9;
  const unproject=([x,y]:Point):Point=>[x/sx+centerLon,y/METERS_PER_DEGREE+centerLat];
  type Part={rings:Point[][];box:Box;index:number;key:string;heightMeters:number|null;heightSource:string|null;minTunnelDepthM:number|null};
  const store:Part[]=[];
  const duplicate = new Set<string>();
  const grid = new Map<string, number[]>();
  const sources=new Set<string>();
  const known=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
  if (hasBounds) for (const [index,shape] of footprints.entries()) {
    const f=shape as PolygonInput;
    const ringsInput:unknown=Array.isArray(shape)?[[shape]]:f.geometry?.type==='Polygon'?[f.geometry.coordinates]:
        f.geometry?.type==='MultiPolygon'?f.geometry.coordinates:null;
    if(!Array.isArray(ringsInput))continue;
    const source=f.properties?.id??f.id;
    const key=(typeof source==='string'&&source.length>0||typeof source==='number'&&Number.isFinite(source))?'source:'+source:'footprint:'+index;
    const heightMeters=known(f.properties?.heightM);
    const heightSource=typeof f.properties?.heightSource==='string'?f.properties.heightSource:null;
    const minTunnelDepthM=known(f.properties?.minTunnelDepthM);
    for(const poly of ringsInput){
      if(!Array.isArray(poly)||!poly.length)continue;
      const rings:Point[][]=[];const signatures:string[]=[];
      for(const coords of poly){
        if(!Array.isArray(coords)||coords.length<4||!coords.every(p=>Array.isArray(p)&&isGeoPoint(p)))break;
        const ring=coords.map(project).filter((p,i,ar)=>i===0||distSq(p,ar[i-1])>EPS_SQ);
        if(ring.length<4||distSq(ring[0],ring[ring.length-1])>EPS_SQ||
           (Array.isArray(shape)?!ring.every(p=>contains(box,p)):coords.some(p=>Math.abs(p[0]-centerLon)>2||Math.abs(p[1]-centerLat)>2)))break;
        let area=0;const edges:string[]=[];
        for(let i=1;i<ring.length;i++){
          const p=ring[i-1],q=ring[i];area+=p[0]*q[1]-q[0]*p[1];
          const a=p.join(),b=q.join();edges.push(a<b?a+'/'+b:b+'/'+a);
        }
        if(Math.abs(area)<=EPS_SQ)break;
        rings.push(ring);signatures.push(edges.sort().join(';'));
      }
      if(!rings.length||rings.length!==poly.length)continue; // malformed holes must not become filled ground
      const signature=signatures[0]+'#'+signatures.slice(1).sort().join('#');
      if(duplicate.has(signature))continue;
      duplicate.add(signature);
      const ringBox=segmentBox(rings[0][0],rings[0][0]);
      for(const [x,y] of rings[0]){ringBox[0]=Math.min(ringBox[0],x);ringBox[1]=Math.min(ringBox[1],y);ringBox[2]=Math.max(ringBox[2],x);ringBox[3]=Math.max(ringBox[3],y);}
      if(!overlap(box,ringBox))continue;
      sources.add(key);
      const id=store.push({rings,box:ringBox,index,key,heightMeters,heightSource,minTunnelDepthM})-1;
      const clipped:Box=[Math.max(box[0],ringBox[0]),Math.max(box[1],ringBox[1]),Math.min(box[2],ringBox[2]),Math.min(box[3],ringBox[3])];
      gridKeys(clipped,k=>{const cell=grid.get(k);if(cell)cell.push(id);else grid.set(k,[id]);});
    }
  }

  function survey(polyline: readonly (readonly number[])[], policy: BuildingSurveyPolicy = {}): BuildingSurveyResult {
    const cut = width(policy.cutAndCover?.halfWidthMeters, DEFAULT_HALF_WIDTH.cutAndCover);
    const via = width(policy.viaduct?.halfWidthMeters, DEFAULT_HALF_WIDTH.viaduct);
    const radius = Math.max(cut, via);
    const hits = new Map<number, number>();
    let routeLengthMeters = 0, surveyedCenterlineMeters = 0;
    let cutFully = true, viaFully = true, centerFully = true;
    const valid = hasBounds && polyline.length >= 2 && polyline.every(isGeoPoint);
    if (valid) {
      const route = polyline.map(project);
      for (let i = 1; i < route.length; i++) {
        const a = route[i-1], b = route[i];
        const length = Math.sqrt(distSq(a,b));
        if (length <= EPS_METERS) continue;
        routeLengthMeters += length;
        const centerSlices=coverageSpans(a,b,0);
        cutFully &&= complete(coverageSpans(a,b,cut));
        viaFully &&= complete(coverageSpans(a,b,via));
        centerFully &&= complete(centerSlices);
        for(const [from,to] of centerSlices){
          const p:Point=[a[0]+from*(b[0]-a[0]),a[1]+from*(b[1]-a[1])];
          const q:Point=[a[0]+to*(b[0]-a[0]),a[1]+to*(b[1]-a[1])];
          const coveredLength = Math.sqrt(distSq(p,q));
          if (coveredLength <= EPS_METERS) continue;
          surveyedCenterlineMeters += coveredLength;
          // Subdivide index queries, not the modeled route. Avoid O(area) lookups for
          // a single long diagonal while keeping exactly the same geometric hits.
          const steps = Math.ceil(coveredLength / GRID_METERS);
          for (let j = 0; j < steps; j++) {
            const dx = (q[0]-p[0])/steps, dy = (q[1]-p[1])/steps;
            const c: Point = [p[0]+j*dx,p[1]+j*dy];
            const d: Point = [p[0]+(j+1)*dx,p[1]+(j+1)*dy];
            const search = segmentBox(c,d,radius+EPS_METERS);
            const seen = new Set<number>();
            gridKeys(search,key => {
              for (const id of grid.get(key) ?? []) {
                if (seen.has(id) || hits.get(id) === 0) continue;
                seen.add(id);
                const item = store[id];
                if (!overlap(search,item.box)) continue;
                const dist = polygonDistanceSq(c,d,item.rings);
                if (dist <= (radius+EPS_METERS)**2 && dist < (hits.get(id) ?? Infinity))
                  hits.set(id,dist);
              }
            });
          }
        }
      }
    }
    const usable = valid && routeLengthMeters > EPS_METERS && (store.length > 0 || !sourceSampled);
    const coverage = (fits: boolean): Coverage =>
      !usable ? 'unavailable' : surveyedCenterlineMeters <= EPS_METERS ? 'outside' : fits ? 'within-bounds' : 'partial';
    // A MultiPolygon (and multiple components with the same source ID) is one affected building.
    const bySource=new Map<string,{part:Part;distSq:number}>();
    for(const [idx,d] of hits){
      const part=store[idx],old=bySource.get(part.key);
      if(!old||d<old.distSq)bySource.set(part.key,{part,distSq:d});
    }
    const details:BuildingHit[]=[...bySource.values()].map(({part,distSq:d})=>({
      index:part.index,id:part.key.startsWith('source:')?part.key.slice(7):part.key,anchor:unproject(labelPoint(part.rings,part.box)),
      ring:part.rings[0].map(unproject),holes:part.rings.slice(1).map(r=>r.map(unproject)),
      distanceMeters:Math.sqrt(d),direct:d<=EPS_SQ,
      heightMeters:part.heightMeters,heightSource:part.heightSource,minTunnelDepthM:part.minTunnelDepthM,
    })).sort((a,b)=>a.distanceMeters-b.distanceMeters||a.index-b.index);
    function affected(radius: number): number {
      let count = 0;
      for (const d of details) if (d.distanceMeters <= radius+EPS_METERS) count++;
      return count;
    }
    const impact = (kind: SurfaceMethod, radius: number, fits: boolean): MethodImpact => {
      const status = coverage(fits);
      const count = affected(radius);
      return { coverage: status, corridorHalfWidthMeters: radius, footprintsExposed: count,
               modeledExtraCapitalCost: constructionCost(policy[kind]?.gameUnitsPerExposedFootprint, count, status, sourceSampled) };
    };
    const centerCoverage = coverage(centerFully);
    return {
      coverage: centerCoverage, sourceKind, sourceSampled, routeLengthMeters, surveyedCenterlineMeters,
      hits:details, indexedFootprints: sources.size, exactFootprintsCrossed: affected(0),
      methods: {
        cutAndCover: impact('cutAndCover', cut, cutFully),
        viaduct: impact('viaduct', via, viaFully),
        deepBore: { coverage: centerCoverage, corridorHalfWidthMeters: 0, footprintsExposed: 0,
                    modeledExtraCapitalCost: centerCoverage === 'within-bounds' ? 0 : null },
      },
    };
  }
  return { indexedFootprints: sources.size, survey };
}

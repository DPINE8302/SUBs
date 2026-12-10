/** Approximate construction alignment survey against real, sampled OSM footprints. */
type Point = [number, number];
type Box = [number, number, number, number];
type Coverage = 'within-bounds' | 'partial' | 'outside' | 'unavailable';
export type BuildingMethod = 'cutAndCover' | 'viaduct' | 'deepBore';
type SurfaceMethod = Exclude<BuildingMethod, 'deepBore'>;

type Settings = { halfWidthMeters?: number; gameUnitsPerExposedFootprint?: number };
export type BuildingSurveyPolicy = Partial<Record<SurfaceMethod, Settings>>;
export type BuildingSurveyOptions = { sourceSampled?: boolean };
export interface MethodImpact {
  coverage: Coverage;
  corridorHalfWidthMeters: number;
  footprintsExposed: number;
  modeledExtraCapitalCost: number | null;
}
export interface BuildingSurveyResult {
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

function segmentRingDistanceSq(a: Point, b: Point, ring: Point[]): number {
  if (insidePolygon(a, ring) || insidePolygon(b, ring)) return 0;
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
    footprints: readonly (readonly (readonly number[])[])[],
    bounds: readonly number[],
    options: BuildingSurveyOptions = {},
) {
  const sourceSampled = options.sourceSampled ?? true;
  const hasBounds = validBox(bounds);
  const centerLon = (bounds[0] + bounds[2]) / 2, centerLat = (bounds[1] + bounds[3]) / 2;
  const sx = METERS_PER_DEGREE * Math.cos(centerLat * Math.PI / 180);
  const project = (p: readonly number[]): Point => [(p[0]-centerLon)*sx, (p[1]-centerLat)*METERS_PER_DEGREE];
  const low = project(bounds.slice(0,2)), high = project(bounds.slice(2));
  const box: Box = [...low,...high];
  const store: { ring: Point[]; box: Box }[] = [];
  const duplicate = new Set<string>();
  const grid = new Map<string, number[]>();
  if (hasBounds) for (const coords of footprints) {
    if (coords.length < 4 || !coords.every(isGeoPoint)) continue;
    const ring = coords.map(project).filter((p, i, ar) => i === 0 || distSq(p, ar[i-1]) > EPS_SQ);
    if (ring.length < 4 || distSq(ring[0], ring[ring.length-1]) > EPS_SQ ||
        !ring.every(p => contains(box,p))) continue;
    const ringBox = segmentBox(ring[0],ring[0]);
    const edges: string[] = [];
    let area = 0;
    for (let i = 1; i < ring.length; i++) {
      const p = ring[i-1], q = ring[i];
      area += p[0]*q[1]-q[0]*p[1];
      ringBox[0] = Math.min(ringBox[0],q[0]); ringBox[1] = Math.min(ringBox[1],q[1]);
      ringBox[2] = Math.max(ringBox[2],q[0]); ringBox[3] = Math.max(ringBox[3],q[1]);
      const a = p.join(), b = q.join();
      edges.push(a < b ? a + '/' + b : b + '/' + a);
    }
    if (Math.abs(area) <= EPS_SQ) continue;
    const signature = edges.sort().join(';');
    if (duplicate.has(signature)) continue;
    duplicate.add(signature);
    const id = store.push({ring, box:ringBox}) - 1;
    gridKeys(ringBox, key => {
      const cell = grid.get(key);
      if (cell) cell.push(id);
      else grid.set(key, [id]);
    });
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
        cutFully &&= contains(box,a,cut) && contains(box,b,cut);
        viaFully &&= contains(box,a,via) && contains(box,b,via);
        centerFully &&= contains(box,a) && contains(box,b);
        const inside = clip(a,b,box);
        if (!inside) continue;
        const [p,q] = inside;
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
              const dist = segmentRingDistanceSq(c,d,item.ring);
              if (dist <= (radius+EPS_METERS)**2 && dist < (hits.get(id) ?? Infinity))
                hits.set(id,dist);
            }
          });
        }
      }
    }
    const usable = valid && routeLengthMeters > EPS_METERS && (store.length > 0 || !sourceSampled);
    const coverage = (fits: boolean): Coverage =>
      !usable ? 'unavailable' : surveyedCenterlineMeters <= EPS_METERS ? 'outside' : fits ? 'within-bounds' : 'partial';
    function affected(radius: number): number {
      let count = 0;
      for (const d of hits.values()) if (d <= (radius+EPS_METERS)**2) count++;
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
      coverage: centerCoverage, sourceSampled, routeLengthMeters, surveyedCenterlineMeters,
      indexedFootprints: store.length, exactFootprintsCrossed: affected(0),
      methods: {
        cutAndCover: impact('cutAndCover', cut, cutFully),
        viaduct: impact('viaduct', via, viaFully),
        deepBore: { coverage: centerCoverage, corridorHalfWidthMeters: 0, footprintsExposed: 0,
                    modeledExtraCapitalCost: centerCoverage === 'within-bounds' ? 0 : null },
      },
    };
  }
  return { indexedFootprints: store.length, survey };
}

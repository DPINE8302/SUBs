export const DRAFT_KEY = 'subway-builder.layout.v1';
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_FEATURES = 1000;
const MAX_POINTS_PER_LINE = 500;
const COLOURS = ['#007AFF', '#FF3B30', '#34C759', '#FFD60A', '#AF52DE', '#FF9500'];

type Coordinate = [number, number];
type Station = { type:'Feature'; id:number; geometry:{type:'Point'; coordinates:Coordinate}; properties:{id:number;name:string;cost:number} };
type Track = { type:'Feature'; id:number; geometry:{type:'LineString'; coordinates:Coordinate[]}; properties:{id:number;color:string;cost:number;elevation:number;trackCount:string;buildMethod:string} };
export type Layout = { lines: Track[]; stations: Station[] };
export type Progress = { simTime: number; budget: number };
export const INITIAL_PROGRESS: Readonly<Progress> = { simTime: 0, budget: 5_000_000_000 };
export type Draft = { version: 2; savedAt: number; layout: Layout; progress: Progress };
export function normalizeProgress(value: unknown): Progress {
    const p = value as Progress | undefined;
    return {
        simTime: numberIn(p?.simTime, 0, 31_536_000_000, INITIAL_PROGRESS.simTime),
        budget: numberIn(p?.budget, -1e15, 1e15, INITIAL_PROGRESS.budget)
    };
}

function coord(value: unknown): Coordinate {
    if (!Array.isArray(value) || value.length !== 2 ||
        !value.every(n => typeof n === 'number' && Number.isFinite(n)) ||
        Math.abs(value[0]) > 180 || Math.abs(value[1]) > 85.1) {
        throw new Error('The layout contains invalid map coordinates.');
    }
    return [value[0], value[1]];
}
function numberIn(value: unknown, min: number, max: number, fallback: number) {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}
function idOf(raw: unknown, fallback: number, used: Set<number>): number {
    // Older exported scenarios included IDs either on the feature or its properties.
    const value = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
    let id = numberIn(value, 0, 10_000_000, fallback);
    if (!Number.isInteger(id)) id = fallback;
    while (used.has(id)) id++;
    used.add(id);
    return id;
}
export function normalizeLayout(value: unknown): Layout {
    const data = value as Record<string, any>;
    if (!data || !Array.isArray(data.lines) || !Array.isArray(data.stations) ||
        data.lines.length + data.stations.length > MAX_FEATURES) {
        throw new Error('Use a Subway Builder layout with no more than 1,000 tracks and stations.');
    }
    const usedStations = new Set<number>();
    const usedLines = new Set<number>();
    const stations: Station[] = data.stations.map((feature: any, i: number) => {
        if (feature?.type !== 'Feature' || feature.geometry?.type !== 'Point') throw new Error('Invalid station in layout.');
        const id = idOf(feature.properties?.id ?? feature.id, i + 1, usedStations);
        const name = typeof feature.properties?.name === 'string' ? feature.properties.name.trim().slice(0,80) : '';
        return { type:'Feature', id, geometry:{type:'Point',coordinates:coord(feature.geometry.coordinates)},
            properties:{id,name:name || 'Station '+id,cost:numberIn(feature.properties?.cost,0,1e12,25_000_000)} };
    });
    const lines: Track[] = data.lines.map((feature: any, i: number) => {
        const points = feature?.geometry?.coordinates;
        if (feature?.type !== 'Feature' || feature.geometry?.type !== 'LineString' ||
            !Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS_PER_LINE) {
            throw new Error('Each track needs between 2 and 500 map points.');
        }
        const id = idOf(feature.properties?.id ?? feature.id, i + 1, usedLines);
        const p = feature.properties ?? {};
        return { type:'Feature',id,geometry:{type:'LineString',coordinates:points.map(coord)}, properties:{
            id,color:typeof p.color === 'string' && /^#[a-f\d]{6}$/i.test(p.color) ? p.color : COLOURS[i % COLOURS.length],
            cost:numberIn(p.cost,0,1e12,0), elevation:numberIn(p.elevation,-40,0,0),
            trackCount:['single','parallel','quad'].includes(p.trackCount) ? p.trackCount : 'single',
            buildMethod:p.buildMethod === 'tbm' ? 'tbm' : 'cut-and-cover'
        } };
    });
    return {lines,stations};
}
export function loadDraft(storage: Storage): Draft | undefined {
    const raw = storage.getItem(DRAFT_KEY);
    if (!raw) return;
    if (raw.length > MAX_IMPORT_BYTES) throw new Error('Saved draft is too large.');
    const record = JSON.parse(raw);
    if (![1, 2].includes(record?.version) || !Number.isFinite(record.savedAt)) {
        throw new Error('Saved draft format is not supported.');
    }
    return {
        version: 2,
        savedAt: record.savedAt,
        layout: normalizeLayout(record.layout),
        progress: normalizeProgress(record.version === 2 ? record.progress : undefined)
    };
}
export function saveDraft(storage: Storage, layout: Layout, progress: Progress, savedAt = Date.now()) {
    const record: Draft = { version: 2, savedAt, layout, progress: normalizeProgress(progress) };
    const raw = JSON.stringify(record);
    if (raw.length > MAX_IMPORT_BYTES) throw new Error('Saved draft is too large.');
    storage.setItem(DRAFT_KEY,raw);
}

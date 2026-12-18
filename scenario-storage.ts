import {normalizeSpeedZones,type SpeedZone} from './rail-speed-zones.ts';
import {ACTIVE_CITY,CITY_SANDBOX_NYC} from './city-profile.ts';
import {parseLaunchSelection} from './launch-selection.ts';
import {careerSaveKey,restoreCareerClock,CAREER_RULES,type CareerClock} from './career-finance.ts';
import { fareCents, DEFAULT_FARE_CENTS, type FareCents } from './fare-policy.ts';
import { normalizeFunding, type CityFunding } from './city-funding.ts';
import { departureInterval, fleetSize } from './service-fleet.ts';
export const SANDBOX_DRAFT_KEY='subway-builder.layout.v1';
export const RUSH_DRAFT_KEY='bangkok-transit.rush.v1';
export const ARL_DRAFT_KEY='bangkok-transit.arl2018.v1';
export const RUSH_BASELINE_KEY='bangkok-transit.rush-baseline.v1';
const launch=parseLaunchSelection(typeof location==='undefined'?'':location.search,ACTIVE_CITY);
export const ACTIVE_CHALLENGE=launch.challenge;
export const CAREER_MODE=launch.career;
// Use the canonical loaded-city ID; add each newly supported city to this registry.
export const CAREER_CITY=ACTIVE_CITY;
export const DRAFT_KEY=ACTIVE_CHALLENGE==='rush'?RUSH_DRAFT_KEY:ACTIVE_CHALLENGE==='arl2018'?ARL_DRAFT_KEY:CAREER_MODE?careerSaveKey(CAREER_CITY):ACTIVE_CITY==='new-york'?CITY_SANDBOX_NYC:SANDBOX_DRAFT_KEY;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_FEATURES = 1000;
const MAX_SAVED_FEATURE_ID = 10_000_000;
const MAX_POINTS_PER_LINE = 500;
const COLOURS = ['#007AFF', '#FF3B30', '#34C759', '#FFD60A', '#AF52DE', '#FF9500'];

type Coordinate = [number, number];
type Station = { type:'Feature'; id:number; geometry:{type:'Point'; coordinates:Coordinate}; properties:{id:number;name:string;cost:number} };
type Track = { type:'Feature'; id:number; geometry:{type:'LineString'; coordinates:Coordinate[]}; properties:{id:number;color:string;cost:number;elevation:number;trackCount:string;buildMethod:string;fleet:number;interval:number;sharedWith?:number;speedZones?:SpeedZone[]} };
export type Layout = { lines: Track[]; stations: Station[] };
export type Progress = { simTime: number; budget: number; funding?: CityFunding; fareCents?: FareCents; careerClock?:CareerClock };
export const INITIAL_PROGRESS: Readonly<Progress> = { simTime: 0, budget: 5_000_000_000 };
export type Draft = { version: 2; savedAt: number; layout: Layout; progress: Progress };
export function normalizeProgress(value: unknown): Progress {
    const p = value as Progress | undefined;
    const funding=normalizeFunding(p?.funding);
    const fare=fareCents(p?.fareCents);
    return {
        simTime: numberIn(p?.simTime, 0, 31_536_000_000, INITIAL_PROGRESS.simTime),
        budget: numberIn(p?.budget, -1e15, 1e15, INITIAL_PROGRESS.budget),
        ...(p?.careerClock&&typeof p.simTime==='number'?{careerClock:restoreCareerClock(p.careerClock,p.simTime)}:{}),
        ...(funding.arrivals||funding.transfers?{funding}:{}),
        ...(fare!==DEFAULT_FARE_CENTS?{fareCents:fare}:{})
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
    let id = numberIn(value, 0, MAX_SAVED_FEATURE_ID, fallback);
    if (!Number.isInteger(id)) id = fallback;
    while (used.has(id)) id++;
    used.add(id);
    return id;
}
export function isPersistableExpressParentId(value:unknown):value is number{
    return typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=MAX_SAVED_FEATURE_ID;
}
export function normalizeLayout(value: unknown): Layout {
    const data = value as Record<string, any>;
    if (!data || !Array.isArray(data.lines) || !Array.isArray(data.stations) ||
        data.lines.length + data.stations.length > MAX_FEATURES) {
        throw new Error('Use a Metro Atlas layout with no more than 1,000 tracks and stations.');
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
        // An express inherits the parent's track and every physical limit below.
        const shared=isPersistableExpressParentId(p.sharedWith);
        const speedZones=shared?[]:normalizeSpeedZones(p.speedZones,points.length);
        return { type:'Feature',id,geometry:{type:'LineString',coordinates:points.map(coord)}, properties:{
            id,color:typeof p.color === 'string' && /^#[a-f\d]{6}$/i.test(p.color) ? p.color : COLOURS[i % COLOURS.length],
            cost:numberIn(p.cost,0,1e12,0), elevation:numberIn(p.elevation,-40,40,0),
            ...(speedZones.length?{speedZones}:{}), fleet:fleetSize(p.fleet), interval:departureInterval(p.interval), ...(shared?{sharedWith:p.sharedWith}:{}), trackCount:['single','parallel','quad'].includes(p.trackCount) ? p.trackCount : 'single',
            buildMethod:p.buildMethod === 'tbm' || p.buildMethod === 'viaduct' ? p.buildMethod : 'cut-and-cover'
        } };
    });
    const roots=new Map(lines.filter(l=>l.properties.sharedWith===undefined).map(l=>[l.id,l]));
    const normalized:Track[]=[];
    const seen=new Set<number>();
    for(const line of lines){
        const parentId=line.properties.sharedWith;
        if(parentId===undefined){normalized.push(line);continue;}
        const parent=roots.get(parentId);
        if(!parent||seen.has(parentId))continue;
        seen.add(parentId);
        normalized.push({...line,geometry:parent.geometry,properties:{...line.properties,cost:0,
            ...(parent.properties.speedZones?{speedZones:parent.properties.speedZones}:{}),
            elevation:parent.properties.elevation,trackCount:parent.properties.trackCount,buildMethod:parent.properties.buildMethod}});
    }
    return {lines:normalized,stations};
}
function restoreLayout(value:unknown):Layout {
    const layout=normalizeLayout(value);
    // The normalizer can discard invalid express descriptions while editing.
    // Loading must not quietly turn a saved network into a smaller valid one,
    // because the next autosave could then make that service loss permanent.
    if(layout.lines.length!==(value as Layout).lines.length)
        throw new Error('Saved shared service has no unique physical track. The original data was kept.');
    return layout;
}
export function loadDraft(storage: Pick<Storage,'getItem'>): Draft | undefined {
    return parseDraft(storage.getItem(DRAFT_KEY));
}
function parseDraft(raw:string|null):Draft|undefined {
    if (raw === null) return;
    if (raw.length > MAX_IMPORT_BYTES) throw new Error('Saved draft is too large.');
    const record = JSON.parse(raw);
    if (![1, 2].includes(record?.version) || !Number.isFinite(record.savedAt)) {
        throw new Error('Saved draft format is not supported.');
    }
    const layout = restoreLayout(record.layout);
    const progress = normalizeProgress(record.version === 2 ? record.progress : undefined);
    if (record.version === 2 &&
        (record.progress?.simTime !== progress.simTime || record.progress?.budget !== progress.budget)) {
        throw new Error('Saved progress is invalid. The original data was kept.');
    }
    return {version: 2, savedAt: record.savedAt, layout, progress};
}
function encodeDraft(layout:Layout,progress:Progress,savedAt:number){
    const record:Draft={version:2,savedAt,layout,progress:normalizeProgress(progress)};
    const raw=JSON.stringify(record);
    return raw.length>MAX_IMPORT_BYTES?null:raw;
}
export function saveDraft(storage: Storage, layout: Layout, progress: Progress, savedAt = Date.now()) {
    const raw=encodeDraft(layout,progress,savedAt);
    if(raw===null)throw new Error('Saved draft is too large.');
    storage.setItem(DRAFT_KEY,raw);
}

export type DraftGuardOutcome={kind:'saved';savedAt:number}|{kind:'conflict'}|{kind:'unavailable'}|{kind:'too-large'};

/**
 * An opt-in writer for the active city/mode. Call load only when actually
 * restoring the returned layout/progress; calling it just to acknowledge a
 * conflict could then replace a network this tab never opened.
 */
export function createDraftWriteGuard(storage:Pick<Storage,'getItem'|'setItem'>){
    let observed:{raw:string|null;savedAt:number}|undefined;
    return {
        revisionStatus():'current'|'conflict'|'unavailable'{
            if(!observed)return 'unavailable';
            try{return storage.getItem(DRAFT_KEY)===observed.raw?'current':'conflict';}
            catch{return 'unavailable';}
        },
        load():Draft|undefined{
            observed=undefined;
            const raw=storage.getItem(DRAFT_KEY);
            const draft=parseDraft(raw);
            observed={raw,savedAt:draft?.savedAt??0};
            return draft;
        },
        /** Feed raw layout features to avoid validating and cloning them twice. */
        save(readLayout:()=>unknown,progress:Progress,now?:number):DraftGuardOutcome{
            // Capture this call's baseline. No comparisons against a timestamp
            // alone: two tabs can write different checkpoints in the same ms.
            const baseline=observed;
            if(!baseline)return {kind:'unavailable'};
            if(storage.getItem(DRAFT_KEY)!==baseline.raw)return {kind:'conflict'};
            const savedAt=Math.max(baseline.savedAt+1,now??Date.now());
            if(!Number.isFinite(savedAt))throw new Error('Invalid save timestamp.');
            const next=encodeDraft(restoreLayout(readLayout()),progress,savedAt);
            // Check after normalization/serialization as well. This shrinks
            // the stale window but is not an atomic cross-tab CAS.
            if(observed!==baseline||storage.getItem(DRAFT_KEY)!==baseline.raw)return {kind:'conflict'};
            if(next===null)return {kind:'too-large'};
            storage.setItem(DRAFT_KEY,next);
            observed={raw:next,savedAt};
            return {kind:'saved',savedAt};
        }
    };
}

const RESET_CAREER_KEYS=new Set([careerSaveKey('bangkok'),careerSaveKey('new-york')]);
const RESET_DRAFT_KEYS=[SANDBOX_DRAFT_KEY,CITY_SANDBOX_NYC,RUSH_DRAFT_KEY,ARL_DRAFT_KEY,...RESET_CAREER_KEYS];
function resetLegacyKeys(){
    return [
        RUSH_BASELINE_KEY,SECOND_EDITION_KEY,MIGRATION_KEY,
        'bangkok-transit.pre-consolidation.v1','bangkok-transit.sandbox-before-reset.v1',
    ];
}
export function captureGameReset(storage:Pick<Storage,'getItem'>,activeWriter:boolean):ReadonlyMap<string,string|null>{
    return new Map([...RESET_DRAFT_KEYS,...resetLegacyKeys()]
        .filter(key=>!activeWriter||key!==DRAFT_KEY).map(key=>[key,storage.getItem(key)]));
}
export class ResetConfirmationChanged extends Error {}

export function resetGameProgress(storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,now=Date.now(),
    confirmed?:ReadonlyMap<string,string|null>){
    const legacyKeys=resetLegacyKeys();
    // Obtain every original value before the first write. A blocked browser read
    // is different from an unsupported payload: the latter can still be recovered verbatim.
    const originals=new Map([...RESET_DRAFT_KEYS,...legacyKeys].map(key=>[key,storage.getItem(key)]));
    if(confirmed)for(const [key,raw] of confirmed){
        if(originals.get(key)!==raw)throw new ResetConfirmationChanged();
    }
    let resetAt=now;
    for(const key of RESET_DRAFT_KEYS){
        try{resetAt=Math.max(resetAt,(parseDraft(originals.get(key)??null)?.savedAt??0)+1);}catch{}
    }
    const blank:Draft={version:2,savedAt:resetAt,layout:{lines:[],stations:[]},progress:{...INITIAL_PROGRESS}};
    const changes=new Map<string,string|null>();
    for(const key of RESET_DRAFT_KEYS){
        const progress=RESET_CAREER_KEYS.has(key)
            ? {simTime:CAREER_RULES.openingTime,budget:CAREER_RULES.openingDollars}
            : key===CITY_SANDBOX_NYC ? {...INITIAL_PROGRESS,simTime:25200} : blank.progress;
        changes.set(key,JSON.stringify({...blank,progress}));
    }
    for(const key of legacyKeys)changes.set(key,null);
    const applied:{key:string;before:string|null;after:string|null}[]=[];
    const assign=(key:string,value:string|null)=>value===null?storage.removeItem(key):storage.setItem(key,value);
    try{
        // A fresh timestamp protects the empty state from older tabs with queued autosaves.
        for(const [key,after] of changes){
            const before=originals.get(key)??null;
            if(storage.getItem(key)!==before)throw new Error('Another tab changed a save. Reload before resetting.');
            if(before===after)continue;
            assign(key,after);
            applied.push({key,before,after});
        }
    }catch(error){
        const rollbackErrors:unknown[]=[];
        for(const {key,before,after} of applied.reverse()){
            try{
                // Avoid overwriting any newer change made by another tab.
                if(storage.getItem(key)===after)assign(key,before);
                else rollbackErrors.push(new Error('Another tab changed a reset key.'));
            }catch(rollbackError){rollbackErrors.push(rollbackError);}
        }
        if(rollbackErrors.length)throw new AggregateError([error,...rollbackErrors],
            'Could not reset game progress or fully restore the original saves. Do not retry until you check your backups.');
        throw error;
    }
}

// Both GitHub Pages paths share an origin. Keep the old record intact and let
// the player decide whether to replace an existing canonical layout.
export const SECOND_EDITION_KEY = 'subway-builder-2:bangkok:network';
export const MIGRATION_KEY = 'bangkok-transit.imported-edition.v1';
export function readSecondEdition(storage: Pick<Storage, 'getItem'>): Draft | undefined {
    const raw = storage.getItem(SECOND_EDITION_KEY);
    if (!raw) return;
    if (raw.length > 750_000) throw new Error('The previous edition save is too large to convert.');
    const saved = JSON.parse(raw);
    if (![1, 2].includes(saved?.version) ||
        saved.network?.lines?.type !== 'FeatureCollection' ||
        saved.network?.stations?.type !== 'FeatureCollection') {
        throw new Error('The previous edition save format is not supported.');
    }
    const points = (f: any) => {
        if (!Array.isArray(f?.geometry?.coordinates)) return f;
        const wrap = (p: any) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0])
            ? [((p[0] + 180) % 360 + 360) % 360 - 180, p[1]] : p;
        // Preserve valid original station and track coordinates exactly so nodes stay connected.
        const fix = (p: any) => Math.abs(p?.[0]) <= 180 ? p : wrap(p);
        return {...f, geometry: {...f.geometry, coordinates: f.geometry.type === 'Point'
            ? fix(f.geometry.coordinates) : f.geometry.coordinates.map(fix)}};
    };
    const convert = (set: any) => {
        if (!Array.isArray(set?.features)) throw new Error('The previous edition save has no network.');
        return set.features.map(points);
    };
    const layout = restoreLayout({lines:convert(saved.network.lines),stations:convert(saved.network.stations)});
    const checkpoint = saved.version === 2 ? saved.checkpoint : null;
    if (checkpoint && (!Number.isFinite(checkpoint.elapsed) || !Number.isFinite(checkpoint.budget)))
        throw new Error('The previous edition clock or budget is invalid.');
    return {version:2,savedAt:0,layout,progress:normalizeProgress(checkpoint && {
        simTime:checkpoint.elapsed,budget:checkpoint.budget
    })};
}

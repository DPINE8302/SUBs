import type { BuildingSurveyResult } from './building-survey.ts';
import {settleWaterBlueprint,type WaterSurvey} from './water-survey.ts';

export type ConstructionMethod = 'cut-and-cover' | 'viaduct' | 'tbm';
export type ConstructionTrackCount = 'single' | 'parallel' | 'quad';
type Coverage = 'pending' | 'unavailable' | 'outside' | 'partial' | 'within-bounds';
/** Scenario tuning for verified hits, in game dollars. Not land values or demolition estimates. */
export const SITE_RATES = { 'cut-and-cover':120_000, viaduct:60_000, tbm:0 } as const;
export const QUOTE_FORMATTER=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
export type Quote = ReturnType<typeof quoteTrack>;
export function quoteTrack(lengthMeters:number, method:ConstructionMethod, elevation:number,
    tracks:ConstructionTrackCount, survey:BuildingSurveyResult|'pending'|'unavailable', water?:WaterSurvey){
    if(!Number.isFinite(lengthMeters)||lengthMeters<0||!Number.isFinite(elevation))throw new Error('Invalid blueprint dimensions.');
    const methodFactor={ 'cut-and-cover':1, viaduct:1.4, tbm:1.8 }[method];
    const trackFactor={single:1,parallel:1.9,quad:3.5}[tracks];
    // Preserve the original game civil rates. Only the final cash figures are rounded.
    const civil=Math.round(lengthMeters*5000*(1+Math.abs(elevation)/20)*methodFactor*trackFactor);
    const key=method==='tbm'?'deepBore':method==='viaduct'?'viaduct':'cutAndCover';
    const impact=typeof survey==='object'?survey.methods[key]:undefined;
    const coverage:Coverage=typeof survey==='object'?survey.methods[key].coverage:survey;
    const crosses=typeof survey==='object'?survey.exactFootprintsCrossed:null;
    const count=impact?.footprintsExposed??null;
    // Only charge a fixed *game* mitigation fee for positively observed footprints.
    // The aggregate real-world estimate is unknown even inside this sampled extract.
    // Extending an alignment beyond coverage must not erase already observed charges.
    const mappedMitigation=(count??0)*SITE_RATES[method];
    const crossing=settleWaterBlueprint(water,method,elevation,civil,mappedMitigation);
    return {method,coverage,sourceKind:typeof survey==='object'?survey.sourceKind:undefined,civil,mappedMitigation,total:crossing.total??civil+mappedMitigation,crosses,count,crossing,
        width:impact?.corridorHalfWidthMeters??null,canFinish:coverage!=='pending'&&lengthMeters>0&&!crossing.blocked};
}
export function surveyCaption(q:Quote):string{
    if(q.coverage==='pending')return 'Surveying the placed alignment…';
    const bore=q.method==='tbm';
    if(q.coverage==='outside'||q.coverage==='unavailable'){
        const why=q.coverage==='outside'?'Outside the footprint map.':'Footprint data unavailable.';
        return why+' Base civil works only; site impacts are unknown.'+(bore?' Shafts and portals excluded.':'');
    }
    const source=q.sourceKind==='nyc-oti'?'NYC municipal':q.sourceKind==='mapped'?'mapped':'OSM';
    const area=q.coverage==='partial'?'Partial '+source+' coverage; unobserved sites not priced.':'Sampled '+source+' footprints; unobserved sites not priced.';
    if(bore)return 'Bored alignment: no surface fee along the tunnel. Shafts and portals excluded. '+area;
    const noun=q.count===1?'footprint':'footprints';
    return q.count+' mapped '+noun+' within '+q.width+' m; '+q.crosses+' crossed by the centerline. '+area;
}

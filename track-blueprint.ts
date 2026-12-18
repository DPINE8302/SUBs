import {quoteTrack,SITE_RATES,type ConstructionMethod,type ConstructionTrackCount} from './construction-quote.ts';
import type {BuildingSurveyResult} from './building-survey.ts';
import type {WaterSurvey} from './water-survey.ts';

type Point=[number,number];type Geo=readonly number[];
const RAD=Math.PI/180,EARTH=6371000,LIMIT=500;
const valid=(p:Geo)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
const same=(a:Geo,b:Geo)=>a[0]===b[0]&&a[1]===b[1];
function metersBetween(a:Geo,b:Geo){
    const h=Math.sin((b[1]-a[1])*RAD/2)**2+Math.cos(a[1]*RAD)*Math.cos(b[1]*RAD)*Math.sin((b[0]-a[0])*RAD/2)**2;
    return 2*EARTH*Math.asin(Math.min(1,Math.sqrt(h)));
}
export interface AlignmentOptions {
    pinnedStationAnchors?:readonly Geo[];
    /** Modeled lateral comfort limit in m/s², not measured superelevation or a safety certificate. */
    lateralAccelerationMps2?:number;lineSpeedKph?:number;maxTangentMeters?:number;
}
export interface AlignmentCurve {
    anchor:Point;controlIndex:number;radiusMeters:number;speedKph:number;
    fromMeters:number;toMeters:number;fromIndex:number;toIndex:number;
}
export interface TrackAlignment {
    coordinates:Point[];meters:number;curves:AlignmentCurve[];problems:string[];notes:string[];
    /** Valid raw handles for the editor when an alignment exceeds the saved-vertex limit. Never bill these. */
    editGuide?:Point[];
}
const blank=(why:string):TrackAlignment=>({coordinates:[],meters:0,curves:[],problems:[why],notes:[]});
/** Circular fillets in a city-scale local metric frame. Endpoints and pinned station anchors retain their
 * original coordinates exactly. Price/survey/save/use coordinates rather than the control polygon.
 * A sample interval subtends at most 8° and sags at most 0.30 m from the modeled arc. */
export function prepareTrackAlignment(placed:readonly Geo[],opt:AlignmentOptions={}):TrackAlignment{
    const aMax=opt.lateralAccelerationMps2??1,lineMax=opt.lineSpeedKph??80,cap=opt.maxTangentMeters??300;
    if(![aMax,lineMax,cap].every(n=>Number.isFinite(n)&&n>0)||aMax>10||lineMax>500||cap>10000)
        return blank('Invalid track design limits.');
    if(placed.length<2)return blank('Place at least two distinct track points.');
    if(placed.length>LIMIT)return blank('At most 500 control points per track. Split this blueprint.');
    if(!placed.every(valid))return blank('Track contains an invalid map coordinate.');
    const input=placed.map(p=>[p[0],p[1]] as Point);
    const out:TrackAlignment={coordinates:[],curves:[],problems:[],notes:[],meters:0};
    const issues=(s:string)=>{if(!out.problems.includes(s))out.problems.push(s);};
    const pinned=new Set((opt.pinnedStationAnchors??[]).filter(valid).map(q=>q.join(',')));
    const x0=input[0][0],y0=input[0][1],scaleX=EARTH*RAD*Math.cos(input.reduce((n,p)=>n+p[1],0)/input.length*RAD);
    if(input.some(p=>Math.abs(p[0]-x0)>2||Math.abs(p[1]-y0)>2))return blank('Blueprint exceeds the city-scale design area. Split this track.');
    const xy=input.map(p=>[(p[0]-x0)*scaleX,(p[1]-y0)*EARTH*RAD] as Point);
    const ll=([x,y]:Point):Point=>[x/scaleX+x0,y/(EARTH*RAD)+y0];
    const append=(p:Point)=>{
        const prev=out.coordinates.at(-1);if(prev&&same(prev,p))return;
        if(prev)out.meters+=metersBetween(prev,p);
        out.coordinates.push(p);
    };
    for(let i=1;i<xy.length;i++)if(Math.hypot(xy[i][0]-xy[i-1][0],xy[i][1]-xy[i-1][1])<.1)
        return blank('Two adjacent handles are at the same location. Move or remove one.');
    append(input[0]);
    for(let i=1;i+1<xy.length;i++){
        const prev=xy[i-1],b=xy[i],next=xy[i+1],dx=b[0]-prev[0],dy=b[1]-prev[1],ex=next[0]-b[0],ey=next[1]-b[1];
        const before=Math.hypot(dx,dy),after=Math.hypot(ex,ey),ux=dx/before,uy=dy/before,vx=ex/after,vy=ey/after;
        const turn=Math.atan2(ux*vy-uy*vx,ux*vx+uy*vy),angle=Math.abs(turn);
        if(angle<1e-5){append(input[i]);continue;}
        if(angle>=Math.PI-1e-4){issues('Track doubles back at handle '+(i+1)+'. Move or remove it.');append(input[i]);continue;}
        if(pinned.has(input[i].join(','))){
            out.notes.push('Station at handle '+(i+1)+' kept exactly; speed through its unrounded bend is not assessed.');
            append(input[i]);continue;
        }
        const tan=Math.tan(angle/2),t=Math.min((lineMax/3.6)**2/aMax*tan,cap,before*.45,after*.45);
        if(t<.001){append(input[i]);continue;}
        const radius=t/tan,side=Math.sign(turn),tx=b[0]-ux*t,ty=b[1]-uy*t;
        const cx=tx-uy*side*radius,cy=ty+ux*side*radius,start=Math.atan2(ty-cy,tx-cx);
        const stepMax=Math.min(8*RAD,2*Math.acos(Math.max(-1,1-.3/radius)));
        const n=Math.max(2,Math.ceil(angle/stepMax));
        if(out.coordinates.length+n+1+(xy.length-i-1)>LIMIT)
            return {...blank('Curves need more than 500 saved points. Split this blueprint or remove handles.'),editGuide:input};
        append(ll([tx,ty]));const fromMeters=out.meters,fromIndex=out.coordinates.length-1;
        const onArc=(f:number):Point=>ll([cx+radius*Math.cos(start+turn*f),cy+radius*Math.sin(start+turn*f)]);
        for(let j=1;j<n;j++)append(onArc(j/n));
        append(ll([b[0]+vx*t,b[1]+vy*t]));
        out.curves.push({anchor:onArc(.5),controlIndex:i,radiusMeters:radius,speedKph:Math.min(lineMax,Math.sqrt(aMax*radius)*3.6),
            fromIndex,toIndex:out.coordinates.length-1,fromMeters,toMeters:out.meters});
    }
    append(input.at(-1)!);
    return out;
}
export type BlueprintOptions={method:ConstructionMethod;elevation:number;tracks:ConstructionTrackCount};
type Survey=BuildingSurveyResult|'unavailable'|'pending';
/** Prices are the same integer game dollars as the existing cash checkout. No fabricated property
 * values or inferred foundation depth. Unknown size/coverage is never reported as clear. */
export function reviewTrackBlueprint(alignment:TrackAlignment,options:BlueprintOptions,buildings:Survey,water?:WaterSurvey,budget=Infinity){
    const {method,elevation,tracks}=options;
    if(!Object.hasOwn(SITE_RATES,method)||!['single','parallel','quad'].includes(tracks)||!Number.isFinite(elevation))
        throw new RangeError('Invalid construction settings.');
    const q=quoteTrack(alignment.meters,method,elevation,tracks,buildings,water);
    const depth=method==='viaduct'?null:Math.max(0,-elevation);
    const hits=typeof buildings==='object'?buildings.hits??[]:[];
    const conflicts=hits.filter(h=>method==='tbm'?h.direct:h.distanceMeters<=(q.width??0)+.00001).map(h=>{
        const knownDepth=method==='tbm'&&h.direct&&h.minTunnelDepthM!==null;
        const blocked=knownDepth&&depth!==null&&h.minTunnelDepthM!==null&&depth<h.minTunnelDepthM;
        const clearance=knownDepth?(blocked?'below-required-depth':'meets-data-minimum'):
            method==='viaduct'&&h.direct&&h.heightMeters!==null&&elevation<=h.heightMeters?'rail-at-or-below-reported-roof':'unknown';
        return {...h,fee:SITE_RATES[method],clearance,blocked};
    });
    const reasons=[...alignment.problems];const geometryOk=alignment.meters>0&&!alignment.problems.length;
    if(!geometryOk&&!reasons.length)reasons.push('Place two valid track points.');
    if(!Number.isSafeInteger(q.total)||q.total<0)reasons.push('Construction price is out of range.');
    if(buildings==='pending')reasons.push('Waiting for the latest building survey.');
    if(q.crossing.blocked)reasons.push('The planned elevation is incompatible with this mapped water crossing.');
    if(method==='viaduct'&&elevation<0||method==='tbm'&&elevation>=0||method==='cut-and-cover'&&elevation>0)
        reasons.push('Choose a construction method consistent with the planned elevation.');
    if(conflicts.some(h=>h.blocked))reasons.push('The planned bore is shallower than a known minimum tunnel depth.');
    if(!(budget>=0)||q.total>budget)reasons.push('The blueprint exceeds the available budget.');
    const total=geometryOk&&buildings!=='pending'&&!q.crossing.blocked?q.total:null;
    return {quote:q,breakdown:{civil:q.civil,buildings:q.mappedMitigation,water:q.crossing.surcharge,total},
        conflicts,cover:{plannedElevationMeters:elevation,plannedDepthMeters:depth,
            requiredDepthMeters:conflicts.length&&conflicts.every(x=>x.minTunnelDepthM!==null)?conflicts.reduce((max,h)=>Math.max(max,h.minTunnelDepthM!),0):null,
            minimumsKnownFor:conflicts.filter(x=>x.minTunnelDepthM!==null).length,surveyedCandidates:conflicts.length,
            note:'Planned rail elevation is relative to local ground. Footprints and roof heights do not establish foundation depth or engineering clearance.'},
        ready:q.canFinish&&!reasons.length,reasons};
}

/** Immutable editing operation. Drawing, adjusting, undoing and clearing never post a transaction. */
export type DraftEdit={kind:'append';point:Geo}|{kind:'move'|'insert';index:number;point:Geo}|{kind:'remove';index:number}|{kind:'undo'|'clear'};
export function editTrackDraft(points:readonly Geo[],edit:DraftEdit):Point[]{
    const out=points.map(q=>[q[0],q[1]] as Point);
    if(edit.kind==='clear')return [];
    if(edit.kind==='undo'){out.pop();return out;}
    if('point' in edit&&!valid(edit.point))throw new RangeError('Invalid track coordinate.');
    if((edit.kind==='append'||edit.kind==='insert')&&out.length>=LIMIT)throw new RangeError('Track already has 500 control points.');
    if('index'in edit&&(!Number.isInteger(edit.index)||edit.index<0||edit.index>=out.length+(edit.kind==='insert'?1:0)))throw new RangeError('Unknown track handle.');
    if(edit.kind==='append')out.push([edit.point[0],edit.point[1]]);
    else if(edit.kind==='move')out[edit.index]=[edit.point[0],edit.point[1]];
    else if(edit.kind==='insert')out.splice(edit.index,0,[edit.point[0],edit.point[1]]);
    else if(edit.kind==='remove')out.splice(edit.index,1);
    return out;
}

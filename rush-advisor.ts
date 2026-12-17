// This is a small calibration table, not a prediction engine. Every row is
// reproduced by the shipped worker test on the unedited three-stop corridor.
import {normalizeLayout} from './scenario-storage.ts';
import {CORRIDOR,RUSH_COHORT,RUSH_RIDERS,RUSH_SHARE,TRAIN_PURCHASE,rushNetworkKey,type RushOperations,type RushPlan,type RushScore} from './rush-hour.ts';

export function rushStarterLayout(){
    const coords=CORRIDOR.map(s=>s.coords);
    return normalizeLayout({
        stations:CORRIDOR.map(s=>({id:s.id,type:'Feature',geometry:{type:'Point',coordinates:s.coords},properties:{id:s.id,name:s.name,cost:0}})),
        lines:[{id:1,type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{id:1,color:'#007B6B',fleet:1,interval:360,cost:0}}]
    });
}
const starterKey=rushNetworkKey(rushStarterLayout());
export const RUSH_TRIALS=Object.freeze([
    {fleet:1,interval:360,arrived:147,rail:148,served:5,scheduled:10,netCents:-18145},
    {fleet:1,interval:180,arrived:147,rail:148,served:6,scheduled:22,netCents:-19385},
    {fleet:1,interval:300,arrived:145,rail:148,served:4,scheduled:14,netCents:-13035},
    {fleet:2,interval:360,arrived:440,rail:440,served:10,scheduled:10,netCents:-17077},
    {fleet:2,interval:180,arrived:450,rail:450,served:12,scheduled:22,netCents:-19085},
    {fleet:2,interval:300,arrived:448,rail:448,served:8,scheduled:14,netCents:-6225},
] as const);
type Trial=(typeof RUSH_TRIALS)[number];
const trialAt=(fleet:number,interval:number)=>RUSH_TRIALS.find(t=>t.fleet===fleet&&t.interval===interval);
const trialFor=(plan:RushPlan)=>plan.network===starterKey?trialAt(plan.fleet,plan.interval):undefined;
export const BEST_STARTER_RUSH_TRIAL=trialAt(2,300)!;
// Legacy drafts can retain a fractional cent; round down conservatively.
const openingCentsFor=(opening:number)=>Math.floor(opening*100+1e-7);
type Target={trial:Trial;capital:number;closingCents:number;nextOpeningCents:number};
export type RushAdvice=
    |{kind:'unverified';reason:'layout'|'unmeasured'|'unmatched'}
    |{kind:'reserve';trial:Trial;capital:number;deficitCents:number;priceShortCents:number}
    |{kind:'fleet'|'economy';from:Trial;recommended:Target}
    |{kind:'efficient';from:Trial};

export function adviseRush(score:RushScore,plan:RushPlan|undefined,observed:RushOperations|undefined):RushAdvice{
    if(!score.done||!plan)return {kind:'unverified',reason:'unmeasured'};
    if(plan.network!==starterKey)return {kind:'unverified',reason:'layout'};
    const from=trialFor(plan);
    if(!from||!observed)return {kind:'unverified',reason:'unmeasured'};
    if(score.arrived!==from.arrived||score.rail!==from.rail||score.rail+score.car+score.walk!==RUSH_COHORT||
        observed.netCents!==from.netCents||observed.scheduled!==from.scheduled||observed.served!==from.served)
        return {kind:'unverified',reason:'unmatched'};
    const openingCents=openingCentsFor(plan.opening);
    if(!Number.isSafeInteger(openingCents))return {kind:'unverified',reason:'unmeasured'};
    if(from===BEST_STARTER_RUSH_TRIAL&&score.passed&&openingCents+from.netCents>=0)
        return {kind:'efficient',from};
    // An initial fleet lesson changes fleet only. The savings lesson keeps the
    // already-purchased two trains and changes only the requested slot interval.
    const trial=from.fleet===1?trialAt(2,from.interval)!:BEST_STARTER_RUSH_TRIAL;
    const capital=(trial.fleet-from.fleet)*TRAIN_PURCHASE;
    const nextOpeningCents=openingCents-capital*100,closingCents=nextOpeningCents+trial.netCents;
    if(nextOpeningCents<0||closingCents<0)return {kind:'reserve',trial,capital,
        deficitCents:Math.abs(Math.min(nextOpeningCents,closingCents)),priceShortCents:Math.max(0,-nextOpeningCents)};
    if(trial.arrived<RUSH_RIDERS||trial.rail/RUSH_COHORT<RUSH_SHARE)return {kind:'unverified',reason:'unmatched'};
    return {kind:from.fleet===1?'fleet':'economy',from,recommended:{trial,capital,nextOpeningCents,closingCents}};
}

// Preflight displays a recorded trial for the selected plan, not the result of
// the player's upcoming run. Keep it separate from the real arrivals counter.
export function previewRushSetup(plan:RushPlan){
    const trial=trialFor(plan),openingCents=openingCentsFor(plan.opening);
    if(!trial||!Number.isSafeInteger(openingCents))return null;
    const alternative=trial.fleet===1?(trial.interval===360?trialAt(1,180)!:trialAt(2,trial.interval)!):
        trial===BEST_STARTER_RUSH_TRIAL?trialAt(2,360)!:BEST_STARTER_RUSH_TRIAL;
    const closingCents=openingCents+trial.netCents;
    // A selected plan is already paid for. Only the alternative could buy a train.
    const capital=(alternative.fleet-trial.fleet)*TRAIN_PURCHASE;
    const alternativeClosingCents=openingCents-capital*100+alternative.netCents;
    return {trial,closingCents,
        clearsTargets:trial.arrived>=RUSH_RIDERS&&trial.rail/RUSH_COHORT>=RUSH_SHARE&&closingCents>=0,
        alternative,capital,alternativeClosingCents};
}

export function rushStudyMatched(preview:NonNullable<ReturnType<typeof previewRushSetup>>,score:RushScore,ops:RushOperations|undefined,closing:number){
    return score.done&&score.arrived===preview.trial.arrived&&score.rail===preview.trial.rail&&
        score.rail+score.car+score.walk===RUSH_COHORT&&ops?.served===preview.trial.served&&
        ops?.scheduled===preview.trial.scheduled&&ops?.netCents===preview.trial.netCents&&
        Math.abs(Math.round(closing*100)-preview.closingCents)<=1;
}

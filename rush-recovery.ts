import {RUSH_BUDGET,RUSH_COHORT,RUSH_RIDERS,RUSH_SHARE,TRAIN_PURCHASE,rushNetworkKey,type RushOperations,type RushPlan,type RushScore} from './rush-hour.ts';
import {rushStarterLayout} from './rush-advisor.ts';
import {twoStopRushLayout} from './rush-coverage.ts';

const originalKey=rushNetworkKey(rushStarterLayout());
const withoutRiverKey=rushNetworkKey(twoStopRushLayout());
const fixedOpening=RUSH_BUDGET-TRAIN_PURCHASE;

// No restored station, purchased train, or new rails: only the departure
// spacing changes. Both sides were run using the same 500 fictional trips.
const sixMinuteOriginal={arrived:440,rail:440,car:30,walk:30,scheduled:10,served:10,netCents:-17077} as const;
export const RUSH_FREQUENCY_RECOVERY=[
    {corridor:'original',interval:480,
        failed:{arrived:254,rail:254,car:216,walk:30,scheduled:8,served:8,netCents:-25321},
        replay:sixMinuteOriginal},
    {corridor:'original',interval:600,
        failed:{arrived:0,rail:0,car:470,walk:30,scheduled:6,served:6,netCents:-39114},
        replay:sixMinuteOriginal},
    {corridor:'without-river',interval:600,
        failed:{arrived:63,rail:63,car:407,walk:30,scheduled:6,served:6,netCents:-30772},
        replay:{arrived:425,rail:425,car:45,walk:30,scheduled:10,served:10,netCents:-13628}},
] as const;

export function rushFrequencyRecovery(score:RushScore,plan:RushPlan|undefined,operations:RushOperations|undefined,closing:number){
    if(!score.done||score.passed||!Number.isFinite(closing)||closing<0||!operations||!plan||plan.fleet!==2||plan.opening!==fixedOpening)return null;
    return RUSH_FREQUENCY_RECOVERY.find(({corridor,interval,failed})=>
        plan.interval===interval&&plan.network===(corridor==='original'?originalKey:withoutRiverKey)&&
        score.arrived===failed.arrived&&score.rail===failed.rail&&score.car===failed.car&&score.walk===failed.walk&&
        operations.served===failed.served&&operations.scheduled===failed.scheduled&&operations.netCents===failed.netCents)??null;
}

export function rushFrequencyMessage(trial:NonNullable<ReturnType<typeof rushFrequencyRecovery>>){
    const {failed,replay,corridor}=trial;
    const share=(rail:number)=>(100*rail/RUSH_COHORT).toFixed(1)+'%';
    const goal=failed.arrived>=RUSH_RIDERS?`The arrival goal was met, but ${share(failed.rail)} chose rail`:
        `Only ${failed.arrived} arrived on time and ${share(failed.rail)} chose rail`;
    return `All ${failed.served} requested departures ran. ${goal} (${Math.round(RUSH_SHARE*100)}% needed). Choose Set up another run, then Every 6 min under Terminal departures. With the same two trains and ${corridor==='original'?'the same stops':'River interchange still removed'}, the test cleared all three goals: ${replay.arrived} on time and ${share(replay.rail)} choosing rail.`;
}

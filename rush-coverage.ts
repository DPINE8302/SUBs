// A measured fixture, not general network analytics. No real trip data.
import {RUSH_BUDGET,TRAIN_PURCHASE,rushNetworkKey,type RushRun} from './rush-hour.ts';
import {rushStarterLayout} from './rush-advisor.ts';

export function twoStopRushLayout(){
    const layout=rushStarterLayout();
    layout.stations=layout.stations.filter(stop=>stop.id!==2);
    return layout;
}
const originalKey=rushNetworkKey(rushStarterLayout());
const noRiverKey=rushNetworkKey(twoStopRushLayout());
const fixedOpening=RUSH_BUDGET-TRAIN_PURCHASE;

export const RUSH_COVERAGE_CASE=Object.freeze({
    toSathon:{changed:20,total:22},
    fromSathon:{changed:3,total:3},
    extraAccessMinutes:27,
    otherTrips:475,
    original:{arrived:448,rail:448,car:22,walk:30,scheduled:14,served:8,netCents:-6225},
    noRiver:{arrived:425,rail:425,car:45,walk:30,scheduled:14,served:14,netCents:-18658},
} as const);

function matches(run:RushRun,key:string,observation:typeof RUSH_COVERAGE_CASE.original|typeof RUSH_COVERAGE_CASE.noRiver){
    const {plan,operations}=run;
    return !!plan&&!!operations&&plan.network===key&&plan.fleet===2&&plan.interval===300&&plan.opening===fixedOpening&&
        run.arrived===observation.arrived&&run.rail===observation.rail&&run.car===observation.car&&run.walk===observation.walk&&
        operations.scheduled===observation.scheduled&&operations.served===observation.served&&operations.netCents===observation.netCents;
}

export function matchedRushCoverage(first:RushRun,current:RushRun){
    const proof=RUSH_COVERAGE_CASE;
    return matches(first,originalKey,proof.original)&&matches(current,noRiverKey,proof.noRiver)?proof:null;
}

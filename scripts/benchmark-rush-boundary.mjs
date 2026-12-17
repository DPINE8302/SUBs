import {RUSH_BUDGET,TRAIN_PURCHASE} from '../rush-hour.ts';
import {INTERVAL_OPTIONS,MAX_FLEET} from '../service-fleet.ts';
import {workerFixture} from './rush-worker-fixture.mjs';
import {rushStarterLayout} from '../rush-advisor.ts';
import {twoStopRushLayout} from '../rush-coverage.ts';
export {twoStopRushLayout};

export function runRushSweep(){
    const capture=workerFixture(),rows=[];
    const maxAffordable=Math.min(MAX_FLEET,1+Math.floor(RUSH_BUDGET/TRAIN_PURCHASE));
    for(let fleet=1;fleet<=maxAffordable;fleet++)for(const interval of INTERVAL_OPTIONS){
        const opening=RUSH_BUDGET-(fleet-1)*TRAIN_PURCHASE,run=capture(fleet,interval,opening);
        rows.push({fleet,interval,opening,arrivals:run.score.arrived,rail:run.score.rail,
            served:run.operations.served,scheduled:run.operations.scheduled,netCents:run.operations.netCents,
            closingCents:Math.round(run.budget*100),passed:run.score.passed});
    }
    const passes=rows.filter(r=>r.passed).sort((a,b)=>b.closingCents-a.closingCents||b.arrivals-a.arrivals||a.interval-b.interval);
    return {rows,passes,cheapest:passes[0]};
}
export function bentRushLayout(){
    const changed=rushStarterLayout();
    const mid=changed.stations[1].geometry.coordinates;
    mid[1]+=.004;
    changed.lines[0].geometry.coordinates[1]=[...mid];
    return changed;
}
if(process.argv[1]===new URL(import.meta.url).pathname){
    const result=runRushSweep(),best=result.cheapest;
    console.table(result.rows);
    console.log('cheapest',JSON.stringify(best));
    if(best){
        const run=workerFixture();
        const edited=run(best.fleet,best.interval,best.opening,0,bentRushLayout());
        const twoStop=run(best.fleet,best.interval,best.opening,0,twoStopRushLayout());
        const noReserve=run(best.fleet,best.interval,0);
        console.log('edited',JSON.stringify(edited));
        console.log('twoStop',JSON.stringify(twoStop));
        console.log('noReserve',JSON.stringify(noReserve));
    }
}

import type {RushPlan} from './rush-hour.ts';

export type PreparedRushReplay={kind:'fleet'|'economy';plan:RushPlan};

const spacing=(interval:number)=>interval?`Every ${interval/60} min`:'Automatic';

export function preparedRushReplayNote(prepared:PreparedRushReplay,current:RushPlan|undefined){
    const {plan}=prepared;
    const choice=`${plan.fleet} ${plan.fleet===1?'train':'trains'} · ${spacing(plan.interval)}`;
    if(!current||!plan.network||current.network!==plan.network||current.opening!==plan.opening||current.fleet!==plan.fleet){
        return `This setup no longer matches the tested replay (${choice}, with the original route and opening cash). The next run measures your edited setup.`;
    }
    if(current.interval!==plan.interval){
        return `Terminal departures changed to ${spacing(current.interval)}. To restore the tested replay, set Terminal departures to ${spacing(plan.interval)}.`;
    }
    return `${prepared.kind==='fleet'?'Train purchased. ':''}Tested replay ready: ${choice}. Press Run rush hour.`;
}

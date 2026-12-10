// One-time capital investment tied to delivered service, separate from the farebox.
export const CITY_CONTRACTS = [
    { title:'Open the first service', metric:'arrivals', target:30, award:25_000_000 },
    { title:'Make an interchange work', metric:'transfers', target:25, award:50_000_000 },
    { title:'Serve a growing network', metric:'arrivals', target:500, award:100_000_000 },
] as const;

export type CityFunding={arrivals:number;transfers:number};
export function normalizeFunding(value:unknown):CityFunding {
    const p=value as Partial<CityFunding>|null|undefined;
    const clamp=(v:unknown,max:number)=>typeof v==='number'&&Number.isFinite(v)?Math.min(max,Math.max(0,Math.floor(v))):0;
    return {arrivals:clamp(p?.arrivals,500),transfers:clamp(p?.transfers,25)};
}
export function fundingEarned(p:CityFunding){
    return CITY_CONTRACTS.reduce((n,c)=>n+(p[c.metric]>=c.target?c.award:0),0);
}
export function fundArrival(previous:CityFunding,transfer:boolean){
    const funding=normalizeFunding({arrivals:previous.arrivals+1,transfers:previous.transfers+Number(transfer)});
    return {funding,award:fundingEarned(funding)-fundingEarned(previous)};
}

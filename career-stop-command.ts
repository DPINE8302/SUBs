import type {CareerClock} from './career-finance';

export const STATION_BUILD_COST_CENTS=2_500_000_000;
export const STATION_BUILD_COST=STATION_BUILD_COST_CENTS/100;

export type CareerStopReceipt={request:number;baseRevision:number;stationId:number}&(
    {result:'accepted';revision:number;progress:{simTime:number;budget:number;careerClock:CareerClock}}|
    {result:'funds';availableCents:number}|
    {result:'unavailable'}
);

export type CareerTrackReceipt={request:number;baseRevision:number;lineId:number|string|undefined;costCents:number}&(
    {result:'accepted';revision:number;progress:{simTime:number;budget:number;careerClock:CareerClock}}|
    {result:'funds';availableCents:number}|
    {result:'unavailable'}
);

// A scenario is an observed interval in the running *game*, not real-world income.
// All monetary outputs use integer cents; the worker's inputs are cumulative game dollars.
// Using differences of rounded cumulative counters, rather than rounding each tick, lets
// adjacent intervals reconcile to the cent. Always start a fresh baseline on a new session.
// Tuned against the packaged Wang Burapha–Sam Yan–Lumphini teaching route.
export const STARTER_LOCAL_TRAINS=2;
export type OperatingReading = Readonly<{
    simTime:number; totalRidership:number; fareReceipts:number; servicePayments:number;
    operatingSpend:number; stationOverhead:number;
}>;
export type CashEvents = Readonly<{capitalGrantsCents:number; constructionCents:number}>;
export type WindowLedger = Readonly<{
    seconds:number; journeys:number; fareCents:number; contractCents:number;
    stationCents:number; trainCents:number; costCents:number; operatingNetCents:number;
    fareboxRecovery:number|null; breakEvenJourneys:number|null;
}>;
const keys=['simTime','totalRidership','fareReceipts','servicePayments','operatingSpend','stationOverhead'] as const;
const cents=(dollars:number)=>Math.round(dollars*100);
function money(n:number){if(!Number.isSafeInteger(n))throw new RangeError('Game ledger exceeds cent precision');return n;}
function nonnegativeInt(n:number){if(!Number.isSafeInteger(n)||n<0)throw new RangeError('Expected nonnegative integer');return n;}
export function readOperatingWindow(start:OperatingReading,end:OperatingReading):WindowLedger {
    for(const key of keys)if(!Number.isFinite(start[key])||!Number.isFinite(end[key])||start[key]<0||end[key]<start[key])
        throw new RangeError('Missing reading or counters reset: start a new baseline');
    nonnegativeInt(start.totalRidership);nonnegativeInt(end.totalRidership);
    const seconds=end.simTime-start.simTime;
    if(seconds<=0)throw new RangeError('Need positive simulated duration');
    const delta=(key:'fareReceipts'|'servicePayments'|'operatingSpend'|'stationOverhead')=>
        money(money(cents(end[key]))-money(cents(start[key])));
    const fareCents=delta('fareReceipts'),contractCents=delta('servicePayments');
    const stationCents=delta('stationOverhead');
    // Round the two underlying cumulative categories independently. Rounding the total
    // first can invent a negative cent of train costs when only idle stations accrue.
    const trains=(r:OperatingReading)=>money(cents(r.operatingSpend-r.stationOverhead));
    if(trains(start)<0||trains(end)<trains(start))throw new RangeError('Operating cost categories unavailable or reset');
    const trainCents=money(trains(end)-trains(start)),costCents=money(trainCents+stationCents);
    const journeys=end.totalRidership-start.totalRidership,receipts=money(fareCents+contractCents);
    return {seconds,journeys,fareCents,contractCents,costCents,stationCents,trainCents,
        operatingNetCents:money(receipts-costCents),fareboxRecovery:costCents?fareCents/costCents:null,
        // Unit receipts use completed journeys incl. the service contract. No assumed fare when no one arrived.
        breakEvenJourneys:!costCents?0:receipts&&journeys?money(Number((BigInt(costCents)*BigInt(journeys)+BigInt(receipts)-1n)/BigInt(receipts))):null};
}
// Original scenario model: repeating the same service interval N times scales EVERY
// recurring operating leg symmetrically. Capital events are not repeated. Projection
// only; never add this to an existing worker cash flow or label it actual cash.
export function projectOperations(w:WindowLedger,periods=1,capital:CashEvents={capitalGrantsCents:0,constructionCents:0}){
    nonnegativeInt(periods);if(periods<1||periods>365)throw new RangeError('Choose 1–365 representative periods');
    const grants=nonnegativeInt(capital.capitalGrantsCents),construction=nonnegativeInt(capital.constructionCents);
    const fares=money(w.fareCents*periods),contracts=money(w.contractCents*periods),costs=money(w.costCents*periods);
    const operations=money(money(fares+contracts)-costs);
    return {periods,fares,contracts,costs,operations,grants,construction,cashChange:money(money(operations+grants)-construction)};
}
// Only project a positive observed margin after a reasonable sample. No projected
// grants/financing/demand growth; capital already available is not earned again.
export function estimateExpansion(w:WindowLedger,availableCents:number,buildCents:number,periods=1){
    money(availableCents);nonnegativeInt(buildCents);
    const block=projectOperations(w,periods);const shortfall=money(Math.max(0,buildCents-availableCents));
    if(!shortfall)return {status:'funded' as const,shortfallCents:0,simSeconds:0};
    if(w.seconds<900)return {status:'measuring' as const,shortfallCents:shortfall,simSeconds:null};
    if(block.operations<=0)return {status:'no-surplus' as const,shortfallCents:shortfall,simSeconds:null};
    return {status:'estimate' as const,shortfallCents:shortfall,simSeconds:Math.ceil(shortfall/block.operations*w.seconds)};
}

// Sandbox game-balancing prices, not operator tariffs. Use integer cents in saves.
export const FARE_PLANS=[{cents:60,name:'Low'},{cents:120,name:'Standard'},{cents:240,name:'High'}] as const;
export type FareCents=(typeof FARE_PLANS)[number]['cents'];
export const DEFAULT_FARE_CENTS:FareCents=120;
export function fareCents(value:unknown):FareCents{
    return value===60||value===240?value:DEFAULT_FARE_CENTS;
}
// Standard is calibrated to the previous model. A synthetic rider's sensitivity
// varies with their existing trip-choice seed, not a new random roll per policy.
export function relativeFareCostSeconds(value:FareCents,salt:number){
    return (value-DEFAULT_FARE_CENTS)/100*(85+salt*60);
}
export type FareComparison={samples:number;rail:Record<FareCents,number>};
export function emptyFareComparison():FareComparison{return {samples:0,rail:{60:0,120:0,240:0}};}

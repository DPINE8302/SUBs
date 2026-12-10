import { DEFAULT_FARE_CENTS, relativeFareCostSeconds, type FareCents } from './fare-policy.ts';
import type {Itinerary} from './transit-routing.ts';
type Coordinate=number[];
export type ModeCounts={rail:number;car:number;walk:number};
// Stylized origin/destination anchors, intentionally not observed trip records.
export const DISTRICT_LINKS:readonly [Coordinate,Coordinate][]=[
    [[100.5304,13.7443],[100.5409,13.7502]],
    [[100.5018,13.7445],[100.5292,13.7324]],
    [[100.5292,13.7324],[100.5445,13.7258]],
    [[100.4831,13.7245],[100.5288,13.7221]],
    [[100.4932,13.7621],[100.5361,13.7462]],
    [[100.5068,13.7803],[100.5412,13.7481]],
];
export function sandboxMode(distance:number,access:number,route:Itinerary|null,salt:number,hour:number,price:number=DEFAULT_FARE_CENTS,assumptions?:{extraCarSeconds:number;extraCarDollars?:number;driveSeconds?:number;driveMeters?:number;walkMeters?:number}):keyof ModeCounts {
    const peak=(hour>=7&&hour<=9)||(hour>=16&&hour<=19);
    const walk=(assumptions?.walkMeters??distance)/1.4*1.39;
    // Compare out-of-pocket car costs with fares, not driving minutes alone.
    // These are transparent game-balance inputs, not observed Bangkok prices.
    const driveCost=(assumptions?.driveMeters??distance)/1000*.22+(salt>.28?.65+salt*1.55:0)+(assumptions?.extraCarDollars??0);
    const moneyWeight=85+salt*60;
    const driving=assumptions?.driveSeconds===undefined?distance*1.22/(peak?8.8:13.7):assumptions.driveSeconds*(peak?1.6:1.2);
    const car=driving+155+salt*180+driveCost*moneyWeight+(assumptions?.extraCarSeconds??0);
    const rail=route?.legs.length
        ? .4*(route.homeWait??0)+route.rideTime+1.37*route.waitTime+1.39*(route.transferTime+access+30)+(1-salt)*32+relativeFareCostSeconds(price,salt)
        : Infinity;
    return rail<Math.min(walk,car)?'rail':walk<car?'walk':'car';
}

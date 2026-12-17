import {TRAIN_CREW_PER_HOUR} from './service-fleet.ts';

type FleetReading={active:number;retiring:number};

/** The Sandbox bills staged/withdrawing trains until they actually leave. */
export function sandboxCrewReadout(revision:number,confirmed:number,reading:FleetReading|undefined,number:(n:number)=>string=String){
    if(revision!==confirmed||!reading||!Number.isInteger(reading.active)||reading.active<0||
        !Number.isInteger(reading.retiring)||reading.retiring<0||reading.retiring>reading.active)return {rate:'—',message:''};
    return {
        rate:'$'+number(reading.active*TRAIN_CREW_PER_HOUR),
        message:reading.retiring?'Withdrawing trains finish carrying riders and still count toward crew costs until they leave at a terminal.':'',
    };
}

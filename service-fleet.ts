export const DEFAULT_FLEET = 4;
export const MAX_FLEET = 8;
export const TRAIN_CREW_PER_HOUR = 125;
export const SERVICE_SPEED = 22.22;
export const SERVICE_DWELL = 20;

export function fleetSize(value: unknown) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_FLEET
        ? value : DEFAULT_FLEET;
}

// Nominal round-trip spacing: no acceleration, congestion, turn time or signal delays.
export function estimatedHeadway(lengthMeters: number, stops: number, count: number) {
    if (lengthMeters <= 0 || stops < 2) return 0;
    return (2 * lengthMeters / SERVICE_SPEED + 2 * (stops - 1) * SERVICE_DWELL) / fleetSize(count);
}

export const INTERVAL_OPTIONS = [0,120,180,240,300,360,480,600] as const;
export function departureInterval(value:unknown):number {
    return typeof value==='number' && INTERVAL_OPTIONS.some(option=>option===value) ? value : 0;
}
export function scheduledSlot(previous:number,current:number,interval:number):number|null {
    if(interval<=0)return null;
    const slot=Math.floor(current/interval);
    return Math.floor(previous/interval)<slot?slot:null;
}

type TerminalSlot={slot:number;due:number};
export type DispatchReliabilityStats={onTime:number;late:number;canceled:number;pending:number;lateSeconds:number};

/** What actually happened to scheduled departure slots seen by this runtime.
 * A signal hold is pending until it releases or can no longer use that slot.
 * Intervals/clock cadence are already handled by the caller's slot clock. */
export class DispatchReliability {
    private totals={onTime:0,late:0,canceled:0,lateSeconds:0};
    private open:[TerminalSlot|null,TerminalSlot|null]=[null,null];

    update(terminal:0|1,now:number,dueSlot:number|null,releasedSlot:number,heldSlot:number|null){
        const previous=this.open[terminal];
        if(previous){
            if(releasedSlot===previous.slot){
                this.totals.late++;
                this.totals.lateSeconds+=now-previous.due;
                this.open[terminal]=null;
            }else if(heldSlot!==previous.slot){
                this.totals.canceled++;
                this.open[terminal]=null;
            }
        }
        if(dueSlot===null)return;
        if(releasedSlot===dueSlot)this.totals.onTime++;
        else if(heldSlot===dueSlot)this.open[terminal]={slot:dueSlot,due:now};
        else this.totals.canceled++;
    }

    snapshot():DispatchReliabilityStats {
        return {...this.totals,pending:Number(this.open[0]!==null)+Number(this.open[1]!==null)};
    }
}

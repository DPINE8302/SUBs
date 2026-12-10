export const ARL_START=7*3600;
export const ARL_TICK_SECONDS=12;
export const ARL_TICK_COUNT=300;
export const ARL_END=ARL_START+ARL_TICK_SECONDS*ARL_TICK_COUNT;
export const ARL_DRAIN_END=ARL_END+45*60;
export const ARL_CAPACITY=750; // game vehicle capacity, not historic rolling-stock data
export type ArlSource=Readonly<{stationCodes:readonly string[];trips:readonly (readonly number[])[];total:number}>;
export type ArlTrip=Readonly<{id:number;origin:string;destination:string}>;
export type ArlCohort=Readonly<{index:number;atSecond:number;trips:readonly ArlTrip[]}>;
export type ArlScore={released:number;arrived:number;waiting:number;onboard:number;unserved:number;done:boolean};
export const emptyArlScore=():ArlScore=>({released:0,arrived:0,waiting:0,onboard:0,unserved:0,done:false});
export function makeArlReplay(source:ArlSource,seed=20180201){
    if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw new RangeError('Invalid ARL seed');
    const {stationCodes,trips,total}=source;
    if(stationCodes.length!==8||new Set(stationCodes).size!==8||stationCodes.some(code=>!/^A[1-8]$/.test(code))||trips.length!==8||total!==5647)throw new RangeError('Invalid ARL source');
    const shuffled:ArlTrip[]=[];
    for(let o=0;o<8;o++){
        const row=trips[o];
        if(row.length!==8)throw new RangeError('Invalid ARL matrix shape');
        for(let d=0;d<8;d++){
            const count=row[d];
            if(!Number.isInteger(count)||count<0||(o===d&&count!==0)||shuffled.length+count>total)throw new RangeError('Invalid ARL matrix count');
            for(let i=0;i<count;i++)shuffled.push({id:shuffled.length,origin:stationCodes[o],destination:stationCodes[d]});
        }
    }
    if(shuffled.length!==total)throw new RangeError('ARL matrix total mismatch');
    let state=seed>>>0;
    for(let i=shuffled.length-1;i>0;i--){
        state=(state+0x6d2b79f5)>>>0;
        let t=Math.imul(state^(state>>>15),state|1);
        t^=t+Math.imul(t^(t>>>7),t|61);
        const j=Math.floor(((t^(t>>>14))>>>0)/4294967296*(i+1));
        [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
    }
    // Only station-pair totals were measured; the evenly timed batches are modeled.
    const cohorts=Array.from({length:ARL_TICK_COUNT},(_,index):ArlCohort=>({index,
        atSecond:ARL_START+index*ARL_TICK_SECONDS,
        trips:shuffled.slice(Math.floor(index*total/ARL_TICK_COUNT),Math.floor((index+1)*total/ARL_TICK_COUNT))
    }));
    let emitted=0;
    return {cohorts,advanceTo(atSecond:number){
        if(!Number.isFinite(atSecond))throw new RangeError('Invalid ARL replay clock');
        const next=Math.max(0,Math.min(ARL_TICK_COUNT,1+Math.floor((atSecond-ARL_START)/ARL_TICK_SECONDS)));
        if(next<=emitted)return [];
        const batch=cohorts.slice(emitted,next);emitted=next;return batch;
    },reset(){emitted=0;}};
}

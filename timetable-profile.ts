// Forecasts the game's finite staged/moving fleet. This is a modeled service
// plan, not a real agency timetable. Projected calls assume base future dwell,
// no new disruptions and no capacity constraint; actual boarding remains physical.
import {curveSpeed,type SpeedSpan} from './rail-speed-zones.ts';
import {nextTrackStopIndex} from './rail-stop-index.ts';
import {CONSIST_METERS} from './terminal-signals.ts';
import {SERVICE_DWELL,SERVICE_SPEED} from './service-fleet.ts';
import {MAX_TRANSFERS,boardingStops,noTransfers,type TransfersFrom,type StopId,type Ride,type Itinerary} from './transit-routing.ts';
type Stop={id:StopId;distance:number;index?:number};
export type ForecastLine={id:StopId;interval:number;stationDistances:Stop[];length?:number;speedSpans?:readonly SpeedSpan[];service:{slot:readonly number[]}};
export type ForecastTrain={id:number;lineId:StopId;direction:1|-1;distanceAlongLine:number;speed:number;
    state:'moving'|'dwelling';dwellTimeRemaining:number;currentStationIndex:number;retiring?:boolean;retired?:boolean};
type Call={stop:StopId;vertex:number;at:number;staged?:boolean};
export type ForecastRun={line:StopId;train:number;calls:Call[]};
export const WINDOW_SECONDS=1800;
const PLATFORM_BUFFER=50,HOME=.4,WAIT=1.37,TRANSFER=1.39;
const EPS=1e-7;
export function forecastRuns(lines:readonly ForecastLine[],trains:readonly ForecastTrain[],now:number,step:number,until:number):ForecastRun[]{
    if(!Number.isFinite(now)||!Number.isFinite(until)||until<now||until-now>10800||!Number.isFinite(step)||step<1||step>60)
        throw new RangeError('Invalid train forecast bounds');
    const output:ForecastRun[]=[];
    for(const line of lines){
        const stops=line.stationDistances,last=stops.length-1;
        if(line.interval<=0||last<1)continue;
        // The physical rails may extend past the first or last served stop.
        // Do not infer where a train turns back without the actual extent.
        const end=line.length!==undefined&&Number.isFinite(line.length)&&line.length>0&&line.length>=stops[last].distance?line.length:null;
        const slots=[...line.service.slot];
        const fleet=trains.filter(t=>t.lineId===line.id&&!t.retired&&!t.retiring).map(t=>{
            const run:ForecastRun={line:line.id,train:t.id,calls:[]};
            // A dwelling train already knows its current stop. Only a
            // pre-positioned moving vehicle needs a position lookup.
            const next=t.currentStationIndex>=0?t.currentStationIndex+t.direction:
                nextTrackStopIndex(stops,t.distanceAlongLine,t.direction);
            return {...t,run,next,initial:t.state==='dwelling'&&(t.currentStationIndex===0||t.currentStationIndex===last)&&t.dwellTimeRemaining<=step};
        });
        for(let at=now+step;at<=until&&fleet.length;at+=step){
            for(const t of fleet){
                if(t.state==='dwelling'){
                    t.dwellTimeRemaining-=step;
                    if(t.dwellTimeRemaining>0)continue;
                    const k=t.currentStationIndex;
                    if(k===0||k===last){
                        const side=k===0?0:1,slot=Math.floor(at/line.interval);
                        if(Math.floor((at-step)/line.interval)===slot||slots[side]===slot)continue;
                        slots[side]=slot;
                        t.run={line:line.id,train:t.id,calls:[{stop:stops[k].id,vertex:stops[k].index??k,at,staged:t.initial}]};
                        output.push(t.run);
                        t.initial=false;t.direction=side===0?1:-1;
                    }
                    t.state='moving';t.next=k+t.direction;t.currentStationIndex=-1;
                    continue;
                }
                const k=t.next,s=stops[k];
                if(!s&&end===null)continue;
                const remain=s?Math.abs(s.distance-t.distanceAlongLine):Infinity,brake=t.speed*t.speed/(2*.8);
                t.speed=remain<brake?Math.max(0,t.speed-.8*step):Math.min(SERVICE_SPEED,t.speed+.8*step);
                if(line.speedSpans?.length)t.speed=curveSpeed(t.speed,t.distanceAlongLine,t.direction,line.speedSpans,step,.8,CONSIST_METERS);
                const advance=t.speed*step;
                if(!s||remain>advance){
                    t.distanceAlongLine+=advance*t.direction;
                    if(!s&&end!==null){
                        // Match updateTrains: move to the physical limit,
                        // reverse without boarding or adding dwell, then look
                        // for the next reachable platform on the next tick.
                        const atEnd=t.distanceAlongLine>=end;
                        if(atEnd||t.distanceAlongLine<=0){
                            t.distanceAlongLine=atEnd?end:0;t.direction=atEnd?-1:1;
                            t.next=nextTrackStopIndex(stops,t.distanceAlongLine,t.direction);
                        }
                    }
                    continue;
                }
                t.distanceAlongLine=s.distance;t.speed=0;t.state='dwelling';t.dwellTimeRemaining=SERVICE_DWELL;t.currentStationIndex=k;
                if(!t.run.calls.length)output.push(t.run);
                t.run.calls.push({stop:s.id,vertex:s.index??k,at});
                if(k===0||k===last)t.direction=k===0?1:-1;
            }
        }
    }
    return output.filter(run=>run.calls.length>=2);
}
type Event={run:ForecastRun;index:number;at:number};
export function indexTimetable(runs:readonly ForecastRun[]){
    const byStop=new Map<StopId,Event[]>();
    for(const run of runs)for(let i=0;i+1<run.calls.length;i++){
        const c=run.calls[i],list=byStop.get(c.stop)??[];list.push({run,index:i,at:c.at});byStop.set(c.stop,list);
    }
    for(const events of byStop.values())events.sort((a,b)=>a.at-b.at||a.run.train-b.run.train);
    return byStop;
}
// A finite itinerary cannot cross between separate groups of actual stop
// calls. Ignore direction, clock and transfer limits here so the test can
// only rule a pair out, never select a path or add a transfer.
export function forecastCallComponents(table:ReturnType<typeof indexTimetable>,transfers:TransfersFrom=noTransfers){
    // The supported saved layout has at most 1,000 features. Decline the
    // shortcut on larger/unexpected input; never truncate a connected group.
    const limit=1000;
    if(table.size>limit)return null;
    const parents=new Map<StopId,StopId>(),ranks=new Map<StopId,number>();
    const include=(id:StopId)=>{
        if(parents.has(id))return true;
        if(parents.size>=limit)return false;
        parents.set(id,id);
        return true;
    };
    const root=(id:StopId)=>{
        let top=id;
        while(parents.get(top)!==top)top=parents.get(top)!;
        while(id!==top){
            const next=parents.get(id)!;parents.set(id,top);id=next;
        }
        return top;
    };
    const join=(a:StopId,b:StopId)=>{
        let x=root(a),y=root(b);
        if(x===y)return;
        const rx=ranks.get(x)??0,ry=ranks.get(y)??0;
        if(rx<ry)[x,y]=[y,x];
        parents.set(y,x);
        if(rx===ry)ranks.set(x,rx+1);
    };
    for(const [from,events] of table){
        if(!include(from))return null;
        for(const {run,index} of events){
            // The final call is not itself indexed for boarding. The
            // preceding actual boarding event still includes its arrival.
            const to=run.calls[index+1].stop;
            if(!include(to))return null;
            join(from,to);
        }
    }
    for(const from of parents.keys())for(const {to} of transfers(from))
        if(parents.has(to))join(from,to);
    for(const id of parents.keys())root(id);
    return parents;
}
type Label={at:number;cost:number;home:number;leg?:Ride;prev?:Label};
const lowerBound=(events:Event[],at:number)=>{
    let lo=0,hi=events.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(events[mid].at+EPS<at)lo=mid+1;else hi=mid;}
    return lo;
};

/** A nominal clock marker is credible only if a modeled train offers this ride. */
export function hasForecastBoarding(table:ReturnType<typeof indexTimetable>,leg:Ride,at:number){
    const events=table.get(leg.fromStationId);
    if(!events||!Number.isFinite(at))return false;
    for(let i=lowerBound(events,at);i<events.length&&events[i].at<=at;i++){
        const {at:callTime,run,index}=events[i];
        if(callTime!==at||run.line!==leg.lineId||run.calls[index].vertex!==leg.fromIndex)continue;
        for(let j=index+1;j<run.calls.length;j++){
            const call=run.calls[j];
            if(call.stop===leg.toStationId&&call.vertex===leg.toIndex)return true;
        }
    }
    return false;
}
// Timetable multi-label rounds. Every eligible first boarding at origin in the
// window is considered, including simultaneous departures, overtaking expresses
// and cases where the best trip is neither the first nor the next 24th. Onward
// legs can depart after the window. Prefix minimization chooses the best feasible
// earlier arrival for a fixed boarding rather than incorrectly dropping a later
// but cheaper feeder. Labels encode physical legs on a single vehicle run.
export function chooseTimetableJourney(origin:StopId,dest:StopId,ready:number,table:ReturnType<typeof indexTimetable>,limit=MAX_TRANSFERS,transfers:TransfersFrom=noTransfers):Itinerary|null{
    if(!Number.isFinite(ready)||!Number.isInteger(limit)||limit<0||limit>MAX_TRANSFERS)throw new RangeError('Invalid timetable query');
    if(origin===dest)return {legs:[],rideTime:0,waitTime:0,transferTime:0,totalTime:0};
    const root:Label={at:ready,cost:0,home:0};
    let marked=new Map<StopId,Label[]>([[origin,[root]]]),best:Label|undefined,evaluated=0;
    for(let round=0;round<=limit&&marked.size;round++){
        const next=new Map<StopId,Map<number,Label>>();
        for(const [source,labels] of marked)for(const {to:id,seconds:transfer} of boardingStops(source,round,transfers)){
            labels.sort((a,b)=>a.at-b.at);
            const events=table.get(id)??[];
            let p=0,prior:Label|undefined,adjusted=Infinity;
            for(let i=lowerBound(events,labels[0].at+transfer);i<events.length;i++){
                const {run,index,at}=events[i];
                if(!round&&at>ready+WINDOW_SECONDS+EPS)break;
                if(!round)evaluated++;
                while(p<labels.length&&labels[p].at+transfer<=at+EPS){
                    const label=labels[p++],key=label.cost-WAIT*label.at;
                    if(key<adjusted){adjusted=key;prior=label;}
                }
                if(!prior)continue;
                const home=round?prior.home:Math.max(0,at-ready-PLATFORM_BUFFER);
                const wait=at-prior.at-transfer-(round?0:home);
                const boardCost=prior.cost+TRANSFER*transfer+WAIT*wait+(round?0:HOME*home);
                if(best&&boardCost>=best.cost)continue;
                const board=run.calls[index];
                for(let j=index+1;j<run.calls.length;j++){
                    const e=run.calls[j],ride=e.at-at,cost=boardCost+ride;
                    if(best&&cost>=best.cost)break;
                    if(e.stop===origin)continue;
                    const prev=next.get(e.stop);
                    if(e.stop!==dest&&cost+EPS>=(prev?.get(e.at)?.cost??Infinity))continue;
                    const label:Label={at:e.at,cost,home,prev:prior,leg:{lineId:run.line,fromStationId:id,toStationId:e.stop,fromIndex:board.vertex,toIndex:e.vertex,
                        rideTime:ride,waitTime:wait,transferTime:transfer,forecastBoarding:at,scheduledBoarding:board.staged?at:undefined}};
                    if(e.stop===dest){best=label;continue;}
                    const byAt=prev??new Map();byAt.set(e.at,label);if(!prev)next.set(e.stop,byAt);
                }
            }
        }
        marked=new Map();
        for(const [id,byAt] of next){
            const values=[...byAt.values()].sort((a,b)=>a.at-b.at);
            // If an earlier label remains cheaper even after paying wait to the
            // later arrival, it dominates it for every subsequent departure.
            let low=Infinity;
            const keep=values.filter(l=>{const k=l.cost-l.at*WAIT;if(k+EPS>=low)return false;low=k;return true;});
            if(keep.length)marked.set(id,keep);
        }
    }
    if(!best)return null;
    const legs:Ride[]=[];for(let p:Label|undefined=best;p?.leg;p=p.prev)legs.push(p.leg);
    legs.reverse();
    return {legs,totalTime:best.at-ready,rideTime:legs.reduce((a,l)=>a+l.rideTime,0),transferTime:legs.reduce((a,l)=>a+l.transferTime,0),
        waitTime:legs.reduce((a,l)=>a+l.waitTime,0),homeWait:best.home,timetableCandidates:evaluated};
}

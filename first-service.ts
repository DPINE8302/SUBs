export const FIRST_SERVICE_RIDERS = 10;
export const EXPRESS_SERVICE_RIDERS = 50;

type Coordinate = number[];
type Network = {
    stations: { geometry: { coordinates: Coordinate } }[];
    lines: { geometry: { coordinates: Coordinate[] } }[];
};

export function connectedTrackCount(network: Network): number {
    const stations = new Set(network.stations.map(station => station.geometry.coordinates.join(',')));
    return network.lines.filter(line => {
        const stops = new Set(line.geometry.coordinates.map(coord => coord.join(',')).filter(coord => stations.has(coord)));
        return stops.size >= 2;
    }).length;
}

// The objective only needs one connection, not a topology-wide route count.
function hasConnectedTrack(network: Network): boolean {
    const stations = new Set(network.stations.map(station => station.geometry.coordinates.join(',')));
    for (const line of network.lines) {
        let first: string | undefined;
        for (const point of line.geometry.coordinates) {
            const key = point.join(',');
            if (!stations.has(key)) continue;
            if (first !== undefined && first !== key) return true;
            first = key;
        }
    }
    return false;
}

export function serviceObjective(network: Network, riders: number, running: boolean) {
    const stations = network.stations.length;
    const carried = Number.isFinite(riders) ? Math.max(0, Math.floor(riders)) : 0;
    if (stations < 2) return {stage:'stations', title:'Place two stations', detail:`${stations} / 2 stations`, percent: stations ? 16 : 0};
    if (!hasConnectedTrack(network)) return {stage:'track', title:'Connect the stations', detail:'Start and end the track on a station.', percent:33};
    if (carried >= EXPRESS_SERVICE_RIDERS) return {stage:'complete', title:'Commuter service achieved', detail:`${carried} passengers delivered this session`, percent:100};
    if (carried >= FIRST_SERVICE_RIDERS) return {
        stage:'commuter',title:'First service complete',
        detail:`Next challenge: ${carried} / ${EXPRESS_SERVICE_RIDERS} commuters`,
        percent:70 + Math.floor(30 * (carried - FIRST_SERVICE_RIDERS) / (EXPRESS_SERVICE_RIDERS - FIRST_SERVICE_RIDERS))
    };
    return {
        stage:'service',title:running ? 'Deliver your first riders' : 'Run your first line',
        detail:`${carried} / ${FIRST_SERVICE_RIDERS} passengers delivered`,
        percent:50 + Math.floor(20 * carried / FIRST_SERVICE_RIDERS)
    };
}

export type ServiceObjective=ReturnType<typeof serviceObjective>;

/** A briefing action reflects the actual worker/UI state, not a clicked button. */
export function firstDispatchStep(goal:ServiceObjective,running:boolean,
    passengerAccess:boolean|'bangkok'|'bangkok-retrying'|{mappedStops:0|1}|{nycMaxStops:0|1}=false){
    if(goal.stage==='stations')return {action:'stop',button:'Place a station',status:'Set two stops',detail:'Choose Stop, then click or tap the map.'} as const;
    if(goal.stage==='track')return {action:'track',button:'Draw a track',status:'Link your stops',detail:'Snap both ends to stations, then select Finish.'} as const;
    if(goal.stage==='complete')return {action:'inspect',button:'Inspect service',status:'Commuter service achieved',detail:goal.detail} as const;
    if(goal.stage==='service'&&(passengerAccess==='bangkok'||passengerAccess==='bangkok-retrying')){
        const pending=passengerAccess==='bangkok-retrying';
        return {action:'retry-bangkok-demand',button:pending?'Retrying…':'Retry passenger data',
            status:pending?'Retrying Bangkok passenger data…':'Bangkok passenger data unavailable',
            detail:'Trains can still run. First-rider goals need mapped passenger data.',pending} as const;
    }
    if(goal.stage==='service'&&typeof passengerAccess==='object'){
        if('nycMaxStops' in passengerAccess){
            const coverage=passengerAccess.nycMaxStops===0?'No served stops are within the sample’s access radius.':
                'Only one served stop is within the sample’s access radius.';
            return {action:running?'pause':'run',button:running?'Pause':'Run service',
                status:'Limited NYC commute coverage',detail:coverage+' Trains can still run.'} as const;
        }
        const coverage=passengerAccess.mappedStops===0?'No served stops have mapped passenger access.':'Only one served stop has mapped passenger access.';
        return {action:running?'pause':'run',button:running?'Pause':'Run service',
            status:'Too few covered stops',detail:coverage+' At least two are needed for modeled rail trips. Trains can still run.'} as const;
    }
    if(goal.stage==='service'&&passengerAccess)return {
        action:running?'pause':'run',button:running?'Pause':'Run service',
        status:'NYC commute data unavailable',detail:'You can still run trains. First-rider goals require commute data.'
    } as const;
    return {
        action: running?'pause':'run',
        button:running?'Pause':'Run service',
        status:goal.stage==='commuter'?'First service complete':running?'Service running':'Ready to run',
        detail:goal.detail
    } as const;
}
export type DispatchAction=ReturnType<typeof firstDispatchStep>['action'];
export type StarterResult={built:true}|{built:false;message:string};

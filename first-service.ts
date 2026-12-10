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

export function serviceObjective(network: Network, riders: number, running: boolean) {
    const stations = network.stations.length;
    const connected = connectedTrackCount(network);
    const carried = Number.isFinite(riders) ? Math.max(0, Math.floor(riders)) : 0;
    if (stations < 2) return {stage:'stations', title:'Place two stations', detail:`${stations} / 2 stations`, percent: stations ? 16 : 0};
    if (!connected) return {stage:'track', title:'Connect the stations', detail:'Start and end the track on a station.', percent:33};
    if (carried >= EXPRESS_SERVICE_RIDERS) return {stage:'complete', title:'Commuter service achieved', detail:`${carried} passengers delivered this session`, percent:100};
    if (carried >= FIRST_SERVICE_RIDERS) return {
        stage:'commuter',title:'First service complete',
        detail:`Next challenge: ${carried} / ${EXPRESS_SERVICE_RIDERS} commuters`,
        percent:Math.round(carried / EXPRESS_SERVICE_RIDERS * 100)
    };
    return {
        stage:'service',title:running ? 'Deliver your first riders' : 'Run your first line',
        detail:`${carried} / ${FIRST_SERVICE_RIDERS} passengers delivered`,
        percent:67 + Math.floor(33 * carried / FIRST_SERVICE_RIDERS)
    };
}

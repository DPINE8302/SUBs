type FeatureId = string | number;
type Stop = { id?:FeatureId; geometry:{coordinates:readonly number[]} };
export type StationServiceContext<T extends Stop> = {
    station:T;
    stationId:FeatureId;
    serviceId:FeatureId;
    point:readonly number[];
};

/** This belongs to the inspector, not the saved layout or the map renderer. */
export function stationServiceContext<T extends Stop>(station:T, serviceId:FeatureId):StationServiceContext<T>|null {
    return station.id===undefined?null:{station,stationId:station.id,serviceId,point:[...station.geometry.coordinates]};
}

export function activeStationService<T extends Stop>(
    context:StationServiceContext<T>|null, stations:readonly T[], stationId:FeatureId|null, serviceId:FeatureId|null,
):T|null {
    if(!context||context.stationId!==stationId||context.serviceId!==serviceId||!stations.includes(context.station))return null;
    const point=context.station.geometry.coordinates;
    return context.station.id===stationId&&point.length===context.point.length&&point.every((n,i)=>n===context.point[i])?context.station:null;
}

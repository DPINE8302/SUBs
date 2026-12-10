import type { LineFeature, StationFeature } from '$lib/types';

export function distanceMeters(from: number[], to: number[]): number {
	const radians = Math.PI / 180;
	const lat = (to[1] - from[1]) * radians;
	const lon = (to[0] - from[0]) * radians;
	const arc = Math.sin(lat / 2) ** 2 +
		Math.cos(from[1] * radians) * Math.cos(to[1] * radians) * Math.sin(lon / 2) ** 2;
	return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, arc)));
}

export const stopRadiusMeters = 50;
const seededStations = new Set(['101', '102', '103', '201', '202', '203']);
const seededLines = new Set(['1', '2']);

export function featureId(feature: LineFeature | StationFeature): string {
	return String(feature.properties.id ?? feature.id ?? '');
}
export function stopsFromPoints(points: number[][], stations: StationFeature[]): Set<string> {
	const stops = new Set<string>();
	for (const point of points) {
		const stop = stations.find(station => distanceMeters(station.geometry.coordinates, point) < stopRadiusMeters);
		if (stop) stops.add(featureId(stop));
	}
	return stops;
}
export function buildChallenge(lines: LineFeature[], stations: StationFeature[]) {
	const newStations = stations.filter(station => !seededStations.has(featureId(station)));
	const newStationIds = new Set(newStations.map(featureId));
	const linkedLines = lines.filter(line => {
		if (seededLines.has(featureId(line))) return false;
		const stops = stopsFromPoints(line.geometry.coordinates, stations);
		return [...stops].filter(id => newStationIds.has(id)).length >= 2;
	}).map(featureId);
	return { newStationCount: newStations.length, linkedLines };
}

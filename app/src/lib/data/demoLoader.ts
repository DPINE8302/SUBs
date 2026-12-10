import { base } from '$app/paths';
import { linesStore, stationsStore, demandStore, selectedLineId } from '$lib/stores';
import type { FeatureCollection } from '$lib/types';
import type { Network } from './networkDraft';

export function setNetwork(network: Network) {
	linesStore.set(network.lines);
	stationsStore.set(network.stations);
	const first = network.lines.features[0];
	selectedLineId.set(first?.id ?? (first?.properties.id as number | string | undefined) ?? null);
}

export async function loadDemoNetwork(signal: AbortSignal): Promise<void> {
	const response = await fetch(base + '/data/demo/network.json', { signal });
	if (!response.ok) throw new Error('Failed to load network.json');
	const network = await response.json() as Network;
	if (!signal.aborted) setNetwork(network);
}

export async function loadDemoDemand(signal: AbortSignal): Promise<void> {
	try {
		const response = await fetch(base + '/data/demo/demand_grid.json', { signal });
		if (!response.ok) return;
		const demand = await response.json() as FeatureCollection<{ type: 'Point'; coordinates: number[] }>;
		if (!signal.aborted) demandStore.set(demand);
	} catch {
		// The simulation worker supplies a fallback if the bundled grid is unavailable.
	}
}

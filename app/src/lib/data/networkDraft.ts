import { get } from 'svelte/store';
import { linesStore, stationsStore } from '$lib/stores';
import type { FeatureCollection, LineFeature, SimulationCheckpoint, StationFeature } from '$lib/types';

export type Network = {
	lines: FeatureCollection<LineFeature['geometry']>;
	stations: FeatureCollection<StationFeature['geometry']>;
};
export const draftKey = 'subway-builder-2:bangkok:network';
export const draftLimit = 750_000;
const version = 2;

type ReadDraft =
	| { status: 'empty'; raw: null }
	| { status: 'restored'; raw: string; network: Network; checkpoint: SimulationCheckpoint | null }
	| { status: 'unavailable' | 'incompatible' };

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function id(value: unknown) {
	return value === undefined || (typeof value === 'string' && value.length <= 160) ||
		(typeof value === 'number' && Number.isFinite(value));
}
function position(value: unknown): boolean {
	// World-wrap can report longitudes outside ±180; latitude must remain valid.
	return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) &&
		Math.abs(value[1]) <= 90;
}
function validCollection(value: unknown, kind: 'LineString' | 'Point') {
	return record(value) && value.type === 'FeatureCollection' &&
		Array.isArray(value.features) && value.features.length <= 5000 &&
		value.features.every((feature) => {
			if (!record(feature) || feature.type !== 'Feature' || !id(feature.id) ||
				!record(feature.properties) || !id(feature.properties.id) ||
				!record(feature.geometry) || feature.geometry.type !== kind) return false;
			const coords = feature.geometry.coordinates;
			return kind === 'Point' ? position(coords) :
				Array.isArray(coords) && coords.length >= 2 && coords.every(position);
		});
}
function validNetwork(data: unknown): data is Network {
	return record(data) && validCollection(data.lines, 'LineString') && validCollection(data.stations, 'Point');
}

function validCheckpoint(value: unknown): value is SimulationCheckpoint {
	return record(value) && typeof value.elapsed === 'number' && Number.isFinite(value.elapsed) &&
		value.elapsed >= 0 && value.elapsed <= 3_155_760_000 &&
		typeof value.budget === 'number' && Number.isFinite(value.budget);
}

export function readDraft(): ReadDraft {
	try {
		const raw = localStorage.getItem(draftKey);
		if (raw === null) return { status: 'empty', raw };
		if (raw.length <= draftLimit) {
			const data: unknown = JSON.parse(raw);
			if (record(data) && validNetwork(data.network)) {
				if (data.version === 1) return { status: 'restored', raw, network: data.network, checkpoint: null };
				if (data.version === version && (data.checkpoint === null || validCheckpoint(data.checkpoint)))
					return { status: 'restored', raw, network: data.network, checkpoint: data.checkpoint };
			}
		}
	} catch (error) {
		if (!(error instanceof SyntaxError)) return { status: 'unavailable' };
	}
	return { status: 'incompatible' };
}

export function trackDraft(
	raw: string | null,
	initialCheckpoint: SimulationCheckpoint | null,
	worker: Worker,
	onStatus: (text: string) => void
) {
	let baseline = raw;
	let ready = false;
	let checkpoint = initialCheckpoint;
	const save = () => {
		// Ignore the initial synchronous notifications from the two Svelte stores.
		if (!ready) return;
		try {
			if (localStorage.getItem(draftKey) !== baseline) {
				onStatus('Another tab saved a newer draft. Reload to recover it.');
				return;
			}
			const network = { lines: get(linesStore), stations: get(stationsStore) };
			const next = JSON.stringify({ version, network, checkpoint });
			if (next.length > draftLimit || !validNetwork(network) || (checkpoint !== null && !validCheckpoint(checkpoint))) {
				onStatus('This network could not be saved. The previous draft is unchanged.');
				return;
			}
			localStorage.setItem(draftKey, next);
			baseline = next;
			onStatus('Progress saved on this device');
		} catch {
			onStatus('Could not save here. The previous draft is unchanged.');
		}
	};
	const lines = linesStore.subscribe(save);
	const stations = stationsStore.subscribe(save);
	const onWorkerState = (event: MessageEvent) => {
		const { type, payload } = event.data;
		if (type !== 'TICK' && type !== 'CHECKPOINT') return;
		const next = { elapsed: payload.simTime, budget: payload.budget };
		if (!validCheckpoint(next)) return;
		const previousMinute = checkpoint ? Math.floor(checkpoint.elapsed / 60) : -1;
		checkpoint = next;
		// Use the exact latest worker values for any layout save, but avoid synchronous
		// disk writes on every 100 ms simulation frame.
		if (type === 'CHECKPOINT' || Math.floor(next.elapsed / 60) !== previousMinute) save();
	};
	const flush = () => { if (checkpoint) save(); };
	worker.addEventListener('message', onWorkerState);
	window.addEventListener('pagehide', flush);
	ready = true;
	return () => {
		lines(); stations();
		worker.removeEventListener('message', onWorkerState);
		window.removeEventListener('pagehide', flush);
	};
}

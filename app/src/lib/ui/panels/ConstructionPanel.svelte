<script lang="ts">
import { mapControllerStore, drawingPointsStore, linesStore, mode, selectedLineId, mapLoaded, webglUnavailable, stationsStore } from '$lib/stores';
import { stopsFromPoints } from '$lib/sim/stationStops';
import { calculateLineCost } from '$lib/map/cost';
import { ROUTE_COLORS } from '$lib/map/constants';
import type { BuildMethod, TrackCount, Feature } from '$lib/types';
import { cubicOut } from 'svelte/easing';
import { fade, fly } from 'svelte/transition';
import { onDestroy } from 'svelte';
import { get } from 'svelte/store';

const buildModeButtons = [
	{ label: 'Build tracks', value: 'draw-track' as const },
	{ label: 'Build station', value: 'place-station' as const },
	{ label: 'Delete', value: 'delete' as const }
];

const buildMethods: BuildMethod[] = ['cut-and-cover', 'tbm', 'viaduct'];

let trackCount: TrackCount = 'single';
let elevation = 0;
let buildMethod: BuildMethod = 'cut-and-cover';
let controller: import('$lib/map/manager').MapController | null = null;
let costEstimate = 0;
$: stopCount = $mode === 'draw-track' ? stopsFromPoints($drawingPointsStore, $stationsStore.features).size : 0;

const unsubscribeController = mapControllerStore.subscribe((value) => {
	controller = value;
});

$: {
	const points = $drawingPointsStore;
	costEstimate = calculateLineCost(points, buildMethod, trackCount, elevation);
	if (points.length < 2) {
		costEstimate = 0;
	}
}

function toggleMode(nextMode: typeof buildModeButtons[number]['value']) {
	const current = $mode;
	if (current === 'draw-track' && nextMode !== 'draw-track') controller?.cancelDrawing();
	mode.set(current === nextMode ? 'none' : nextMode);
}

function handleFinish() {
	if (!controller) return;
	const points = get(drawingPointsStore);
	if (!points || points.length < 2) return;
	const collection = get(linesStore);
	const nextId =
		Math.max(0, ...collection.features.map((feature) => (typeof feature.id === 'number' ? feature.id : Number(feature.id) || 0))) +
		1;
	const cost = calculateLineCost(points, buildMethod, trackCount, elevation);
	const newLine: Feature<{ type: 'LineString'; coordinates: number[][] }> = {
		type: 'Feature',
		geometry: { type: 'LineString', coordinates: points },
		properties: {
			id: nextId,
			color: ROUTE_COLORS[(nextId - 1) % ROUTE_COLORS.length],
			cost,
			elevation,
			buildMethod,
			trackCount
		},
		id: nextId
	};
	linesStore.set({
		...collection,
		features: [...collection.features, newLine]
	});
	selectedLineId.set(newLine.id ?? nextId);
	controller.cancelDrawing();
	(globalThis as any).__simWorker?.postMessage({
		type: 'BUILD_INFRASTRUCTURE',
		payload: { cost }
	});
	mode.set('none');
}

	function handleUndo() {
		controller?.undoLastPoint();
	}

function handleCancel() {
	controller?.cancelDrawing();
	mode.set('none');
}

function selectBuildMethod(next: BuildMethod) {
	buildMethod = next;
}

	onDestroy(() => {
		unsubscribeController();
	});

	function formatCurrency(value: number) {
		if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
		if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
		if (Math.abs(value) >= 1_000) return `$${(value / 1_000).toFixed(0)}k`;
		return `$${Math.round(value)}`;
	}
</script>

<div class="glass-panel construction-panel p-4 shadow-hud" transition:fly={{ x: -12, duration: 160, easing: cubicOut }}>


	<div class="build-tools grid grid-cols-3 gap-2">
		{#each buildModeButtons as button}
			<button
				class="emoji-btn px-1 py-2 text-sm"
				aria-pressed={$mode === button.value}
				disabled={!$mapLoaded}
				class:bg-old-money={$mode === button.value}
				class:text-white={$mode === button.value}
				on:click={() => toggleMode(button.value)}
			>
				{button.label}
			</button>
		{/each}
	</div>

	<p class="build-hint" aria-live="polite">
		{#if $webglUnavailable}
			Construction requires a working WebGL map.
		{:else if !$mapLoaded}
			Waiting for the map before construction can begin.
		{:else if $mode === 'draw-track'}
			{$drawingPointsStore.length === 0 ? 'Tap the map to start a route.' : $drawingPointsStore.length === 1 ? '1 point added. Tap a different point.' : `${$drawingPointsStore.length} points · Add another or finish.`}
		{:else if $mode === 'place-station'}
			Tap the map to place a station. Choose Build station again to stop.
		{:else if $mode === 'delete'}
			Tap a station or route to remove it. Choose Delete again to stop.
		{:else}
			Draw a route or add a station. Press Play to run the network.
		{/if}
	</p>
	{#if $mode === 'draw-track'}
		<div class="track-settings" transition:fade={{ duration: 120 }}>
			<p class="route-readiness" aria-live="polite">
				{stopCount} {stopCount === 1 ? 'stop' : 'stops'} linked ·
				{stopCount < 2 ? 'Tap station markers to link at least two.' : 'Ready for train service'}
			</p>
			<div class="route-cost flex items-center justify-between text-xs">
				<span>Estimated Cost</span>
				<span class="font-mono text-gilded">≈ {formatCurrency(costEstimate)}</span>
			</div>
		<details class="track-options"><summary>Track options</summary>
		<div class="space-y-2">
			<p class="text-xs uppercase tracking-wide text-mist">Track Count</p>
			<div class="grid grid-cols-3 gap-2 text-xs">
				<button
					class="emoji-btn px-2 py-2"
					class:bg-old-money={trackCount === 'single'}
					class:text-white={trackCount === 'single'}
					on:click={() => (trackCount = 'single')}
				>
					Single
				</button>
				<button
					class="emoji-btn px-2 py-2"
					class:bg-old-money={trackCount === 'parallel'}
					class:text-white={trackCount === 'parallel'}
					on:click={() => (trackCount = 'parallel')}
				>
					Parallel
				</button>
				<button
					class="emoji-btn px-2 py-2"
					class:bg-old-money={trackCount === 'quad'}
					class:text-white={trackCount === 'quad'}
					on:click={() => (trackCount = 'quad')}
				>
					Quad
				</button>
			</div>
			</div>
		<div class="space-y-2">
			<p class="text-xs uppercase tracking-wide text-mist">
				Elevation <span class="text-white">{elevation} m</span>
			</p>
				<input
					type="range"
					min="-40"
					max="0"
					step="1"
					bind:value={elevation}
					aria-label="Track elevation"
					class="w-full accent-gilded"
				/>
			</div>
		<div class="space-y-2">
			<p class="text-xs uppercase tracking-wide text-mist">Method</p>
			<div class="grid grid-cols-3 gap-2 text-xs">
				{#each buildMethods as method}
					<button
						class="emoji-btn px-2 py-2 capitalize"
						class:bg-old-money={buildMethod === method}
						class:text-white={buildMethod === method}
						on:click={() => selectBuildMethod(method)}
					>
						{method.replace('-', ' ')}
					</button>
				{/each}
			</div>
		</div>
			</details>
			<div class="route-actions grid grid-cols-3 gap-2 text-sm">
				<button class="emoji-btn px-3 py-2" disabled={$drawingPointsStore.length === 0} on:click={handleUndo}>Undo</button>
				<button class="emoji-btn px-3 py-2" on:click={handleCancel}>Cancel</button>
				<button class="emoji-btn finish-route px-3 py-2" disabled={$drawingPointsStore.length < 2} on:click={handleFinish}>Finish</button>
			</div>
		</div>
	{/if}
</div>

<svelte:window
	on:keydown={(event) => {
		if (event.key === 'Escape') {
			handleCancel();
		}
	}}
/>

<style>
	.route-readiness { margin: 0 0 5px; color: #c8ece7; font-size: .72rem; }

.construction-panel { background: #171d25; border-color: #34404f; }
.build-tools button,.route-actions button { min-height: 42px; line-height: 1.2; }
.build-hint { margin: 9px 0 0; min-height: 2.4em; color: #c7d4e3; font-size: .75rem; }
.track-settings { display: grid; gap: 7px; padding-top: 4px; }
.route-cost { color: #c7d4e3; }
.track-options summary { padding: 5px 0; cursor: pointer; color: #d2dcdd; font-size: .78rem; }
.track-options > div { margin: 5px 0; }
.emoji-btn:disabled { opacity: .45; cursor: not-allowed; }
.finish-route:not(:disabled) { background: #365b49; color: white; }
@media (max-width: 760px), (max-height: 630px) {
  .construction-panel { padding: 8px; }
  .build-tools button,.route-actions button { min-height: 40px; }
  .build-hint { margin: 6px 0 0; }
}

</style>

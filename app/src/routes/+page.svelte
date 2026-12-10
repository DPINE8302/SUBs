<script lang="ts">
import MapView from '$lib/map/MapView.svelte';
import ConstructionPanel from '$lib/ui/panels/ConstructionPanel.svelte';
import LayersPanel from '$lib/ui/panels/LayersPanel.svelte';
import BottomHud from '$lib/ui/hud/BottomHud.svelte';
import MapSettingsPanel from '$lib/ui/panels/MapSettingsPanel.svelte';
import AboutModal from '$lib/ui/panels/AboutModal.svelte';
import JourneyPlannerPanel from '$lib/ui/panels/JourneyPlannerPanel.svelte';
import AnalyticsPanel from '$lib/ui/panels/AnalyticsPanel.svelte';
import DemandDetailsPanel from '$lib/ui/panels/DemandDetailsPanel.svelte';
import { leftPanelMode, linesStore, stationsStore, mapLoaded, mode, webglUnavailable, trainsStore } from '$lib/stores';
import type { LeftPanelMode } from '$lib/types';
import { onMount } from 'svelte';
import { initSimulationBridge } from '$lib/sim/bridge';
import { loadDemoNetwork, loadDemoDemand, setNetwork } from '$lib/data/demoLoader';
import { buildChallenge } from '$lib/sim/stationStops';
import { readDraft, trackDraft } from '$lib/data/networkDraft';

let showSettings = false;
let showAbout = false;
let showLayers = false;
let networkReady = false;
let saveStatus = 'Loading network…';
let showChallenge = false;
$: challenge = buildChallenge($linesStore.features, $stationsStore.features);
$: challengeTrain = $trainsStore.features.some(train => challenge.linkedLines.includes(String(train.properties.lineId)));
$: challengeTitle = challengeTrain ? 'First service complete' : 'First service';
$: challengeHint = challengeTrain ? 'Your new line is running.' : challenge.newStationCount < 2
	? 'Place two new stations on the map.' : !challenge.linkedLines.length
		? 'Build tracks by tapping both new stations, then tap Finish.' : 'Press Play to send trains onto your new line.';
const panels = [
	{ mode: 'construction', label: 'Build' },
	{ mode: 'journey-planner', label: 'Journey' },
	{ mode: 'route-details', label: 'Routes' },
	{ mode: 'demand-details', label: 'Demand' }
] as const;

onMount(() => {
		const controller = new AbortController();
	let stopDraft = () => {};
	const draft = readDraft();
	const checkpoint = draft.status === 'restored' ? draft.checkpoint : null;
	const bridge = initSimulationBridge(checkpoint);
	void loadDemoDemand(controller.signal);
	async function loadNetwork() {
		try {
			if (draft.status === 'restored') setNetwork(draft.network);
			else await loadDemoNetwork(controller.signal);
			if (controller.signal.aborted) return;
			networkReady = true;
			if (draft.status === 'restored' || draft.status === 'empty') {
				saveStatus = draft.status === 'restored' ? 'Network restored from this device' : 'Network changes save on this device';
				stopDraft = trackDraft(draft.raw, checkpoint, bridge.worker, (text) => { saveStatus = text; });
			} else {
				saveStatus = draft.status === 'incompatible' ?
					'Saved network unreadable. The previous draft is unchanged.' :
					'Local saving unavailable';
			}
		} catch {
			if (!controller.signal.aborted) saveStatus = 'Could not load the network. Reload to try again.';
		}
	}
	void loadNetwork();
	return () => { controller.abort(); stopDraft(); bridge.destroy(); };
});

function setLeftMode(next: LeftPanelMode) {
	if (next !== $leftPanelMode || showLayers) mode.set('none');
	showLayers = false;
	leftPanelMode.set(next);
}
function toggleLayers() {
	mode.set('none');
	showLayers = !showLayers;
}
</script>

<svelte:head>
	<title>Subway Builder 2.0 · Bangkok</title>
	<meta name="description" content="Build Bangkok’s metro network, add stations and run your own train simulation." />
	<meta name="theme-color" content="#10141b" />
</svelte:head>

<div class="app-shell relative overflow-hidden bg-piano text-white">
	<div class="absolute inset-0">
		<MapView />
	</div>

	{#if $webglUnavailable}
		<div class="map-unavailable" role="status">
			<strong>Map unavailable</strong>
			<p>This browser couldn’t start WebGL. Open this page in a browser with hardware acceleration to build on the map. The demo network and simulation still run here.</p>
		</div>
	{/if}

	<div class="dashboard">
		<div class="workspace">
			<section class="control-rail" aria-label="Network controls">
				<header class="network-heading">
					<div><p>NETWORK SIMULATOR</p><h1>Subway Builder</h1></div>
					<span class="city">Bangkok</span>
				</header>
				<nav class="view-switcher" aria-label="Map tools">
					{#each panels as panel}
						<button aria-pressed={!showLayers && $leftPanelMode === panel.mode} on:click={() => setLeftMode(panel.mode)}>{panel.label}</button>
					{/each}
					<button class="mobile-layers" aria-pressed={showLayers} on:click={toggleLayers}>Layers</button>
				</nav>
				<div class="tool-content">
					<div class:mobile-hidden={showLayers || $leftPanelMode !== 'construction'}>
						{#if networkReady}
							<section class="first-service" aria-label="First service challenge">
								<button class="first-service-toggle" aria-expanded={showChallenge} aria-controls="service-checklist"
									on:click={() => (showChallenge = !showChallenge)}>
									<span><strong>{challengeTitle}</strong><small>{challengeHint}</small></span>
									<span aria-hidden="true">{showChallenge ? '−' : '+'}</span>
								</button>
								{#if showChallenge}
									<ol id="service-checklist" aria-live="polite">
										<li class:done={challenge.newStationCount >= 2}>Place two new stations <span>{Math.min(2, challenge.newStationCount)}/2</span></li>
										<li class:done={challenge.linkedLines.length > 0}>Connect both with one new route <span>{challenge.linkedLines.length ? 'Done' : 'Not yet'}</span></li>
										<li class:done={challengeTrain}>Run a train on that route <span>{challengeTrain ? 'Done' : 'Not yet'}</span></li>
									</ol>
								{/if}
							</section>
							<ConstructionPanel />
						{/if}
						<p class="save-status" role="status">{saveStatus}</p>
						{#if networkReady}<p class="save-detail">Routes, stations, budget and time are saved. Train positions and ridership start fresh.</p>{/if}
					</div>
					<div class="data-panel" class:mobile-hidden={showLayers}>
						{#if $leftPanelMode === 'journey-planner'}
							<JourneyPlannerPanel />
						{:else if $leftPanelMode === 'route-details'}
							<AnalyticsPanel />
						{:else if $leftPanelMode === 'demand-details'}
							<DemandDetailsPanel />
						{/if}
					</div>
				</div>
			</section>
			<aside class="layer-rail" class:mobile-open={showLayers} aria-label="Map layers">
				<LayersPanel on:settings={() => (showSettings = true)} on:about={() => (showAbout = true)} />
			</aside>
		</div>

		<div class="bottom-bar">
			<p class="network-count" aria-live="polite">
				{$linesStore.features.length} routes · {$stationsStore.features.length} stations
			</p>
			{#if !$mapLoaded && !$webglUnavailable}<p class="map-loading" role="status">Loading map…</p>{/if}
			<BottomHud />
		</div>
	</div>

	{#if showSettings}
		<div class="dialog-layer absolute inset-0 z-20 flex items-center justify-center bg-black/40 backdrop-blur-sm">
			<MapSettingsPanel on:close={() => (showSettings = false)} />
		</div>
	{/if}
	{#if showAbout}
		<div class="dialog-layer absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-sm">
			<AboutModal on:close={() => (showAbout = false)} />
		</div>
	{/if}
</div>

<style>
	.app-shell { height: 100vh; height: 100dvh; width: 100%; }
	.dashboard { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; justify-content: space-between; padding: 20px; pointer-events: none; }
	.workspace { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; min-height: 0; }
	.control-rail { min-width: 0; width: min(320px, 100%); display: grid; gap: 8px; pointer-events: auto; }
	.network-heading,.view-switcher,.network-count,.map-loading { background: #171d25; color: #eaf0f8; border: 1px solid #34404f; border-radius: 13px; }
	.network-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px; }
	.network-heading p { margin: 0 0 3px; font: 650 .61rem/1.2 system-ui; letter-spacing: .15em; color: #a4b5c8; }
	h1 { margin: 0; font: 730 1.11rem/1.15 system-ui; letter-spacing: -.022em; }
	.city { white-space: nowrap; color: #d3e4f5; background: #263548; border-radius: 20px; padding: 5px 9px; font-size: .72rem; }
	.view-switcher { display: flex; padding: 3px; gap: 2px; }
	.view-switcher button { flex: 1 1 auto; min-height: 36px; border-radius: 9px; padding: 4px; font-size: .76rem; color: #b5c5d6; }
	.view-switcher button[aria-pressed="true"] { background: #33465c; color: #fff; }
	.mobile-layers { display: none; }
	.layer-rail { width: min(288px, 100%); pointer-events: auto; }
	.tool-content { min-width: 0; max-height: calc(100dvh - 214px); overflow: auto; scrollbar-width: thin; }
	.first-service { margin: 0 0 7px; border: 1px solid #3c5961; background: #192b32; border-radius: 12px; overflow: hidden; }
	.first-service-toggle { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left; padding: 8px 10px; min-height: 44px; }
	.first-service-toggle strong,.first-service-toggle small { display: block; }
	.first-service-toggle strong { font-size: .78rem; color: #c2eee2; }
	.first-service-toggle small { margin-top: 2px; font-size: .7rem; color: #cfdae5; }
	.first-service ol { display: grid; gap: 3px; margin: 0; padding: 0 10px 8px; list-style: none; }
	.first-service li { display: flex; justify-content: space-between; gap: 6px; font-size: .72rem; color: #c3d0de; }
	.first-service li.done span { color: #a6f1d2; }
	.save-status,.save-detail { margin: 4px 0 0; padding: 4px 8px; border-radius: 6px; background: #171d25; color: #cbd8e4; font-size: .72rem; }
	.save-detail { margin-top: 2px; color: #a6b8cb; }
	.data-panel :global(section) { margin-top: 8px; }
	.bottom-bar { display: flex; gap: 7px; flex-direction: column; align-items: center; flex-shrink: 0; }
	.network-count,.map-loading { margin: 0; padding: 4px 9px; font-size: .72rem; }
	.map-unavailable { position: absolute; z-index: 1; pointer-events: none; inset: 50% auto auto 50%; transform: translate(-50%,-50%); width: min(340px, calc(100% - 32px)); padding: 16px; border-radius: 12px; background: #18212b; border: 1px solid #34404f; color: #eaf0f8; }
	.map-unavailable p { margin: 6px 0 0; color: #bdcddd; font-size: .86rem; }
	.dialog-layer { padding: 12px; }
	.dialog-layer :global(.glass-panel) { max-height: calc(100dvh - 24px); overflow: auto; }
	:global(.mapboxgl-ctrl-bottom-right) { bottom: 80px; }
	@media (max-width: 760px), (max-height: 630px) {
		.dashboard { padding: max(8px, env(safe-area-inset-top)) 8px max(8px, env(safe-area-inset-bottom)); }
		.workspace { display: grid; gap: 4px; width: min(420px, 100%); }
		.control-rail { width: 100%; gap: 5px; }
		.network-heading { padding: 8px 10px; }
		.view-switcher button { min-height: 42px; }
		.mobile-layers { display: block; }
		.mobile-hidden,.layer-rail { display: none; }
		.layer-rail.mobile-open { display: block; width: 100%; position: absolute; top: 105px; left: 8px; width: min(420px, calc(100% - 16px)); max-height: 34dvh; overflow: auto; }
		.tool-content { max-height: 31dvh; }
		.tool-content :global(section) { margin-top: 0; }
		:global(.mapboxgl-ctrl-bottom-right), :global(.mapboxgl-ctrl-bottom-left) { bottom: 91px; }
	}
	@media (max-height: 480px) {
		.tool-content { max-height: 28dvh; }
		.network-count { display: none; }
	}
</style>

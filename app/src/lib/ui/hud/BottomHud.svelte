<script lang="ts">
	import {
		budgetStore,
		cashflowStore,
		ridershipStore,
		waitTimeStore,
		trainsCountStore,
		simClockStore
	} from '$lib/stores';

	let isPlaying = false;

	function togglePlay(next: boolean) {
		isPlaying = next;
		(window as any).__simWorker?.postMessage({ type: next ? 'START' : 'PAUSE' });
	}

	function formatCurrency(value: number) {
		if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
		if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
		if (Math.abs(value) >= 1_000) return `$${(value / 1_000).toFixed(0)}k`;
		return `$${Math.round(value)}`;
	}

	$: clock = $simClockStore;
</script>


<div class="sim-hud" aria-label="Simulation controls">
	<div class="metric budget"><span>Budget</span><strong data-budget>{formatCurrency($budgetStore)}</strong></div>
	<div class="metric extra"><span>Cash flow</span><strong>{formatCurrency($cashflowStore)}/hr</strong></div>
	<div class="metric extra"><span>Riders</span><strong>{Intl.NumberFormat('en-US').format($ridershipStore)}</strong></div>
	<div class="metric extra"><span>Wait</span><strong>{Math.round($waitTimeStore)}s</strong></div>
	<div class="metric extra"><span>Trains</span><strong>{$trainsCountStore}</strong></div>
	<div class="metric clock"><span>Clock</span><strong>Day {clock.day}, {clock.hour.toString().padStart(2, '0')}:{clock.minute.toString().padStart(2, '0')}</strong></div>
	<button class="simulate" aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'} on:click={() => togglePlay(!isPlaying)}>{isPlaying ? 'Pause' : 'Play'}</button>
</div>

<style>
	.sim-hud { pointer-events: auto; width: fit-content; max-width: 100%; display: flex; align-items: center; gap: clamp(12px, 2.4vw, 28px); border-radius: 15px; padding: 7px 10px 7px 15px; background: #171d25; border: 1px solid #34404f; color: #f3f7fe; }
	.metric { display: grid; gap: 2px; }
	.metric span { font-size: .62rem; color: #a8b9cc; text-transform: uppercase; letter-spacing: .08em; }
	.metric strong { font: 600 .85rem/1.2 ui-monospace,monospace; white-space: nowrap; }
	.simulate { padding: 0 15px; min-width: 60px; min-height: 44px; border-radius: 9px; background: #526f62; color: #fff; font-size: .9rem; font-weight: 650; }
	.simulate:hover { background: #668778; }
	@media(max-width: 760px), (max-height: 630px) {
		.sim-hud { width: min(420px, 100%); justify-content: space-between; gap: 6px; }
		.extra { display: none; }
	}
</style>

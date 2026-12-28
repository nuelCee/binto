<script lang="ts">
	import loader from '#lib/assets/bin-loader.svg';
	import { tracerDownload } from '#lib/state/tracer.svelte.ts';

	/**
	 * A photo being traced, filling the card it will be edited in: what's happening as a printed
	 * legend, a big figure, the bin drawing itself, and a hatched bar. The first time in a browser
	 * the tracer comes down first: the figure is its percent and the bar fills that far. Tracing has
	 * no share to give, so the figure counts the seconds and the hatching drifts.
	 */
	let { oncancel }: { oncancel: () => void } = $props();

	const percent = $derived(tracerDownload.percent);
	const downloading = $derived(percent !== null);

	// Seconds since tracing began (after any download).
	let seconds = $state(0);
	$effect(() => {
		if (downloading) return;
		seconds = 0;
		const from = performance.now();
		const timer = setInterval(() => (seconds = Math.floor((performance.now() - from) / 1000)), 250);
		return () => clearInterval(timer);
	});
</script>

<div class="trace">
	<div class="top">
		<div class="figure">
			<span class="legend" role="status">{downloading ? 'Downloading the tracer' : 'Tracing the photo'}</span>
			<p class="readout" aria-hidden="true">{downloading ? percent : seconds}<span class="unit">{downloading ? '%' : 's'}</span></p>
		</div>
		<img class="bin" src={loader} alt="" />
	</div>
	<div class="bar" class:moving={!downloading}><div class="fill" style:width="{downloading ? percent : 100}%"></div></div>
	<button class="key" onclick={oncancel}>Cancel</button>
</div>

<style>
	.trace {
		display: grid;
		gap: 16px;
	}
	.top {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 12px;
	}
	.figure {
		display: grid;
		gap: 4px;
	}
	.legend {
		color: var(--accent);
	}
	.readout {
		display: flex;
		align-items: baseline;
		gap: 5px;
		margin: 0;
		font-family: var(--font-sans);
		font-size: 44px;
		font-weight: 300;
		line-height: 1.05;
		letter-spacing: -0.02em;
	}
	.unit {
		font-family: var(--font-mono);
		font-size: 13px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	.bin {
		flex: none;
		width: 64px;
		height: auto;
	}
	/* Both ends lean with the hatching, so no line is cut short at an upright edge. */
	.bar,
	.fill {
		clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%);
	}
	.bar {
		height: 10px;
		background: var(--surface-raised);
	}
	.fill {
		min-width: 10px;
		height: 100%;
		background: repeating-linear-gradient(-45deg, var(--accent) 0 3px, transparent 3px 8px);
		background-size: 11.314px 100%;
		transition: width 0.2s linear;
	}
	.moving .fill {
		transition: none;
		animation: drift 0.5s linear infinite;
	}
	@keyframes drift {
		to {
			background-position-x: 11.314px;
		}
	}
	.key {
		width: 100%;
	}
	@media (prefers-reduced-motion: reduce) {
		.moving .fill {
			animation: none;
		}
	}
</style>

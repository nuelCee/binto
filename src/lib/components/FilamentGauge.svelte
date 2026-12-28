<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import { describeFilament, filamentAmount, SPOOL_GRAMS } from '#lib/export/filament.ts';

	/**
	 * How much filament a print takes, drawn as a spool: moulded in the same plastic as
	 * the toolbar keys, seen three-quarters on, wound in the signal colour as far as the
	 * print needs. A print that runs past one spool shows two side by side, like spools on
	 * a shelf: a full one, then the last, wound as far as it's needed. Past two, the full
	 * one is tagged with how many full ones it stands for ("×9"). The figure and count sit
	 * beside them, quietly.
	 */
	let { grams }: { grams: number | null } = $props();

	const id = $props.id();
	const amount = $derived(grams === null ? null : filamentAmount(grams));
	/** Spools drawn: two at most, the full ones standing for however many there are. */
	const drawn = $derived(Math.min(2, amount?.spools ?? 1));
	/** Spools' worth of filament to wind on across the drawing: any full one, then the last one's share. */
	const total = $derived(grams === null || !amount ? 0 : drawn - 1 + (grams - (amount.spools - 1) * SPOOL_GRAMS) / SPOOL_GRAMS);

	// The filament winds on from the hub when a figure arrives, filling one spool before the next.
	const wound = new Tween(0, { easing: cubicOut });
	$effect(() => {
		wound.set(total, { duration: prefersReducedMotion.current || grams === null ? 0 : 700 + 500 * total });
	});

	/** Foreshortening: a circle on the flange seen at this angle is an ellipse this much narrower. */
	const K = 0.5;
	const CY = 28;
	/** Flange radius and thickness, and the gap between the flanges. */
	const R = 24;
	const T = 2.4;
	const WIDE = 13;
	const HUB = 7.5;
	const FULL = R - 1.5;
	/** How far out the winding reaches for a share of a spool: by area, as filament really winds on. */
	const reach = (fill: number) => Math.sqrt(HUB * HUB + Math.max(0, Math.min(1, fill)) * (FULL * FULL - HUB * HUB));
	/** The three windows in the flange, around the hub. */
	const WINDOWS = [90, 210, 330].map((a) => [Math.cos((a * Math.PI) / 180), -Math.sin((a * Math.PI) / 180)]);
	const WINDOW_AT = 14.5;
	/** From a spool's near flange to its outer edge, its whole width, and the gap between two. */
	const LEAD = T + R * K;
	const SPAN = 2 * LEAD + WIDE;
	const GAP = 3;
	const width = $derived(drawn * SPAN + (drawn - 1) * GAP + 2);
</script>

{#snippet spool(key: string, x: number, fill: number)}
	{@const r = reach(fill)}
	{@const back = x + WIDE}
	<g>
		<!-- The far flange: its rim, then its inside face. -->
		<ellipse class="rim" cx={back + T} cy={CY} rx={R * K} ry={R} />
		<ellipse class="face" fill="url(#{id}-plastic)" cx={back} cy={CY} rx={R * K} ry={R} />
		<!-- The barrel, then the filament on it: a cylinder from flange to flange, lit from above, its turns showing. -->
		<path class="face" fill="url(#{id}-plastic)" d="M{x} {CY - HUB}H{back}a{HUB * K} {HUB} 0 0 1 0 {2 * HUB}H{x}z" />
		{#if fill > 0.002}
			<path class="winding" fill="url(#{id}-filament)" d="M{x} {CY - r}H{back}a{r * K} {r} 0 0 1 0 {2 * r}H{x}z" />
		{/if}
		<g class="turns" clip-path="url(#{id}-{key})">
			{#each Array.from({ length: 8 }, (_, i) => x + 2 + i * 2.8) as tx (tx)}
				<path d="M{tx} {CY - FULL}l1.4 {2 * FULL}" />
			{/each}
		</g>
		<clipPath id="{id}-{key}">
			<path d="M{x} {CY - r}H{back}a{r * K} {r} 0 0 1 0 {2 * r}H{x}z" />
		</clipPath>
		<!-- The near flange: rim, face, a moulded ring, the arbour hole and three windows. -->
		<ellipse class="rim" cx={x} cy={CY} rx={R * K} ry={R} />
		<ellipse class="face" fill="url(#{id}-plastic)" cx={x - T} cy={CY} rx={R * K} ry={R} />
		<ellipse class="ridge" cx={x - T} cy={CY} rx={(R - 3) * K} ry={R - 3} />
		<ellipse class="ridge" cx={x - T} cy={CY} rx={9 * K} ry={9} />
		<ellipse class="hole" cx={x - T} cy={CY} rx={3.6 * K} ry={3.6} />
		{#each WINDOWS as [dx, dy] (dx)}
			<!-- You see filament through a window once it's wound past it. -->
			<ellipse
				class="window"
				class:filled={r > WINDOW_AT + 2}
				cx={x - T + dx * WINDOW_AT * K}
				cy={CY + dy * WINDOW_AT}
				rx={3.4 * K}
				ry={3.4}
			/>
		{/each}
	</g>
{/snippet}

<div
	class="filament"
	class:measuring={grams === null}
	role="img"
	aria-label={grams === null ? 'Working out filament' : `Needs ${describeFilament(grams)}`}
	title="A rough guess at PLA with 15% infill. Your slicer gives the exact figure."
>
	<svg viewBox="0 0 {width} 56" style:width="{width}px" aria-hidden="true">
		<defs>
			<linearGradient id="{id}-plastic" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="color-mix(in srgb, var(--text) 16%, var(--surface-raised))" />
				<stop offset="1" stop-color="color-mix(in srgb, var(--text) 6%, var(--surface-raised))" />
			</linearGradient>
			<!-- Round, so lit along the top and shaded underneath. -->
			<linearGradient id="{id}-filament" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="color-mix(in srgb, var(--accent) 80%, black)" />
				<stop offset="0.22" stop-color="color-mix(in srgb, var(--accent) 70%, white)" />
				<stop offset="0.45" stop-color="var(--accent)" />
				<stop offset="1" stop-color="color-mix(in srgb, var(--accent) 62%, black)" />
			</linearGradient>
		</defs>
		{#each Array.from({ length: drawn }, (_, i) => i) as i (i)}
			{@render spool(`spool-${i}`, 1 + LEAD + i * (SPAN + GAP), wound.current - i)}
		{/each}
		<!-- Past two spools, the full one carries a tag for how many full ones it stands for. -->
		{#if amount && amount.spools > 2}
			{@const label = `×${amount.spools - 1}`}
			{@const w = 7 + label.length * 5.4}
			<g class="tag" transform="translate({1 + SPAN - w + 4} 42)">
				<rect width={w} height="12" rx="6" />
				<text x={w / 2} y="8.6">{label}</text>
			</g>
		{/if}
	</svg>
	<div class="text">
		<span class="amount">{amount ? amount.amount : 'Measuring…'}</span>
		<span class="caption">
			{#if amount}PLA · {amount.spools} {amount.spools === 1 ? 'spool' : 'spools'}{:else}filament for this print{/if}
		</span>
	</div>
</div>

<style>
	.filament {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 2px 0;
	}
	svg {
		height: 56px;
		flex: none;
		overflow: visible;
	}

	.rim {
		fill: color-mix(in srgb, var(--text) 4%, var(--surface));
		stroke: var(--key-seam);
		stroke-width: 0.8;
	}
	.face {
		stroke: var(--key-seam);
		stroke-width: 0.8;
	}
	/* Moulded rings on the flange: a dark line with a lit edge. */
	.ridge {
		fill: none;
		stroke: var(--key-seam);
		stroke-width: 0.6;
		filter: drop-shadow(0.6px 0 0 var(--strip-light));
	}
	.hole,
	.window {
		fill: var(--display);
	}
	.window.filled {
		fill: color-mix(in srgb, var(--accent) 80%, black);
	}
	.winding {
		stroke: color-mix(in srgb, var(--accent) 60%, black);
		stroke-width: 0.5;
	}
	.turns path {
		fill: none;
		stroke: rgb(0 0 0 / 0.14);
		stroke-width: 0.6;
	}

	/* A small printed tag, like the count on a box of parts. */
	.tag rect {
		fill: var(--text);
	}
	.tag text {
		font-family: var(--font-mono);
		font-size: 8.5px;
		font-weight: 600;
		text-anchor: middle;
		fill: var(--surface);
	}

	.text {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.amount {
		font-size: 20px;
		font-weight: 500;
		letter-spacing: -0.01em;
		line-height: 1.15;
	}
	.caption {
		font-size: 12px;
		color: var(--text-muted);
	}
	.measuring .amount {
		font-size: 15px;
		color: var(--text-muted);
	}
</style>

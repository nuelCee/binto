<svelte:options namespace="svg" />

<script lang="ts">
	import { layerOf } from '#lib/gridfinity/layout.ts';
	import { GRID } from '#lib/gridfinity/spec.ts';
	import type { Grid } from '#lib/gridfinity/layout.ts';
	import type { PlacedDrawer } from '#lib/gridfinity/types.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';
	import { arrowPath } from './arrow.ts';
	import OnboardingSlip from './OnboardingSlip.svelte';
	import { MediaQuery } from 'svelte/reactivity';

	/**
	 * Getting started's notes on the canvas itself (in canvas mm, so they pan and zoom with the
	 * drawer): while a step is done on the canvas, a handwritten note on strips of paper saying
	 * what to do, with an arrow at where to do it. Steps done in a card or on the toolbar get their note there
	 * instead (OnboardingNote).
	 */
	let { drawer: dr, grid: g, u: px, binSelected }: { drawer: PlacedDrawer; grid: Grid; u: number; binSelected: boolean } = $props();

	/**
	 * The notes' unit, in canvas mm: one screen px, so a note is a steady, readable size however
	 * far out the view is, but never under 0.7 mm, so zooming in on the drawer brings the note
	 * up with it instead of leaving it small beside a big drawer.
	 */
	const u = $derived(Math.max(px, 0.7));

	const floor = $derived(dr.bins.filter((b) => layerOf(b) === 1));

	const empty = (col: number, row: number) => !floor.some((b) => col >= b.x && col < b.x + b.w && row >= b.y && row < b.y + b.d);
	/**
	 * Empty cells to show drawing a bin on: 2 × 2 if there's room (else 2 × 1, else one cell),
	 * nearest one cell in from the drawer's top left, so a bin drawn there is still inside when
	 * the drawer is then sized smaller.
	 */
	const demo = $derived.by(() => {
		for (const [w, h] of [[2, 2], [2, 1], [1, 1]]) {
			const aim = { col: Math.max(0, Math.min(1, g.cols - w)), row: Math.max(0, Math.min(1, g.rows - h)) };
			let best: { col: number; row: number; w: number; h: number } | null = null;
			let bestD = Infinity;
			for (let row = 0; row + h <= g.rows; row++)
				for (let col = 0; col + w <= g.cols; col++) {
					let free = true;
					for (let dy = 0; dy < h && free; dy++) for (let dx = 0; dx < w && free; dx++) free = empty(col + dx, row + dy);
					const d = (col - aim.col) ** 2 + (row - aim.row) ** 2;
					if (free && d < bestD) [best, bestD] = [{ col, row, w, h }, d];
				}
			if (best) return best;
		}
		return null;
	});
	const still = new MediaQuery('prefers-reduced-motion: reduce');
	/**
	 * Start an animation when it appears. SVG animations otherwise count from when the page
	 * loaded, so a demo shown later would have used up its plays before anyone saw it.
	 */
	const play = (el: SVGAnimationElement) => el.beginElement();
</script>

<!-- Pinned to the drawer. Zoomed far out the drawer is too small for a note, and it steps aside. -->
<g class="onboarding note" class:away={px > 3.6} style:--u={u}>
	{#if onboarding.current === 'size' && !onboarding.footprintSet}
		<!-- Under the drawer's width, centred on it, so it stays in view wherever the drawer is.
		     The arrow comes up onto the number, printed centred under the drawer with its
		     baseline 18 px down. -->
		{@const mid = dr.x + dr.drawer.width / 2}
		{@const bottom = dr.y + dr.drawer.depth}
		{@const line1 = bottom + 34 * px + 42 * u}
		<OnboardingSlip x={mid} y={line1} anchor="middle" {u} lines={['Click the size to type it.', 'Measure inside, wall to wall.']} />
		<path class="pen" d={arrowPath([mid - 44 * u, line1 - 22 * u], [mid - 12 * px, bottom + 26 * px], -6 * u, 9 * u)} />
	{:else if onboarding.current === 'bin' && demo}
		<!-- Showing it, not just saying it: a bin outline drawn across empty cells by a pointer,
		     growing from one cell to a few, three times, then resting there (still, for reduced
		     motion). Its note sits beside it, on the empty cells to its right. -->
		{@const x0 = dr.x + g.offsetX + demo.col * GRID + 3}
		{@const y0 = dr.y + g.offsetY + demo.row * GRID + 3}
		{@const [w1, h1, w2, h2] = [GRID - 6, GRID - 6, demo.w * GRID - 6, demo.h * GRID - 6]}
		{@const timing = { dur: '2.2s', begin: 'indefinite', repeatCount: '3', fill: 'freeze', keyTimes: '0;0.2;0.75;1', calcMode: 'spline', keySplines: '0 0 1 1;0.4 0 0.2 1;0 0 1 1' }}
		<rect class="ghost" x={x0} y={y0} width={still.current ? w2 : w1} height={still.current ? h2 : h1} rx="4">
			{#if !still.current}
				<animate attributeName="width" values="{w1};{w1};{w2};{w2}" {...timing} {@attach play} />
				<animate attributeName="height" values="{h1};{h1};{h2};{h2}" {...timing} {@attach play} />
			{/if}
		</rect>
		<!-- The pointer, at the outline's moving corner. -->
		<g transform="translate({x0 + (still.current ? w2 : w1)} {y0 + (still.current ? h2 : h1)})">
			{#if !still.current}
				<animateTransform
					attributeName="transform"
					type="translate"
					values="{x0 + w1} {y0 + h1};{x0 + w1} {y0 + h1};{x0 + w2} {y0 + h2};{x0 + w2} {y0 + h2}"
					{...timing}
					{@attach play}
				/>
			{/if}
			<path class="pointer" transform="scale({u}) translate(-2 -2)" d="M0 0V15L4 11.4 6.8 17.4 9.4 16.2 6.6 10.4H11.6Z" />
		</g>
		<OnboardingSlip x={x0 + w2 + 28 * u} y={y0 + h2 / 2 - 8 * u} {u} lines={['Drag across the squares', 'to draw a bin, like this']} />
	{:else if onboarding.current === 'trace' && !binSelected && floor.length}
		<!-- Tracing is done in a bin's card: pick one first. Beside the first bin, its arrow on it. -->
		{@const b = floor[0]}
		{@const c = { x: dr.x + g.offsetX + (b.x + b.w) * GRID, y: dr.y + g.offsetY + (b.y + b.d / 2) * GRID }}
		<OnboardingSlip x={c.x + 60 * u} y={c.y - 10 * u} {u} lines={['Click your bin,', 'to trace a tool into it']} />
		<path class="pen" d={arrowPath([c.x + 46 * u, c.y - 6 * u], [c.x + 5 * px, c.y + 2 * u], -8 * u, 9 * u)} />
	{/if}
</g>

<style>
	.onboarding {
		pointer-events: none;
	}
	/* Drawing a bin, shown: the outline a drag draws, and the pointer doing it. */
	.ghost {
		fill: color-mix(in srgb, var(--accent) 12%, transparent);
		stroke: var(--accent);
		stroke-width: 1.4px;
		stroke-dasharray: 5 4;
		vector-effect: non-scaling-stroke;
	}
	.pointer {
		fill: var(--hand-ink);
		stroke: var(--screen);
		stroke-width: 1.2;
		stroke-linejoin: round;
	}
	.note.away {
		display: none;
	}
	/* The arrows, in the guides' orange. */
	.pen {
		fill: none;
		stroke: var(--guide);
		stroke-width: 2px;
		stroke-linecap: round;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
</style>

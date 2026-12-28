<script lang="ts">
	import { outlinePath } from '#lib/gridfinity/outline.ts';
	import type { Vec2 } from '#lib/gridfinity/types.ts';

	/**
	 * A traced tool's outline on a small screen, as on the canvas: a line round its shape, fitted
	 * to the screen. Leads a cutout's row in a bin's list, and the traced tool's Edit outline key.
	 */
	let { outline, size = 24 }: { outline: Vec2[][]; size?: number } = $props();

	const PAD = 0.16;
	const box = $derived.by(() => {
		const all = outline.flat();
		if (!all.length) return '0 0 1 1';
		const xs = all.map((p) => p[0]);
		const ys = all.map((p) => p[1]);
		const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
		const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
		const m = Math.max(w, h, 1) * PAD;
		return `${x0 - m} ${y0 - m} ${w + 2 * m} ${h + 2 * m}`;
	});
</script>

<span class="screen" style:width="{size}px" style:height="{size}px">
	<svg viewBox={box} aria-hidden="true"><path d={outlinePath(outline)} /></svg>
</span>

<style>
	.screen {
		flex: none;
		display: block;
		padding: 2px;
		border-radius: 6px;
		background: var(--screen);
		box-shadow: var(--screen-inset);
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	path {
		fill: var(--bin-solid);
		stroke: var(--screen-text);
		stroke-width: 1;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
</style>

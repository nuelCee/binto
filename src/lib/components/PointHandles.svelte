<svelte:options namespace="svg" />

<script lang="ts">
	import type { Vec2 } from '#lib/gridfinity/types.ts';
	import type { PointEditor } from '#lib/state/point-editor.svelte.ts';

	/**
	 * The grabbable parts of an outline being edited: its line (click to add a point) and
	 * its points, tagged `data-role` with their outline and index for the owner's pointer
	 * handling (see PointEditor.grab). Drawn in the points' own space; `u` is one screen
	 * pixel in that space, so handles keep their size at any zoom. `visible` can hide the
	 * handles of points that don't matter here.
	 */
	let {
		edit,
		segments,
		u,
		visible
	}: { edit: PointEditor; segments: Vec2[][][]; u: number; visible?: (pt: Vec2) => boolean } = $props();
</script>

{#each segments as polySegments, p (p)}
	{#each polySegments as seg, i (i)}
		{#if !visible || (visible(seg[0]) && visible(seg[seg.length - 1]))}
			<polyline
				class="segment"
				data-role="outline-segment"
				data-p={p}
				data-i={i}
				points={seg.map(([x, y]) => `${x},${y}`).join(' ')}
				stroke-width={10 * u}
			/>
		{/if}
	{/each}
{/each}
{#each edit.points as poly, p (p)}
	{#each poly as pt, i (i)}
		{#if !visible || visible(pt)}
			<circle
				class="point"
				class:selected={edit.isSelected(p, i)}
				data-role="outline-point"
				data-p={p}
				data-i={i}
				cx={pt[0]}
				cy={pt[1]}
				r={4 * u}
			/>
		{/if}
	{/each}
{/each}

<style>
	.segment {
		fill: none;
		stroke: transparent;
		pointer-events: stroke;
		cursor: copy;
	}
	.point {
		fill: var(--screen);
		stroke: var(--accent);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
		cursor: move;
	}
	.point:hover,
	.point.selected {
		fill: var(--accent);
	}
</style>

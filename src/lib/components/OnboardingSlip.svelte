<svelte:options namespace="svg" />

<script lang="ts" module>
	/** From one line's baseline to the next, in the note's unit. */
	export const PITCH = 30;
</script>

<script lang="ts">
	/**
	 * A Getting started note: a few handwritten lines, each on its own strip of paper as long as
	 * the line is, the paper of Binto's drawings (BenchArt's sheet), lying on whatever is under
	 * it with a soft shadow. Ink on paper reads the same over a drawer, a pegboard or the bare
	 * screen, in either theme.
	 *
	 * `x`, `y`: the first line's baseline, at its start, middle or end (`anchor`). `u`: the note's
	 * unit, 1 for screen px, or a length in canvas mm for a note drawn on the canvas.
	 */
	let { x, y, lines, anchor = 'start', u = 1 }: { x: number; y: number; lines: string[]; anchor?: 'start' | 'middle' | 'end'; u?: number } = $props();

	/** Where each line starts and how long it is, measured once they're drawn (and again when the hand's font arrives): its strip goes round it. */
	let written = $state<SVGGElement>();
	let spans = $state<{ x: number; w: number }[]>([]);
	$effect(() => {
		void [x, y, lines, anchor, u];
		const g = written;
		if (!g) return;
		let frame = 0;
		const measure = () => {
			frame = requestAnimationFrame(() => {
				if (!g.isConnected) return;
				spans = [...g.querySelectorAll('text')].map((line) => {
					const b = line.getBBox();
					return { x: b.x, w: b.width };
				});
			});
		};
		measure();
		void document.fonts?.ready.then(measure);
		return () => cancelAnimationFrame(frame);
	});
	/** A strip: paper past each end of its line, and how far it reaches above and below the baseline. */
	const [side, above, below] = $derived([9 * u, 19 * u, 8 * u]);
</script>

<g class="slip" style:--u={u} style:visibility={spans.length === lines.length ? null : 'hidden'}>
	<g class="paper">
		{#each spans as span, i (i)}
			{#if span.w}<rect x={span.x - side} y={y + i * PITCH * u - above} width={span.w + 2 * side} height={above + below} rx={2.5 * u} />{/if}
		{/each}
	</g>
	<g bind:this={written}>
		{#each lines as line, i (i)}
			<text {x} y={y + i * PITCH * u} text-anchor={anchor} font-size={22 * u}>{line}</text>
		{/each}
	</g>
</g>

<style>
	/* The strips cast one shadow between them. */
	.paper {
		filter: drop-shadow(0 calc(2px * var(--u)) calc(4px * var(--u)) rgb(0 0 0 / 0.35));
	}
	rect {
		fill: #f6f5f1;
		stroke: rgb(0 0 0 / 0.42);
		stroke-width: 0.75px;
		vector-effect: non-scaling-stroke;
	}
	text {
		font-family: var(--font-hand);
		font-weight: 600;
		fill: #1b1c1e;
	}
</style>

<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { untrack } from 'svelte';
	import { printBaseplateTests } from '#lib/export/print.ts';
	import { PLATE_GAP } from '#lib/export/plates.ts';
	import { WEB_AREA } from '#lib/export/printers.ts';
	import { BASEPLATE_TEST } from '#lib/gridfinity/spec.ts';
	import { splitBaseplate, testStrips } from '#lib/gridfinity/split.ts';
	import type { PlacedDrawer } from '#lib/gridfinity/types.ts';
	import NumberField from './NumberField.svelte';

	/**
	 * The fit test page of a drawer's card: what the test is, how its strips are laid in the
	 * drawer (drawn for the Current size, numbered as they're printed), and the sizes to print,
	 * each a set of strips, all on one plate. Then try each set in the drawer.
	 */
	let { drawer, name }: { drawer: PlacedDrawer; name: string } = $props();

	const NAMES = ['Smaller', 'Current', 'Larger'];

	/** Three sizes round the drawer's, 2 mm apart, starting from it when the page opens. */
	const start = untrack(() => drawer.drawer);
	const initial = [-2, 0, 2].map((d) => ({ width: start.width + d, depth: start.depth + d }));
	let sizes = $state(initial.map((s) => ({ ...s })));
	/** Which sizes go on the print; all three to start with. */
	let picked = $state([true, true, true]);
	const chosen = $derived(
		sizes.filter((_, i) => picked[i]).filter((s, i, all) => all.findIndex((t) => t.width === s.width && t.depth === s.depth) === i)
	);
	let printing = $state(false);

	async function print() {
		printing = true;
		try {
			await printBaseplateTests($state.snapshot(chosen), name);
		} finally {
			printing = false;
		}
	}

	// --- The drawing: the Current size's drawer from above, its strips where they go, numbered.
	// Labels sit outside it: the side strips' to the left, the front strips' underneath. One too
	// short for its whole label ("1185-1") shows just its piece number.

	const VIEW = { w: 232, maxH: 190, left: 34, top: 6, below: 30 };
	/** About how wide a label is at the drawing's type size (px a character). */
	const CHAR = 5.2;
	const layout = $derived.by(() => {
		const { width, depth } = sizes[1];
		const area = { width, depth, height: 0 };
		const strips = testStrips(splitBaseplate(area, WEB_AREA.w - 2 * PLATE_GAP, WEB_AREA.d - 2 * PLATE_GAP), BASEPLATE_TEST.band);
		const k = Math.min((VIEW.w - 2 * VIEW.left) / width, (VIEW.maxH - VIEW.top - VIEW.below) / depth);
		const [w, d] = [width * k, depth * k];
		const [x0, y0] = [(VIEW.w - w) / 2, VIEW.top];
		// Drawn a little thicker than to scale, so even a big drawer's strips show.
		const band = Math.max(5, BASEPLATE_TEST.band * k);
		const tag = (size: number, piece: number, room: number) => (`${size}-${piece}`.length * CHAR <= room ? `${size}-${piece}` : String(piece));
		const front = strips.across.map((p, i) => ({ x: x0 + p.x0 * k, len: (p.x1 - p.x0) * k, label: tag(width, i + 1, (p.x1 - p.x0) * k - 2) }));
		return {
			x0,
			y0,
			w,
			d,
			band,
			h: y0 + d + VIEW.below,
			// Along the front, from the left; up the side, from the front (as they're numbered).
			front,
			// Numbers alone along the front: the caption says whose they are.
			caption: front.some((f) => !f.label.includes('-')) ? `Front · ${width}-1 to ${width}-${front.length}` : 'Front',
			side: strips.along
				.map((p) => ({ y: y0 + p.y0 * k, len: (p.y1 - p.y0) * k }))
				.reverse()
				.map((s, j) => ({ ...s, label: tag(depth, j + 1, VIEW.left + x0 - 4) }))
		};
	});
</script>

<p class="note">
	Thin strips, cut where your baseplate will be. Print a few sizes, lay each set in the drawer like this, and keep the size that
	fits snugly, wall to wall.
</p>

<svg class="layout" viewBox="0 0 {VIEW.w} {layout.h}" role="img" aria-label="How the strips lie in the drawer">
	<rect class="drawer" x={layout.x0} y={layout.y0} width={layout.w} height={layout.d} rx="2" />
	{#each layout.side as s, j (j)}
		<rect class="strip" x={layout.x0} y={s.y} width={layout.band} height={s.len} />
		<text class="tag" x={layout.x0 - 4} y={s.y + s.len / 2 + 3} text-anchor="end">{s.label}</text>
	{/each}
	{#each layout.front as f, i (i)}
		<rect class="strip" x={f.x} y={layout.y0 + layout.d - layout.band} width={f.len} height={layout.band} />
		<text class="tag" x={f.x + f.len / 2} y={layout.y0 + layout.d + 11} text-anchor="middle">{f.label}</text>
	{/each}
	<text class="front" x={VIEW.w / 2} y={layout.y0 + layout.d + 25} text-anchor="middle">{layout.caption}</text>
</svg>

<div class="sizes">
	<span></span>
	<span class="legend">Width</span>
	<span class="legend">Depth</span>
	{#each sizes as size, i (i)}
		<input type="checkbox" aria-label="Print the {NAMES[i].toLowerCase()} size" title={NAMES[i]} bind:checked={picked[i]} />
		<div class="cell" class:off={!picked[i]}>
			<NumberField label="{NAMES[i]} width" hideLabel unit="mm" reset={initial[i].width} min={20} max={2000} step={0.5} bind:value={size.width} />
		</div>
		<div class="cell" class:off={!picked[i]}>
			<NumberField label="{NAMES[i]} depth" hideLabel unit="mm" reset={initial[i].depth} min={20} max={2000} step={0.5} bind:value={size.depth} />
		</div>
	{/each}
</div>

<button class="primary" onclick={print} disabled={printing || chosen.length === 0}>
	<Icon name="print" />{printing ? 'Opening…' : chosen.length === 1 ? 'Print 1 size' : `Print ${chosen.length} sizes`}
</button>

<style>
	.note {
		margin: 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--text-muted);
	}
	/* The drawer from above, as on the canvas, its strips in the accent. */
	.layout {
		width: 100%;
		height: auto;
		overflow: visible;
	}
	.drawer {
		fill: var(--drawer);
		stroke: var(--drawer-stroke);
		stroke-width: 1;
	}
	.strip {
		fill: color-mix(in srgb, var(--accent) 30%, transparent);
		stroke: var(--accent);
		stroke-width: 1;
	}
	.tag,
	.front {
		font-family: var(--font-mono);
		font-size: 8.5px;
		fill: var(--text);
	}
	.front {
		fill: var(--text-muted);
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}
	/* A tick box, then the width and depth, under their legends. */
	.sizes {
		display: grid;
		grid-template-columns: auto 1fr 1fr;
		align-items: center;
		gap: 10px 12px;
	}
	/* Figures a size smaller than a card's own, so four digits and their unit fit side by side. */
	.cell :global(input),
	.cell :global(.sizer),
	.cell :global(.dial) {
		font-size: 20px;
	}
	/* Unticked sizes fade back. */
	.cell.off {
		opacity: 0.45;
	}
	/* A small recessed window, like the Print panel's; ticked, it shows the signal light. */
	input[type='checkbox'] {
		appearance: none;
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		margin: 0;
		border-radius: 5px;
		background: var(--display);
		box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.55);
		cursor: pointer;
	}
	input[type='checkbox']::after {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 6px var(--accent);
		opacity: 0;
	}
	input[type='checkbox']:checked::after {
		opacity: 1;
	}
</style>

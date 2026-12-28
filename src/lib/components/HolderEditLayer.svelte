<script lang="ts">
	import { boxFrom, PEG, pegsBox, pegsIn, type Box } from '#lib/pegboard/fork.ts';
	import { MIN_PLATE_HEIGHT, MIN_PLATE_WIDTH } from '#lib/pegboard/skadis.ts';
	import type { Vec2 } from '#lib/gridfinity/types.ts';
	import { holderEdit as h } from '#lib/state/holder-edit.svelte.ts';
	import { tip } from '#lib/state/tips.svelte.ts';

	/**
	 * A holder being shaped (see holderEdit), on the canvas, on its board where it'll hang (as a
	 * traced tool is edited in its bin): the tool standing as it will hang, over its photo, with a
	 * box drawn over each part it rests on. Each box is a printed piece; its back plate and hooks
	 * show behind it once built. Drag on the photo for a new box, drag a box to move it, and its
	 * handles to resize it, its ✕ to delete it. In the pegs style there are no boxes: the two pegs
	 * show over the photo, and dragging one moves it; dragging on the photo draws a box over the part
	 * they should hold, and they go either side of it there; the plate behind them resizes by its
	 * handles. Anywhere else, the canvas pans and zooms as ever.
	 * Drawn in the board's mm (y down), so `u` is one screen pixel in mm.
	 */
	let { u }: { u: number } = $props();

	let group = $state<SVGGElement>();

	/** Which edges of the box a handle moves. */
	type Edges = { x?: 'x0' | 'x1'; z?: 'z0' | 'z1' };
	/** The smallest box worth building (mm). */
	const MIN_BOX = 5;

	type Drag =
		/** Drawing a new box from where the press began, once it's dragged far enough. */
		| { kind: 'draw'; from: Vec2; index: number | null }
		| { kind: 'move'; from: Vec2; start: Box; index: number }
		| { kind: 'resize'; edges: Edges; index: number }
		/** A peg carried to where it should go. */
		| { kind: 'peg'; from: Vec2; start: Vec2; index: number }
		/** With pegs, a box drawn over where they should go: they follow it as it's drawn. */
		| { kind: 'pegs'; from: Vec2; box: Box | null }
		/** With pegs, the plate behind them resized by its handles. */
		| { kind: 'plate'; edges: Edges };
	let drag = $state<Drag | null>(null);
	const pegged = $derived(h.settings.style === 'pegs');

	// Its own presses are its own: the canvas under it doesn't pan, select or deselect for them.
	function onpointerdown(e: PointerEvent) {
		if (e.button !== 0) return;
		const target = (e.target as Element).closest<SVGElement>('[data-role]');
		const role = target?.dataset.role;
		const at = toWallPoint(e);
		if (!at) return;
		let next: Drag | null = null;
		if (role === 'shape-delete' && h.selected !== null) {
			e.stopPropagation();
			h.removeBox(h.selected);
			return;
		}
		if (pegged) {
			if (role === 'shape-peg') {
				const index = Number(target!.dataset.i);
				next = { kind: 'peg', from: at, start: [...h.pegs[index]] as Vec2, index };
			} else if (role === 'shape-handle') next = { kind: 'plate', edges: edgesOf(target!) };
			else if (role === 'shape-photo') next = { kind: 'pegs', from: at, box: null };
		} else if (role === 'shape-handle' && h.selected !== null) {
			next = { kind: 'resize', edges: edgesOf(target!), index: h.selected };
		} else if (role === 'shape-box') {
			const index = Number(target!.dataset.i);
			h.selected = index;
			next = { kind: 'move', from: at, start: { ...h.boxes[index] }, index };
		} else if (role === 'shape-photo') next = { kind: 'draw', from: at, index: null };
		if (!next) return;
		e.stopPropagation();
		e.preventDefault();
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		drag = next;
	}

	function onpointermove(e: PointerEvent) {
		const at = drag ? toWallPoint(e) : null;
		if (!drag || !at) return;
		e.stopPropagation();
		if (drag.kind === 'peg') {
			const round = (v: number) => Math.round(v * 2) / 2;
			h.pegs[drag.index] = [round(drag.start[0] + at[0] - drag.from[0]), round(drag.start[1] + at[1] - drag.from[1])];
			return;
		}
		if (drag.kind === 'plate') {
			const box = plateRect;
			if (!box) return;
			// Never so small it can't hold the pegs, or take its hooks.
			const least = pegsBox(h.pegs, h.settings.thickness, PEG.edge);
			const next = { ...box };
			const { x, z } = drag.edges;
			const [px, pz] = [Math.round(at[0]), Math.round(at[1])];
			if (x === 'x0') next.x0 = Math.min(px, least.x0, box.x1 - MIN_PLATE_WIDTH);
			if (x === 'x1') next.x1 = Math.max(px, least.x1, box.x0 + MIN_PLATE_WIDTH);
			if (z === 'z0') next.z0 = Math.min(pz, least.z0, box.z1 - MIN_PLATE_HEIGHT);
			if (z === 'z1') next.z1 = Math.max(pz, least.z1, box.z0 + MIN_PLATE_HEIGHT);
			h.resizePlate(next);
			return;
		}
		if (drag.kind === 'pegs') {
			if (Math.abs(at[0] - drag.from[0]) < MIN_BOX || Math.abs(at[1] - drag.from[1]) < MIN_BOX) return;
			drag.box = boxFrom(drag.from, at);
			const pegs = pegsIn(h.wall, drag.box, h.settings.clearance);
			if (pegs) h.pegs = pegs;
			return;
		}
		if (drag.kind === 'draw') {
			// A new box only once the drag is big enough; a tap just clears the selection.
			if (Math.abs(at[0] - drag.from[0]) < MIN_BOX || Math.abs(at[1] - drag.from[1]) < MIN_BOX) return;
			const next = boxFrom(drag.from, at);
			if (drag.index === null) {
				h.boxes.push(next);
				drag.index = h.boxes.length - 1;
			} else h.boxes[drag.index] = next;
			h.selected = drag.index;
		} else if (drag.kind === 'move') {
			const dx = Math.round(at[0] - drag.from[0]);
			const dz = Math.round(at[1] - drag.from[1]);
			const s = drag.start;
			h.boxes[drag.index] = { x0: s.x0 + dx, x1: s.x1 + dx, z0: s.z0 + dz, z1: s.z1 + dz };
		} else {
			const box = h.boxes[drag.index];
			const next = { ...box };
			const { x, z } = drag.edges;
			if (x === 'x0') next.x0 = Math.min(Math.round(at[0]), box.x1 - MIN_BOX);
			if (x === 'x1') next.x1 = Math.max(Math.round(at[0]), box.x0 + MIN_BOX);
			if (z === 'z0') next.z0 = Math.min(Math.round(at[1]), box.z1 - MIN_BOX);
			if (z === 'z1') next.z1 = Math.max(Math.round(at[1]), box.z0 + MIN_BOX);
			h.boxes[drag.index] = next;
		}
	}

	function onpointerup(e: PointerEvent) {
		if (!drag) return;
		e.stopPropagation();
		if (drag.kind === 'draw' && drag.index === null) h.selected = null;
		drag = null;
	}

	const path = (polys: Vec2[][]) => polys.map((p) => 'M' + p.map(([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`).join('L') + 'Z').join('');

	/** The pointer in wall mm (z up). */
	function toWallPoint(e: PointerEvent): Vec2 | null {
		const m = group?.getScreenCTM();
		if (!m) return null;
		const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
		return [p.x, p.y];
	}

	const edgesOf = (el: SVGElement): Edges => {
		const [x, z] = el.dataset.edges!.split(',');
		return { x: (x || undefined) as Edges['x'], z: (z || undefined) as Edges['z'] };
	};

	/** With pegs, the plate behind them as it'll be built: at least as wide and high as its hooks need. */
	const plateRect = $derived.by((): Box | null => {
		const b = pegged ? h.plate : null;
		if (!b) return null;
		const w = Math.max(b.x1 - b.x0, MIN_PLATE_WIDTH);
		const cx = (b.x0 + b.x1) / 2;
		return { x0: cx - w / 2, x1: cx + w / 2, z0: b.z0, z1: Math.max(b.z1, b.z0 + MIN_PLATE_HEIGHT) };
	});

	/** The handles of the selected box, or with pegs the plate: corners and edge middles, with the edges each moves and its cursor. */
	const handles = $derived.by(() => {
		const box = pegged ? plateRect : h.selected === null ? null : h.boxes[h.selected];
		if (!box) return [];
		const { x0, x1, z0, z1 } = box;
		const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
		return [
			{ at: [x0, z1], edges: 'x0,z1', cursor: 'nwse-resize' },
			{ at: [x1, z1], edges: 'x1,z1', cursor: 'nesw-resize' },
			{ at: [x0, z0], edges: 'x0,z0', cursor: 'nesw-resize' },
			{ at: [x1, z0], edges: 'x1,z0', cursor: 'nwse-resize' },
			{ at: [mx, z1], edges: ',z1', cursor: 'ns-resize' },
			{ at: [mx, z0], edges: ',z0', cursor: 'ns-resize' },
			{ at: [x0, mz], edges: 'x0,', cursor: 'ew-resize' },
			{ at: [x1, mz], edges: 'x1,', cursor: 'ew-resize' }
		] as { at: Vec2; edges: string; cursor: string }[];
	});
</script>

{#if h.at && h.toWall && h.wall.length}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<g class="shaping" class:drawing={drag?.kind === 'draw'} {onpointerdown} {onpointermove} {onpointerup} onpointercancel={onpointerup}>
		<!-- Wall mm, z up, on the board where it'll hang: flipped, so it reads like the wall. -->
		<g bind:this={group} transform="translate({h.at[0]} {h.at[1]}) scale(1,-1)">
			<g transform="matrix({h.toWall.join(' ')})">
				<g transform={h.photoFix}>
					{#if h.photoUrl && h.trace}
						{@const p = h.trace.preview}
						<image
							data-role="shape-photo"
							class="photo"
							href={h.photoUrl}
							x={p.origin[0]}
							y={p.origin[1]}
							width={p.width / p.pxPerMm}
							height={p.height / p.pxPerMm}
							opacity="0.55"
						/>
					{/if}
				</g>
			</g>
			<!-- Each piece's back plate, and where its hooks land. -->
			{#each h.mounted as { mount, plate, n } (n)}
				<path class="plate" d={path(plate)} />
				{#each mount.columns as col (col)}
					<rect class="hook" x={col - 2.2} y={mount.hookZ} width="4.4" height="6" rx="1" />
				{/each}
			{/each}
			<path d={path(h.wall)} class="tool" />
			{#each h.mounted as { profile, n } (n)}
				<path d={path(profile)} class="prongs" />
			{/each}
			{#if drag?.kind === 'pegs' && drag.box}
				{@const b = drag.box}
				<rect x={b.x0} y={b.z0} width={b.x1 - b.x0} height={b.z1 - b.z0} class="band on" />
			{/if}
			{#if plateRect}
				{@const b = plateRect}
				<rect x={b.x0} y={b.z0} width={b.x1 - b.x0} height={b.z1 - b.z0} class="band on" />
			{/if}
			{#if pegged}
				<!-- The pegs, seen end on: drag one to move it. -->
				{#each h.pegs as [x, z], i (i)}
					<circle data-role="shape-peg" data-i={i} class="peg" cx={x} cy={z} r={PEG.diameter / 2} />
				{/each}
			{/if}
			{#each pegged ? [] : h.boxes as box, i (i)}
				<rect x={box.x0} y={box.z0} width={box.x1 - box.x0} height={box.z1 - box.z0} class="band" class:on={h.selected === i} />
				<rect data-role="shape-box" data-i={i} class="body" x={box.x0} y={box.z0} width={box.x1 - box.x0} height={box.z1 - box.z0} />
				<!-- Its number, upright (the group is flipped). -->
				<text class="number" transform="translate({box.x0 + 4 * u} {box.z1 - 4 * u}) scale(1,-1)" font-size={12 * u} dominant-baseline="hanging">
					{i + 1}
				</text>
			{/each}
			{#if !pegged && h.selected !== null && h.boxes[h.selected] && drag?.kind !== 'draw'}
				<!-- Delete the selected box: a ✕ off its top right corner. -->
				{@const b = h.boxes[h.selected]}
				{@const [r, gap] = [8 * u, 14 * u]}
				<g data-role="shape-delete" class="delete" transform="translate({b.x1 + gap} {b.z1 + gap})" use:tip={() => ({ title: 'Delete box', keys: '⌫' })}>
					<circle {r} />
					<path d="M{-r * 0.35},{-r * 0.35}L{r * 0.35},{r * 0.35}M{-r * 0.35},{r * 0.35}L{r * 0.35},{-r * 0.35}" />
				</g>
			{/if}
			{#each handles as hd (hd.edges)}
				{@const r = 5 * u}
				<rect
					data-role="shape-handle"
					data-edges={hd.edges}
					class="handle"
					style:cursor={hd.cursor}
					x={hd.at[0] - r}
					y={hd.at[1] - r}
					width={2 * r}
					height={2 * r}
					rx={r * 0.3}
				/>
			{/each}
		</g>
	</g>
{/if}

<style>
	.photo {
		cursor: crosshair;
	}
	.drawing,
	.drawing .photo {
		cursor: crosshair;
	}
	.tool {
		fill: color-mix(in srgb, var(--screen-text) 12%, transparent);
		stroke: var(--screen-text);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.band {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1;
		stroke-dasharray: 4 3;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.band.on {
		stroke-width: 1.5;
		stroke-dasharray: none;
	}
	.body {
		fill: transparent;
		cursor: move;
	}
	.number {
		fill: var(--accent);
		font-family: var(--font-mono);
		font-weight: 600;
		pointer-events: none;
	}
	.peg {
		fill: color-mix(in srgb, var(--accent) 35%, transparent);
		stroke: var(--accent);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
		cursor: move;
	}
	.delete {
		cursor: pointer;
	}
	.delete circle {
		fill: var(--screen);
		stroke: var(--screen-muted);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	.delete path {
		stroke: var(--screen-text);
		stroke-width: 1.5;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.delete:hover circle {
		fill: var(--danger);
		stroke: var(--danger);
	}
	.delete:hover path {
		stroke: white;
	}
	.handle {
		fill: var(--screen);
		stroke: var(--accent);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
	}
	.plate {
		fill: color-mix(in srgb, var(--screen-text) 6%, transparent);
		stroke: var(--screen-muted);
		stroke-width: 1;
		stroke-dasharray: 2 3;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.hook {
		fill: var(--screen-muted);
		pointer-events: none;
	}
	.prongs {
		fill: color-mix(in srgb, var(--accent) 70%, transparent);
		stroke: var(--accent);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
</style>

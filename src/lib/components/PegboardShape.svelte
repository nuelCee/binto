<script lang="ts">
	import { BOARD, boardSlots, screwRects, SCREW_CAP, SKADIS, slotCentre } from '#lib/pegboard/skadis.ts';
	import { shapesClash } from '#lib/pegboard/space.ts';
	import { holderShape, takenAround, toolZone } from '#lib/pegboard/zones.svelte.ts';
	import { hangsOn, joinedBoards } from '#lib/pegboard/joined.ts';
	import type { Vec2 } from '#lib/gridfinity/types.ts';
	import { BIN_LABEL } from '#lib/gridfinity/spec.ts';
	import { binIcon } from '#lib/icons/binIcons.ts';
	import { binDividers, binLabelCentre, binLabelRow, PEG_BIN, roundedRect } from '#lib/pegboard/bin.ts';
	import { labelFont } from '#lib/state/label-font.svelte.ts';
	import type { Holder, PlacedPegboard } from '#lib/pegboard/types.ts';
	import type { ForkPiece } from '#lib/pegboard/build.ts';
	import { holderPieces, holderShapeKey } from '#lib/pegboard/holder-meshes.ts';

	/**
	 * A pegboard on the canvas, seen from the front: the board with its slots, its name on a
	 * tab above it and its size beside it, like a drawer's. Drag it anywhere to move it.
	 * Drawn in the canvas's mm (inside its view), so `u` is one screen pixel in mm.
	 */
	interface Props {
		board: PlacedPegboard;
		/** It's the one being worked on, and it's selected. */
		active: boolean;
		selected: boolean;
		/** The holder selected on it, if any. */
		selectedHolder?: string | null;
		/** A holder left off, while it's being reshaped (it's drawn as it's shaped instead). */
		hidden?: string | null;
		u: number;
		/** Its name is being typed over on the canvas: the input hugs the new name, so hide the old one. */
		renaming?: boolean;
		/** A holder's label being dragged: how far (wall mm, z up). */
		labelShift?: { holderId: string; dx: number; dz: number } | null;
		/** Every board on the canvas: a holder may reach across onto one joined to this. */
		boards?: readonly PlacedPegboard[];
		/**
		 * The board itself, or what hangs on it. Drawn as two, every board's holders over every board,
		 * so one reaching across onto the next board isn't hidden under it.
		 */
		layer: 'board' | 'holders';
	}

	let { board, active, selected, selectedHolder = null, hidden = null, u, renaming = false, labelShift = null, boards = [board], layer }: Props = $props();



	const slots = $derived(boardSlots(board.width, board.height).map(slotCentre));
	/** A board flush against its right side, its name on the same line: the size stops short of it. */
	const crowded = $derived(boards.some((b) => b.id !== board.id && Math.abs(b.x - (board.x + board.width)) < 1 && Math.abs(b.y - board.y) < 20 * u));

	/** Wall mm (z up) → board mm (y down), with the holder's hook resting on its slot's bottom edge. */
	function hang(holder: Holder) {
		const [sx, sy] = slotCentre(holder.slot);
		return `translate(${sx - holder.hook[0]} ${sy + holder.hook[1] + SKADIS.slotHeight / 2}) scale(1 -1)`;
	}
	/** The wall screws' caps, over the ends of the top and bottom rows. */
	const screws = $derived(screwRects(board.width, board.height));
	/**
	 * Holders (or their tools) hanging off the board (and any joined to it), with a hook where
	 * there's no slot, or into another holder or tool or a screw by their real shapes (a tool by its
	 * zone), to show in red.
	 */
	const clashing = $derived.by(() => {
		if (layer !== 'holders') return new Set<string>();
		const group = joinedBoards(boards, board);
		return new Set(board.holders.filter((h) => !hangsOn(group, h, h.slot) || takenAround(boards, board, h.id).some((t) => shapesClash(holderShape(h), t))).map((h) => h.id));
	});
	/**
	 * A bin's label where it's engraved on its front, in board mm: the icon then the name, where
	 * it was put (else centred), at the size it's cut.
	 */
	function labelRow(holder: Holder) {
		const bin = holder.bin;
		const name = bin?.label?.trim() ?? '';
		const icon = binIcon(bin?.icon);
		if (!bin || (!name && !icon)) return null;
		// Drawn at cap / 0.72 (the label font's capitals are 0.72 of its size), measured in it.
		const r = binLabelRow(bin, !!icon, (n, cap) => labelFont.width(n) * (cap / 0.72));
		const at = binLabelCentre(bin, r);
		const [sx, sy] = slotCentre(holder.slot);
		// The label's middle, from wall mm (z up) to board mm (y down), as `hang` places the bin.
		const x = sx - holder.hook[0] + at.x - r.width / 2;
		const y = sy + holder.hook[1] + SKADIS.slotHeight / 2 - at.y;
		return { ...r, textW: r.nameWidth, x, y, name, icon };
	}
	/**
	 * Each holder's built pieces, seen from the front: its blocks (plate) and what's left of them
	 * round the tool (profile), so its pocket can be drawn like a drawer cutout. Until they're
	 * built, its outline as saved stands in. A bin's front is known without building it, so it
	 * follows its handles at once.
	 */
	let built = $state.raw<Record<string, { key: string; pieces: ForkPiece[] }>>({});
	$effect(() => {
		if (layer !== 'holders') return;
		for (const h of board.holders) {
			if (h.bin || h.model) continue;
			const key = holderShapeKey(h);
			if (built[h.id]?.key === key) continue;
			holderPieces(h)
				.then((pieces) => (built = { ...built, [h.id]: { key, pieces } }))
				.catch(() => {});
		}
	});
	const ok = (h: Holder) => (built[h.id]?.pieces ?? []).flatMap((p) => (p.ok ? [p] : []));
	/** A bin is drawn rounded at every corner, as a drawer's bins are (its back's square top is a 3D matter). */
	const blocks = (h: Holder) =>
		h.bin ? [roundedRect(-h.bin.width / 2, 0, h.bin.width, h.bin.height, PEG_BIN.radius)] : ok(h).length ? ok(h).flatMap((p) => p.plate) : h.front;
	/** The block less what's left round the tool: the pocket (drawn even-odd). Pegs have none. */
	const pocket = (h: Holder) =>
		ok(h).length && !h.bin && !h.rack && h.style !== 'pegs' ? [...ok(h).flatMap((p) => p.plate), ...ok(h).flatMap((p) => p.profile)] : [];
	/** Pegs, seen end on, standing out of the plate. */
	const pegEnds = (h: Holder) => (h.style === 'pegs' ? ok(h).flatMap((p) => p.profile) : []);
	/**
	 * A holder's label as it's engraved, from its pieces once built (wall mm): its letters, and its
	 * middle. Dragged, it follows; put somewhere new, it waits there until it's built again.
	 */
	function holderLabel(h: Holder) {
		const piece = ok(h).find((p) => p.labelOutline && p.labelAt);
		if (h.bin || !piece?.labelOutline || !piece.labelAt) return null;
		const at = piece.labelAt;
		const stale = built[h.id]?.key !== holderShapeKey(h) && h.labelAt;
		const [dx, dz] = labelShift?.holderId === h.id ? [labelShift.dx, labelShift.dz] : stale ? [h.labelAt![0] - at[0], h.labelAt![1] - at[1]] : [0, 0];
		const pts = piece.labelOutline.flat();
		const [xs, zs] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
		const box = { x: Math.min(...xs) - 1.5, z: Math.min(...zs) - 1.5, w: Math.max(...xs) - Math.min(...xs) + 3, h: Math.max(...zs) - Math.min(...zs) + 3 };
		return { d: path(piece.labelOutline), at, dx, dz, box };
	}
	const path = (polys: Vec2[][]) => polys.map((p) => 'M' + p.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join('L') + 'Z').join('');
</script>

{#if layer === 'board'}
<g transform="translate({board.x} {board.y})" data-pegboard={board.id} class="pegboard" class:active class:selected>
	<text class="tab" data-role="pegboard-tab" x="0" y={-8 * u} font-size={12 * u} style:visibility={renaming ? 'hidden' : null}>
		<title>Drag to move · double-click to rename</title>{board.name}
	</text>
	<text class="dim" x={board.width - (crowded ? 16 * u : 0)} y={-8 * u} text-anchor="end" font-size={11 * u}>{board.width / 10} × {board.height / 10} cm</text>
	<defs>
			<pattern id="hatch-{board.id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
				<rect width="4" height="4" class="hatch-ground" />
				<line x1="0" y1="0" x2="0" y2="4" class="hatch-line" />
			</pattern>
			<pattern id="hatch-bad-{board.id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
				<rect width="4" height="4" class="hatch-ground" />
				<line x1="0" y1="0" x2="0" y2="4" class="hatch-line bad" />
			</pattern>
		</defs>
	<rect class="board" data-role="pegboard-body" width={board.width} height={board.height} rx={BOARD.cornerRadius} />
	<g class="slots" aria-hidden="true">
		{#each slots as [x, y] (x + ',' + y)}
			<rect x={x - SKADIS.slotWidth / 2} y={y - SKADIS.slotHeight / 2} width={SKADIS.slotWidth} height={SKADIS.slotHeight} rx={SKADIS.slotWidth / 2} />
		{/each}
	</g>
	<!-- The screws holding it to the wall: a cap over the end of each top and bottom row, its
	     screw slot upright across it, as in 3D. -->
	{#each screws as s, i (i)}
		{@const [cx, cy] = [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2]}
		<g class="screw" aria-hidden="true">
			<circle {cx} {cy} r={SCREW_CAP.radius} />
			<line x1={cx} x2={cx} y1={cy - SCREW_CAP.radius * 0.45} y2={cy + SCREW_CAP.radius * 0.45} />
		</g>
	{/each}
</g>
{:else}
<g transform="translate({board.x} {board.y})" data-pegboard={board.id} class="pegboard-holders">
	<!-- The holders hung on it, seen from the front: each piece's back plate and prongs, and the tool
	     in them, faintly. Drag one to move it. -->
	{#each board.holders.filter((h) => h.id !== hidden) as holder (holder.id)}
		{#if holder.outline.length && holder.style !== 'pegs'}
			<!-- The space its tool takes: the tool's own shape calmed into soft curves, hatched, red where it clashes. -->
			<path
				class="zone"
				class:clash={clashing.has(holder.id)}
				transform={hang(holder)}
				d={path(toolZone(holder.outline))}
				fill="url(#{clashing.has(holder.id) ? 'hatch-bad' : 'hatch'}-{board.id})"
			/>
		{/if}
		<!-- Drawn like a drawer's bins: its blocks as bin faces (open like a hollow bin, or solid),
		     a photo holder's tool pocket cut into them like a drawer cutout. -->
		<g
			class="holder"
			class:open={!!holder.bin}
			class:selected={holder.id === selectedHolder}
			class:clash={clashing.has(holder.id)}
			transform={hang(holder)}
		>
			<path class="body" data-role="holder" data-holder={holder.id} d={path(blocks(holder))}>
				<title>Drag to move</title>
			</path>
			{#if pocket(holder).length}
				<path class="pocket" d={path(pocket(holder))} fill="url(#hatch-{board.id})" />
				<path class="rimless" d={path(blocks(holder))} />
			{/if}
			{#if holder.style === 'pegs' && holder.outline.length}
				<!-- On pegs the tool rests in front of the plate: its shape over it, then the pegs it sits on. -->
				<path
					class="zone over"
					class:clash={clashing.has(holder.id)}
					d={path(toolZone(holder.outline))}
					fill="url(#{clashing.has(holder.id) ? 'hatch-bad' : 'hatch'}-{board.id})"
				/>
			{/if}
			{#if pegEnds(holder).length}
				<path class="peg" d={path(pegEnds(holder))} />
			{/if}
			{#if holderLabel(holder)}
				{@const mark = holderLabel(holder)!}
				<!-- Its label, where it's engraved; selected, grab it to put it somewhere else on the holder. -->
				<g transform="translate({mark.dx} {mark.dz})">
					<path class="holder-label" d={mark.d} />
					<rect
						class="holder-label-hit"
						class:grab={holder.id === selectedHolder}
						data-role="holder-label"
						data-holder={holder.id}
						data-x={mark.at[0]}
						data-z={mark.at[1]}
						x={mark.box.x}
						y={mark.box.z}
						width={mark.box.w}
						height={mark.box.h}
					/>
				</g>
			{/if}
			{#if holder.bin}
				<!-- A bin's dividers, seen through its front: from its floor to a little below its rim. -->
				{#each binDividers(holder.bin) as x, i (i)}
					<line class="bin-divider" x1={x} x2={x} y1={PEG_BIN.floor} y2={holder.bin.height - PEG_BIN.dividerDrop} />
				{/each}
			{/if}
		</g>
		{@const label = labelRow(holder)}
		{#if label}
			<!-- A bin's label, where it's engraved across its front. -->
			{#if label.icon}
				<svg class="label-icon" x={label.x} y={label.y - label.iconSize / 2} width={label.iconSize} height={label.iconSize} viewBox="0 0 24 24">
					<path d={label.icon.d} stroke-width={Math.max(BIN_LABEL.iconStroke, (BIN_LABEL.iconMinStroke * 24) / label.iconSize)} />
				</svg>
			{/if}
			{#if label.name}
				<text class="label-name" x={label.x + label.width - label.textW} y={label.y + label.cap / 2} font-size={label.cap / 0.72}>{label.name}</text>
			{/if}
		{/if}
	{/each}
</g>
{/if}

<style>
	/* A bin's label, as on a drawer's bins: dark, like the engraving's second colour. Solid, in the
	   bin face's tone: it's cut into the front, so the dividers behind it don't show through. */
	.label-icon {
		/* Its strokes reach the edges of its box: drawn whole, not trimmed there. */
		overflow: visible;
		fill: none;
		stroke: color-mix(in srgb, var(--screen-text) 55%, var(--bin));
		stroke-linecap: round;
		stroke-linejoin: round;
		pointer-events: none;
	}
	/* A holder's label, as a bin's; selected, it can be grabbed. */
	.holder-label {
		fill: color-mix(in srgb, var(--screen-text) 70%, var(--bin-solid));
		fill-rule: nonzero;
		pointer-events: none;
	}
	.holder-label-hit {
		fill: transparent;
		pointer-events: none;
	}
	.holder-label-hit.grab {
		pointer-events: all;
		cursor: move;
	}
	.label-name {
		fill: color-mix(in srgb, var(--screen-text) 70%, var(--bin));
		font-family: var(--font-sans);
		font-weight: 600;
		pointer-events: none;
	}
	.board {
		fill: var(--drawer);
		stroke: var(--drawer-stroke);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
		cursor: move;
	}
	.selected .board {
		stroke: var(--accent);
		stroke-width: 2;
	}
	/* Holes through the board: in dark mode, near black, so they read against it. */
	.slots rect {
		fill: var(--slot);
		pointer-events: none;
	}
	/* As a drawer's bins and cutouts (GridEditor): the face, a fine edge that scales with the
	   zoom, orange when selected, red when it doesn't fit; the pocket dark with its rim. */
	.holder .body {
		fill: var(--bin-solid);
		stroke: var(--bin-stroke);
		stroke-width: 0.8;
		cursor: move;
	}
	.holder.open .body {
		fill: var(--bin);
	}
	/* A bin's dividers: as a drawer bin's, the line its outline is drawn with. */
	.bin-divider {
		stroke: var(--divider);
		stroke-width: 0.8;
		pointer-events: none;
	}
	/* The space a tool takes: hatched, closed off by a fine edge in the same tone. */
	.zone {
		stroke: color-mix(in srgb, var(--screen-text) 32%, transparent);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	/* Over a holder's plate, it leaves the holder to be dragged. */
	.zone.over {
		pointer-events: none;
	}
	.zone.clash {
		stroke: color-mix(in srgb, var(--danger) 70%, transparent);
	}
	/* A shade below whatever it's over (the board, or a holder's face), as a drawer's pockets. */
	.hatch-ground {
		fill: rgb(0 0 0 / 0.05);
	}
	@media (prefers-color-scheme: dark) {
		.hatch-ground {
			fill: rgb(0 0 0 / 0.16);
		}
	}
	.hatch-line {
		stroke: color-mix(in srgb, var(--screen-text) 30%, transparent);
		stroke-width: 0.9;
	}
	.hatch-line.bad {
		stroke: color-mix(in srgb, var(--danger) 60%, transparent);
	}
	/* A peg, end on: a raised round on the plate, a step down from its face. */
	.holder .peg {
		fill: var(--bin);
		pointer-events: none;
	}
	/* On the light plate the step down barely shows: a shade darker. */
	@media (prefers-color-scheme: light) {
		.holder .peg {
			fill: color-mix(in srgb, var(--screen-text) 9%, var(--bin-solid));
		}
	}
	/* Hatched like the tool's space round it, so the two read as one tool. */
	.holder .pocket {
		fill-rule: evenodd;
		stroke: var(--cutout-rim);
		stroke-width: 1;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	/* The block's own edge over the pocket's, where the pocket runs out through it. */
	.holder .rimless {
		fill: none;
		stroke: var(--bin-stroke);
		stroke-width: 0.8;
		pointer-events: none;
	}
	.holder.selected :is(.body, .rimless) {
		stroke: var(--accent);
		stroke-width: 1.6;
	}
	.holder.clash .body {
		fill: var(--danger-soft);
	}
	.holder.clash :is(.body, .rimless) {
		stroke: var(--danger);
	}
	.tab {
		fill: var(--screen-muted);
		font-family: var(--font-sans);
		font-weight: 500;
		cursor: move;
	}
	.active .tab {
		fill: var(--screen-text);
	}
	.selected .tab {
		fill: var(--accent);
	}
	.dim {
		fill: var(--screen-muted);
		font-family: var(--font-mono);
		pointer-events: none;
	}
	/* The screws' caps: a shade of the board, just lifted off it, the screw slot sunk into each. */
	.screw {
		pointer-events: none;
	}
	.screw circle {
		fill: color-mix(in srgb, var(--screen-text) 9%, var(--drawer));
	}
	.screw line {
		stroke: color-mix(in srgb, var(--cutout) 80%, var(--drawer));
		stroke-width: 1.5;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}
</style>

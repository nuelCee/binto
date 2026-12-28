<svelte:options namespace="svg" />

<script lang="ts">
	import { outlinePath } from '#lib/gridfinity/outline.ts';
	import Icon from '#lib/icons/Icon.svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { outlineEdit as edit, PHOTO_MARGIN_MM } from '#lib/state/outline-edit.svelte.ts';
	import PointHandles from './PointHandles.svelte';

	/**
	 * A traced tool in edit mode, drawn inside its cutout's frame on the canvas: the
	 * photo, the cut at real size with its clearance, the traced line, and its points.
	 * Everything is in the photo's page mm, shifted by the outline centre. The canvas
	 * handles the pointer (see GridEditor); this only draws, tagging what can be grabbed.
	 */
	let { u, clearance }: { u: number; clearance: number } = $props();

	const [cx, cy] = $derived(edit.center);
	const clipId = 'outline-photo-clip';
	const insideId = 'outline-photo-inside';
	const hatchId = 'outline-photo-outside';
	/** Each corner mark: how long its arms are, and how far in from the corner it sits (mm). */
	const CORNER = { arm: 6, inset: 2 };
	/** The photo's corners are rounded this much (mm). */
	const ROUND_MM = 3;
	/** What's said when the tool isn't all there to trace: past the calibration sheet's marks, or off a plain sheet. */
	const NOTES = {
		marks: 'Part of the tool is outside the corner marks. Retake the photo.',
		paper: 'Part of the tool is off the paper. Retake the photo.'
	};
	/** Geist's capitals, as a share of its type size. */
	const CAP_HEIGHT = 0.71;
	const movingHatchId = 'outline-loading-hatch';
	const shimmerId = 'outline-loading-shimmer';
	/** The loading label: its type, and about how long it runs (mm), for its shimmer to cross it. */
	const LABEL = { size: 3.2, spacing: 0.45, length: 31 };
	const still = new MediaQuery('prefers-reduced-motion: reduce');

	/**
	 * While the photo loads: where it will show (round the tool, as it will be cropped), faint and
	 * edged; the cut's hatching drifting along; and printed over it, its signal light pulsing, that
	 * the photo's loading. All in mm like the photo, so it zooms with it.
	 */
	const loading = $derived.by(() => {
		if (!edit.loading || edit.photo) return null;
		const all = edit.shape.flat();
		if (!all.length) return null;
		const xs = all.map((p) => p[0]);
		const ys = all.map((p) => p[1]);
		const m = PHOTO_MARGIN_MM;
		const [x, y] = [Math.min(...xs) - m, Math.min(...ys) - m];
		const [w, h] = [Math.max(...xs) + m - x, Math.max(...ys) + m - y];
		return { x, y, w, h };
	});

	/**
	 * Where the tool runs past the sheet's corner marks: the marks drawn bold, as the box the
	 * tool must fit in; the photo carrying on past them, faded and hatched; a dashed line along
	 * each side it crosses; and a note to retake the photo, a strip along the photo's foot.
	 * (Off a plain sheet, the same without the marks: there the paper is the box.)
	 */
	const overflow = $derived.by(() => {
		const r = edit.result;
		const ph = edit.photo;
		if (!r?.cutOff.length || !ph) return null;
		const NOTE = r.plain ? NOTES.paper : NOTES.marks;
		const { area: a } = r;
		const c = ph.crop;
		const [left, right, top, bottom] = [Math.max(a.x, c.x), Math.min(a.x + a.w, c.x + c.w), Math.max(a.y, c.y), Math.min(a.y + a.h, c.y + c.h)];
		const edges = r.cutOff.map((side) =>
			side === 'top' ? [left, a.y, right, a.y] : side === 'bottom' ? [left, a.y + a.h, right, a.y + a.h] : side === 'left' ? [a.x, top, a.x, bottom] : [a.x + a.w, top, a.x + a.w, bottom]
		);
		// The note: a strip under the photo, as wide as it, in mm like the photo (so it zooms with
		// it), its type three quarters as big as would fill one line, with its icon (a character
		// is about half an em).
		const type = (0.75 * c.w) / (NOTE.length * 0.5 + 5);
		// Drawn in SVG, placed exactly: the icon's middle and the capitals' middle on the strip's middle.
		const [y0, h, r0] = [c.y + c.h, type * 2.8, ROUND_MM];
		const mid = y0 + h / 2;
		const icon = { x: c.x + type, y: mid - (type * 1.3) / 2, size: type * 1.3 };
		const note = {
			type,
			strip: `M${c.x},${y0}H${c.x + c.w}V${y0 + h - r0}A${r0},${r0} 0 0 1 ${c.x + c.w - r0},${y0 + h}H${c.x + r0}A${r0},${r0} 0 0 1 ${c.x},${y0 + h - r0}Z`,
			icon,
			text: { x: icon.x + icon.size + type * 0.5, y: mid + (CAP_HEIGHT * type) / 2 }
		};
		// With the note under it, the photo's foot is square, and the note's is rounded.
		const clip = `M${c.x},${c.y + c.h}V${c.y + r0}A${r0},${r0} 0 0 1 ${c.x + r0},${c.y}H${c.x + c.w - r0}A${r0},${r0} 0 0 1 ${c.x + c.w},${c.y + r0}V${c.y + c.h}Z`;
		// The four corner marks, as on the sheet, drawn like the Reframe key's frame: an L a little
		// in from each corner of the tool area, its bend rounded.
		const arm = Math.min(CORNER.arm, a.w / 4, a.h / 4);
		const bend = arm / 3;
		const corners = [
			[a.x, a.y, 1, 1],
			[a.x + a.w, a.y, -1, 1],
			[a.x + a.w, a.y + a.h, -1, -1],
			[a.x, a.y + a.h, 1, -1]
		].map(([cx, cy, dx, dy]) => {
			const [x, y] = [cx + dx * CORNER.inset, cy + dy * CORNER.inset];
			return `M${x + dx * arm},${y}H${x + dx * bend}A${bend},${bend} 0 0 ${dx * dy > 0 ? 0 : 1} ${x},${y + dy * bend}V${y + dy * arm}`;
		});
		return { inside: { x: left, y: top, w: right - left, h: bottom - top }, crop: c, edges, corners: r.plain ? '' : corners.join(''), note, clip, text: NOTE };
	});
</script>

<g class="outline-edit" data-outline-frame transform="translate({-cx} {-cy})">
	{#if loading}
		{@const l = loading}
		<!-- The canvas's pocket hatching, drifting along its own stripes. -->
		<pattern id={movingHatchId} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
			<rect width="4" height="4" class="moving-ground" />
			<line x1="0" y1="0" x2="0" y2="4" class="moving-hatch" />
			{#if !still.current}
				<animateTransform attributeName="patternTransform" type="translate" from="0 0" to="4 0" dur="0.8s" repeatCount="indefinite" additive="sum" />
			{/if}
		</pattern>
		<rect class="loading loading-ground" x={l.x} y={l.y} width={l.w} height={l.h} rx={ROUND_MM} />
	{/if}
	{#if edit.photo}
		{@const ph = edit.photo}
		<clipPath id={clipId}>
			{#if overflow}
				<path d={overflow.clip} />
			{:else}
				<rect x={ph.crop.x} y={ph.crop.y} width={ph.crop.w} height={ph.crop.h} rx={ROUND_MM} />
			{/if}
		</clipPath>
		{#if overflow}
			{@const i = overflow.inside}
			<clipPath id={insideId}>
				<rect x={i.x} y={i.y} width={i.w} height={i.h} />
			</clipPath>
			<image class="outside" href={ph.url} x={ph.x} y={ph.y} width={ph.w} height={ph.h} clip-path="url(#{clipId})" preserveAspectRatio="none" />
			<image href={ph.url} x={ph.x} y={ph.y} width={ph.w} height={ph.h} clip-path="url(#{insideId})" preserveAspectRatio="none" />
			<!-- Hatched past the marks: no room for the tool there. -->
			<pattern id={hatchId} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
				<line x1="0" y1="0" x2="0" y2="3" class="outside-hatch" />
			</pattern>
			<path
				fill="url(#{hatchId})"
				fill-rule="evenodd"
				clip-path="url(#{clipId})"
				d="M{overflow.crop.x},{overflow.crop.y}h{overflow.crop.w}v{overflow.crop.h}h{-overflow.crop.w}Z M{i.x},{i.y}h{i.w}v{i.h}h{-i.w}Z"
			/>
		{:else}
			<image href={ph.url} x={ph.x} y={ph.y} width={ph.w} height={ph.h} clip-path="url(#{clipId})" preserveAspectRatio="none" />
		{/if}
	{/if}

	<!-- The cut: real size, with the clearance around it. -->
	{#if clearance > 0}
		<path class="halo" d={outlinePath(edit.actual)} stroke-width={clearance * 2} />
	{/if}
	<path class="cut" class:over-photo={edit.photo !== null} d={outlinePath(edit.actual)} style:fill={loading ? `url(#${movingHatchId})` : undefined} />
	<!-- The traced line, as the tool appears in the photo: the one you edit. -->
	<path class="trace" d={outlinePath(edit.shape)} />
	{#if overflow}
		{#each overflow.edges as [x1, y1, x2, y2], i (i)}
			<line class="marks" {x1} {y1} {x2} {y2} />
		{/each}
		{#if overflow.corners}<path class="corner-marks" d={overflow.corners} />{/if}
		{@const n = overflow.note}
		<!-- In the canvas's mm, like the photo, so it zooms with it. -->
		<g class="warn">
			<path class="strip" d={n.strip} />
			<g transform="translate({n.icon.x} {n.icon.y})"><Icon name="warning" size={n.icon.size} /></g>
			<text x={n.text.x} y={n.text.y} font-size={n.type}>{overflow.text}</text>
		</g>
	{/if}

	{#if loading}
		<!-- Printed over its top-left corner, like a drawer's name over the drawer. -->
		{@const l = loading}
		{@const x0 = l.x + 3.4}
		<!-- A soft highlight crossing the letters, left to right, over and over. -->
		<linearGradient id={shimmerId} gradientUnits="userSpaceOnUse" x1={x0 - 12} y1="0" x2={x0} y2="0">
			<stop offset="0" class="shimmer-base" />
			<stop offset="0.5" class="shimmer-light" />
			<stop offset="1" class="shimmer-base" />
			{#if !still.current}
				<animateTransform attributeName="gradientTransform" type="translate" from="0 0" to="{LABEL.length + 12} 0" dur="1.6s" repeatCount="indefinite" />
			{/if}
		</linearGradient>
		<g class="loading" role="status">
			<circle class="led" cx={l.x + 1} cy={l.y - 3.2} r={1} />
			<text x={x0} y={l.y - 2.1} font-size={LABEL.size} letter-spacing={LABEL.spacing} fill="url(#{shimmerId})">LOADING PHOTO</text>
		</g>
	{/if}

	<PointHandles {edit} segments={edit.segments} {u} />
</g>

<style>
	image {
		opacity: 0.9;
	}
	.halo {
		fill: none;
		stroke: var(--accent);
		stroke-opacity: 0.18;
		stroke-linejoin: round;
	}
	/* Hatched, as the pocket is once it's done (the canvas's pattern). */
	.cut {
		fill: url(#pocket-hatch);
		stroke: none;
	}
	/* Over the photo the tool must show through, so the cut is a dashed line. */
	.cut.over-photo {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1;
		stroke-dasharray: 4 3;
		vector-effect: non-scaling-stroke;
	}
	/* The photo's place while it loads: faint, with a fine edge. */
	.loading {
		pointer-events: none;
	}
	.loading-ground {
		fill: color-mix(in srgb, var(--screen-text) 5%, transparent);
		stroke: var(--border);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	/* As the canvas's pocket hatching (GridEditor's .pocket-ground and .pocket-hatch). */
	.moving-ground {
		fill: color-mix(in srgb, black 5%, var(--bin-solid));
	}
	.moving-hatch {
		stroke: color-mix(in srgb, var(--screen-text) 30%, transparent);
		stroke-width: 0.9;
	}
	/* Printed like the canvas's labels, the signal light pulsing while it waits. */
	.loading text {
		font-family: var(--font-mono);
	}
	/* The label's own grey, lit towards the screen's ink as the shimmer passes. */
	.shimmer-base {
		stop-color: var(--screen-muted);
	}
	.shimmer-light {
		stop-color: var(--screen-text);
	}
	.led {
		fill: var(--accent);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}
	@keyframes pulse {
		from {
			opacity: 1;
		}
		to {
			opacity: 0.3;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.led {
			animation: none;
		}
	}
	/* Past the corner marks: not part of the trace. */
	image.outside {
		opacity: 0.4;
	}
	.outside-hatch {
		stroke: var(--danger);
		stroke-opacity: 0.55;
		stroke-width: 0.6;
	}
	/* The corner marks' edge the tool runs past, dashed like the cut. */
	.marks {
		stroke: var(--danger);
		stroke-width: 1.5;
		stroke-dasharray: 5 4;
		vector-effect: non-scaling-stroke;
	}
	/* The sheet's corner marks: the box the tool must fit in, drawn like the frame icon (in mm,
	   so they zoom with the photo). */
	.corner-marks {
		fill: none;
		stroke: #fff;
		stroke-width: 0.8;
		stroke-linecap: round;
		stroke-linejoin: round;
		/* A faint dark edge, so white shows on the white paper too. */
		filter: drop-shadow(0 0 0.5px rgb(0 0 0 / 0.6));
	}
	/* The room given to the note mustn't catch clicks meant for the canvas. */
	/* A muted red strip along the photo's foot, in the app's type: brick, the same in light and
	   dark. It's only a note: clicks go through to the canvas. */
	.warn {
		pointer-events: none;
		color: #fff;
	}
	.strip {
		fill: #b5473d;
	}
	.warn text {
		font-family: var(--font-sans);
		font-weight: 500;
		fill: #fff;
	}
	.trace {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.5;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
</style>

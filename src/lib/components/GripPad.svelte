<script lang="ts">
	import { cutoutOutline } from '#lib/geometry/client.ts';
	import { GRIP_ROOM, gripRun, toolPolys } from '#lib/gridfinity/grip.ts';
	import { outlinePath } from '#lib/gridfinity/outline.ts';
	import type { Cutout, Vec2 } from '#lib/gridfinity/types.ts';

	/**
	 * Where a tool's finger grip goes: a dotted pad, its two centre lines right across it (the dots
	 * keep clear of them), with the pocket on it as it lies on the plan: tool and grip one shape,
	 * the grip's part of it in orange. Drag the dot; it starts in the middle and clicks back onto
	 * either centre line when it's near one, and double-clicking puts it back in the middle. Arrow
	 * keys nudge it a millimetre (Shift, five).
	 */
	let { cutout, onstart, onchange }: { cutout: Cutout; onstart?: () => void; onchange: (at: { x: number; y: number }) => void } = $props();

	/** The pad's short side is at least this much of its long one. */
	const BOXY = 0.55;
	/** Clear room (mm) left round the furthest a grip can reach, so it never touches the pad's edge. */
	const MARGIN = 3;
	/** How near a centre line (px) the dot clicks onto it. */
	const SNAP = 5;

	// The pad is drawn the way the plan is: the cutout's own frame turned by its rotation.
	const turn = $derived((cutout.rotation * Math.PI) / 180);
	const toPlan = ([x, y]: Vec2): Vec2 => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
	const toOwn = ([x, y]: Vec2): Vec2 => [x * Math.cos(turn) + y * Math.sin(turn), -x * Math.sin(turn) + y * Math.cos(turn)];

	const tool = $derived(toolPolys(cutout).map((poly) => poly.map(toPlan)));
	/** Half the pad's size (mm): the tool about its centre, and the room round it a grip can be put in. */
	const half = $derived.by(() => {
		const pts = tool.flat();
		const pad = (cutout.shape === 'outline' ? (cutout.clearance ?? 0) : 0) + GRIP_ROOM + MARGIN;
		const [w, h] = [Math.max(1, ...pts.map((p) => Math.abs(p[0]))) + pad, Math.max(1, ...pts.map((p) => Math.abs(p[1]))) + pad];
		// A long thin tool still gets a pad with room to move across it.
		return { w: Math.max(w, h * BOXY), h: Math.max(h, w * BOXY) };
	});
	/**
	 * The pocket with its grip, one outline, as it's cut: made where pockets are (the geometry
	 * worker), so asked for each time the grip moves. Answers come back in the order asked.
	 */
	let pocket = $state<Vec2[][] | null>(null);
	$effect(() => {
		const shape = { shape: cutout.shape, width: cutout.width, height: cutout.height, cornerRadius: cutout.cornerRadius, clearance: cutout.clearance, grip: cutout.grip, outline: cutout.outline };
		cutoutOutline($state.snapshot(shape) as Cutout).then(
			(polys) => (pocket = polys),
			() => {}
		);
	});
	const shape = $derived((pocket ?? toolPolys(cutout)).map((poly) => poly.map(toPlan)));
	/** A traced tool's pocket is its clearance wider than the tool all round: that isn't the grip's. */
	const rim = $derived(2 * (cutout.shape === 'outline' ? (cutout.clearance ?? 0) : 0) + 0.6);
	const dot = $derived(toPlan([cutout.grip?.x ?? 0, cutout.grip?.y ?? 0]));

	let svg = $state<SVGSVGElement>();
	let width = $state(0);
	let height = $state(0);
	/** Millimetres to a pixel, as the pad is drawn (fitted whole into its box). */
	const scale = $derived(width && height ? Math.max((2 * half.w) / width, (2 * half.h) / height) : 1);
	let dragging = $state(false);

	const round = (v: number) => Math.round(v * 10) / 10;
	/** How far along the tool the grip can go: the dot stops where the grip does. */
	const run = $derived(gripRun(cutout));
	function place([x, y]: Vec2) {
		const [w, h] = [half.w - MARGIN, half.h - MARGIN];
		let at = toOwn([Math.max(-w, Math.min(w, x)), Math.max(-h, Math.min(h, y))]);
		if (run) {
			const [dx, dy] = [Math.cos((run.angle * Math.PI) / 180), Math.sin((run.angle * Math.PI) / 180)];
			const along = -at[0] * dy + at[1] * dx;
			const back = Math.max(run.from, Math.min(run.to, along)) - along;
			at = [at[0] - back * dy, at[1] + back * dx];
		}
		onchange({ x: round(at[0]), y: round(at[1]) });
	}

	function at(e: PointerEvent): Vec2 {
		const m = svg!.getScreenCTM()!.inverse();
		const [x, y] = [m.a * e.clientX + m.c * e.clientY + m.e, m.b * e.clientX + m.d * e.clientY + m.f];
		const near = SNAP * scale;
		return [Math.abs(x) < near ? 0 : x, Math.abs(y) < near ? 0 : y];
	}

	function onpointerdown(e: PointerEvent) {
		if (e.button !== 0) return;
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		(e.currentTarget as HTMLElement).focus();
		dragging = true;
		onstart?.();
		place(at(e));
		e.preventDefault();
	}

	function onpointermove(e: PointerEvent) {
		if (dragging) place(at(e));
	}

	function onkeydown(e: KeyboardEvent) {
		const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
		if (!step) return;
		e.preventDefault();
		e.stopPropagation();
		onstart?.();
		const by = e.shiftKey ? 5 : 1;
		place([dot[0] + step[0] * by, dot[1] + step[1] * by]);
	}
</script>

<div
	class="pad"
	class:dragging
	role="slider"
	aria-label="Finger grip position"
	aria-valuenow={round(dot[0])}
	aria-valuetext="{round(dot[0])} mm across, {round(dot[1])} mm down from the tool's middle"
	tabindex="0"
	bind:clientWidth={width}
	bind:clientHeight={height}
	style:aspect-ratio="{half.w} / {half.h}"
	{onpointerdown}
	{onpointermove}
	onpointerup={() => (dragging = false)}
	onpointercancel={() => (dragging = false)}
	ondblclick={() => (onstart?.(), onchange({ x: 0, y: 0 }))}
	{onkeydown}
>
	<svg bind:this={svg} viewBox="{-half.w} {-half.h} {2 * half.w} {2 * half.h}" aria-hidden="true">
		<!-- Everywhere but the tool itself: what the grip adds to the pocket. -->
		<mask id="grip-{cutout.id}" maskUnits="userSpaceOnUse" x={-half.w} y={-half.h} width={2 * half.w} height={2 * half.h}>
			<rect x={-half.w} y={-half.h} width={2 * half.w} height={2 * half.h} fill="white" />
			<path class="hide" d={outlinePath(tool)} stroke-width={rim} />
		</mask>
		<path class="pocket" d={outlinePath(shape)} />
		<path class="grip" d={outlinePath(shape)} mask="url(#grip-{cutout.id})" />
		<!-- The two centre lines, right across the pad and over the pocket. -->
		<path class="axis" d="M-9999 0H9999M0 -9999V9999" />
		<circle class="dot" cx={dot[0]} cy={dot[1]} r={5 * scale} />
	</svg>
</div>

<style>
	/* A small screen set into the card, dotted like graph paper. Its two centre lines run right
	   across it, between the rows of dots. */
	.pad {
		width: 100%;
		min-height: 56px;
		max-height: 168px;
		margin-inline: auto;
		border-radius: 10px;
		background:
			radial-gradient(circle, color-mix(in srgb, var(--screen-text) 22%, transparent) 0.8px, transparent 1.2px) calc(50% + 5px) calc(50% + 5px) / 10px 10px,
			var(--screen);
		box-shadow: var(--screen-inset);
		cursor: grab;
		touch-action: none;
		outline: none;
		overflow: hidden;
	}
	/* No ring round the pad while it's used: the dot is what shows where it is. */
	.pad:focus,
	.pad:focus-visible {
		outline: none;
		box-shadow: var(--screen-inset);
	}
	.pad.dragging {
		cursor: grabbing;
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.axis {
		fill: none;
		stroke: color-mix(in srgb, var(--screen-text) 30%, transparent);
		stroke-width: 1;
	}
	svg :is(.pocket, .grip, .axis, .dot) {
		vector-effect: non-scaling-stroke;
	}
	.pocket {
		fill: color-mix(in srgb, var(--screen-text) 14%, var(--screen));
		stroke: color-mix(in srgb, var(--screen-text) 45%, var(--screen));
		stroke-width: 1;
		stroke-linejoin: round;
	}
	.grip {
		fill: color-mix(in srgb, var(--accent) 22%, var(--screen));
		stroke: var(--accent);
		stroke-width: 1.25;
		stroke-linejoin: round;
	}
	.hide {
		fill: black;
		stroke: black;
		stroke-linejoin: round;
	}
	.dot {
		fill: var(--accent);
		stroke: var(--screen);
		stroke-width: 1.5;
	}
</style>

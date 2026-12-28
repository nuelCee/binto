<script lang="ts">
	import { tick } from 'svelte';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { dialCells, nearestPosition } from './dial.ts';
	import { parseLength, parseNumber } from '#lib/units.ts';

	interface Props {
		label: string;
		value: number;
		min?: number;
		max?: number;
		step?: number;
		unit?: string;
		disabled?: boolean;
		/** Keep the label for screen readers only, when something else already names the field. */
		hideLabel?: boolean;
		/** Apply values while typing (default), or only when done, e.g. when they snap to steps. */
		live?: boolean;
		/** The default value: double-clicking the label puts it back. */
		reset?: number;
		/** While dragging the label, pull values onto preferred ones (e.g. whole units nearby). */
		snap?: (v: number) => number;
	}

	let {
		label,
		value = $bindable(),
		min = -Infinity,
		max = Infinity,
		step = 1,
		unit,
		disabled = false,
		hideLabel = false,
		live = true,
		reset,
		snap
	}: Props = $props();

	const clamp = (v: number) => Math.min(max, Math.max(min, v));

	/**
	 * A number printed like a readout on a display: no box, just the figure and its unit.
	 * Hovering the figure shows a text cursor; click and type. The input is as wide as what's in it,
	 * so the unit sits right after the number.
	 */
	let typed = $state<string | null>(null);
	const shown = $derived(typed ?? String(value));

	/**
	 * What's typed, as a value: a length in any unit, converted to mm, for a field in mm ("5 cm",
	 * "2 in", "1' 6\""), else a plain number. Null if it isn't one.
	 */
	const read = (text: string) => (unit === 'mm' ? parseLength(text) : parseNumber(text));

	// Apply valid values while typing, so the preview updates live, but only clamp on commit so
	// partial input like "1" on the way to "120" isn't fought. Only plain numbers go live: "3" on
	// the way to "3 in" would be 3 mm for a moment.
	function oninput(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		typed = input.value;
		const v = parseNumber(input.value);
		if (live && v !== null && v >= min && v <= max) value = v;
	}

	/** Up and Down step the value, as a number field's arrows did (ten steps with Shift). */
	function onkeydown(e: KeyboardEvent) {
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		const input = e.currentTarget as HTMLInputElement;
		const from = read(input.value) ?? value;
		const next = clamp(Math.round((from + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)) / step) * step);
		value = Number(next.toFixed(6));
		input.value = String(value);
		typed = null;
	}

	/**
	 * Scrubbing: drag the label left or right to change the value, a step every few pixels
	 * (ten steps with Shift). A click without dragging just puts the cursor in the field.
	 *
	 * While dragging, the figure is a row of odometer wheels that turn continuously with the
	 * pointer (see dial.ts), and the unit steps aside. The value itself still moves in whole
	 * steps. When the pointer rests, or lets go, the wheels settle on the value and, once the
	 * drag is over, the unit comes back.
	 */
	const PX_PER_STEP = 4;
	const SETTLE_AFTER_MS = 150;
	const SETTLE_MS = 220;
	let input: HTMLInputElement;
	let scrub = $state<{ x: number; from: number; moved: boolean; lastX: number } | null>(null);
	/** Steps can be fractional (0.25 mm): round away float noise to the step's decimals. */
	const decimals = $derived((String(step).split('.')[1] ?? '').length);

	/** What the wheels show: the pointer's reading while dragging, the value once settled. */
	let dial = $state<{ shown: number; settling: Map<string, number> | null } | null>(null);
	const cells = $derived.by(() => {
		if (!dial) return [];
		const settling = dial.settling;
		return dialCells(dial.shown, decimals).map((c) => (c.kind === 'wheel' && settling?.has(c.key) ? { ...c, pos: settling.get(c.key)! } : c));
	});
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	let endTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => (clearTimeout(settleTimer), clearTimeout(endTimer)));

	/** Turn each wheel to the value's digit, the short way round from where it stands. */
	function settle() {
		if (!dial) return;
		const now = new Map(cells.flatMap((c) => (c.kind === 'wheel' ? [[c.key, c.pos] as const] : [])));
		const targets = new Map<string, number>();
		for (const c of dialCells(value, decimals)) {
			if (c.kind === 'wheel') targets.set(c.key, nearestPosition(c.pos, now.get(c.key) ?? c.pos));
		}
		dial = { shown: value, settling: targets };
		// Carry on from the settled value, so the next move doesn't jump.
		if (scrub) scrub = { ...scrub, x: scrub.lastX, from: value };
	}

	function onlabeldown(e: PointerEvent) {
		if (disabled || e.button !== 0) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		scrub = { x: e.clientX, from: value, moved: false, lastX: e.clientX };
	}

	function onlabelmove(e: PointerEvent) {
		if (!scrub) return;
		const dx = e.clientX - scrub.x;
		if (!scrub.moved) {
			if (Math.abs(dx) < 3) return;
			scrub.moved = true;
			clearTimeout(endTimer);
			lockedWidth = sizer.offsetWidth;
			// One undo step for the whole drag, like dragging on the canvas.
			editor.checkpoint();
		}
		scrub.lastX = e.clientX;
		const perPx = (step * (e.shiftKey ? 10 : 1)) / PX_PER_STEP;
		dial = { shown: clamp(scrub.from + dx * perPx), settling: null };
		const steps = Math.round(dx / PX_PER_STEP) * (e.shiftKey ? 10 : 1);
		const raw = scrub.from + steps * step;
		const next = clamp(Number((snap ? snap(raw) : raw).toFixed(decimals)));
		if (next !== value) {
			value = next;
			// The figure may only grow while dragging, so it doesn't shuffle about.
			tick().then(() => {
				if (scrub) lockedWidth = Math.max(lockedWidth, sizer.offsetWidth);
			});
		}
		clearTimeout(settleTimer);
		settleTimer = setTimeout(settle, SETTLE_AFTER_MS);
	}

	let sizer: HTMLSpanElement;
	/** The figure's width while dragging: it can grow but not shrink, until the drag ends. */
	let lockedWidth = $state(0);

	/** Set by a drag, so the click that ends it doesn't also put the cursor in the field. */
	let scrubbed = false;

	function onlabelup() {
		scrubbed = !!scrub?.moved;
		clearTimeout(settleTimer);
		if (scrub?.moved) {
			settle();
			// Let the wheels come to rest, then hand back to the field (and the unit).
			endTimer = setTimeout(() => ((dial = null), (lockedWidth = 0)), SETTLE_MS + 40);
		} else if (scrub && !disabled) {
			input.focus();
			input.select();
		}
		scrub = null;
	}

	function oncancel() {
		clearTimeout(settleTimer);
		scrub = null;
		dial = null;
		lockedWidth = 0;
	}

	function onlabeldblclick() {
		if (disabled || reset === undefined) return;
		const v = clamp(reset);
		if (v === value) return;
		editor.checkpoint();
		value = v;
	}

	function onlabelclick(e: MouseEvent) {
		if (scrubbed) e.preventDefault();
		scrubbed = false;
	}

	const DIGITS = ['9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1'];
	/** A new wheel coming in on the left shows nothing until its digit arrives. */
	const LEADING = ['', '', '1', '2', '3', '4', '5', '6', '7', '8', '9', '', '1'];

	function onchange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const v = read(input.value);
		// Converted from another unit, it's kept to a hundredth of a millimetre.
		value = v !== null ? clamp(Math.round(v * 100) / 100) : value;
		input.value = String(value);
		typed = null;
	}
</script>

<label class="field" class:disabled class:scrubbing={scrub?.moved} class:dialing={dial !== null}>
	<!-- Drag the label to scrub the value (the cursor turns to ↔); double-click it to reset.
	     (The input itself takes the keyboard: type, or arrow keys.) -->
	<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
	<span
		class="label"
		class:hidden={hideLabel}
		onpointerdown={onlabeldown}
		onpointermove={onlabelmove}
		onpointerup={onlabelup}
		onpointercancel={oncancel}
		onclick={onlabelclick}
		ondblclick={onlabeldblclick}
	>
		{label}
	</span>
	<span class="readout-line">
		<!-- The input sits over an invisible copy of its text, so it's exactly as wide as the figure. -->
		<span class="fit" style:min-width={lockedWidth ? `${lockedWidth}px` : undefined}>
		<span class="sizer" aria-hidden="true" bind:this={sizer}>{shown || ' '}</span>
		{#if dial}
			<span class="dial" class:settling={dial.settling !== null} aria-hidden="true">
				{#each cells as c (c.key)}
					{#if c.kind === 'mark'}
						<span class="mark">{c.ch}</span>
					{:else}
						<!-- A strip of digits behind a one-digit window: 9, 0–9, 0, 1, so it can roll
						     past either end. Positions run from -1 to 11. -->
						<span class="wheel">
							<span class="strip" style:transform="translateY({-(c.pos + 1) * 1.15}em)">
								{#each c.leading ? LEADING : DIGITS as d, i (i)}<span>{d}</span>{/each}
							</span>
						</span>
					{/if}
				{/each}
			</span>
		{/if}
		<input
			bind:this={input}
			type="text"
			inputmode="decimal"
			autocomplete="off"
			spellcheck="false"
			{value}
			{disabled}
			{oninput}
			{onchange}
			{onkeydown}
			onkeyup={(e) => e.key === 'Enter' && e.currentTarget.blur()}
			onblur={() => (typed = null)}
		/>
		</span>
		{#if unit}<span class="unit" class:degrees={unit === '°'} class:away={dial !== null}>{unit}</span>{/if}
	</span>
</label>

<style>
	.field {
		display: grid;
		gap: 4px;
		min-width: 0;
		cursor: text;
	}
	.label {
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	/* The label is a handle: drag it sideways to change the number. */
	.label {
		justify-self: start;
		cursor: ew-resize;
		user-select: none;
		touch-action: none;
	}
	.disabled .label {
		cursor: default;
	}
	/* Lit while it's being dragged, like a field being typed in. */
	.scrubbing .label {
		color: var(--accent);
	}
	/* While scrubbing, the whole page shows the sideways cursor, wherever the pointer goes. */
	:global(body:has(.field.scrubbing)) {
		cursor: ew-resize;
	}
	.label.hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* The field being typed in is marked by its label, like a lit legend. */
	.field:focus-within .label {
		color: var(--accent);
	}
	.readout-line {
		display: flex;
		align-items: baseline;
		gap: 4px;
		min-width: 0;
	}
	.fit {
		display: inline-grid;
		min-width: 0;
		max-width: 100%;
	}
	.fit > * {
		grid-area: 1 / 1;
	}
	/* A couple of px spare, so the text cursor isn't cut off after the last digit. */
	.sizer {
		padding-right: 2px;
		visibility: hidden;
		white-space: pre;
		overflow: hidden;
	}
	input,
	.sizer,
	.dial {
		font-family: var(--font-sans);
		font-size: 26px;
		font-weight: 300;
		line-height: 1.15;
		letter-spacing: -0.01em;
		font-variant-numeric: tabular-nums;
	}
	/* Contributes no width of its own (inputs default to ~20 characters); fills the copy's width. */
	input {
		width: 1px;
		min-width: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text);
		caret-color: var(--accent);
		outline: none;
		appearance: textfield;
		-moz-appearance: textfield;
	}
	input::-webkit-outer-spin-button,
	input::-webkit-inner-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}
	/* The wheels stand in for the input's text while dragging. Each is a one-digit window
	   onto a strip of digits, fading at its top and bottom edges so digits turning past
	   soften away. They follow the pointer directly; only settling is animated. */
	.dial {
		display: inline-flex;
		color: var(--text);
		pointer-events: none;
	}
	.wheel {
		display: inline-block;
		height: 1.15em;
		overflow: hidden;
		mask-image: linear-gradient(transparent, #000 0.2em, #000 0.95em, transparent);
	}
	.strip {
		display: flex;
		flex-direction: column;
	}
	.strip > span {
		display: block;
		height: 1.15em;
		min-width: 1ch;
		text-align: center;
	}
	.settling .strip {
		transition: transform 220ms cubic-bezier(0.2, 0.8, 0.3, 1);
	}
	@media (prefers-reduced-motion: reduce) {
		.settling .strip {
			transition: none;
		}
	}
	.dialing input {
		color: transparent;
	}

	.disabled input {
		color: var(--text-muted);
	}
	/* A degree sign hangs at the top, right against the figure. */
	.unit.degrees {
		align-self: flex-start;
		margin-left: -2px;
		font-size: 20px;
		line-height: 1.2;
	}
	.unit {
		font-family: var(--font-sans);
		font-size: 13px;
		font-weight: 300;
		color: var(--text-muted);
		white-space: nowrap;
		transition:
			opacity 160ms ease,
			transform 160ms ease;
	}
	/* Steps aside while the number is being dragged, and comes back when it's let go. */
	.unit.away {
		opacity: 0;
		transform: translateX(-6px);
	}
</style>

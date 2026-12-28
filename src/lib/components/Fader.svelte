<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * A fader, like a channel on a mixing desk: a recessed slot, a light cap with an orange
	 * index line, and printed ticks with names beside them. Drag the cap (or click the slot);
	 * arrow keys nudge it, Page Up/Down jump. Upright by default, up is more; laid flat
	 * (`horizontal`), right is more and the names sit under the ticks.
	 *
	 * The scale is logarithmic by default (min · (max/min)^position), for settings that
	 * multiply, so the middle is their geometric mean and each notch changes things by the
	 * same ratio. A linear scale is for plain amounts, like a percentage.
	 */
	interface Props {
		label: string;
		value: number;
		min: number;
		max: number;
		/**
		 * Named positions from 0 (bottom) to 1 (top): a longer tick, and the name printed
		 * beside it unless `quiet` (the name is still read out to screen readers).
		 */
		marks: { at: number; name: string; quiet?: boolean }[];
		scale?: 'log' | 'linear';
		horizontal?: boolean;
		disabled?: boolean;
		/** At the start of each drag or key press, before its first change (e.g. for undo). */
		onstart?: () => void;
		onchange: (value: number) => void;
		/** A small key at the end of the label's row (e.g. a reset). */
		aside?: Snippet;
	}

	let { label, value, min, max, marks, scale = 'log', horizontal = false, disabled = false, onstart, onchange, aside }: Props = $props();

	const TICKS = 9;
	const clamp01 = (p: number) => Math.min(1, Math.max(0, p));
	const toValue = (p: number) =>
		Math.round((scale === 'log' ? min * (max / min) ** clamp01(p) : min + (max - min) * clamp01(p)) * 100) / 100;
	const toPos = (v: number) => clamp01(scale === 'log' ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));

	/** Where the cap is while dragging (so it follows the pointer smoothly), else from the value. */
	let dragPos = $state<number | null>(null);
	const pos = $derived(dragPos ?? toPos(value));

	let slot: HTMLDivElement;

	function posAt(e: PointerEvent) {
		const r = slot.getBoundingClientRect();
		return clamp01(horizontal ? (e.clientX - r.left) / r.width : (r.bottom - e.clientY) / r.height);
	}

	function onpointerdown(e: PointerEvent) {
		if (disabled || e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		(e.currentTarget as HTMLElement).focus();
		dragPos = posAt(e);
		onstart?.();
		onchange(toValue(dragPos));
		e.preventDefault();
	}

	function onpointermove(e: PointerEvent) {
		if (dragPos === null) return;
		dragPos = posAt(e);
		onchange(toValue(dragPos));
	}

	function onpointerup() {
		dragPos = null;
	}

	function onkeydown(e: KeyboardEvent) {
		if (disabled) return;
		const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.25, PageDown: -0.25 }[e.key];
		if (step === undefined) return;
		e.preventDefault();
		e.stopPropagation();
		onstart?.();
		onchange(toValue(pos + step));
	}
</script>

<div class="fader" class:horizontal class:disabled>
	{#if aside}
		<div class="label-row"><span class="label">{label}</span>{@render aside()}</div>
	{:else}
		<span class="label">{label}</span>
	{/if}
	<div class="body">
		<div
			class="control"
			role="slider"
			tabindex={disabled ? -1 : 0}
			aria-label={label}
			aria-orientation={horizontal ? 'horizontal' : 'vertical'}
			aria-valuemin={min}
			aria-valuemax={max}
			aria-valuenow={value}
			aria-valuetext={marks.reduce((a, m) => (Math.abs(m.at - pos) < Math.abs(a.at - pos) ? m : a)).name}
			aria-disabled={disabled}
			{onpointerdown}
			{onpointermove}
			{onpointerup}
			onpointercancel={onpointerup}
			{onkeydown}
		>
			<div class="slot" bind:this={slot}></div>
			{#if horizontal}
				<div class="cap" style:left="calc({pos} * (100% - var(--cap-h)))"></div>
			{:else}
				<div class="cap" style:bottom="calc({pos} * (100% - var(--cap-h)))"></div>
			{/if}
		</div>
		<div class="scale" aria-hidden="true">
			{#each { length: TICKS } as _, i (i)}
				{@const at = horizontal ? i / (TICKS - 1) : 1 - i / (TICKS - 1)}
				{@const mark = marks.find((m) => Math.abs(m.at - at) < 0.001)}
				<div class="tick" class:major={mark}>
					<span class="line"></span>
					{#if mark && !mark.quiet}<span class="name">{mark.name}</span>{/if}
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.fader {
		display: grid;
		gap: 10px;
	}
	.label {
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	.fader:focus-within .label {
		color: var(--accent);
	}
	/* The label with a key at the end of its row: the row is as tall as the label alone. */
	.label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 14px;
	}
	.body {
		--cap-h: 16px;
		--travel: 112px;
		display: flex;
		gap: 10px;
		height: calc(var(--travel) + var(--cap-h));
	}

	/* The slot, recessed into the panel, and the cap that rides in it. */
	.control {
		position: relative;
		width: 30px;
		cursor: grab;
		touch-action: none;
		outline: none;
	}
	.control:active {
		cursor: grabbing;
	}
	.slot {
		position: absolute;
		left: calc(50% - 3px);
		top: calc(var(--cap-h) / 2);
		bottom: calc(var(--cap-h) / 2);
		width: 6px;
		border-radius: 3px;
		background: var(--track);
		box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.6);
	}
	.cap {
		position: absolute;
		left: 0;
		width: 100%;
		height: var(--cap-h);
		border-radius: 5px;
		background:
			linear-gradient(90deg, transparent 4px, var(--accent) 4px calc(100% - 4px), transparent calc(100% - 4px)) center / 100% 2px no-repeat,
			linear-gradient(#f4f3ef, #c9c8c4);
		box-shadow: 0 2px 5px rgb(0 0 0 / 0.45);
	}
	.control:focus-visible .cap {
		box-shadow:
			0 2px 5px rgb(0 0 0 / 0.45),
			0 0 0 3px var(--accent-soft);
	}
	.disabled .control {
		opacity: 0.5;
		cursor: default;
	}

	/* Printed scale: ticks lined up with the cap's index line at each position, names on the major ones. */
	.scale {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		padding: calc(var(--cap-h) / 2 - 0.5px) 0;
	}
	.tick {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 1px;
	}
	.line {
		width: 5px;
		height: 1px;
		background: var(--text-muted);
		opacity: 0.6;
	}
	.major .line {
		width: 9px;
		opacity: 1;
	}
	.name {
		font-size: 12px;
		color: var(--text-muted);
		white-space: nowrap;
	}

	/* Laid flat: the slot runs across, the cap stands across it, and the scale prints underneath. */
	.horizontal .body {
		flex-direction: column;
		gap: 6px;
		height: auto;
	}
	.horizontal .control {
		width: 100%;
		height: 30px;
	}
	.horizontal .slot {
		left: calc(var(--cap-h) / 2);
		right: calc(var(--cap-h) / 2);
		top: calc(50% - 3px);
		bottom: auto;
		width: auto;
		height: 6px;
	}
	.horizontal .cap {
		top: 0;
		width: var(--cap-h);
		height: 100%;
		background:
			linear-gradient(transparent 4px, var(--accent) 4px calc(100% - 4px), transparent calc(100% - 4px)) center / 2px 100% no-repeat,
			linear-gradient(90deg, #f4f3ef, #c9c8c4);
	}
	.horizontal .scale {
		position: relative;
		flex-direction: row;
		padding: 0 calc(var(--cap-h) / 2 - 0.5px);
		height: 28px;
	}
	.horizontal .tick {
		position: relative;
		flex-direction: column;
		width: 1px;
		height: auto;
	}
	.horizontal .line {
		width: 1px;
		height: 5px;
	}
	.horizontal .major .line {
		width: 1px;
		height: 9px;
	}
	/* Names centred under their tick; the ones at the ends line up with the ends instead. */
	.horizontal .name {
		position: absolute;
		top: 13px;
		left: 50%;
		transform: translateX(-50%);
	}
	.horizontal .tick:first-child .name {
		left: 0;
		transform: none;
	}
	.horizontal .tick:last-child .name {
		left: auto;
		right: 0;
		transform: none;
	}
</style>

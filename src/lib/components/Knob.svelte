<script lang="ts">
	import NumberField from './NumberField.svelte';

	/**
	 * An angle set by turning a knurled knob, with its orange index pointing the way the
	 * part is turned, and the exact figure beside it to read or type. Drag around the
	 * knob to turn it (hold Shift for 15° steps); arrow keys turn it 1° (Shift: 15°).
	 * Angles are degrees clockwise, kept between −180 and 180.
	 */
	let { label, value = $bindable() }: { label: string; value: number } = $props();

	const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

	let knob: HTMLDivElement;
	/** While turning: the unrounded angle, and the pointer's angle last time. */
	let turn: { raw: number; last: number } | null = null;

	/** The pointer's angle around the knob's centre: 0 is up, clockwise. */
	function angleOf(e: PointerEvent) {
		const r = knob.getBoundingClientRect();
		const dx = e.clientX - (r.left + r.width / 2);
		const dy = e.clientY - (r.top + r.height / 2);
		return (Math.atan2(dx, -dy) * 180) / Math.PI;
	}

	function onpointerdown(e: PointerEvent) {
		if (e.button !== 0) return;
		knob.setPointerCapture(e.pointerId);
		knob.focus();
		turn = { raw: value, last: angleOf(e) };
		e.preventDefault();
	}

	function onpointermove(e: PointerEvent) {
		if (!turn) return;
		const a = angleOf(e);
		// Follow the pointer round and round, however far it goes.
		turn.raw += wrap(a - turn.last);
		turn.last = a;
		const stepTo = e.shiftKey ? 15 : 1;
		value = wrap(Math.round(turn.raw / stepTo) * stepTo);
	}

	function onpointerup() {
		turn = null;
	}

	function onkeydown(e: KeyboardEvent) {
		const by = e.shiftKey ? 15 : 1;
		const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
		if (!dir) return;
		e.preventDefault();
		e.stopPropagation();
		value = wrap(Math.round(value) + dir * by);
	}
</script>

<div class="knob-field">
	<span class="label" aria-hidden="true">{label}</span>
	<div
		bind:this={knob}
		class="knob"
		role="slider"
		tabindex="0"
		aria-label={label}
		aria-valuemin={-180}
		aria-valuemax={180}
		aria-valuenow={Math.round(value)}
		aria-valuetext="{Math.round(value)} degrees"
		{onpointerdown}
		{onpointermove}
		{onpointerup}
		onpointercancel={onpointerup}
		{onkeydown}
	>
		<span class="mark n"></span><span class="mark e"></span><span class="mark s"></span><span class="mark w"></span>
		<div class="ring">
			<div class="cap" style:transform="rotate({value}deg)"><span class="index"></span></div>
		</div>
	</div>
	<NumberField {label} hideLabel unit="°" min={-180} max={180} step={1} bind:value />
</div>

<style>
	/* The label on top, like a legend printed above the knob; the reading beside it. */
	.knob-field {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: center;
		gap: 10px 16px;
	}
	.label {
		grid-column: 1 / -1;
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	.knob-field:focus-within .label {
		color: var(--accent);
	}
	.knob {
		position: relative;
		width: 60px;
		height: 60px;
		border-radius: 50%;
		cursor: grab;
		touch-action: none;
		outline: none;
	}
	.knob:active {
		cursor: grabbing;
	}
	/* Printed marks at 0°, 90°, 180° and 270°, just outside the knob. */
	.mark {
		position: absolute;
		width: 2px;
		height: 4px;
		border-radius: 1px;
		background: var(--text-muted);
		left: calc(50% - 1px);
		top: calc(50% - 2px);
	}
	.mark.n {
		transform: rotate(0deg) translateY(-33px);
		background: var(--text);
	}
	.mark.e {
		transform: rotate(90deg) translateY(-33px);
	}
	.mark.s {
		transform: rotate(180deg) translateY(-33px);
	}
	.mark.w {
		transform: rotate(270deg) translateY(-33px);
	}
	/* Knurled grip ring around a smooth cap. */
	.ring {
		position: absolute;
		inset: 3px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: repeating-conic-gradient(#bdbdba 0deg 4deg, #8d8d8a 4deg 8deg);
		box-shadow: 0 4px 10px -3px rgb(0 0 0 / 0.6);
	}
	.cap {
		position: relative;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: radial-gradient(circle at 40% 30%, #f1f0ec, #c6c5c1 80%);
		box-shadow:
			inset 0 1px 0 #ffffff,
			inset 0 -2px 4px rgb(0 0 0 / 0.18);
	}
	.index {
		position: absolute;
		left: calc(50% - 2px);
		top: 4px;
		width: 4px;
		height: 12px;
		border-radius: 2px;
		background: var(--accent);
	}
	.knob:focus-visible .ring {
		box-shadow:
			0 4px 10px -3px rgb(0 0 0 / 0.6),
			0 0 0 3px var(--accent-soft);
	}
</style>

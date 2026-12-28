<script lang="ts">
	/**
	 * The seam between the 2D and 3D screens, with a grip in its middle: drag it to share
	 * the space differently, double-click it to go back to the default. Arrow keys nudge it.
	 * `split` is the first screen's share (0–1).
	 */
	interface Props {
		split: number;
		orientation: 'vertical' | 'horizontal';
		/** Fixed layouts (small screens) show the seam but not the grip. */
		resizable: boolean;
		min?: number;
		max?: number;
		onchange: (split: number) => void;
		onreset: () => void;
	}

	let { split, orientation, resizable, min = 0.2, max = 0.8, onchange, onreset }: Props = $props();

	const clamp = (v: number) => Math.min(max, Math.max(min, v));
	let dragging = $state(false);
	let seam: HTMLDivElement;

	function fractionAt(e: PointerEvent) {
		const r = seam.parentElement!.getBoundingClientRect();
		return orientation === 'vertical' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
	}

	function onpointerdown(e: PointerEvent) {
		if (!resizable || e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragging = true;
		e.preventDefault();
	}

	function onpointermove(e: PointerEvent) {
		if (dragging) onchange(clamp(fractionAt(e)));
	}

	function onkeydown(e: KeyboardEvent) {
		const back = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
		const fwd = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
		if (e.key !== back && e.key !== fwd) return;
		e.preventDefault();
		e.stopPropagation();
		onchange(clamp(split + (e.key === fwd ? 0.02 : -0.02)));
	}
</script>

<div class="seam {orientation}" class:dragging bind:this={seam}>
	{#if resizable}
		<!-- A focusable separator is ARIA's window-splitter widget, so it is interactive. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="grip"
			role="separator"
			tabindex="0"
			aria-label="Resize the layout and 3D views"
			aria-orientation={orientation}
			aria-valuemin={Math.round(min * 100)}
			aria-valuemax={Math.round(max * 100)}
			aria-valuenow={Math.round(split * 100)}
			title="Drag to resize · double-click to reset"
			{onpointerdown}
			{onpointermove}
			onpointerup={() => (dragging = false)}
			onpointercancel={() => (dragging = false)}
			ondblclick={onreset}
			{onkeydown}
		></div>
	{/if}
</div>

<style>
	/* The seam: a thin line, like the join between two panels. */
	.seam {
		position: relative;
		z-index: 3;
		background: var(--split-seam);
	}
	/* The grip: a small moulded cap with ridges, sitting across the seam. */
	.grip {
		position: absolute;
		top: 50%;
		left: 50%;
		display: block;
		border: 1px solid var(--key-seam);
		border-radius: 6px;
		background:
			repeating-linear-gradient(var(--grip-dir), transparent 0 3px, rgb(0 0 0 / 0.22) 3px 4px) center / 60% 60% no-repeat,
			linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			0 2px 6px rgb(0 0 0 / 0.25);
		transform: translate(-50%, -50%);
		touch-action: none;
		outline: none;
	}
	.vertical .grip {
		--grip-dir: 0deg;
		width: 12px;
		height: 48px;
		cursor: col-resize;
	}
	.horizontal .grip {
		--grip-dir: 90deg;
		width: 48px;
		height: 12px;
		cursor: row-resize;
	}
	.grip:hover,
	.dragging .grip,
	.grip:focus-visible {
		border-color: var(--accent);
	}
	/* While dragging, the line lights up along its length. */
	.dragging {
		background: var(--accent);
	}
</style>

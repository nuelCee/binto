<script lang="ts">
	/**
	 * An on/off option: its name, then a rocker switch like the SNAP key on the style tile.
	 * The pressed half shows which way it's set, and the lamp beside it lights when it's on.
	 */
	let {
		label,
		checked,
		title,
		disabled = false,
		onchange
	}: { label: string; checked: boolean; title?: string; disabled?: boolean; onchange: (on: boolean) => void } = $props();
</script>

<button class="toggle" role="switch" aria-checked={checked} {title} {disabled} onclick={() => onchange(!checked)}>
	<span class="name">{label}</span>
	<span class="lamp" aria-hidden="true"></span>
	<span class="rocker" aria-hidden="true"></span>
</button>

<style>
	.toggle {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		box-shadow: none;
		color: var(--text);
		font-weight: 400;
		text-align: left;
	}
	.toggle:hover:not(:disabled),
	.toggle:active:not(:disabled) {
		transform: none;
		background: none;
	}
	.name {
		flex: 1;
	}
	.toggle:disabled {
		cursor: default;
		opacity: 0.5;
	}
	.lamp {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--key-seam);
	}
	.toggle[aria-checked='true'] .lamp {
		background: var(--accent);
		box-shadow: 0 0 6px var(--accent);
	}
	/* A rocker seen from above: one half pushed into the well (shaded), the other standing
	   proud like a key. Like a switch's knob, the standing half is on the left when off and
	   moves to the right when on. */
	.rocker {
		position: relative;
		width: 46px;
		height: 26px;
		box-sizing: border-box;
		border: 1px solid var(--key-seam);
		border-radius: 8px;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.3);
	}
	.rocker::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		right: 50%;
		width: 50%;
		border-radius: 7px 0 0 7px;
		background: linear-gradient(var(--key-hover-top), var(--key-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			1px 0 0 var(--key-seam),
			3px 0 4px -1px rgb(0 0 0 / 0.25);
		transition: all 120ms ease;
	}
	.toggle[aria-checked='true'] .rocker::after {
		right: 0;
		border-radius: 0 7px 7px 0;
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			-1px 0 0 var(--key-seam),
			-3px 0 4px -1px rgb(0 0 0 / 0.25);
	}
	.toggle:hover .rocker::after {
		background: linear-gradient(var(--key-hover-top), var(--key-hover-bottom));
	}
	@media (prefers-reduced-motion: reduce) {
		.rocker::after {
			transition: none;
		}
	}
</style>

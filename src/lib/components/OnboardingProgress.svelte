<script lang="ts">
	import { STEPS, onboarding } from '#lib/state/onboarding.svelte.ts';

	/**
	 * Getting started's progress, set under the canvas's title in the title's own print: its
	 * name, the step it's on out of five, Hide (which puts the guide away), and a thin line that
	 * fills as steps are done. No panel of its own: the steps themselves are shown where they're
	 * done (OnboardingCanvas, OnboardingNote). With every step done it sees itself off in the
	 * notes' hand, and goes.
	 */
</script>

<div class="backing"></div>
<div class="progress" class:celebrate={onboarding.celebrating} role="status" aria-label="Getting started">
	<div class="row">
		<span class="name">Getting started</span>
		<span class="count">{onboarding.number}/{STEPS.length}</span>
		<!-- Nothing to press while it sees itself off. -->
		{#if !onboarding.celebrating}
			<button title="It’s in the Binto menu" onclick={() => onboarding.hide()}>Hide</button>
		{/if}
	</div>
	<div class="track"><div class="bar" style:width="{Math.max(3, (onboarding.count / STEPS.length) * 100)}%"></div></div>
	{#if onboarding.celebrating}
		<span class="send-off">Happy organising!</span>
	{/if}
</div>

<style>
	.progress {
		position: absolute;
		top: 98px;
		left: 24px;
		display: grid;
		gap: 7px;
		width: 200px;
		white-space: nowrap;
		user-select: none;
	}
	/* It stays put while the canvas moves under it: behind it, a patch of the screen itself (its
	   colour and its scanlines, laid over the whole canvas so the lines meet the screen's, and
	   shown only here), soft at its edges. A drawer's name passing by goes under it, not through
	   the line. */
	.backing {
		position: absolute;
		inset: 0;
		background-color: var(--screen);
		background-image: repeating-linear-gradient(0deg, var(--scanline) 0 1px, transparent 1px 3px);
		mask-image: linear-gradient(to right, transparent 4px, #000 14px, #000 232px, transparent 244px), linear-gradient(to bottom, transparent 82px, #000 90px, #000 124px, transparent 132px);
		mask-composite: intersect;
		pointer-events: none;
	}
	/* The title's small print: mono capitals, spaced out. */
	.row {
		display: flex;
		align-items: baseline;
		gap: 12px;
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--screen-muted);
	}
	.count {
		margin-right: auto;
		color: var(--screen-text);
		font-variant-numeric: tabular-nums;
	}
	/* Hide: as quiet as the line it sits in, brightening when pointed at. */
	button {
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
	}
	button:hover:not(:disabled) {
		background: none;
		color: var(--screen-text);
	}
	button:active:not(:disabled) {
		transform: none;
	}
	.track {
		height: 2px;
		border-radius: 1px;
		background: color-mix(in srgb, var(--screen-muted) 35%, transparent);
	}
	.bar {
		height: 100%;
		border-radius: 1px;
		background: var(--accent);
		transition: width 300ms ease-out;
	}
	.send-off {
		font-family: var(--font-hand);
		font-size: 20px;
		font-weight: 600;
		color: var(--hand-ink);
		animation: arrive 300ms ease-out 200ms both;
	}
	/* The send-off: the line glows, then it all goes. */
	.celebrate .bar {
		animation: glow 900ms ease-out both;
	}
	.celebrate {
		animation: away 450ms ease-in 1250ms both;
	}
	@keyframes glow {
		50% {
			box-shadow: 0 0 6px var(--accent);
		}
	}
	@keyframes arrive {
		from {
			opacity: 0;
		}
	}
	@keyframes away {
		to {
			opacity: 0;
			transform: translateY(-6px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.bar {
			transition: none;
		}
		.celebrate .bar,
		.send-off {
			animation: none;
		}
		.celebrate {
			animation: away 300ms ease-in both;
		}
	}
</style>

<script lang="ts">
	import { fly } from 'svelte/transition';
	import { MediaQuery } from 'svelte/reactivity';
	import { tips } from '#lib/state/tips.svelte.ts';
	import BenchArt from './art/BenchArt.svelte';

	/**
	 * Where tooltips appear (see tips.svelte.ts): one card at a time, just above its key
	 * (below it if there's no room), kept on screen, with a notch pointing at the key.
	 * A drawing, when the tip has one, sits in a little screen like the plan's.
	 */
	const GAP = 10;
	const still = new MediaQuery('prefers-reduced-motion: reduce');
	const MARGIN = 8;

	const tip = $derived(tips.current?.get() ?? null);
	let w = $state(0);
	let h = $state(0);
	let viewW = $state(0);
	let viewH = $state(0);

	const place = $derived.by(() => {
		if (!tips.current || !tip) return null;
		const r = tips.current.anchor.getBoundingClientRect();
		const mid = r.left + r.width / 2;
		const left = Math.min(Math.max(MARGIN, mid - w / 2), viewW - w - MARGIN);
		const above = r.top - GAP - h >= MARGIN || r.bottom + GAP + h > viewH;
		return { left, top: above ? r.top - GAP - h : r.bottom + GAP, above, notch: Math.min(Math.max(14, mid - left), w - 14) };
	});

	// Which way it slides, kept after it's gone: it still slides out after `place` is cleared.
	let dy = $state(4);
	$effect(() => {
		if (place) dy = place.above ? 4 : -4;
	});

	// The key the tip belongs to says so, for screen readers.
	$effect(() => {
		const anchor = tips.current?.anchor;
		if (!anchor || !tip) return;
		anchor.setAttribute('aria-describedby', 'tip');
		return () => anchor.removeAttribute('aria-describedby');
	});

	/** A shortcut key by key: '⇧⌘Z' → ⇧ ⌘ Z. Elsewhere than a Mac, the modifiers are spelled out. */
	const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
	const NAMES: Record<string, string> = { '⌘': 'Ctrl', '⇧': 'Shift', '⌥': 'Alt' };
	const caps = (keys: string) => [...keys].map((k) => (mac ? k : (NAMES[k] ?? k)));

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') tips.hide();
	}
</script>

<svelte:window {onkeydown} bind:innerWidth={viewW} bind:innerHeight={viewH} onscroll={() => tips.hide()} />

{#if tip && place}
	<div
		id="tip"
		class="tip"
		class:art={!!tip.art}
		class:below={!place.above}
		role="tooltip"
		style:left="{place.left}px"
		style:top="{place.top}px"
		style:--notch="{place.notch}px"
		bind:clientWidth={w}
		bind:clientHeight={h}
		transition:fly={{ y: dy, duration: still.current ? 0 : 140 }}
	>
		{#if tip.art}
			<div class="screen"><BenchArt art={tip.art} /></div>
		{/if}
		<div class="head">
			<strong>{tip.title}</strong>
			{#if tip.keys}
				<span class="shortcut">
					{#each caps(tip.keys) as k, i (i)}
						<!-- The modifier symbols are drawn, at the letters' cap height and weight. -->
						<kbd aria-label={NAMES[k] ?? undefined}>
							{#if k === '⌘'}
								<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" /></svg>
							{:else if k === '⇧'}
								<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 19v-6H4.5L12 5l7.5 8H15v6z" /></svg>
							{:else}
								{k}
							{/if}
						</kbd>
					{/each}
				</span>
			{/if}
		</div>
		{#if tip.body}<p>{tip.body}</p>{/if}
		{#if tip.note}<p class="note"><span class="dot"></span>{tip.note}</p>{/if}
	</div>
{/if}

<style>
	.tip {
		position: fixed;
		z-index: 30;
		display: grid;
		gap: 4px;
		max-width: min(256px, calc(100vw - 16px));
		padding: 8px 11px 9px;
		border: 1px solid var(--strip-edge);
		border-radius: 12px;
		background: linear-gradient(var(--strip-top), var(--strip-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			var(--shadow-float);
		color: var(--text);
		pointer-events: none;
	}
	/* With a drawing: a set width, so the drawing keeps its size. */
	.tip.art {
		width: 256px;
		padding-top: 8px;
	}
	/* The notch, pointing at the key. */
	.tip::after {
		content: '';
		position: absolute;
		left: calc(var(--notch) - 6px);
		bottom: -6px;
		width: 10px;
		height: 10px;
		border: 1px solid var(--strip-edge);
		border-top: 0;
		border-left: 0;
		/* Its point, softened. */
		border-bottom-right-radius: 3px;
		background: var(--strip-bottom);
		transform: rotate(45deg);
	}
	.tip.below::after {
		top: -6px;
		bottom: auto;
		background: var(--strip-top);
		transform: rotate(225deg);
	}
	/* The drawing, filling a little recessed screen like the plan view. */
	.screen {
		margin: 0 -3px 4px;
		overflow: hidden;
		border-radius: 8px;
		background-color: var(--screen);
		background-image: repeating-linear-gradient(0deg, var(--scanline) 0 1px, transparent 1px 3px);
		box-shadow: var(--screen-inset);
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	strong {
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* The shortcut as plain type, set tight: symbols drawn to sit on the line with the letters. */
	.shortcut {
		flex: none;
		display: flex;
		align-items: center;
		gap: 2px;
		color: var(--text-muted);
	}
	kbd {
		display: inline-flex;
		align-items: center;
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 500;
		line-height: 1;
		color: inherit;
	}
	kbd svg {
		width: 9px;
		height: 9px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	p {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
		white-space: normal;
	}
	.note {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--text);
	}
	.dot {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
	}
</style>

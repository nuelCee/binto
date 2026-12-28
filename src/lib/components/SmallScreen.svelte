<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { track } from '#lib/analytics.ts';
	import { onMount } from 'svelte';
	import { WORDMARK, WORDMARK_DOT, WORDMARK_VIEWBOX } from '#lib/icons/wordmark.ts';
	import { arrowPath } from './arrow.ts';

	/**
	 * On a phone: Binto is made for a computer. A drawer as it's drawn on the canvas, a note in
	 * Getting started's hand pointing at it, and a key to pass the link on to the computer: the
	 * phone's share sheet (AirDrop, Messages, Notes), or the clipboard where there's no sheet.
	 */
	const canShare = 'share' in navigator;

	let copied = $state(false);

	onMount(() => track('phone_screen_shown'));

	async function share() {
		const url = location.origin;
		if (canShare) {
			try {
				await navigator.share({ title: 'Binto', url });
				track('phone_link_shared', { how: 'share sheet' });
				return;
			} catch (e) {
				// Closing the sheet isn't a failure.
				if ((e as Error).name === 'AbortError') return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			track('phone_link_shared', { how: 'copied' });
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			// Nothing to do: the address bar has it.
		}
	}

	/** The drawer's twelve cells, three bins on it, and the selected one's handles (drawn in mm). */
	const CELLS = Array.from({ length: 12 }, (_, i) => [8 + (i % 4) * 46.5, 7 + Math.floor(i / 4) * 46]);
	const HANDLES = [
		[8.5, 53],
		[53.5, 53],
		[98.5, 53],
		[98.5, 97],
		[98.5, 141],
		[53.5, 141],
		[8.5, 141],
		[8.5, 97]
	];
</script>

<main class="small-screen">
	<header>
		<span class="plan">Plan</span>
		<span class="sub"><span class="led"></span>1 drawer</span>
	</header>

	<!-- The drawer, the note and its arrow in one drawing, so the arrow lands on the bin. -->
	<svg class="drawer" viewBox="-14 -26 228 280" aria-hidden="true">
		<text class="tab" x="0" y="-9">Drawer 1</text>
		<text class="dim" x="200" y="-9" text-anchor="end">200 mm</text>
		<rect class="body" width="200" height="150" rx="2" />
		{#each CELLS as [x, y], i (i)}
			<rect class="cell" {x} {y} width="44" height="43" rx="3" />
		{/each}
		<rect class="bin" x="8.5" y="7.5" width="90" height="42" rx="3.5" />
		<rect class="bin" x="101" y="7.5" width="43" height="89" rx="3.5" />
		<rect class="bin selected" x="8.5" y="53" width="90" height="88" rx="3.5" />
		{#each HANDLES as [x, y], i (i)}
			<circle class="handle" cx={x} cy={y} r="2.6" />
		{/each}
		<text class="hand" x="200" y="196" text-anchor="end">This bit needs a</text>
		<text class="hand" x="200" y="218" text-anchor="end">bigger screen.</text>
		<path class="pen" d={arrowPath([96, 188], [62, 149], -14, 8)} />
	</svg>

	<footer>
		<h1>Open Binto on your computer</h1>
		<button class="key" onclick={share}>
			{#if copied}
				<Icon name="check" />Copied
			{:else if canShare}
				<Icon name="share" />Share
			{:else}
				<Icon name="duplicate" />Copy link
			{/if}
		</button>
		<svg class="wordmark" viewBox={WORDMARK_VIEWBOX} role="img" aria-label="Binto">
			<path class="light" d={WORDMARK} transform="translate(0 5.6)" />
			<path class="ink" d={WORDMARK} />
			<circle class="dot" {...WORDMARK_DOT} />
		</svg>
	</footer>
</main>

<style>
	/* The canvas's own screen: its faint scan lines, the Plan title, a drawer on it. */
	.small-screen {
		position: fixed;
		inset: 0;
		display: grid;
		grid-template-rows: auto 1fr auto;
		background:
			repeating-linear-gradient(0deg, color-mix(in srgb, var(--screen-text) 4%, transparent) 0 1px, transparent 1px 3px),
			var(--screen);
		color: var(--screen-text);
	}
	header {
		display: grid;
		gap: 4px;
		padding: max(34px, env(safe-area-inset-top)) 26px 0;
	}
	.plan {
		font-size: 30px;
		letter-spacing: -0.02em;
	}
	.sub {
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--screen-muted);
	}
	.led {
		display: inline-block;
		width: 6px;
		height: 6px;
		margin-right: 7px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 6px var(--accent);
		vertical-align: 1px;
	}
	.drawer {
		align-self: center;
		justify-self: center;
		width: min(300px, 80vw);
		max-height: 100%;
		overflow: visible;
	}
	.drawer .tab {
		font-size: 10px;
		font-weight: 500;
		fill: var(--screen-text);
	}
	.drawer .dim {
		font-family: var(--font-mono);
		font-size: 9px;
		fill: var(--screen-muted);
	}
	.drawer .body {
		fill: var(--drawer);
		stroke: var(--drawer-stroke);
		stroke-width: 0.8;
	}
	.drawer .cell {
		fill: color-mix(in srgb, var(--screen-text) 4%, var(--drawer));
	}
	.drawer .bin {
		fill: var(--bin);
		stroke: var(--bin-stroke);
		stroke-width: 0.8;
	}
	.drawer .bin.selected {
		stroke: var(--accent);
		stroke-width: 1.4;
	}
	.drawer .handle {
		fill: var(--accent);
		stroke: var(--screen);
		stroke-width: 0.8;
	}
	/* Getting started's hand, and its orange pen. */
	.drawer .hand {
		font-family: var(--font-hand);
		font-size: 19px;
		font-weight: 600;
		fill: var(--hand-ink);
	}
	.drawer .pen {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	footer {
		display: grid;
		justify-items: center;
		gap: 12px;
		padding: 0 26px max(34px, env(safe-area-inset-bottom));
	}
	h1 {
		margin: 0 0 4px;
		font-size: 19px;
		font-weight: 500;
	}
	/* A single key, as on the cards. */
	.key {
		width: min(100%, 340px);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		min-height: 46px;
		padding: 0 16px;
		border: 1px solid var(--key-seam);
		border-radius: 12px;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		color: var(--screen-text);
		font-size: 15px;
		font-weight: 500;
	}
	.key:active {
		transform: none;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.25);
	}
	.wordmark {
		height: 16px;
		width: auto;
		margin-top: 14px;
		overflow: visible;
	}
	.wordmark path {
		fill: none;
		stroke-width: 18;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.wordmark .light {
		stroke: var(--engrave-light);
	}
	.wordmark .ink {
		stroke: var(--engrave-ink);
	}
	.wordmark .dot {
		fill: var(--accent);
	}
	/* The dark engraving all but vanishes into the dark screen: light ink, its shadow below. */
	@media (prefers-color-scheme: dark) {
		.wordmark .ink {
			stroke: color-mix(in srgb, var(--screen-text) 62%, var(--screen));
		}
		.wordmark .light {
			stroke: rgb(0 0 0 / 0.6);
		}
	}
</style>

<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { WORDMARK, WORDMARK_DOT, WORDMARK_VIEWBOX } from '#lib/icons/wordmark.ts';
	import maker from '#lib/assets/maker.jpg';
	import { version } from '../../../package.json';
	import MenuDialog from './MenuDialog.svelte';

	/** About Binto, from the app menu: why it was made, and who made it. */
	let { open = $bindable(false) }: { open?: boolean } = $props();
</script>

<MenuDialog bind:open labelledby="about-title">
	{#snippet title()}
		<!-- The wordmark, in full ink: here it's the title, not a mark moulded into the strip. -->
		<svg class="wordmark" viewBox={WORDMARK_VIEWBOX} role="img" aria-labelledby="about-title">
			<title id="about-title">Binto</title>
			<path d={WORDMARK} />
			<circle class="dot" {...WORDMARK_DOT} />
		</svg>
		<span class="readout">v{version}</span>
	{/snippet}

	<!-- Why it was made, in the maker's words. -->
	<p>
		I built Binto to automate my own Gridfinity drawers. Sketching and tracing by hand worked, but I wanted to move faster, and
		the tools I tried were confusing. So I made it the way I think a builder should work: simple, and quick to get from a drawer
		to a print. I hope it helps people who've never made a Gridfinity bin or a tool cutout do it with ease.
	</p>

	<hr />

	<section class="maker" aria-labelledby="about-maker">
		<img src={maker} alt="" width="44" height="44" />
		<div class="who">
			<strong id="about-maker">Emmanuel Nwosu</strong>
			<span>Maker of Binto</span>
		</div>
		<a href="https://nuelcee.com" target="_blank" rel="noopener">nuelcee.com<Icon name="external" size={14} /></a>
	</section>
</MenuDialog>

<style>
	.wordmark {
		height: 32px;
		width: auto;
		overflow: visible;
	}
	.wordmark path {
		fill: none;
		stroke: var(--text);
		stroke-width: 18;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.wordmark .dot {
		fill: var(--accent);
	}
	/* The version, in a little recessed display window like the zoom figure's. */
	.readout {
		padding: 8px;
		color: var(--display-text);
		font-family: var(--font-mono);
		font-size: 11px;
	}
	/* The maker: a round photo, a name, and where to find more. */
	.maker {
		display: grid;
		grid-template-columns: 44px 1fr auto;
		align-items: center;
		gap: 12px;
	}
	.maker img {
		width: 44px;
		height: 44px;
		object-fit: cover;
		object-position: 50% 15%;
		border-radius: 8px;
	}
	.who {
		display: grid;
		gap: 1px;
	}
	.who strong {
		font-size: 15px;
		font-weight: 500;
	}
	.who span {
		font-size: 13px;
		color: var(--text-muted);
	}
	a {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		font-size: 13.5px;
		font-weight: 500;
		color: var(--accent);
		text-decoration: none;
	}
	a:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	@media (max-width: 420px) {
		.maker {
			grid-template-columns: 44px 1fr;
		}
		.maker a {
			grid-column: 2;
		}
	}
</style>

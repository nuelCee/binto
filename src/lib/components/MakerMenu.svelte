<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';
	import { FEATURE_REQUEST_URL, SOURCE_URL, SUPPORT_URL } from '#lib/links.ts';
	import { WORDMARK, WORDMARK_B, WORDMARK_DOT, WORDMARK_VIEWBOX } from '#lib/icons/wordmark.ts';

	/**
	 * The maker's mark doubles as the app menu, like the logo in design tools: click it
	 * for the things you need now and then (about Binto, privacy, opening and downloading layout
	 * files; download is on the toolbar too), its code on GitHub, and the ways to back Binto or ask
	 * for something it doesn't do yet. Getting started is here only until it's finished, to bring back if hidden.
	 */
	/** `compact`: just the b and its dot, for a narrow toolbar. */
	let {
		onopen,
		onsave,
		onabout,
		onprivacy,
		ongettingstarted,
		compact = false
	}: {
		onopen: () => void;
		onsave: () => void;
		onabout: () => void;
		onprivacy: () => void;
		ongettingstarted: () => void;
		compact?: boolean;
	} = $props();

	let open = $state(false);
	let root: HTMLDivElement;
	const B = WORDMARK_B;
	const LETTERS = WORDMARK;
	const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

	function choose(action: () => void) {
		open = false;
		action();
	}

	// Clicking anywhere else, or Escape, puts the menu away.
	function onwindowpointerdown(e: PointerEvent) {
		if (open && !root.contains(e.target as Node)) open = false;
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open) {
			e.stopPropagation();
			open = false;
		}
	}
</script>

<svelte:window onpointerdown={onwindowpointerdown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="maker-menu" bind:this={root} {onkeydown}>
	{#if open}
		<div class="menu" role="menu" aria-label="Binto">
			<button role="menuitem" onclick={() => choose(onabout)}>
				<Icon name="info" />About Binto
			</button>
			<button role="menuitem" onclick={() => choose(onprivacy)}>
				<Icon name="privacy" />Privacy
			</button>
			{#if !onboarding.finished}
				<button role="menuitem" onclick={() => choose(ongettingstarted)}>
					<Icon name="steps" />Getting started
				</button>
			{/if}
			<hr />
			<button role="menuitem" onclick={() => choose(onopen)}>
				<Icon name="open" />Open…<kbd>{mod}O</kbd>
			</button>
			<button role="menuitem" onclick={() => choose(onsave)}>
				<Icon name="download" />Download .binto<kbd>{mod}S</kbd>
			</button>
			{#if SOURCE_URL || SUPPORT_URL || FEATURE_REQUEST_URL}
				<hr />
			{/if}
			{#if SOURCE_URL}
				<a role="menuitem" href={SOURCE_URL} target="_blank" rel="noopener" onclick={() => (open = false)}>
					<Icon name="github" />Code on GitHub
				</a>
			{/if}
			{#if FEATURE_REQUEST_URL}
				<a role="menuitem" href={FEATURE_REQUEST_URL} target="_blank" rel="noopener" onclick={() => (open = false)}>
					<Icon name="idea" />Request a feature
				</a>
			{/if}
			{#if SUPPORT_URL}
				<a role="menuitem" href={SUPPORT_URL} target="_blank" rel="noopener" onclick={() => (open = false)}>
					<Icon name="heart" />Support Binto
				</a>
			{/if}
		</div>
	{/if}
	<button class="maker" class:open aria-haspopup="menu" aria-expanded={open} use:tip={() => (open ? null : { title: 'Menu' })} onclick={() => (open = !open)}>
		<!-- The wordmark: one thick line with round ends, drawn like a toolpath. The dot is the signal light. -->
		<svg class="wordmark" viewBox={compact ? '0 0 118 112' : WORDMARK_VIEWBOX} role="img" aria-label="Binto">
			<!-- The lit lower edge sits 1px (5.6 units) below the letters. -->
			<path class="light" d={compact ? B : LETTERS} transform="translate(0 5.6)" />
			<path class="ink" d={compact ? B : LETTERS} />
			<circle class="dot" {...WORDMARK_DOT} />
		</svg>
		<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
	</button>
</div>

<style>
	.maker-menu {
		position: relative;
	}
	/* Engraved into the strip: the wordmark a shade darker than the plastic, lit along its
	   lower edge, like the seam under a card's header. Hovering lifts a soft patch
	   around it, so it reads as something to press. */
	.maker {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 34px;
		padding: 0 6px 0 10px;
		border: 0;
		border-radius: 10px;
		background: none;
		box-shadow: none;
		user-select: none;
	}
	.wordmark {
		width: auto;
		height: 20px;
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
	.chevron {
		width: 16px;
		height: 16px;
		fill: none;
		stroke: var(--engrave-ink);
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
		filter: drop-shadow(0 1px 0 var(--engrave-light));
	}
	.maker:hover {
		background: var(--key-hover-top);
		box-shadow: inset 0 1px 0 var(--strip-light);
	}
	/* Pressed, or while its menu is open: sunk into the strip. */
	.maker:active,
	.maker.open {
		transform: none;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.3);
	}

	/* Opens upward from the mark, left edges lined up. */
	.menu {
		position: absolute;
		left: 0;
		bottom: calc(100% + 18px);
		z-index: 5;
		display: grid;
		min-width: 230px;
		padding: 6px;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--surface-raised);
		box-shadow: var(--shadow-float);
	}
	.menu button,
	.menu a {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 10px;
		min-height: 36px;
		padding: 0 12px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: var(--text);
		text-align: left;
		text-decoration: none;
	}
	.menu button:hover,
	.menu a:hover {
		background: var(--surface);
	}
	/* Links that sit in the menu like its buttons. */
	.menu a {
		font-size: 13px;
		font-weight: 500;
	}
	hr {
		margin: 6px 8px;
		border: 0;
		border-top: 1px solid var(--border);
	}
	kbd {
		margin-left: auto;
		padding-left: 16px;
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--text-muted);
	}
</style>

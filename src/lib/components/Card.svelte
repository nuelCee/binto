<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { cardPosition } from '#lib/state/card-position.svelte.ts';
	import type { Snippet } from 'svelte';
	import { hugText } from './hug-text';

	/**
	 * The floating card shown next to whatever's selected on the canvas (a drawer, bin or
	 * cutout): a title, an optional ⋯ menu for rare actions, and the settings below.
	 * A card one level down (a cutout in a bin) gets a back button, and its title centres
	 * between that and the menu, like a navigation bar.
	 * Menu items are plain buttons; clicking one closes the menu.
	 */
	interface Props {
		title: string;
		/**
		 * Go up a level, e.g. from a cutout to its bin; `label` names where it goes. With
		 * `close`, it's a close button instead (the card was opened straight from the canvas).
		 */
		back?: { label: string; onclick: () => void; close?: boolean };
		menu?: Snippet;
		/** Double-click the title to rename what it's for: called with the new name when done. */
		onrename?: (name: string) => void;
		children: Snippet;
	}

	let { title, back, menu, onrename, children }: Props = $props();

	let heading = $state<HTMLHeadingElement>();
	/** The name being typed over the title, while renaming. */
	let renaming = $state<string | null>(null);
	function finishRename() {
		if (renaming === null) return;
		const name = renaming;
		renaming = null;
		if (name.trim() !== title) onrename?.(name);
	}
	function onrenamekey(e: KeyboardEvent) {
		if (e.key === 'Enter') finishRename();
		else if (e.key === 'Escape') {
			e.stopPropagation();
			renaming = null;
		}
	}
	const focusSelect = (input: HTMLInputElement) => {
		input.focus();
		input.select();
	};

	let open = $state(false);
	let wrap = $state<HTMLDivElement>();
	let button = $state<HTMLButtonElement>();
	/** The menu is fixed to the window, so a card that scrolls can't clip it. */
	let at = $state({ top: 0, right: 0 });

	function toggle() {
		if (!open && button) {
			const r = button.getBoundingClientRect();
			at = { top: r.bottom + 6, right: window.innerWidth - r.right };
		}
		open = !open;
	}

	// Drag the card by its header to anywhere on the page; double-click the header to dock it again.
	let move: { dx: number; dy: number; w: number; h: number } | null = null;

	function onheaddown(e: PointerEvent) {
		if (e.button !== 0 || (e.target as Element).closest('button, input, a')) return;
		const slot = (e.currentTarget as HTMLElement).closest<HTMLElement>('.card-slot');
		if (!slot) return;
		const r = slot.getBoundingClientRect();
		move = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		e.preventDefault();
	}

	function onheadmove(e: PointerEvent) {
		if (!move) return;
		cardPosition.manual = cardPosition.clamp(e.clientX - move.dx, e.clientY - move.dy, move.w, move.h);
	}

	function onheadup() {
		move = null;
	}

	// Close the menu on a click outside it, after choosing an item, or on Escape.
	$effect(() => {
		if (!open) return;
		const onpointerdown = (e: PointerEvent) => {
			if (!wrap?.contains(e.target as Node)) open = false;
		};
		const onclick = (e: MouseEvent) => {
			if ((e.target as Element).closest('.menu button')) open = false;
		};
		const onkeydown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				open = false;
				e.stopPropagation();
			}
		};
		window.addEventListener('pointerdown', onpointerdown, true);
		wrap?.addEventListener('click', onclick);
		window.addEventListener('keydown', onkeydown, true);
		return () => {
			window.removeEventListener('pointerdown', onpointerdown, true);
			wrap?.removeEventListener('click', onclick);
			window.removeEventListener('keydown', onkeydown, true);
		};
	});
</script>

<div class="card" role="dialog" aria-label="{title} settings">
	<div
		class="head"
		class:nav={!!back}
		role="toolbar"
		tabindex="-1"
		onpointerdown={onheaddown}
		onpointermove={onheadmove}
		onpointerup={onheadup}
		onpointercancel={onheadup}
		ondblclick={(e) => {
			if ((e.target as Element).closest('button, input')) return;
			// The header holds the pointer while it drags, so whether it was on the title is by where.
			const r = heading?.getBoundingClientRect();
			const onTitle = r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
			if (onrename && onTitle) renaming = title;
			else cardPosition.dock();
		}}
	>
		{#if back}
			<button
				class="back"
				aria-label={back.close ? 'Close' : `Back to ${back.label}`}
				title={back.close ? 'Close' : `Back to ${back.label}`}
				onclick={back.onclick}
			>
				<Icon name={back.close ? 'close' : 'back'} size={18} />
			</button>
		{/if}
		{#if renaming !== null}
			<input class="rename" aria-label="Name" bind:value={renaming} onkeydown={onrenamekey} onblur={finishRename} use:focusSelect {@attach hugText} />
		{:else}
			<h2 bind:this={heading}>{title}</h2>
		{/if}
		{#if menu}
			<div class="menu-wrap" bind:this={wrap}>
				<button bind:this={button} class="more" aria-label="More actions" aria-expanded={open} onclick={toggle}>
					<Icon name="more" size={18} />
				</button>
				{#if open}
					<div class="menu" role="menu" style:top="{at.top}px" style:right="{at.right}px">{@render menu()}</div>
				{/if}
			</div>
		{:else if back}
			<span class="more-space"></span>
		{/if}
	</div>
	{@render children()}
</div>

<style>
	/* Spacing: 16px around the card, 20px between its sections; inside a section, labels
	   and notes sit close (4–8px) to what they belong to. */
	.card {
		display: grid;
		gap: 20px;
		width: 264px;
		padding: 16px;
		border: 1px solid var(--border);
		border-radius: 18px;
		background: var(--surface);
	}
	/* The header: a moulded strip across the top of the card, a little lighter where the
	   light catches it, with a seam below. It's also the handle for dragging the card. */
	.head {
		cursor: grab;
		touch-action: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		min-height: 48px;
		margin: -16px -16px 0;
		padding: 8px 10px 8px 16px;
		border-bottom: 1px solid var(--head-seam);
		border-radius: 17px 17px 0 0;
		background: linear-gradient(var(--surface-raised), var(--surface));
		box-shadow: var(--head-shadow);
	}
	.head:active {
		cursor: grabbing;
	}
	/* Back · title · menu, with the title centred. */
	.head.nav {
		display: grid;
		/* minmax(0, …): a long name being typed stops at the keys instead of stretching the row. */
		grid-template-columns: 28px minmax(0, 1fr) 28px;
		padding-left: 10px;
	}
	.nav h2 {
		text-align: center;
	}
	/* Small domed keys, like the toolbar's: they sink when pressed. */
	.back,
	.more {
		width: 28px;
		min-height: 28px;
		padding: 0;
		border: 1px solid var(--hkey-edge);
		border-radius: 8px;
		background: linear-gradient(var(--hkey-top), var(--hkey-bottom));
		box-shadow: inset 0 1px 0 var(--hkey-light);
		color: var(--text-muted);
	}
	.back {
		justify-self: start;
	}
	.back:hover:not(:disabled),
	.more:hover:not(:disabled),
	.more[aria-expanded='true'] {
		color: var(--text);
	}
	.back:active:not(:disabled),
	.more:active:not(:disabled),
	.more[aria-expanded='true'] {
		transform: none;
		background: var(--hkey-pressed);
		box-shadow: var(--hkey-pressed-shadow);
	}
	/* The title, being renamed: typed in place, the same size, and only as wide as the name
	   (up to the room between the back key and the menu). */
	.rename {
		justify-self: center;
		box-sizing: border-box;
		min-width: 0;
		max-width: 100%;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		text-align: center;
	}
	/* A nameplate, not a headline: the readouts below are the big figures. */
	h2 {
		min-width: 0;
		margin: 0;
		font-size: 14px;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.menu-wrap {
		position: relative;
	}
	.menu {
		position: fixed;
		z-index: 20;
		display: grid;
		min-width: 210px;
		padding: 6px;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--surface-raised);
		box-shadow: var(--shadow-float);
	}
	.menu :global(button) {
		justify-content: flex-start;
		gap: 10px;
		text-align: left;
		border: 0;
		border-radius: 8px;
		background: transparent;
		min-height: 36px;
		padding: 0 12px;
	}
	.menu :global(button:hover:not(:disabled)) {
		background: var(--surface);
	}
	.menu :global(hr) {
		width: 100%;
		margin: 4px 0;
		border: 0;
		border-top: 1px solid var(--border);
	}
</style>

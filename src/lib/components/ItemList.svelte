<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from '#lib/icons/Icon.svelte';
	import type { IconName } from '#lib/icons/icons.ts';
	import type { Vec2 } from '#lib/gridfinity/types.ts';
	import OutlineGlyph from './OutlineGlyph.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';

	/**
	 * A card's list of things with the ways to add one: a printed label with bare icon actions on
	 * its right, over a column of joined keys, one per thing (click to open it). Empty, the ways to
	 * add one are spelled out as the keys instead; once there's one, they shrink to the icons.
	 * With `menu`, they shrink to one + instead, which opens a list of them (for when there are many).
	 * A bin's cutouts, a pegboard's holders.
	 */
	interface Add {
		icon: IconName;
		label: string;
		/** What it does, for the tooltip and screen readers. */
		title: string;
		add: () => void;
		/** Anything else on its keys (e.g. a Getting started target). */
		attrs?: HTMLButtonAttributes & Record<`data-${string}`, string | undefined>;
	}
	interface Item {
		id: string;
		name: string;
		/** Its size or such, printed on the right. */
		detail?: string;
		/** What leads it: a traced tool's outline on a small screen, or an icon. */
		outline?: Vec2[][];
		icon?: IconName;
		open: () => void;
	}
	interface Props {
		label: string;
		/** What the icon actions are, for screen readers. */
		actionsLabel: string;
		adds: readonly Add[];
		items: readonly Item[];
		/** Put the ways to add one in a + menu, rather than an icon each. */
		menu?: boolean;
		/** What the + menu adds, for its tooltip ("Add a holder"): the + already says "add". */
		addTitle?: string;
		/** More bare icon actions, before the add ones (a seam between). */
		tools?: Snippet;
		/** Between the label and the list: progress, or what went wrong. */
		children?: Snippet;
	}

	let { label, actionsLabel, adds, items, menu = false, addTitle = 'Add', tools, children }: Props = $props();

	// The + menu, fixed to the window (as a card's ⋯ menu is) so a card that scrolls can't clip it.
	let open = $state(false);
	let wrap = $state<HTMLDivElement>();
	let at = $state({ top: 0, right: 0 });
	function toggle(e: MouseEvent) {
		if (!open) {
			const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
			at = { top: r.bottom + 6, right: window.innerWidth - r.right };
		}
		open = !open;
	}
	function choose(add: () => void) {
		open = false;
		add();
	}
	// A click anywhere else, or Escape, puts it away.
	$effect(() => {
		if (!open) return;
		const onpointerdown = (e: PointerEvent) => {
			if (!wrap?.contains(e.target as Node)) open = false;
		};
		const onkeydown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				open = false;
				e.stopPropagation();
			}
		};
		window.addEventListener('pointerdown', onpointerdown);
		window.addEventListener('keydown', onkeydown, true);
		return () => {
			window.removeEventListener('pointerdown', onpointerdown);
			window.removeEventListener('keydown', onkeydown, true);
		};
	});
</script>

<div class="group">
	<div class="head">
		<span class="label-print">{label}</span>
		<div class="add" role="group" aria-label={actionsLabel}>
			{@render tools?.()}
			{#if items.length}
				{#if tools}<span class="seam" aria-hidden="true"></span>{/if}
				{#if menu}
					<div class="menu-wrap" bind:this={wrap}>
						<button onclick={toggle} aria-label={addTitle} aria-haspopup="menu" aria-expanded={open} use:tip={() => (open ? null : { title: addTitle })}>
							<Icon name="plus" size={18} />
						</button>
						{#if open}
							<div class="menu" role="menu" style:top="{at.top}px" style:right="{at.right}px">
								{#each adds as a (a.label)}
									<button {...a.attrs} role="menuitem" title={a.title} onclick={() => choose(a.add)}><Icon name={a.icon} />{a.label}</button>
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					{#each adds as a (a.label)}
						<!-- Bare icons, so each says what it adds as the toolbar's keys do. -->
						<button {...a.attrs} onclick={a.add} aria-label={a.title} use:tip={() => ({ title: a.title })}><Icon name={a.icon} size={18} /></button>
					{/each}
				{/if}
			{/if}
		</div>
	</div>
	{@render children?.()}
	<ul class="list">
		{#if items.length}
			{#each items as item (item.id)}
				<li>
					<button onclick={item.open}>
						{#if item.outline?.length}
							<span class="lead-shape"><OutlineGlyph outline={item.outline} /></span>
						{:else if item.icon}
							<span class="lead-shape icon"><Icon name={item.icon} size={14} /></span>
						{/if}
						<span class="name" title={item.name}>{item.name}</span>
						{#if item.detail}<span class="readout">{item.detail}</span>{/if}
						<span class="go"><Icon name="forward" size={14} /></span>
					</button>
				</li>
			{/each}
		{:else}
			{#each adds as a (a.label)}
				<li>
					<button {...a.attrs} onclick={a.add} title={a.title}>
						<span class="lead"><Icon name={a.icon} /></span>
						<span class="name">{a.label}</span>
						<span class="go"><Icon name="plus" size={14} /></span>
					</button>
				</li>
			{/each}
		{/if}
	</ul>
</div>

<style>
	/* Its label close to its list. */
	.group {
		display: grid;
		gap: 8px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	/* Bare icon actions: no fill, border or padding, just the mark. */
	.add {
		display: flex;
		gap: 6px;
		/* Line the last icon's mark up with the list's right edge. */
		margin-right: -3px;
	}
	.add :global(button) {
		width: 24px;
		height: 24px;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-muted);
	}
	.add :global(button:hover:not(:disabled)) {
		background: none;
		color: var(--accent);
	}
	/* The + menu's list: like a card's ⋯ menu. */
	.add .menu {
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
	.add .menu button {
		width: auto;
		height: auto;
		min-height: 36px;
		justify-content: flex-start;
		gap: 10px;
		padding: 0 12px;
		border-radius: 8px;
		color: var(--text);
		text-align: left;
	}
	.add .menu button:hover:not(:disabled) {
		background: var(--surface);
		color: var(--text);
	}
	/* Between the other actions and the add ones. */
	.add .seam {
		align-self: center;
		width: 1px;
		height: 14px;
		background: var(--border);
	}
	/* Joined rows, like the key rows: one rounded block split by seams. */
	.list {
		display: grid;
		/* As wide as the card, whatever's in a row: a long name is cut short, not the row's end. */
		grid-template-columns: minmax(0, 1fr);
		gap: 1px;
		margin: 0;
		padding: 0;
		list-style: none;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: var(--key-seam);
		overflow: hidden;
	}
	/* A column of joined keys, like the canvas toolbar's. */
	.list button {
		width: 100%;
		justify-content: flex-start;
		gap: 8px;
		min-height: 38px;
		padding: 0 10px 0 12px;
		border: 0;
		border-radius: 0;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		font-weight: 400;
		text-align: left;
	}
	.list button:hover:not(:disabled) {
		background: linear-gradient(var(--key-hover-top), var(--key-hover-bottom));
	}
	.list button:active:not(:disabled) {
		transform: none;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.25);
	}
	/* One line, however long the name: the rest is cut short. */
	.list .name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.list .readout {
		font-size: 12px;
		color: var(--text-muted);
	}
	.list .lead {
		display: inline-flex;
		color: var(--text-muted);
	}
	/* A thing's shape: a traced tool's on a small screen; others, their icon on one. */
	.list .lead-shape {
		display: block;
		margin-left: -4px;
	}
	.list .lead-shape.icon {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 6px;
		background: var(--screen);
		box-shadow: var(--screen-inset);
		color: var(--screen-muted);
	}
	.list .go {
		display: inline-flex;
		color: var(--text-muted);
	}
	.list button:hover .go {
		color: var(--accent);
	}
</style>

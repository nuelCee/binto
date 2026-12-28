<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import type { IconName } from '#lib/icons/icons.ts';
	import type { Snippet } from 'svelte';

	/**
	 * An Add key and what it can add: the toolbar's (a drawer or a pegboard, each with its own key
	 * to add it straight away), or a pegboard's (a bin, or a holder from a photo). The key itself is
	 * the caller's (`trigger`), so it looks like the keys round it; the menu opens upward from it.
	 */
	interface Item {
		icon: IconName;
		label: string;
		/** Its keyboard shortcut, shown on the right. */
		key?: string;
		action: () => void;
	}
	interface Props {
		items: Item[];
		label?: string;
		trigger: Snippet<[{ open: boolean; toggle: () => void }]>;
	}

	let { items, label = 'Add', trigger }: Props = $props();

	let open = $state(false);
	let root: HTMLDivElement;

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
<div class="add-menu" bind:this={root} {onkeydown}>
	{#if open}
		<div class="menu" role="menu" aria-label={label}>
			{#each items as item (item.label)}
				<button role="menuitem" onclick={() => choose(item.action)}><Icon name={item.icon} />{item.label}{#if item.key}<kbd>{item.key}</kbd>{/if}</button>
			{/each}
		</div>
	{/if}
	{@render trigger({ open, toggle: () => (open = !open) })}
</div>

<style>
	.add-menu {
		position: relative;
		display: flex;
	}
	/* Opens upward, centred over the key. */
	.menu {
		position: absolute;
		left: 50%;
		transform: translateX(-50%);
		bottom: calc(100% + 18px);
		z-index: 5;
		display: grid;
		min-width: 190px;
		padding: 6px;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--surface-raised);
		box-shadow: var(--shadow-float);
	}
	.menu button {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 10px;
		min-height: 36px;
		padding: 0 12px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		box-shadow: none;
		color: var(--text);
		text-align: left;
	}
	.menu button:hover {
		background: var(--surface);
	}
	kbd {
		margin-left: auto;
		padding-left: 16px;
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--text-muted);
	}
</style>

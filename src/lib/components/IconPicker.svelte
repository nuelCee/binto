<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { BIN_ICONS, binIcon } from '#lib/icons/binIcons.ts';
	import { BIN_LABEL } from '#lib/gridfinity/spec.ts';

	/**
	 * The icon slot at the start of a bin's label field: it shows the icon engraved beside the
	 * name (or offers one), and pressing it pops out a menu of Binto's icons. Like the card's ⋯
	 * menu, the menu is fixed to the window so a scrolling card can't clip it, and it closes on
	 * a pick, a click outside, or Escape.
	 */
	let { icon, onpick }: { icon: string | undefined; onpick: (icon: string | null) => void } = $props();

	let open = $state(false);
	let wrap = $state<HTMLDivElement>();
	let button = $state<HTMLButtonElement>();
	let at = $state({ top: 0, left: 0 });
	const current = $derived(binIcon(icon));

	function toggle() {
		if (!open && button) {
			const r = button.getBoundingClientRect();
			at = { top: r.bottom + 8, left: r.left - 6 };
		}
		open = !open;
	}

	function pick(name: string | null) {
		onpick(name);
		open = false;
		button?.focus();
	}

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
		window.addEventListener('pointerdown', onpointerdown, true);
		window.addEventListener('keydown', onkeydown, true);
		return () => {
			window.removeEventListener('pointerdown', onpointerdown, true);
			window.removeEventListener('keydown', onkeydown, true);
		};
	});
</script>

<div class="slot-wrap" bind:this={wrap}>
	<button
		bind:this={button}
		class="slot"
		class:empty={!current}
		class:open
		aria-label={current ? `Icon: ${current.title}` : 'Add an icon'}
		use:tip={() => (open ? null : { title: current ? current.title : 'Add an icon' })}
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={toggle}
	>
		{#if current}
			{@render glyph(current.d)}
		{:else}
			<Icon name="plus" size={16} />
		{/if}
	</button>

	{#if open}
		<div class="menu" role="menu" style:top="{at.top}px" style:left="{at.left}px">
			<div class="grid">
				{#each BIN_ICONS as i (i.name)}
					<button role="menuitem" title={i.title} aria-label={i.title} class:on={icon === i.name} onclick={() => pick(i.name)}>
						{@render glyph(i.d)}
					</button>
				{/each}
			</div>
			{#if current}
				<hr />
				<button class="remove" role="menuitem" onclick={() => pick(null)}><Icon name="close" />Remove icon</button>
			{/if}
		</div>
	{/if}
</div>

<!-- Drawn with the engraving's line weight, so what's picked is what's printed. -->
{#snippet glyph(d: string)}
	<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path {d} stroke-width={BIN_LABEL.iconStroke} /></svg>
{/snippet}

<style>
	.slot-wrap {
		display: flex;
	}
	/* A small key at the start of the field: the icon itself, or a faint + in a dashed outline. */
	.slot {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		min-height: 0;
		padding: 0;
		border: 1px solid transparent;
		border-radius: 7px;
		background: none;
		box-shadow: none;
		color: var(--text);
	}
	.slot.empty {
		border: 1px dashed var(--border-strong);
		color: var(--text-muted);
	}
	.slot:hover:not(:disabled),
	.slot.open {
		background: var(--surface);
		color: var(--text);
		transform: none;
	}
	.slot.open {
		border: 1px solid var(--accent);
	}
	.glyph {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.menu {
		position: fixed;
		z-index: 20;
		display: grid;
		gap: 4px;
		padding: 6px;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--surface-raised);
		box-shadow: var(--shadow-float);
	}
	/* Scrolls once the set grows. */
	.grid {
		display: grid;
		grid-template-columns: repeat(6, 36px);
		gap: 2px;
		max-height: 240px;
		overflow-y: auto;
	}
	.grid button {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		min-height: 0;
		padding: 0;
		border: 0;
		border-radius: 8px;
		background: none;
		box-shadow: none;
		color: var(--text-muted);
	}
	.grid button:hover:not(:disabled) {
		background: var(--surface);
		color: var(--text);
	}
	.grid button.on {
		color: var(--accent);
	}
	.menu hr {
		width: 100%;
		margin: 2px 0;
		border: 0;
		border-top: 1px solid var(--border);
	}
	.remove {
		justify-content: flex-start;
		gap: 10px;
		min-height: 36px;
		padding: 0 10px;
		border: 0;
		border-radius: 8px;
		background: none;
		box-shadow: none;
		color: var(--text-muted);
	}
	.remove:hover:not(:disabled) {
		background: var(--surface);
		color: var(--text);
	}
</style>

<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { untrack } from 'svelte';
	import { printFitTest } from '#lib/export/print.ts';
	import type { Cutout } from '#lib/gridfinity/types.ts';
	import NumberField from './NumberField.svelte';

	/** The fit test page of a traced tool's card: tick the gaps to print, then try the tool in each. */
	let { cutout }: { cutout: Cutout } = $props();

	const NAMES = ['Tighter', 'Current', 'Looser'];

	/** Three gaps around the current clearance, starting from it when the page opens. */
	const start = untrack(() => cutout.clearance ?? 1);
	const initial = [Math.max(0.1, start - 0.25), start, start + 0.25].map((g) => Math.round(g * 100) / 100);
	let gaps = $state([...initial]);
	/** Which gaps go on the print; all three to start with. */
	let picked = $state([true, true, true]);
	const chosen = $derived(gaps.filter((_, i) => picked[i]));
	let printing = $state(false);

	async function print() {
		printing = true;
		try {
			await printFitTest($state.snapshot(cutout), [...new Set(chosen)]);
		} finally {
			printing = false;
		}
	}
</script>

<p class="note">Thin plates, quick to print. Try the tool in each, then set the clearance to the one that fits best.</p>

<div class="gaps">
	{#each gaps as _, i (i)}
		<div class="gap">
			<input type="checkbox" aria-label="Print the {NAMES[i].toLowerCase()} gap" bind:checked={picked[i]} />
			<NumberField label={NAMES[i]} unit="mm" reset={initial[i]} min={0} max={5} step={0.05} bind:value={gaps[i]} />
		</div>
	{/each}
</div>

<button class="primary" onclick={print} disabled={printing || chosen.length === 0}>
	<Icon name="print" />{printing ? 'Opening…' : chosen.length === 1 ? 'Print 1 plate' : `Print ${chosen.length} plates`}
</button>

<style>
	.note {
		margin: 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--text-muted);
	}
	.gaps {
		display: grid;
		gap: 14px;
	}
	/* One gap per row: a tick box, then its figure. */
	.gap {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: end;
		gap: 14px;
	}
	/* A small recessed window, like the Print panel's; ticked, it shows the signal light. */
	input[type='checkbox'] {
		appearance: none;
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		margin: 0 0 8px;
		border-radius: 5px;
		background: var(--display);
		box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.55);
		cursor: pointer;
	}
	input[type='checkbox']::after {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 6px var(--accent);
		opacity: 0;
	}
	input[type='checkbox']:checked::after {
		opacity: 1;
	}
	/* Unticked gaps fade back. */
	.gap:has(input:not(:checked)) :global(.field) {
		opacity: 0.45;
	}
</style>

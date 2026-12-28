<script lang="ts">
	import { hasModelFile } from '#lib/geometry/client.ts';
	import Icon from '#lib/icons/Icon.svelte';
	import { QUARTER } from '#lib/models/turn.ts';
	import type { ImportedModel, Turn } from '#lib/models/types.ts';
	import { stlImport } from '#lib/state/import-stl.svelte.ts';
	import { tip } from '#lib/state/tips.svelte.ts';

	/**
	 * What an imported model's card holds, as a drawer's bin or on a pegboard: its size, and
	 * turning it a quarter at a time. Pasted from another browser, its file is asked for again.
	 */
	let { model, use, turn }: { model: ImportedModel; use: 'bin' | 'holder'; turn: (by: Turn) => void } = $props();

	let here = $state(true);
	$effect(() => {
		let current = true;
		hasModelFile(model.id).then((yes) => current && (here = yes));
		return () => (current = false);
	});

	// One key for each way a thing can turn, so any way round is a press or two off.
	const TURNS = [
		{ icon: 'spin', label: 'Spin', title: 'Spin it to its next side', by: QUARTER.floor },
		{ icon: 'tip-over', label: 'Tip', title: 'Tip it forward', by: QUARTER.tip },
		{ icon: 'rotate', label: 'Roll', title: 'Roll it over sideways', by: QUARTER.board }
	] as const;

	const mm = (v: number) => Math.round(v * 10) / 10;
</script>

<div class="legend-row">
	<span class="legend">Size, mm</span>
	<span class="readout">{model.size.map(mm).join(' × ')}</span>
</div>
{#if here}
	<div class="turns" role="group" aria-label="Turn it a quarter">
		{#each TURNS as { icon, label, title, by } (label)}
			<button class="key" {title} disabled={stlImport.busy} onclick={() => turn(by)}><Icon name={icon} />{label}</button>
		{/each}
	</div>
{:else}
	<button
		class="key"
		disabled={stlImport.busy}
		onclick={() => stlImport.pickAgain(model, use)}
		use:tip={() => ({ title: 'Its STL isn’t in this browser', body: `Add ${model.name} again to see and print it.` })}
	>
		<Icon name="model" />Add the STL again
	</button>
{/if}

<style>
	.legend-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}
	.readout {
		font-size: 13px;
	}
	/* Three keys share the card's width, whatever their words need. */
	.turns {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 6px;
	}
	.turns button {
		gap: 5px;
		padding-inline: 4px;
	}
</style>

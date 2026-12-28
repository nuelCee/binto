<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import type { Bin } from '#lib/gridfinity/types.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import Card from './Card.svelte';
	import { parseLength } from '#lib/units.ts';

	/**
	 * Cutouts picked together in a bin: lined up with each other, tidied into rows and columns
	 * spaced evenly across the bin (or as far apart as typed), or put in the middle of the bin.
	 */
	let { bin }: { bin: Bin } = $props();

	const ACROSS = [
		{ how: 'left', icon: 'align-left', title: 'Align left edges' },
		{ how: 'centre', icon: 'align-centre', title: 'Align centres' },
		{ how: 'right', icon: 'align-right', title: 'Align right edges' }
	] as const;
	const DOWN = [
		{ how: 'top', icon: 'align-top', title: 'Align top edges' },
		{ how: 'middle', icon: 'align-middle', title: 'Align middles' },
		{ how: 'bottom', icon: 'align-bottom', title: 'Align bottom edges' }
	] as const;

	const grid = $derived(editor.cutoutGrid);
	const shown = (v: number) => Math.max(0, Math.round(v * 10) / 10);
	const GAPS = [
		{ axis: 'x', icon: 'gap-across', even: 'even-across', name: 'Gap across' },
		{ axis: 'y', icon: 'gap-down', even: 'even-down', name: 'Gap down' }
	] as const;

	/** What a gap field reads: Auto while they're spaced evenly across the bin, else the gap. */
	const reads = (axis: 'x' | 'y') => (grid?.auto[axis] ? 'Auto' : String(shown(grid?.gaps[axis] ?? 0)));

	/** A gap typed in: "auto", or any length (in mm), kept to what fits in the bin; anything else, put back. */
	function typeGap(input: HTMLInputElement, axis: 'x' | 'y') {
		const text = input.value.trim().toLowerCase();
		const v = parseLength(text);
		if (text === 'auto') editor.tidyCutouts({ [axis]: 'auto' });
		else if (v !== null && grid) editor.tidyCutouts({ [axis]: Math.min(Math.max(0, v), grid.most[axis]) });
		input.value = reads(axis);
	}

	/**
	 * Drag a gap's glyph left or right to change it, as in Figma: half a millimetre every 2 px,
	 * live, kept to what fits; the whole drag undoes in one step.
	 */
	function scrub(e: PointerEvent, axis: 'x' | 'y') {
		if (!grid || e.button !== 0) return;
		e.preventDefault();
		const el = e.currentTarget as HTMLElement;
		el.setPointerCapture(e.pointerId);
		const [start, from, most] = [e.clientX, grid.gaps[axis], grid.most[axis]];
		let first = true;
		const move = (m: PointerEvent) => {
			const v = Math.min(most, Math.max(0, Math.round((from + (m.clientX - start) / 4) * 2) / 2));
			if (!first && v === shown(editor.cutoutGrid?.gaps[axis] ?? v)) return;
			editor.tidyCutouts({ [axis]: v }, { undoable: first });
			first = false;
		};
		const up = () => {
			el.removeEventListener('pointermove', move);
			el.removeEventListener('pointerup', up);
			el.removeEventListener('pointercancel', up);
		};
		el.addEventListener('pointermove', move);
		el.addEventListener('pointerup', up);
		el.addEventListener('pointercancel', up);
	}
</script>

<Card title="{editor.cutoutPicks.length} cutouts" back={{ label: '', onclick: () => editor.select(null), close: true }}>
	{#snippet menu()}
		<button class="danger" onclick={() => editor.removeCutoutPicks()}><Icon name="trash" />Delete cutouts</button>
	{/snippet}
	<div class="legend-field">
		<span class="legend" id="align-legend">Align</span>
		<div class="rows" role="group" aria-labelledby="align-legend">
			{#each [ACROSS, DOWN] as row, r (r)}
				<div class="segmented">
					{#each row as a (a.how)}
						<button aria-label={a.title} use:tip={() => ({ title: a.title })} onclick={() => editor.alignCutouts(a.how)}>
							<Icon name={a.icon} size={18} />
						</button>
					{/each}
				</div>
			{/each}
		</div>
		<div class="segmented actions">
			<button use:tip={() => ({ title: 'Tidy up', body: 'In neat rows and columns, spaced evenly across the bin.' })} onclick={() => editor.tidyCutouts()}>
				<Icon name="tidy" size={16} />Tidy up
			</button>
			<button onclick={() => editor.alignCutouts('bin')}><Icon name="centre-in" size={16} />Centre in bin</button>
		</div>
	</div>
	{#if grid && (grid.cols > 1 || grid.rows > 1)}
		<div class="legend-field">
			<span class="legend">Gap</span>
			<!-- Only the ways there's a gap: a single row has none down, a single column none across. -->
			{#each GAPS.filter((g) => (g.axis === 'x' ? grid.cols : grid.rows) > 1) as g (g.axis)}
				{@const auto = grid.auto[g.axis]}
				<div class="gap-field" class:auto>
					<span class="lead" role="slider" tabindex="-1" aria-label="{g.name}: drag to change" aria-valuenow={shown(grid.gaps[g.axis])} onpointerdown={(e) => scrub(e, g.axis)}
						><Icon name={g.icon} size={16} /></span
					>
					<input
						aria-label={g.name}
						value={reads(g.axis)}
						onfocus={(e) => e.currentTarget.select()}
						onkeydown={(e) => {
							if (e.key === 'Enter') e.currentTarget.blur();
							else if (e.key === 'Escape') {
								e.currentTarget.value = reads(g.axis);
								e.currentTarget.blur();
							}
						}}
						onchange={(e) => typeGap(e.currentTarget, g.axis)}
					/>
					{#if !auto}<span class="unit">mm</span>{/if}
					<button
						class="auto"
						aria-label="Auto"
						aria-pressed={auto}
						use:tip={() => ({ title: 'Auto', body: 'Spaced evenly across the bin.' })}
						onclick={() => auto || editor.tidyCutouts({ [g.axis]: 'auto' })}><Icon name={g.even} size={16} /></button
					>
				</div>
			{/each}
		</div>
	{/if}
</Card>

<style>
	.rows {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.rows .segmented button {
		height: 34px;
		min-width: 0;
		padding: 0;
	}
	/* The longer name gets the room it needs. */
	.actions {
		grid-template-columns: 1fr 1.35fr;
	}
	.actions button {
		height: 38px;
		gap: 8px;
		padding-inline: 10px;
		white-space: nowrap;
		font-weight: 400;
	}
	/* A boxed gap: what it spaces, the figure, and Auto at its end. */
	.gap-field {
		display: flex;
		align-items: center;
		height: 38px;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: var(--input);
		overflow: hidden;
	}
	.gap-field:focus-within {
		border-color: var(--accent);
	}
	/* Drag it to change the gap. */
	.gap-field .lead {
		display: grid;
		place-items: center;
		width: 38px;
		height: 100%;
		color: var(--text-muted);
		cursor: ew-resize;
		touch-action: none;
	}
	.gap-field .lead:hover {
		color: var(--text);
	}
	.gap-field input {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text);
		caret-color: var(--accent);
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		font-size: 14px;
		outline: none;
	}
	.gap-field .unit {
		margin-right: 8px;
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--text-muted);
	}
	/* Auto: a quiet key at the field's end, lit while spaced evenly. */
	.gap-field .auto {
		display: grid;
		place-items: center;
		width: 34px;
		height: 100%;
		min-height: 0;
		padding: 0;
		border: 0;
		border-left: 1px solid var(--key-seam);
		border-radius: 0;
		background: none;
		box-shadow: none;
		color: var(--text-muted);
	}
	.gap-field .auto:hover {
		background: var(--key-hover-top);
		color: var(--text);
	}
	.gap-field .auto[aria-pressed='true'] {
		color: var(--accent);
		background: none;
		cursor: default;
	}
</style>

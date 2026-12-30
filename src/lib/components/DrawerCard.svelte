<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { exportBaseplateStl, exportLayout3mf } from '#lib/export/actions.ts';
	import { printDrawer } from '#lib/export/print.ts';
	import type { CornerStyle, PlacedDrawer } from '#lib/gridfinity/types.ts';
	import { HEIGHT_UNIT } from '#lib/gridfinity/spec.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';
	import BaseplateFitTest from './BaseplateFitTest.svelte';
	import Card from './Card.svelte';
	import NumberField from './NumberField.svelte';

	/**
	 * The selected drawer's settings. Only what you change often is visible; rare
	 * actions live in the ⋯ menu, and what the canvas already shows (name, size) is
	 * edited there.
	 */
	let { drawer = $bindable() }: { drawer: PlacedDrawer } = $props();

	/** Bin sizes used to fill empty space, largest first. */
	const FILL_SIZES: [number, number][] = [[2, 2], [2, 1], [1, 2]];

	let busy = $state<string | null>(null);
	/** The card's own page, or the baseplate fit test's; back to its own for another drawer. */
	let page = $state<'main' | 'fit'>('main');
	$effect(() => {
		void drawer.id;
		page = 'main';
	});

	// The card only shows for the active drawer, so the editor's grid is this drawer's.
	const grid = $derived(editor.grid);
	const fileName = $derived(drawer.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'drawer');
	const empty = $derived(drawer.bins.length === 0);

	async function run(label: string, task: () => Promise<void>) {
		busy = label;
		try {
			await task();
		} finally {
			busy = null;
		}
	}

	function setCorners(corners: CornerStyle) {
		if ((drawer.corners ?? 'default') === corners) return;
		editor.checkpoint();
		drawer.corners = corners;
	}
</script>

{#if page === 'fit'}
	<Card title="Baseplate fit test" back={{ label: drawer.name, onclick: () => (page = 'main') }}>
		<BaseplateFitTest {drawer} name={fileName} />
	</Card>
{:else}
<Card title={drawer.name}>
	{#snippet menu()}
		<button onclick={() => editor.autoFill(FILL_SIZES)}><Icon name="bin" />Fill empty space with bins</button>
		<button disabled={busy !== null} onclick={() => run('3mf', () => exportLayout3mf($state.snapshot(drawer), fileName))}>
			<Icon name="download" />Export 3MF
		</button>
		<button disabled={busy !== null} onclick={() => run('plate', () => exportBaseplateStl($state.snapshot(drawer)))}>
			<Icon name="baseplate" />Download baseplate STL
		</button>
		<button onclick={() => editor.duplicateDrawer(drawer.id)}><Icon name="duplicate" />Duplicate drawer</button>
		<hr />
		<button class="danger" disabled={empty} onclick={() => editor.clear()}><Icon name="close" />Remove all bins</button>
		<button
			class="danger"
			disabled={editor.project.drawers.length <= 1}
			title={editor.project.drawers.length <= 1 ? 'The canvas keeps at least one drawer' : undefined}
			onclick={() => editor.removeDrawer(drawer.id)}
		>
			<Icon name="trash" />Delete drawer
		</button>
	{/snippet}

	<div class="row">
		<!-- Getting started points here once the width and depth are set; leaving the field counts as setting it. -->
		<div data-onboard="height" onfocusout={() => onboarding.confirmHeight()}>
			<NumberField label="Height" unit="mm" reset={60} min={7} max={500} bind:value={drawer.drawer.height} />
		</div>
		<!-- Plain baseplate kept round the grid; the grid stays centred in what's left. -->
		<NumberField
			label="Padding"
			unit="mm"
			reset={0}
			min={0}
			max={Math.floor(Math.min(drawer.drawer.width, drawer.drawer.depth) / 2)}
			step={1}
			bind:value={() => drawer.drawer.padding ?? 0, (v) => (drawer.drawer.padding = v || undefined)}
		/>
	</div>

	<!-- Rounded: solid bins without a stacking lip get soft corners, and the baseplate follows them. -->
	<div class="legend-field">
		<span class="legend" id="drawer-corners-{drawer.id}">Corners</span>
		<div class="segmented" role="radiogroup" aria-labelledby="drawer-corners-{drawer.id}">
			<button role="radio" aria-checked={drawer.corners !== 'rounded'} onclick={() => setCorners('default')}>Default</button>
			<button role="radio" aria-checked={drawer.corners === 'rounded'} onclick={() => setCorners('rounded')}>Rounded</button>
		</div>
	</div>
	<!-- Magnets hold the bins down: holes for them under every bin, and in the baseplate to match. -->
	<div class="legend-field">
		<span class="legend" id="drawer-magnets-{drawer.id}">Magnets</span>
		<div class="segmented" role="radiogroup" aria-labelledby="drawer-magnets-{drawer.id}">
			<button role="radio" aria-checked={!drawer.drawer.magnets} onclick={() => editor.setMagnets(false)}>None</button>
			<button role="radio" aria-checked={!!drawer.drawer.magnets} title="Holes for 6×2 mm magnets under every bin and in the baseplate" onclick={() => editor.setMagnets(true)}>6×2 mm</button>
		</div>
	</div>
	<p class="note readout">{grid.cols} × {grid.rows} grid · bins up to {grid.maxHeightUnits * HEIGHT_UNIT} mm</p>

	{#if editor.invalidBins.length}
		<div class="warning">
			<p>{editor.invalidBins.length} bin{editor.invalidBins.length === 1 ? ' doesn’t' : 's don’t'} fit: outside the drawer, too tall, or stacked with nothing to stand on.</p>
			<button class="key" onclick={() => editor.removeInvalidBins()}>Remove them</button>
		</div>
	{/if}

	<button class="key page-link" onclick={() => (page = 'fit')}>
		<span>Baseplate fit test</span>
		<span class="go"><Icon name="forward" size={14} /></span>
	</button>

	<div class="actions">
		<button
			class="primary"
			disabled={busy !== null}
			title="Opens the baseplate (cut to fit your printer) and every bin in Bambu Studio, on as many plates as needed"
			onclick={() => run('print', () => printDrawer($state.snapshot(drawer), fileName))}
		>
			<Icon name="print" />{busy === 'print' ? 'Preparing plates…' : busy ? 'Exporting…' : 'Print drawer'}
		</button>
	</div>
</Card>
{/if}

<style>
	/* Height and padding, side by side. */
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px 20px;
	}
	/* Belongs to the height above it. */
	.note {
		margin: -14px 0 0;
		font-size: 11px;
		color: var(--text-muted);
	}
	.warning {
		display: grid;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--danger-soft);
	}
	.warning p {
		margin: 0;
		font-size: 13px;
	}
	.actions {
		display: grid;
		gap: 8px;
	}
	/* Opens a page of its own, as on a cutout's card. */
	.page-link {
		justify-content: space-between;
		min-height: 38px;
		padding: 0 10px 0 12px;
		font-weight: 400;
	}
	.page-link .go {
		display: inline-flex;
		color: var(--text-muted);
	}
	.page-link:hover .go {
		color: var(--accent);
	}
</style>

<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { printPegboard } from '#lib/export/print.ts';
	import { holderName } from '#lib/pegboard/bin.ts';
	import { BOARD_SIZES } from '#lib/pegboard/skadis.ts';
	import type { PlacedPegboard } from '#lib/pegboard/types.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { markPhotoAdded, photoAdded, photoTips } from '#lib/state/photo-tips.svelte.ts';
	import { tip } from '#lib/state/tips.svelte.ts';
	import TraceStatus from './TraceStatus.svelte';
	import { warmUp } from '#lib/trace/client.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import { stlImport } from '#lib/state/import-stl.svelte.ts';
	import Card from './Card.svelte';
	import ItemList from './ItemList.svelte';

	/** The selected pegboard's settings: which IKEA board it is, and what's on it. */
	let { board = $bindable() }: { board: PlacedPegboard } = $props();

	function setSize({ width, height }: { width: number; height: number }) {
		if (board.width === width && board.height === height) return;
		editor.checkpoint();
		board.width = width;
		board.height = height;
	}

	// A holder from a photo, as a bin's card adds a tool: until a photo has been added for the first
	// time, the guide comes before the file picker. The photo traces here, then it's shaped on the canvas.
	let photoInput = $state<HTMLInputElement>();
	const pickPhoto = () => (warmUp(true), photoInput?.click());
	function fromPhoto() {
		if (photoAdded()) pickPhoto();
		else photoTips.show(pickPhoto);
	}
	/** A photo being traced for this board, or why it failed. */
	const adding = $derived(holderEdit.adding?.boardId === board.id ? holderEdit.adding : null);

	// Everything on it, on as many plates as it takes, as a drawer prints from its card.
	let printing = $state(false);
	async function print() {
		printing = true;
		try {
			const name = board.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'pegboard';
			await printPegboard({ name: board.name, holders: $state.snapshot(board.holders) }, name);
		} finally {
			printing = false;
		}
	}
</script>

<!-- A photo being traced takes the card over, as the card it will be edited in. -->
{#if adding && !adding.error}
	<Card title="Edit holder" back={{ label: 'Close', onclick: () => holderEdit.cancelAdd(), close: true }}>
		<TraceStatus oncancel={() => holderEdit.cancelAdd()} />
	</Card>
{:else}
<Card title={board.name}>
	{#snippet menu()}
		<button class="danger" onclick={() => editor.removePegboard(board.id)}><Icon name="trash" />Delete pegboard</button>
	{/snippet}

	<div class="legend-field">
		<!-- The size on the left; which board it is, out at the right. -->
		<div class="legend-row">
			<span class="legend" id="board-size-{board.id}">Width, cm</span>
			<span class="legend">IKEA Skådis</span>
		</div>
		<div class="segmented" role="radiogroup" aria-labelledby="board-size-{board.id}">
			{#each BOARD_SIZES as size (size.width)}
				<button
					role="radio"
					aria-checked={board.width === size.width && board.height === size.height}
					aria-label="{size.width / 10} × {size.height / 10} cm"
					onclick={() => setSize(size)}
				>
					{size.width / 10}
				</button>
			{/each}
		</div>
	</div>
	<!-- What hangs on it, like a bin's cutouts: bins, and holders shaped round a tool from a photo. -->
	<ItemList
		label="Holders"
		actionsLabel="Holder actions"
		menu
		addTitle="Add a holder"
		adds={[
			{ icon: 'wall-bin', label: 'Bin', title: 'Add a bin', add: () => editor.addPegBin(board.id) },
			{ icon: 'rack', label: 'Tool rack', title: 'Add a rack with slots for screwdrivers and the like', add: () => editor.addPegRack(board.id) },
			{ icon: 'hook', label: 'Hook', title: 'Add a single hook for headphones, cables and the like', add: () => editor.addPegHook(board.id) },
			{ icon: 'camera', label: 'Holder from photo', title: 'Shape a holder round a tool from a photo', add: fromPhoto, attrs: { onpointerenter: () => warmUp() } },
			{ icon: 'model', label: 'Import STL or STEP', title: 'Hang a holder you have as an STL or STEP file', add: () => stlImport.pick(board.id) }
		]}
		items={board.holders.map((h) => ({
			id: h.id,
			name: holderName(board.holders, h),
			detail: h.bin
				? `${Math.round(h.bin.width)}×${h.bin.depth}×${h.bin.height}`
				: h.rack
					? `${h.rack.holes.length} ${h.rack.holes.length === 1 ? 'slot' : 'slots'}`
					: h.hanger
						? `${h.hanger.reach} mm`
						: h.model
							? h.model.size.map(Math.round).join('×')
							: `${h.boxes.length} ${h.boxes.length === 1 ? 'piece' : 'pieces'}`,
			...(h.outline.length ? { outline: h.outline.map((poly) => poly.map(([x, z]): [number, number] => [x, -z])) } : { icon: h.rack ? ('rack' as const) : h.hanger ? ('hook' as const) : h.model ? ('model' as const) : ('wall-bin' as const) }),
			open: () => editor.selectHolder(board.id, h.id)
		}))}
	>
		<!-- How to photograph a tool, before the way to add one. -->
		{#snippet tools()}
			<button
				onclick={() => photoTips.show(pickPhoto)}
				aria-label="How to get a clean trace"
				use:tip={() => ({ title: 'How to get a clean trace', body: 'Print the calibration sheet, take the photo, add it to Binto.' })}
			>
				<Icon name="info" size={18} />
			</button>
		{/snippet}
		{#if adding?.error}
			<div class="failed" role="alert">
				<p>{adding.error}</p>
				<button class="key" onclick={() => photoTips.show(pickPhoto, adding.error)}><Icon name="info" />How to get a clean trace</button>
				<button class="key" onclick={pickPhoto}><Icon name="camera" />Try another photo</button>
			</div>
		{/if}
	</ItemList>
	<input
		bind:this={photoInput}
		type="file"
		accept="image/*,.heic,.heif"
		hidden
		onchange={(e) => {
			const file = e.currentTarget.files?.[0];
			e.currentTarget.value = '';
			if (!file) return;
			markPhotoAdded();
			holderEdit.addFromPhoto(board.id, file);
		}}
	/>

	{#if board.holders.length}
		<button
			class="primary"
			disabled={printing}
			title="Opens everything on this board in Bambu Studio, on as many plates as needed"
			onclick={print}
		>
			<Icon name="print" />{printing ? 'Preparing plates…' : 'Print pegboard'}
		</button>
	{/if}
</Card>
{/if}

<style>
	.failed {
		display: grid;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--danger-soft);
	}
	.failed p {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
	}
	.legend-row {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
</style>

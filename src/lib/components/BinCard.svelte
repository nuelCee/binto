<script lang="ts">
	import { slide } from 'svelte/transition';
	import Icon from '#lib/icons/Icon.svelte';
	import { binName } from '#lib/export/actions.ts';
	import { binIcon } from '#lib/icons/binIcons.ts';
	import { binDownloadsAs3mf, downloadBin, printBins } from '#lib/export/print.ts';
	import { bodyHeight, heightHeld, isWholeUnits, layerOf, maxHeightUnits, stackOn, stackRise } from '#lib/gridfinity/layout.ts';
	import { setDividerCount } from '#lib/gridfinity/walls.ts';
	import { HEIGHT_UNIT, STACKING_LIP } from '#lib/gridfinity/spec.ts';
	import type { Bin, Cutout } from '#lib/gridfinity/types.ts';
	import { cardPosition } from '#lib/state/card-position.svelte.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { outlineEdit } from '#lib/state/outline-edit.svelte.ts';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { markPhotoAdded, photoAdded, photoTips } from '#lib/state/photo-tips.svelte.ts';
	import TraceStatus from './TraceStatus.svelte';
	import { warmUp } from '#lib/trace/client.ts';
	import Card from './Card.svelte';
	import Fader from './Fader.svelte';
	import IconPicker from './IconPicker.svelte';
	import ItemList from './ItemList.svelte';
	import NumberField from './NumberField.svelte';
	import Toggle from './Toggle.svelte';

	/**
	 * The selected bin's settings. Its size is changed on the canvas (drag the handles); the
	 * card holds, in groups, its label; its outside (height, stacking lip); and its inside
	 * (hollow with compartments and a scoop, or solid with cutouts). Rare actions are in ⋯.
	 */
	let { bin = $bindable() }: { bin: Bin } = $props();

	let busy = $state<string | null>(null);
	let photoInput = $state<HTMLInputElement>();

	// Tracing needs a printed sheet and a good photo: until a photo has been added for the first
	// time, the guide comes before the file picker every time. After that, the (i) brings it back.
	function pickPhoto() {
		cardPosition.openingFromBin = true;
		warmUp(true);
		photoInput?.click();
	}
	function fromPhoto() {
		if (photoAdded()) pickPhoto();
		else photoTips.show(pickPhoto);
	}
	/** A photo being traced for this bin, or why it failed. */
	const adding = $derived(outlineEdit.adding?.binId === bin.id ? outlineEdit.adding : null);
	/** Cutouts are pockets in a solid insert, so they only show for solid bins. */
	const solid = $derived(bin.style === 'solid');
	const scoop = $derived(Math.min(1, Number(bin.scoop ?? 0)));

	const NAMES = { rect: 'Rectangle', circle: 'Circle', outline: 'Traced tool' } as const;
	const mm = (v: number) => Math.round(v);
	const size = (c: Cutout) => (c.shape === 'circle' ? `Ø ${mm(c.width)}` : `${mm(c.width)}×${mm(c.height)}`);

	async function run(label: string, task: () => Promise<void>) {
		busy = label;
		try {
			await task();
		} finally {
			busy = null;
		}
	}

	/** Stacked: its layer, and where it stands (mm up), or null with nothing to stand on. */
	const layer = $derived(layerOf(bin));
	const base = $derived(editor.bases.get(bin.id) ?? null);
	/**
	 * With bins stacked on it, it's their foundation: its size and lip stay as they are (moving it
	 * carries them along), and its height too if something on it also stands on a neighbour.
	 */
	const carried = $derived(stackOn(editor.layout.bins, bin).length);
	const heldHeight = $derived(heightHeld(editor.layout.bins, bin));
	/** Tallest this bin can be where it stands, leaving room above for its lip, or for what's stacked on it. */
	const above = $derived(Math.max(bin.lip ? STACKING_LIP.height : 0, stackRise(editor.layout.bins, bin)));
	const maxUnits = $derived(Math.max(1, maxHeightUnits({ ...editor.layout.drawer, height: editor.layout.drawer.height - (base ?? 0) - above }, false)));

	/**
	 * Height: whole 7 mm units for a bin with a stacking lip (so what stacks on it lines up).
	 * A flat bin can be any height, from one unit up to the drawer's height; dragging the
	 * label still clicks onto whole units within a millimetre of one.
	 */
	const SNAP_MM = 1;
	const maxMm = $derived(bin.lip ? maxUnits * HEIGHT_UNIT : Math.max(HEIGHT_UNIT, editor.layout.drawer.height - (base ?? 0) - above));
	const whole = $derived(isWholeUnits(bin));
	const units = $derived(Math.round(bin.heightUnits));

	function setHeight(mm: number) {
		if (bin.lip) bin.heightUnits = Math.min(maxUnits, Math.max(1, Math.round(mm / HEIGHT_UNIT)));
		else bin.heightUnits = Math.min(maxMm, Math.max(HEIGHT_UNIT, mm)) / HEIGHT_UNIT;
	}

	function snapToUnit(mm: number) {
		const unit = Math.round(mm / HEIGHT_UNIT) * HEIGHT_UNIT;
		return Math.abs(mm - unit) <= SNAP_MM ? unit : mm;
	}

	/**
	 * The label: off, or on with whatever's typed (and the icon) printed. On but left empty, it's
	 * blank, a flat space for label tape. A blank label's stored name and icon aren't used.
	 */
	const labelled = $derived(!!(bin.blankLabel || bin.label?.trim() || binIcon(bin.icon)));
	const printedName = $derived(bin.blankLabel ? '' : (bin.label ?? ''));
	const printedIcon = $derived(bin.blankLabel ? undefined : bin.icon);
	/** Switching the label on puts you straight in its field. */
	let justSwitchedOn = false;
	function focusWhenSwitchedOn(input: HTMLInputElement) {
		if (justSwitchedOn) input.focus();
		justSwitchedOn = false;
	}

	function setLabelled(on: boolean) {
		if (labelled === on) return;
		justSwitchedOn = on;
		editor.checkpoint();
		delete bin.label;
		delete bin.icon;
		delete bin.twoColourLabel;
		if (on) bin.blankLabel = true;
		else delete bin.blankLabel;
	}

	/** Set what's printed; with nothing left, the label is blank. */
	function setPrinted(name: string, icon: string | undefined) {
		editor.checkpoint();
		if (name) bin.label = name;
		else delete bin.label;
		if (icon) bin.icon = icon;
		else delete bin.icon;
		if (name || icon) delete bin.blankLabel;
		else bin.blankLabel = true;
	}

	/** The name and icon cut into the plastic, or filled in flush with a second filament. */
	function setTwoColour(on: boolean) {
		if (!!bin.twoColourLabel === on) return;
		editor.checkpoint();
		if (on) bin.twoColourLabel = true;
		else delete bin.twoColourLabel;
	}

	function setLip(lip: boolean) {
		if (!!bin.lip === lip) return;
		editor.checkpoint();
		bin.lip = lip;
		// A lip needs whole units, and room above it in the drawer.
		if (lip) bin.heightUnits = Math.min(maxUnits, Math.max(1, Math.round(bin.heightUnits)));
	}

	function setStyle(style: Bin['style']) {
		if (bin.style === style) return;
		editor.checkpoint();
		bin.style = style;
		// A hollow bin hides its cutouts, so it can't keep one selected.
		if (style === 'hollow') editor.select(bin.id);
	}
</script>

<!-- A photo being traced takes the card over, as the card it will be edited in. -->
{#if adding && !adding.error}
	<Card title="Edit outline" back={{ label: 'Close', onclick: () => outlineEdit.cancelAdd(), close: true }}>
		<TraceStatus oncancel={() => outlineEdit.cancelAdd()} />
	</Card>
{:else}
<Card title="Bin {bin.w}×{bin.d}{layer > 1 ? ` · layer ${layer}` : ''}">
	{#snippet menu()}
		{#if bin.cutouts.length}
			<button onclick={() => editor.fitBinToCutouts(bin.id)}><Icon name="fit" />Fit bin to its tools</button>
		{/if}
		<button role="menuitemcheckbox" aria-checked={bin.magnets} onclick={() => (editor.checkpoint(), (bin.magnets = !bin.magnets))}>
			<Icon name="magnet" />Magnet holes (6×2 mm)
			{#if bin.magnets}<span class="on"><Icon name="check" /></span>{/if}
		</button>
		<button disabled={busy !== null} onclick={() => run('stl', () => downloadBin($state.snapshot(bin), editor.layout.corners))}>
			<Icon name="download" />Download {binDownloadsAs3mf(bin) ? '3MF' : 'STL'}
		</button>
		<button onclick={() => editor.duplicateBin(bin.id)}><Icon name="duplicate" />Duplicate bin</button>
		<hr />
		<button class="danger" onclick={() => editor.removeBin(bin.id)}><Icon name="trash" />Delete bin</button>
	{/snippet}

	<!-- The label, switched on: the field drops down. What's typed (and the icon) is engraved
	     along the back; left empty, it's blank, for tape. The name applies when you leave the
	     field, so the bin isn't rebuilt on every keystroke. -->
	<div class="label-group">
		<Toggle label="Label" checked={labelled} title="A label along the back: printed, or left blank for tape" onchange={setLabelled} />
		{#if labelled}
			<div class="label-field" transition:slide={{ duration: 160 }}>
				<span class="lead"><IconPicker icon={printedIcon} onpick={(icon) => setPrinted(printedName, icon ?? undefined)} /></span>
				<input
					use:focusWhenSwitchedOn
					aria-label="Label text"
					type="text"
					maxlength="24"
					placeholder="Leave empty for tape"
					value={printedName}
					onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
					onchange={(e) => {
						const name = e.currentTarget.value.trim();
						if (name !== printedName) setPrinted(name, printedIcon);
					}}
				/>
			</div>
			<div class="segmented label-colour" role="radiogroup" aria-label="How the label prints" transition:slide={{ duration: 160 }}>
				<button role="radio" aria-checked={!bin.twoColourLabel} onclick={() => setTwoColour(false)}>Engraved</button>
				<button role="radio" aria-checked={!!bin.twoColourLabel} onclick={() => setTwoColour(true)}>Coloured</button>
			</div>
		{/if}
	</div>

	<hr class="rule" />

	<!-- Shown in mm. With a lip, heights come in whole 7 mm units; flat bins take any height. -->
	<NumberField
		label={whole ? `Height · ${units} ${units === 1 ? 'unit' : 'units'}` : 'Height · custom'}
		unit="mm"
		min={HEIGHT_UNIT}
		max={maxMm}
		step={bin.lip ? HEIGHT_UNIT : 0.5}
		live={false}
		reset={editor.defaultHeight(base ?? 0) * HEIGHT_UNIT}
		snap={bin.lip ? undefined : snapToUnit}
		disabled={heldHeight}
		bind:value={() => bodyHeight(bin), setHeight}
	/>

	{#if layer > 1}
		<!-- What a stacked bin stands on, and the room it has there. -->
		{#if base === null}
			<p class="note danger">Nothing to stand on here: every cell under it needs a bin with a stacking lip, all the same height.</p>
		{:else}
			<p class="note">On layer {layer - 1}, {Math.round(base)} mm up · up to {Math.floor(maxMm)} mm here</p>
		{/if}
	{/if}

	<Toggle
		label="Stacking lip"
		checked={!!bin.lip}
		disabled={carried > 0}
		title={carried ? 'The bins stacked on this one stand on its lip' : 'The standard Gridfinity lip, so other bins stack on this one'}
		onchange={setLip}
	/>
	{#if bin.lip && base !== null && !carried}
		<!-- Turning the lip on is what makes stacking possible, so the way to start shows right here. -->
		<button class="key stack" transition:slide={{ duration: 160 }} onclick={() => editor.stackOn(bin.id)}><Icon name="plus" />Stack a bin on top</button>
	{/if}

	<hr class="rule" />

	<!-- What's inside decides the rest: compartments and a scoop, or cutouts in a solid insert. -->
	<div class="legend-field" data-onboard="inside">
		<span class="legend" id="bin-type-{bin.id}">Inside</span>
		<div class="segmented" role="radiogroup" aria-labelledby="bin-type-{bin.id}">
			<button role="radio" aria-checked={bin.style === 'hollow'} onclick={() => setStyle('hollow')}>Hollow</button>
			<button role="radio" aria-checked={bin.style === 'solid'} onclick={() => setStyle('solid')}>Solid</button>
		</div>
	</div>

	{#if bin.style === 'hollow'}
		<!-- Compartments, which is what you're after; the bin stores the dividers between them. -->
		<div class="dividers">
			<NumberField label="Columns" reset={1} min={1} max={bin.w * 4 + 1} bind:value={() => bin.dividersX + 1, (n) => setDividerCount(bin, 'x', n - 1)} />
			<NumberField label="Rows" reset={1} min={1} max={bin.d * 4 + 1} bind:value={() => bin.dividersY + 1, (n) => setDividerCount(bin, 'y', n - 1)} />
		</div>

		<!-- How far the floor curves up into each compartment's front, so small parts slide out. -->
		<Fader
			label="Scoop · {Math.round(scoop * 100)}%"
			scale="linear"
			horizontal
			min={0}
			max={1}
			value={scoop}
			marks={[
				{ at: 0, name: 'None' },
				{ at: 0.5, name: 'Half' },
				{ at: 1, name: 'Full' }
			]}
			onstart={() => editor.checkpoint()}
			onchange={(v) => (bin.scoop = v || undefined)}
		/>
	{/if}

	{#if solid}
		<!-- Empty, the ways to add a cutout are spelled out; once there's one, they shrink to icons. -->
		{@const photo = { 'data-onboard': 'photo', onpointerenter: () => warmUp() }}
		<ItemList
			label="Cutouts"
			actionsLabel="Cutout actions"
			adds={[
				{ icon: 'camera', label: 'From photo', title: 'Trace a tool from a photo', add: fromPhoto, attrs: photo },
				{ icon: 'cutout-rect', label: 'Rectangle', title: 'Add a rectangle cutout', add: () => ((cardPosition.openingFromBin = true), editor.addCutout(bin.id, 'rect')) },
				{ icon: 'cutout-circle', label: 'Circle', title: 'Add a round cutout', add: () => ((cardPosition.openingFromBin = true), editor.addCutout(bin.id, 'circle')) }
			]}
			items={bin.cutouts.map((c) => ({
				id: c.id,
				name: NAMES[c.shape],
				detail: size(c),
				...(c.shape === 'outline' ? { outline: c.outline } : { icon: c.shape === 'circle' ? ('cutout-circle' as const) : ('cutout-rect' as const) }),
				open: () => ((cardPosition.openingFromBin = true), editor.select(bin.id, c.id))
			}))}
		>
			<!-- How to photograph a tool, before the ways to add one. -->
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
					<button class="key" onclick={() => photoInput?.click()}><Icon name="camera" />Try another photo</button>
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
				outlineEdit.addFromPhoto(bin.id, file);
			}}
		/>
	{/if}

	<button class="primary" disabled={busy !== null} onclick={() => run('print', () => printBins([$state.snapshot(bin)], binName(bin), editor.layout.corners))}>
		<Icon name="print" />{busy === 'print' ? 'Opening…' : 'Print bin'}
	</button>
</Card>
{/if}

<style>
	/* How the label prints: each choice on one line. */
	.label-colour button {
		gap: 6px;
		padding-inline: 8px;
		white-space: nowrap;
	}
	.label-group {
		display: grid;
		gap: 10px;
	}
	/* A boxed field, the icon as a key at its start. */
	.label-field {
		display: flex;
		align-items: center;
		height: 40px;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: var(--input);
		overflow: hidden;
	}
	.label-field:focus-within {
		border-color: var(--accent);
	}
	.label-field .lead {
		display: grid;
		place-items: center;
		width: 40px;
		height: 100%;
		border-right: 1px solid var(--key-seam);
	}
	.label-field input {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0 12px;
		border: 0;
		background: none;
		color: var(--text);
		caret-color: var(--accent);
		/* In the label font, as it'll be engraved. */
		font-family: var(--font-sans);
		font-size: 14px;
		font-weight: 500;
		outline: none;
	}
	.label-field input::placeholder {
		color: var(--text-muted);
		opacity: 0.6;
	}
	/* Between the card's groups: the label, the outside (height, lip), and the inside. */
	.rule {
		margin: 0 -16px;
		border: 0;
		border-top: 1px solid var(--head-seam);
	}
	/* Close under the height it's about. */
	.note {
		margin: -12px 0 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
	}
	.note.danger {
		color: var(--danger);
	}
	.stack {
		justify-content: center;
		gap: 8px;
		min-height: 38px;
		margin-top: -8px;
	}
	.dividers {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px 20px;
	}
	.on {
		margin-left: auto;
		color: var(--accent);
	}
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
</style>

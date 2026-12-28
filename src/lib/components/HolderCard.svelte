<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { exportHolderStl } from '#lib/export/actions.ts';
	import { printHolder } from '#lib/export/print.ts';
	import { BIN_CLIP_HEIGHT, evenDividers, holderKind, holderName, PEG_BIN } from '#lib/pegboard/bin.ts';
	import { DEFAULT_FORK } from '#lib/pegboard/fork.ts';
	import { holderPieces, holderShapeKey } from '#lib/pegboard/holder-meshes.ts';
	import { HANGER } from '#lib/pegboard/hanger.ts';
	import { TOOL_RACK } from '#lib/pegboard/rack.ts';
	import { parseLength } from '#lib/units.ts';
	import { labelColoured, type Holder, type PlacedPegboard } from '#lib/pegboard/types.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import { stlImport } from '#lib/state/import-stl.svelte.ts';
	import { hasPhoto } from '#lib/state/photos.ts';
	import { warmUp } from '#lib/trace/client.ts';
	import Card from './Card.svelte';
	import IconPicker from './IconPicker.svelte';
	import Knob from './Knob.svelte';
	import ModelControls from './ModelControls.svelte';
	import NumberField from './NumberField.svelte';
	import Toggle from './Toggle.svelte';

	/**
	 * A holder selected on its board: what it is, and the way back into shaping it, or for a bin,
	 * its size. Where it hangs is set on the canvas: drag it, and it snaps to the board's slots.
	 */
	let { board, holder = $bindable() }: { board: PlacedPegboard; holder: Holder } = $props();
	// A holder shaped from a photo is reshaped by tracing that photo again: start the tracer now,
	// in the background, so opening it is quick (it takes a second or two to start from cold).
	$effect(() => {
		if (holder.source) warmUp();
	});

	const name = $derived(holderName(board.holders, holder));

	/** Whether its photo is in this browser: one pasted from another browser left it there. */
	let photoHere = $state(true);
	$effect(() => {
		const id = holder.source?.photoId;
		// Looked at again after editing it, which may have added it.
		void holderEdit.active;
		let current = true;
		if (id) hasPhoto(id).then((here) => current && (photoHere = here));
		else photoHere = true;
		return () => (current = false);
	});
	let againInput = $state<HTMLInputElement>();
	/** A bin's size, as a field: changing it rebuilds the bin where it hangs. */
	type Size = 'width' | 'depth' | 'height';
	const binSize = (key: Size) => ({
		get: () => holder.bin![key],
		set: (v: number) => editor.resizePegBin(holder, { [key]: v })
	});
	/** A bin's label: its name and icon, either left off when empty. */
	/** Its label: a bin's is part of the bin; a holder's sits on the holder. Either is left off when empty. */
	const label = $derived(holder.bin ? { name: holder.bin.label ?? '', icon: holder.bin.icon } : { name: holder.label ?? '', icon: holder.icon });
	/** Whether its label found room on its front, once built (null while building, or with no label). */
	let labelFits = $state<boolean | null>(null);
	const shape = $derived(holderShapeKey(holder));
	$effect(() => {
		void shape;
		labelFits = null;
		if (!label.name.trim() && !label.icon) return;
		let current = true;
		// Once it's left alone for a moment: while it's dragged about, builds mustn't queue up.
		const t = setTimeout(() => {
			holderPieces($state.snapshot(holder))
				.then((pieces) => current && (labelFits = pieces.some((p) => p.ok && !!p.label)))
				.catch(() => {});
		}, 150);
		return () => {
			current = false;
			clearTimeout(t);
		};
	});
	function setLabel(name: string, icon: string | undefined) {
		const text = name.trim();
		if (label.name === text && label.icon === icon) return;
		editor.checkpoint();
		if (holder.bin) editor.resizePegBin(holder, { label: text || undefined, icon: icon || undefined });
		else {
			if (text) holder.label = text;
			else delete holder.label;
			if (icon) holder.icon = icon;
			else delete holder.icon;
		}
	}
	/** Its name and icon cut into the plastic, or filled in flush with a second filament. */
	function setTwoColour(on: boolean) {
		if (labelColoured(holder) === on) return;
		editor.checkpoint();
		const owner = holder.bin ?? holder;
		if (on) owner.twoColourLabel = true;
		else delete owner.twoColourLabel;
	}
	function setColumns(n: number) {
		const bin = holder.bin;
		if (!bin || (bin.dividers?.length ?? 0) + 1 === n) return;
		editor.checkpoint();
		const dividers = evenDividers(bin, n);
		if (dividers.length) bin.dividers = dividers;
		else delete bin.dividers;
	}
	function setClip(on: boolean) {
		if (!!holder.bin?.clip === on) return;
		editor.checkpoint();
		editor.resizePegBin(holder, { clip: on || undefined });
	}
	/** A rack's holes: change one, add one like the last, or take one away. */
	function setHole(i: number, d: number) {
		const holes = holder.rack!.holes.map((x, j) => (j === i ? d : x));
		editor.setPegRack(holder, { holes });
	}
	function addHole() {
		const { holes } = holder.rack!;
		if (holes.length >= TOOL_RACK.maxHoles) return;
		editor.checkpoint();
		editor.setPegRack(holder, { holes: [...holes, holes[holes.length - 1]] });
	}
	function removeHole(i: number) {
		editor.checkpoint();
		editor.setPegRack(holder, { holes: holder.rack!.holes.filter((_, j) => j !== i) });
	}
	const fields: { key: Size; label: string }[] = [
		{ key: 'width', label: 'Width' },
		{ key: 'depth', label: 'Depth' },
		{ key: 'height', label: 'Height' }
	];

	// A holder shaped round a tool: changed from here, then built again (see holderEdit.adjust).
	const adjust = (change: Parameters<typeof holderEdit.adjust>[2]) => holderEdit.adjust(board.id, holder.id, change);
	/** Which way up it hangs. */
	const way = $derived(holder.source?.orientation ?? { turns: 0, tilt: 0, flip: false });
	/** The dial while it's turned: applied once it rests, so it isn't built again at every step. */
	let angle = $state<number | null>(null);
	let turning: ReturnType<typeof setTimeout> | undefined;
	function turnTo(degrees: number) {
		angle = degrees;
		clearTimeout(turning);
		turning = setTimeout(async () => {
			const a = ((degrees % 360) + 360) % 360;
			const quarter = Math.round(a / 90);
			await adjust({ orientation: { turns: quarter % 4, tilt: a - quarter * 90, flip: way.flip } });
			if (angle === degrees) angle = null;
		}, 300);
	}

	// Printing it on its own, as a drawer's bin prints from its card.
	const kind = $derived(holderKind(holder));
	const fileName = $derived(`${board.name} ${name}`.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'));
	let busy = $state<'print' | 'stl' | null>(null);
	async function run(what: 'print' | 'stl') {
		busy = what;
		try {
			const plain = $state.snapshot(holder);
			if (what === 'print') await printHolder(plain, fileName);
			else await exportHolderStl(plain, fileName);
		} finally {
			busy = null;
		}
	}
</script>

<!-- The label, engraved on the front as it hangs: an icon and a name, as on a drawer's bins. The
     name applies when you leave the field, so it isn't rebuilt on every key. -->
{#snippet labelField()}
	<div class="legend-field">
		<span class="legend" id="holder-label-{holder.id}">Label</span>
		<div class="label-field">
			<span class="lead"><IconPicker icon={label.icon} onpick={(icon) => setLabel(label.name, icon ?? undefined)} /></span>
			<input
				aria-labelledby="holder-label-{holder.id}"
				type="text"
				maxlength="24"
				placeholder="None"
				value={label.name}
				onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
				onchange={(e) => setLabel(e.currentTarget.value, label.icon)}
			/>
		</div>
		<div class="segmented label-colour" role="radiogroup" aria-label="How the label prints">
			<button role="radio" aria-checked={!labelColoured(holder)} onclick={() => setTwoColour(false)}>Engraved</button>
			<button role="radio" aria-checked={labelColoured(holder)} onclick={() => setTwoColour(true)}>Coloured</button>
		</div>
		{#if labelFits === false}
			<p class="warn">There's no room on its back plate for this label. Try a shorter name, or just an icon.</p>
		{/if}
	</div>
{/snippet}

<Card title={name} onrename={(v) => editor.renameHolder(holder, v)} back={{ label: board.name, onclick: () => editor.selectPegboard(board.id) }}>
	{#snippet menu()}
		<button disabled={busy !== null} onclick={() => run('stl')}><Icon name="download" />Download STL</button>
		<hr />
		<button class="danger" onclick={() => editor.removeHolder(board.id, holder.id)}><Icon name="trash" />Delete {kind.toLowerCase()}</button>
	{/snippet}

	{#if holder.model}
		<ModelControls model={holder.model} use="holder" turn={(by) => stlImport.turnHolder(holder, by)} />
	{:else if holder.bin}
		{@render labelField()}
		<!-- Width across the board, depth out from it (the back plate included), height up it. -->
		<div class="size">
			{#each fields as { key, label } (key)}
				{@const field = binSize(key)}
				<NumberField
					{label}
					unit="mm"
					min={holder.bin.clip && key === 'height' ? BIN_CLIP_HEIGHT : PEG_BIN.min[key]}
					max={key === 'width' ? Math.min(PEG_BIN.max.width, board.width - 40) : PEG_BIN.max[key]}
					step={key === 'width' ? (holder.bin.clip ? 40 : 10) : 5}
					reset={PEG_BIN.start[key]}
					live={false}
					bind:value={field.get, field.set}
				/>
			{/each}
		</div>
		<!-- Compartments side by side, the dividers between them evenly spaced (move them on the canvas). -->
		<NumberField
			label="Columns"
			reset={1}
			min={1}
			max={evenDividers(holder.bin, 99).length + 1}
			bind:value={() => (holder.bin?.dividers?.length ?? 0) + 1, setColumns}
		/>
		<!-- Pinch tabs in its sides, with teeth that catch behind the board, so it stays put when something's taken out of it. -->
		<Toggle label="Lock to board" checked={!!holder.bin.clip} title="Pinch its sides to take it down" onchange={setClip} />
	{:else if holder.rack}
		{@const rack = holder.rack}
		<!-- A slot for each tool, left to right: joined rows like the cutouts list, each with the
		     shaft it takes (across) and a ring drawn to scale beside it. -->
		{@const biggest = Math.max(...rack.holes)}
		<div class="group">
			<div class="head">
				<span class="label-print">Slots</span>
				<button class="bare" onclick={addHole} disabled={rack.holes.length >= TOOL_RACK.maxHoles} aria-label="Add a slot" use:tip={() => ({ title: 'Add a slot like the last' })}>
					<Icon name="plus" size={18} />
				</button>
			</div>
			<ul class="list">
				{#each rack.holes as d, i (i)}
					<li>
						<span class="ring" aria-hidden="true"><span style:width="{6 + (12 * d) / biggest}px" style:height="{6 + (12 * d) / biggest}px"></span></span>
						<label class="name" for="hole-{holder.id}-{i}">Slot {i + 1}</label>
						<span class="size">
							<input
								id="hole-{holder.id}-{i}"
								class="readout"
								type="text"
								inputmode="decimal"
								autocomplete="off"
								value={d}
								onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
								onchange={(e) => {
									// In any unit ("1/4 in", "6.5"), kept in mm.
									const v = parseLength(e.currentTarget.value);
									if (v === null) return void (e.currentTarget.value = String(d));
									editor.checkpoint();
									const mm = Math.min(TOOL_RACK.hole.max, Math.max(TOOL_RACK.hole.min, Math.round(v * 100) / 100));
									setHole(i, mm);
									e.currentTarget.value = String(mm);
								}}
							/>
							<span class="unit">mm</span>
						</span>
						<button class="bare remove" onclick={() => removeHole(i)} disabled={rack.holes.length <= 1} aria-label="Remove slot {i + 1}" title="Remove">
							<Icon name="close" size={15} />
						</button>
					</li>
				{/each}
			</ul>
		</div>
		<NumberField
			label="Spacing"
			unit="mm"
			min={TOOL_RACK.spacing.min}
			max={TOOL_RACK.spacing.max}
			reset={TOOL_RACK.start.spacing}
			live={false}
			bind:value={() => rack.spacing, (spacing) => editor.setPegRack(holder, { spacing })}
		/>
	{:else if holder.hanger}
		{@const hanger = holder.hanger}
		<NumberField
			label="Reach"
			unit="mm"
			min={HANGER.reach.min}
			max={HANGER.reach.max}
			reset={HANGER.start.reach}
			live={false}
			bind:value={() => hanger.reach, (reach) => editor.setPegHook(holder, { reach })}
		/>
	{:else}
		<!-- As a traced tool's card: back into shaping it, then what's changed without redrawing it. -->
		{@render labelField()}
		{#if photoHere}
			<button
				class="key"
				onclick={() => holderEdit.reshape(board.id, holder)}
				disabled={!holder.source}
				title={holder.source ? undefined : 'Its photo wasn’t kept in this browser, so it can’t be edited'}
			>
				<Icon name="trace" />Edit holder
			</button>
		{:else}
			<!-- Pasted from another browser: its photo's there. Added again here, it can be edited. -->
			<button class="key" onclick={() => againInput?.click()} use:tip={() => ({ title: 'Its photo isn’t in this browser', body: 'Add the photo it was traced from to edit it.' })}>
				<Icon name="camera" />Add the photo again
			</button>
			<input
				bind:this={againInput}
				type="file"
				accept="image/*,.heic,.heif"
				hidden
				onchange={(e) => {
					const file = e.currentTarget.files?.[0];
					e.currentTarget.value = '';
					if (file) holderEdit.reshape(board.id, holder, file);
				}}
			/>
		{/if}
		<div class="size">
			<NumberField
				label="Clearance"
				unit="mm"
				reset={DEFAULT_FORK.clearance}
				min={0.5}
				max={4}
				step={0.25}
				live={false}
				bind:value={() => holder.clearance, (clearance) => adjust({ clearance })}
			/>
		</div>
		{#if holder.source}
			<Knob label="Rotation" bind:value={() => angle ?? way.turns * 90 + way.tilt, turnTo} />
			<Toggle label="Flip" checked={way.flip} onchange={(flip) => adjust({ orientation: { ...way, flip } })} />
		{/if}
	{/if}

	<button class="primary" disabled={busy !== null} onclick={() => run('print')}>
		<Icon name="print" />{busy === 'print' ? 'Opening…' : `Print ${kind.toLowerCase()}`}
	</button>
</Card>

<style>
	/* How a bin's label prints: each choice on one line. */
	.label-colour button {
		gap: 6px;
		padding-inline: 8px;
		white-space: nowrap;
	}
	/* The holes, like the cutouts list: a printed label with a bare add icon, over joined rows. */
	.group {
		display: grid;
		gap: 8px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.bare {
		width: 24px;
		height: 24px;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		box-shadow: none;
		color: var(--text-muted);
	}
	.bare:hover:not(:disabled) {
		background: none;
		color: var(--accent);
	}
	.head .bare {
		margin-right: -3px;
	}
	.list {
		display: grid;
		gap: 1px;
		margin: 0;
		padding: 0;
		list-style: none;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: var(--key-seam);
		overflow: hidden;
	}
	.list li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 38px;
		padding: 0 6px 0 10px;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
	}
	/* Each hole drawn to scale against the biggest. */
	.ring {
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		flex: none;
	}
	.ring span {
		border: 1.5px solid var(--text-muted);
		border-radius: 50%;
	}
	.list .name {
		flex: 1;
		font-size: 13px;
	}
	.list .size {
		display: inline-flex;
		align-items: baseline;
		gap: 3px;
	}
	.list input {
		width: 3.2em;
		padding: 2px 4px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--text);
		font-size: 14px;
		text-align: right;
		appearance: textfield;
	}
	.list input::-webkit-inner-spin-button,
	.list input::-webkit-outer-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}
	.list input:hover,
	.list input:focus {
		background: var(--display);
		outline: none;
	}
	.unit {
		font-size: 12px;
		color: var(--text-muted);
	}
	.list .remove:hover:not(:disabled) {
		color: var(--danger);
	}
	.list .remove:disabled {
		visibility: hidden;
	}
	.size {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px 20px;
	}
	.warn {
		margin: 0;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--danger-soft);
		font-size: 12px;
		line-height: 1.45;
	}
	/* An icon slot and the name, in one field, as on a drawer bin's card. */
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
</style>

<script lang="ts">
	import { untrack } from 'svelte';
	import { slide } from 'svelte/transition';
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { createCutout } from '#lib/gridfinity/factory.ts';
	import { bodyHeight, cutoutLabelRow } from '#lib/gridfinity/layout.ts';
	import { labelFont } from '#lib/state/label-font.svelte.ts';
	import { GRID, HEIGHT_UNIT } from '#lib/gridfinity/spec.ts';
	import type { Bin, Cutout } from '#lib/gridfinity/types.ts';
	import { cardPosition } from '#lib/state/card-position.svelte.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { outlineEdit } from '#lib/state/outline-edit.svelte.ts';
	import { tracerDownload } from '#lib/state/tracer.svelte.ts';
	import OutlineGlyph from './OutlineGlyph.svelte';
	import Card from './Card.svelte';
	import Fader from './Fader.svelte';
	import FitTest from './FitTest.svelte';
	import GripPad from './GripPad.svelte';
	import Knob from './Knob.svelte';
	import NumberField from './NumberField.svelte';
	import Toggle from './Toggle.svelte';


	/**
	 * The selected cutout's settings. Its position is set on the canvas (drag it, or
	 * use the arrow keys); the card holds its size and depth.
	 */
	let { bin, cutout = $bindable() }: { bin: Bin; cutout: Cutout } = $props();

	const NAMES = { rect: 'Rectangle', circle: 'Circle', outline: 'Traced tool' } as const;
	let photoInput = $state<HTMLInputElement>();
	let againInput = $state<HTMLInputElement>();

	/** A just-added tool still needs its height: start there. */
	function focusIfFresh(el: HTMLElement) {
		if (outlineEdit.fresh) el.querySelector('input')?.focus();
	}
	const maxDepth = $derived(bodyHeight(bin));
	/** What a new cutout of this shape starts with: double-clicking a field's label goes back to it. */
	const defaults = $derived.by(() => {
		const fresh = createCutout(bin, cutout.shape);
		return { ...fresh, depth: Math.min(cutout.shape === 'outline' ? 15 : fresh.depth, maxDepth) };
	});

	// Opened from the bin's card: back goes to the bin. Opened from the canvas: close it.
	// (Read once: the card is rebuilt for each cutout.)
	cardPosition.fromBin = cardPosition.openingFromBin ? untrack(() => cutout.id) : null;
	cardPosition.openingFromBin = false;
	const fromBin = $derived(cardPosition.fromBin === cutout.id);
	const up = $derived(
		fromBin
			? { label: `Bin ${bin.w}×${bin.d}`, onclick: () => editor.select(bin.id) }
			: { label: '', onclick: () => editor.select(null), close: true }
	);
	/** A name in the pocket's floor: switched on, the field drops down; it applies when you leave it. */
	const labelled = $derived(cutout.label !== undefined);
	let justSwitchedOn = false;
	function focusWhenSwitchedOn(input: HTMLInputElement) {
		if (justSwitchedOn) input.focus();
		justSwitchedOn = false;
	}
	function setLabelled(on: boolean) {
		if (labelled === on) return;
		justSwitchedOn = on;
		editor.checkpoint();
		delete cutout.twoColourLabel;
		if (on) cutout.label = '';
		else delete cutout.label;
	}
	function setName(name: string) {
		editor.checkpoint();
		cutout.label = name;
	}
	function setTwoColour(on: boolean) {
		if (!!cutout.twoColourLabel === on) return;
		editor.checkpoint();
		if (on) cutout.twoColourLabel = true;
		else delete cutout.twoColourLabel;
	}
	/** A name too long for the pocket, even at its smallest. */
	const tooLong = $derived(!!cutout.label?.trim() && !cutoutLabelRow(cutout, (n, cap) => labelFont.width(n) * (cap / 0.72)));

	/** The card's pages: the tool's settings, or its fit test. */
	let page = $state<'main' | 'fit'>('main');
	const finish = () => outlineEdit.finish();

	/** Pulse the Done key when a click lands outside what's being edited, to show the way out. */
	function pulseOnNudge(el: HTMLElement) {
		let seen = untrack(() => outlineEdit.nudge);
		$effect(() => {
			if (outlineEdit.nudge === seen) return;
			seen = outlineEdit.nudge;
			el.classList.remove('pulse');
			void el.offsetWidth; // restart the animation
			el.classList.add('pulse');
		});
	}
	/** This traced tool's outline is being edited on the canvas. */
	const editing = $derived(outlineEdit.active && outlineEdit.cutoutId === cutout.id);

</script>

{#if editing}
	{@const r = outlineEdit.result}
	<Card title="Edit outline" back={outlineEdit.fresh ? { label: 'Close', onclick: finish, close: true } : { label: NAMES[cutout.shape], onclick: finish }}>
		{#snippet menu()}
			<button onclick={() => photoInput?.click()} disabled={outlineEdit.shaping}><Icon name="camera" />Use a different photo</button>
		{/snippet}

		{#if outlineEdit.fresh?.text}
			<p class="notice" role="status">{outlineEdit.fresh.text}</p>
		{/if}
		{#if (outlineEdit.loading || outlineEdit.shaping) && tracerDownload.percent !== null}
			<p class="note" aria-live="polite">Downloading the tracer… <span aria-hidden="true">{tracerDownload.percent}%</span></p>
		{:else if outlineEdit.loading}
			<p class="note" aria-live="polite">Loading the photo…</p>
		{:else if outlineEdit.note}
			<p class="note">{outlineEdit.note}</p>
		{/if}
		{#if r?.offPhoto}
			<p class="warn alone" role="status">Part of the tool is outside the photo. Retake the photo.</p>
		{/if}
		{#if outlineEdit.photoMissing && !outlineEdit.loading}
			<button class="key" onclick={() => againInput?.click()}><Icon name="camera" />Add the photo again</button>
		{/if}

		<!-- Size: what's cut, at real size and with room to fit. -->
		<div class="stack" {@attach focusIfFresh}>
			{#if outlineEdit.camera}
				<!-- Its warning or note close under it. -->
				<div class="with-note">
				<NumberField
					label="Tool height"
					reset={0}
					unit="mm"
					min={0}
					max={300}
					step={1}
					bind:value={() => outlineEdit.toolHeight, (v) => outlineEdit.setToolHeight(v)}
				/>
				{#if outlineEdit.toolHeight === 0}
					<p class="warn">Tool height is needed for an accurate size: its thickness, or its height where widest.</p>
				{:else if r && !r.camera?.focalFromPhoto}
					<p class="note">No lens info in this photo, so the size may be slightly off. Use the original photo from your camera.</p>
				{/if}
				</div>
			{/if}
			<NumberField label="Clearance" unit="mm" reset={1} min={0} max={5} step={0.25} bind:value={cutout.clearance!} />
		</div>

		<!-- Shape: how smoothly the line runs through the traced points. The points stay as they are. -->
		<Fader
			label="Smoothing · {Math.round(outlineEdit.smoothing * 100)}%"
			scale="linear"
			horizontal
			min={0}
			max={1}
			value={outlineEdit.smoothing}
			disabled={outlineEdit.shaping}
			marks={[
				{ at: 0, name: 'None' },
				{ at: 0.5, name: 'Half' },
				{ at: 1, name: 'Full' }
			]}
			onchange={(v) => outlineEdit.setSmoothing(v)}
		>
			{#snippet aside()}
				{#if r}
					<button
						class="reset"
						onclick={() => outlineEdit.reset()}
						disabled={outlineEdit.shaping}
						aria-label="Reset to the automatic trace"
						use:tip={() => ({ title: 'Reset to the automatic trace' })}
					>
						<Icon name="undo" size={14} />
					</button>
				{/if}
			{/snippet}
		</Fader>
		{#if r?.plain}
			<div class="legend-field">
				<span class="legend" id="outline-paper">Paper</span>
				<div class="segmented" role="radiogroup" aria-labelledby="outline-paper">
					<button role="radio" aria-checked={r.paper === 'letter'} disabled={outlineEdit.shaping} onclick={() => outlineEdit.setPaper('letter')}>Letter</button>
					<button role="radio" aria-checked={r.paper === 'a4'} disabled={outlineEdit.shaping} onclick={() => outlineEdit.setPaper('a4')}>A4</button>
				</div>
			</div>
		{/if}
		{#if r && r.tracer !== 'learned'}
			<Fader
				label="Edge detection"
				min={0.5}
				max={2}
				value={outlineEdit.sensitivity}
				disabled={outlineEdit.shaping}
				marks={[
					{ at: 1, name: 'Faint edges', quiet: true },
					{ at: 0.5, name: 'Balanced', quiet: true },
					{ at: 0, name: 'Ignore shadows' }
				]}
				onchange={(v) => outlineEdit.setSensitivity(v)}
			/>
		{/if}

		<button class="primary" onclick={finish} {@attach pulseOnNudge} onanimationend={(e) => e.currentTarget.classList.remove('pulse')}>
			<Icon name="check" />Done
		</button>
		{#if outlineEdit.fresh}
			<button class="discard" onclick={() => outlineEdit.discard()}><Icon name="trash" size={15} />Discard</button>
		{/if}
		<input
			bind:this={photoInput}
			type="file"
			accept="image/*,.heic,.heif"
			hidden
			onchange={(e) => {
				const file = e.currentTarget.files?.[0];
				e.currentTarget.value = '';
				if (file) outlineEdit.replacePhoto(file);
			}}
		/>
		<input
			bind:this={againInput}
			type="file"
			accept="image/*,.heic,.heif"
			hidden
			onchange={(e) => {
				const file = e.currentTarget.files?.[0];
				e.currentTarget.value = '';
				if (file) outlineEdit.addPhotoAgain(file);
			}}
		/>
	</Card>
{:else if page === 'fit'}
	<Card title="Fit test" back={{ label: NAMES[cutout.shape], onclick: () => (page = 'main') }}>
		<FitTest {cutout} />
	</Card>
{:else}
<Card title={NAMES[cutout.shape]} back={up}>
	{#snippet menu()}
		<button class="danger" onclick={() => editor.removeCutout(bin.id, cutout.id)}><Icon name="trash" />Delete cutout</button>
	{/snippet}

	<div class="label-group">
		<Toggle label="Label" checked={labelled} title="A name in the pocket's floor, to tell what's missing" onchange={setLabelled} />
		{#if labelled}
			<div class="label-field" transition:slide={{ duration: 160 }}>
				<input
					use:focusWhenSwitchedOn
					aria-label="Label text"
					type="text"
					maxlength="24"
					placeholder="What goes here"
					value={cutout.label ?? ''}
					onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
					onchange={(e) => {
						const name = e.currentTarget.value.trim();
						if (name !== cutout.label) setName(name);
					}}
				/>
			</div>
			{#if tooLong}
				<p class="warn">Too long for this pocket: shorten it, or make the pocket bigger.</p>
			{/if}
			<div class="segmented label-colour" role="radiogroup" aria-label="How the label prints" transition:slide={{ duration: 160 }}>
				<button role="radio" aria-checked={!cutout.twoColourLabel} onclick={() => setTwoColour(false)}>Engraved</button>
				<button role="radio" aria-checked={!!cutout.twoColourLabel} onclick={() => setTwoColour(true)}>Coloured</button>
			</div>
		{/if}
	</div>

	{#if cutout.shape === 'outline'}
		<!-- Led by the tool's outline, as its row in the bin's list is. -->
		<button class="key page-link edit-outline" onclick={() => outlineEdit.start(bin.id, cutout)}>
			<OutlineGlyph outline={cutout.outline ?? []} />
			<span class="what">Edit outline</span>
			<span class="go"><Icon name="edit" size={15} /></span>
		</button>
	{/if}

	<div class="row">
		{#if cutout.shape === 'circle'}
			<NumberField label="Diameter" unit="mm" reset={defaults.width} min={1} max={bin.w * GRID} step={0.5} bind:value={cutout.width} />
		{:else if cutout.shape === 'rect'}
			<NumberField label="Width" unit="mm" reset={defaults.width} min={1} max={bin.w * GRID} step={0.5} bind:value={cutout.width} />
			<NumberField label="Length" unit="mm" reset={defaults.height} min={1} max={bin.d * GRID} step={0.5} bind:value={cutout.height} />
		{:else}
			<NumberField label="Clearance" unit="mm" reset={1} min={0} max={5} step={0.25} bind:value={cutout.clearance!} />
		{/if}
		<NumberField label="Depth" unit="mm" reset={defaults.depth} min={0.5} max={maxDepth} step={0.5} bind:value={cutout.depth} />

		{#if cutout.shape === 'rect'}
			<NumberField label="Corners" unit="mm" reset={defaults.cornerRadius} min={0} max={50} step={0.5} bind:value={cutout.cornerRadius} />
		{/if}
	</div>
	{#if cutout.shape !== 'circle'}
		<Knob label="Rotation" bind:value={cutout.rotation} />
	{/if}

	<Toggle
		label="Chamfer"
		checked={cutout.chamfer !== false}
		title="A 45° edge round the top of the pocket, so what goes in drops in easily"
		onchange={(on) => (cutout.chamfer = on)}
	/>
	<!-- Switched on, the grip is across the tool's middle; the pad under it moves it. -->
	<div class="grip-group">
		<Toggle
			label="Finger grip"
			checked={!!cutout.grip}
			title="The pocket widened across the tool, both sides, for a thumb and a finger"
			onchange={(on) => (cutout.grip = on ? { x: 0, y: 0 } : undefined)}
		/>
		{#if cutout.grip}
			<div transition:slide={{ duration: 160 }}>
				<GripPad {cutout} onstart={() => editor.checkpoint()} onchange={(at) => (cutout.grip = at)} />
			</div>
		{/if}
	</div>

	{#if cutout.shape === 'outline'}
		<button class="key page-link" onclick={() => (page = 'fit')}>
			<span>Fit test</span>
			<span class="go"><Icon name="forward" size={14} /></span>
		</button>
	{/if}
</Card>
{/if}

<style>
	/* "Finish here": a quick glow and bump, when a click lands outside the outline being edited. */
	:global(.card button.primary.pulse) {
		animation: pulse 520ms ease-out;
	}
	@keyframes pulse {
		0% {
			box-shadow:
				inset 0 1px 0 rgb(255 255 255 / 0.35),
				0 0 0 0 color-mix(in srgb, var(--accent) 60%, transparent);
		}
		30% {
			transform: scale(1.03);
		}
		100% {
			box-shadow:
				inset 0 1px 0 rgb(255 255 255 / 0.35),
				0 0 0 10px transparent;
			transform: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		:global(.card button.primary.pulse) {
			animation: none;
			outline: 2px solid var(--accent);
			outline-offset: 2px;
		}
	}
	/* Second to Done: no key, so it doesn't compete with it, but red with a bin so it reads as throwing away. */
	.discard {
		justify-self: center;
		gap: 6px;
		margin-top: -6px;
		min-height: 30px;
		padding: 0 12px;
		border: 0;
		border-radius: 8px;
		background: none;
		box-shadow: none;
		color: var(--danger);
		font-size: 13px;
		font-weight: 500;
	}
	.discard:hover {
		background: color-mix(in srgb, var(--danger) 12%, transparent);
		color: var(--danger);
	}
	/* A small key at the end of the smoothing slider's label row (see Fader's `aside`), like a reset printed beside a label. */
	.reset {
		width: 24px;
		min-height: 24px;
		margin: -6px -4px -6px 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-muted);
	}
	.reset:hover:not(:disabled) {
		background: none;
		color: var(--accent);
	}
	.notice {
		margin: 0;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--accent-soft);
		font-size: 12px;
		line-height: 1.45;
	}
	/* Belongs to the field above it. */
	.warn {
		margin: -10px 0 0;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--danger-soft);
		font-size: 12px;
		line-height: 1.45;
	}
	/* On its own in the card, not under a field. */
	.warn.alone {
		margin: 0;
	}
	.note {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
	}
	/* One readout per line, for figures too wide to share a line (like 14.33 mm). */
	.stack {
		display: grid;
		gap: 16px;
	}
	/* The field's big figures sit low in it, so the note needs a little more room than a label's. */
	.with-note {
		display: grid;
		gap: 14px;
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px 20px;
	}
	/* Opens a page of its own, like a row of the cutouts list. */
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
	/* Its outline leads, a little in from the edge like the list's. */
	.edit-outline {
		gap: 8px;
		padding-left: 8px;
	}
	.edit-outline .what {
		flex: 1;
		text-align: left;
	}
	.label-colour button {
		gap: 6px;
		padding-inline: 8px;
		white-space: nowrap;
	}
	.label-group,
	.grip-group {
		display: grid;
		gap: 10px;
	}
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
	.label-field input {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0 12px;
		border: 0;
		background: none;
		color: var(--text);
		caret-color: var(--accent);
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

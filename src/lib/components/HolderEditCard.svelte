<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { DEFAULT_FORK } from '#lib/pegboard/fork.ts';
	import { holderEdit as h } from '#lib/state/holder-edit.svelte.ts';
	import { tracerDownload } from '#lib/state/tracer.svelte.ts';
	import { warmUp } from '#lib/trace/client.ts';
	import Card from './Card.svelte';
	import Fader from './Fader.svelte';
	import NumberField from './NumberField.svelte';

	/**
	 * A holder being shaped on the canvas (see holderEdit), as a traced tool's outline is edited:
	 * just what places it (the tool's height, the clearance, its shape, the edges), then Done.
	 * Which way up it hangs and the rest are on its card after.
	 */
	warmUp();

	let photoInput = $state<HTMLInputElement>();

	function onpicked(e: Event & { currentTarget: HTMLInputElement }) {
		const file = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (file) h.pick(file);
	}

	/** What's stopping Done, when it's something to fix. */
	const problem = $derived(
		h.buildError ??
			(h.failed.length
				? `Piece ${h.failed[0].n} can’t be built: ${h.failed[0].error}`
				: h.clashes.length
					? `Pieces ${h.clashes[0][0]} and ${h.clashes[0][1]} overlap on the board.`
					: null)
	);
	/**
	 * Its shape: prongs following the tool's curves (it slides out towards you), or two plain pegs
	 * it rests on. A holder saved with straight sides keeps them until Fitted is pressed.
	 */
	type Shape = 'fitted' | 'pegs';
	const shape = $derived<Shape>(h.settings.style === 'pegs' ? 'pegs' : 'fitted');
	function setShape(next: Shape) {
		h.setStyle(next);
		if (next === 'fitted') h.settings.liftOut = 'forward';
	}

	/** Closing keeps it, as for a traced tool, once there's something to keep. */
	const close = () => (h.ready ? h.done() : h.stop());
</script>

<Card title="Edit holder" back={{ label: 'Close', onclick: close, close: true }}>
	{#snippet menu()}
		<button onclick={() => photoInput?.click()} disabled={h.tracing || h.loading}><Icon name="camera" />Use a different photo</button>
	{/snippet}

	{#if (h.loading || h.tracing) && tracerDownload.percent !== null}
		<p class="note" aria-live="polite">Downloading the tracer… <span aria-hidden="true">{tracerDownload.percent}%</span></p>
	{/if}
	{#if h.loading && tracerDownload.percent === null}<p class="note" aria-live="polite">Opening the photo…</p>{/if}
	<!-- A holder kept as it was traced is shaped at once; what needs its photo comes when that's open. -->
	{#if h.trace || h.seed}
		<div class="stack">
			<NumberField label="Tool height" unit="mm" reset={DEFAULT_FORK.thickness} min={5} max={150} step={1} bind:value={h.settings.thickness} />
			<NumberField label="Clearance" unit="mm" reset={DEFAULT_FORK.clearance} min={0.5} max={4} step={0.25} bind:value={h.settings.clearance} />
		</div>

		<!-- Shape: prongs round the tool in the boxes drawn over it, following its curves, or two plain pegs. -->
		<div class="legend-field">
			<div class="legend-row">
				<span class="legend" id="holder-shape">Shape</span>
				<button class="reset" onclick={() => h.guessAgain()} aria-label="Start again from a guess" use:tip={() => ({ title: 'Start again from a guess' })}>
					<Icon name="undo" size={14} />
				</button>
			</div>
			<div class="segmented" role="radiogroup" aria-labelledby="holder-shape">
				<button role="radio" aria-checked={shape === 'fitted'} onclick={() => setShape('fitted')}>Fitted</button>
				<button role="radio" aria-checked={shape === 'pegs'} onclick={() => setShape('pegs')}>Pegs</button>
			</div>
		</div>

		{#if h.trace?.plain}
			<div class="legend-field">
				<span class="legend" id="holder-paper">Paper</span>
				<div class="segmented" role="radiogroup" aria-labelledby="holder-paper">
					<button role="radio" aria-checked={h.trace.paper === 'letter'} disabled={h.tracing} onclick={() => h.setPaper('letter')}>Letter</button>
					<button role="radio" aria-checked={h.trace.paper === 'a4'} disabled={h.tracing} onclick={() => h.setPaper('a4')}>A4</button>
				</div>
			</div>
		{/if}
		{#if h.trace && h.trace.tracer !== 'learned'}
			<Fader
				label="Edge detection"
				min={0.5}
				max={2}
				value={h.sensitivity}
				marks={[
					{ at: 1, name: 'Faint edges', quiet: true },
					{ at: 0.5, name: 'Balanced', quiet: true },
					{ at: 0, name: 'Ignore shadows' }
				]}
				onchange={(v) => h.setSensitivity(v)}
			/>
		{/if}

		{#if h.trace?.offPhoto}<p class="warn">Part of the tool is outside the photo. Retake the photo.</p>{/if}
		{#if problem}<p class="warn">{problem}</p>{/if}
		{#if h.traceError}<p class="warn">{h.traceError}</p>{/if}
		<button class="primary" onclick={() => h.done()} disabled={!h.ready}><Icon name="check" />Done</button>
		{#if !h.holderId}
			<button class="discard" onclick={() => h.stop()}><Icon name="trash" size={15} />Discard</button>
		{/if}
	{/if}

	<input bind:this={photoInput} type="file" accept="image/*,.heic,.heif" hidden onchange={onpicked} />
</Card>

<style>
	.note {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
	}
	.warn {
		margin: 0;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--danger-soft);
		font-size: 12px;
		line-height: 1.45;
	}
	.stack {
		display: grid;
		gap: 16px;
	}
	/* A legend with a small action at its end, as on a traced tool's Outline. */
	.legend-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 14px;
	}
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
	/* Second to Done, as for a traced tool: no key, red with a bin, so it reads as throwing away. */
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
</style>

<script lang="ts">
	import { asset } from '$app/paths';
	import Icon from '#lib/icons/Icon.svelte';
	import BenchArt, { type PhotoTip } from './art/BenchArt.svelte';
	import { photoTips } from '#lib/state/photo-tips.svelte.ts';

	/**
	 * How to get a clean trace, in three steps, each with its action: print the calibration sheet
	 * (or take a plain sheet), take the photo, add it to Binto. Shown before the file picker until a
	 * photo has been added, and any time from the (i) by the bin card's Cutouts. The steps follow how
	 * tracing works (see trace/page.ts and trace.ts): it finds the sheet's four 25 mm corner squares
	 * for the scale (or a plain Letter or A4 sheet's own edges), then the tool, then corrects for how
	 * far a thick tool's top sits off the paper.
	 */

	const STEPS: { art: PhotoTip; title: string; text: string; action?: 'sheets' | 'choose' }[] = [
		{
			art: 'sheet',
			title: 'Print the calibration sheet',
			text: 'Print it at 100%, so each corner square measures 25 mm. Plain Letter or A4 paper works too.',
			action: 'sheets'
		},
		{
			art: 'shoot',
			title: 'Take the photo',
			text: 'Lay the tool flat on the sheet. Shoot from straight above at 2× zoom, with the whole sheet in view.'
		},
		{
			art: 'trace',
			title: 'Add it to Binto',
			text: 'Choose the photo and Binto traces the tool. If the tool is thick, set its Tool height.',
			action: 'choose'
		}
	];


	let dialog: HTMLDialogElement;
	$effect(() => {
		if (photoTips.open && !dialog.open) dialog.showModal();
		else if (!photoTips.open && dialog.open) dialog.close();
	});

	const choose = () => photoTips.choose();
</script>

{#snippet action(kind: 'sheets' | 'choose' | undefined)}
	{#if kind === 'sheets'}
		<span class="actions">
			<a class="key" href={asset('calibration/binto-calibration-letter.pdf')} download><Icon name="download" />Letter sheet</a>
			<a class="key" href={asset('calibration/binto-calibration-a4.pdf')} download><Icon name="download" />A4 sheet</a>
		</span>
	{:else if kind === 'choose'}
		<span class="actions"><button class="primary" onclick={choose}><Icon name="camera" />Choose a photo</button></span>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	class="tips"
	aria-labelledby="photo-tips-title"
	onclose={() => (photoTips.open = false)}
	onclick={(e) => {
		if (e.target === dialog) dialog.close();
	}}
>
	<div class="panel">
		<header>
			<h2 id="photo-tips-title">How to get a clean trace</h2>
			<button class="close" onclick={() => dialog.close()} aria-label="Close"><Icon name="close" /></button>
		</header>
		{#if photoTips.error}
			<!-- The last photo didn't trace: why, then the steps that fix it. -->
			<p class="failed" role="alert"><strong>That photo didn't trace.</strong> {photoTips.error}</p>
		{/if}

		<!-- The three steps side by side, straight on the panel, a thin line between them: a drawing,
		     the step's printed index and title, what to do, and its action. -->
		<ol class="steps">
			{#each STEPS as step, i (step.art)}
				<li>
					<span class="art"><BenchArt art={step.art} /></span>
					<span class="index">0{i + 1}</span>
					<h3>{step.title}</h3>
					<p>{step.text}</p>
					{@render action(step.action)}
				</li>
			{/each}
		</ol>
	</div>
</dialog>

<style>
	.tips {
		width: min(860px, calc(100vw - 32px));
		max-height: calc(100dvh - 32px);
		padding: 0;
		border: 0;
		background: none;
		color: var(--text);
		overflow: visible;
	}
	.tips::backdrop {
		background: rgb(0 0 0 / 0.45);
		backdrop-filter: blur(2px);
	}
	.tips[open] {
		animation: rise 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.98);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.tips[open] {
			animation: none;
		}
	}

	/* Moulded like the toolbar and About Binto. */
	.panel {
		display: grid;
		gap: 18px;
		max-height: calc(100dvh - 32px);
		overflow-y: auto;
		padding: 24px 26px 26px;
		border: 1px solid var(--strip-edge);
		border-radius: var(--radius-panel);
		background: linear-gradient(var(--strip-top), var(--strip-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			var(--shadow-float);
	}
	.failed {
		margin: -6px 0 4px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--danger-soft);
		color: var(--text);
		font-size: 13.5px;
	}
	.failed strong {
		font-weight: 500;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
	}
	h2 {
		margin: 0;
		font-size: 22px;
		font-weight: 500;
		letter-spacing: -0.02em;
	}
	h3 {
		margin: 0;
		font-size: 17px;
		font-weight: 500;
		letter-spacing: -0.01em;
	}
	p {
		margin: 0;
		font-size: 14px;
		line-height: 1.55;
		color: var(--text-muted);
	}
	.close {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		padding: 0;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		color: var(--text);
	}
	/* Each drawing in a little recessed screen, like the tooltips'. */
	.art {
		display: block;
		border-radius: 12px;
		background-color: var(--screen);
		background-image: repeating-linear-gradient(0deg, var(--scanline) 0 1px, transparent 1px 3px);
		box-shadow: var(--screen-inset);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 4px;
	}
	.key {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		color: var(--text);
		font-size: 13px;
		text-decoration: none;
	}
	.primary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 16px;
		border: 0;
		border-radius: 10px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 13.5px;
		font-weight: 600;
	}
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* The steps: three columns straight on the panel, all one width, a thin line between them. */
	.steps {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		column-gap: 57px;
	}
	.steps li {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.steps li + li::before {
		content: '';
		position: absolute;
		inset: 0 auto 0 -29px;
		border-left: 1px solid var(--border);
	}
	.steps p {
		flex: 1;
	}
	/* Each drawing on its own screen, all one size so the titles line up. */
	.steps .art {
		flex: none;
		height: 176px;
		margin-bottom: 4px;
		overflow: hidden;
	}
	/* The step's printed index. */
	.index {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 500;
		letter-spacing: 0.14em;
		color: var(--accent);
	}
	@media (max-width: 700px) {
		.steps {
			grid-template-columns: 1fr;
		}
		.steps li + li {
			margin-top: 20px;
			padding-top: 20px;
			border-top: 1px solid var(--border);
		}
		.steps li + li::before {
			content: none;
		}
	}
</style>

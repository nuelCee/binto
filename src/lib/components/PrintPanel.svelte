<script lang="ts">
	import { tick } from 'svelte';
	import Icon from '#lib/icons/Icon.svelte';
	import { drawersFilament } from '#lib/export/actions.ts';
	import FilamentGauge from './FilamentGauge.svelte';
	import { downloadDrawers, printDrawers } from '#lib/export/print.ts';
	import { track } from '#lib/analytics.ts';
	import type { PlacedDrawer } from '#lib/gridfinity/types.ts';
	import { holderKind } from '#lib/pegboard/bin.ts';
	import type { PlacedPegboard } from '#lib/pegboard/types.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';

	/**
	 * The toolbar's way out: an orange Print key that opens a small panel above it.
	 * Every drawer, and every pegboard with holders on it, is ticked to start with (new ones
	 * too); untick the ones to leave out, then open them all in Bambu Studio as one project,
	 * or download them as a 3MF.
	 */
	let open = $state(false);
	/** Drawers and pegboards left out, so ones added later start ticked. */
	let skipped = $state(new Set<string>());
	let busy = $state<'print' | '3mf' | null>(null);
	let root: HTMLDivElement;
	let panel = $state<HTMLDivElement>();
	let list = $state<HTMLUListElement>();
	/** How tall the panel may stand (px): from its foot up to whatever would cut it off. Its list gives way to fit. */
	let room = $state<number>();
	/** Whether the list has rows out of sight past its top or its bottom. */
	let more = $state({ above: false, below: false });
	/** Kept clear above the panel, and the least it stands however short the canvas (px). */
	const MARGIN = 12;
	const LEAST = 320;

	const drawers = $derived(editor.project.drawers);
	const chosen = $derived(drawers.filter((d) => !skipped.has(d.id)));
	/** Pegboards with something to print on them. */
	const boards = $derived((editor.project.pegboards ?? []).filter((b) => b.holders.length));
	const chosenBoards = $derived(boards.filter((b) => !skipped.has(b.id)));
	const anything = $derived(chosen.length + chosenBoards.length > 0);
	const slug = (name: string, fallback: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || fallback;
	const fileName = $derived(
		chosen.length === 1 && !chosenBoards.length
			? slug(chosen[0].name, 'drawer')
			: !chosen.length && chosenBoards.length === 1
				? slug(chosenBoards[0].name, 'pegboard')
				: 'binto-drawers'
	);
	/** What's ticked, as plain data for the exports. */
	const picked = () => ({
		drawers: $state.snapshot(chosen).map((d) => ({ layout: d, name: d.name })),
		boards: $state.snapshot(chosenBoards).map((b) => ({ name: b.name, holders: b.holders }))
	});

	/** Grams of filament for the ticked drawers, worked out while the panel is open (null until it's ready). */
	let grams = $state<number | null>(null);
	$effect(() => {
		if (!open || !anything) return void (grams = null);
		const { drawers, boards } = picked();
		let current = true;
		grams = null;
		drawersFilament(
			drawers.map((d) => d.layout),
			boards
		)
			.then((g) => current && (grams = g))
			.catch(() => {});
		return () => (current = false);
	});

	// What each row prints, in words: "Baseplate and 2 bins", "2 holders and 1 bin".
	const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
	const and = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]);
	const drawerParts = (d: PlacedDrawer) => (d.bins.length ? `Baseplate and ${count(d.bins.length, 'bin')}` : 'Baseplate only');
	function boardParts(b: PlacedPegboard) {
		const kinds = new Map<string, number>();
		for (const h of b.holders) kinds.set(holderKind(h), (kinds.get(holderKind(h)) ?? 0) + 1);
		return and([...kinds].map(([kind, n]) => count(n, kind.toLowerCase())));
	}

	async function fit() {
		if (!panel) return;
		// What would cut it off: the nearest thing round it that clips, else the window.
		let top = 0;
		for (let el = panel.parentElement; el; el = el.parentElement) {
			if (getComputedStyle(el).overflowY === 'visible') continue;
			top = Math.max(0, el.getBoundingClientRect().top);
			break;
		}
		room = Math.max(LEAST, panel.getBoundingClientRect().bottom - top - MARGIN);
		// Once it's that size: is there more of the list to scroll to?
		await tick();
		scrolled();
	}
	function scrolled() {
		if (!list) return;
		more = { above: list.scrollTop > 1, below: list.scrollTop + list.clientHeight < list.scrollHeight - 1 };
	}
	/** Over a list that scrolls, the wheel is the list's: kept from the canvas under it, which it would pan. A pinch still zooms that. */
	function onwheel(e: WheelEvent) {
		if ((more.above || more.below) && !e.ctrlKey && !e.metaKey) e.stopPropagation();
	}
	$effect(() => {
		if (open) fit();
	});
	// And whenever its rows change.
	$effect(() => {
		void [drawers.length, boards.length];
		scrolled();
	});

	function toggle(id: string) {
		const next = new Set(skipped);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		skipped = next;
	}

	async function run(kind: 'print' | '3mf') {
		const { drawers, boards } = picked();
		busy = kind;
		try {
			if (kind === 'print') await printDrawers(drawers, fileName, boards);
			else await downloadDrawers(drawers, fileName, boards);
			onboarding.complete('print');
			open = false;
		} finally {
			busy = null;
		}
	}

	// Clicking anywhere else, or Escape, puts the panel away.
	function onwindowpointerdown(e: PointerEvent) {
		if (open && !root.contains(e.target as Node)) open = false;
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open) {
			e.stopPropagation();
			open = false;
		}
	}
</script>

<svelte:window onpointerdown={onwindowpointerdown} onresize={fit} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="print" bind:this={root} {onkeydown}>
	{#if open}
		<div class="panel card" role="dialog" aria-label="Print" data-onboard-panel bind:this={panel} style:max-height={room ? `${room}px` : null}>
			<span class="legend">Print</span>
			<ul bind:this={list} class:above={more.above} class:below={more.below} onscroll={scrolled} {onwheel}>
				<!-- Each thing on the canvas, and under its name, what of it gets printed. -->
				{#snippet row(id: string, name: string, parts: string)}
					<li>
						<label>
							<input type="checkbox" checked={!skipped.has(id)} onchange={() => toggle(id)} />
							<span class="name">{name}</span>
							<span class="parts">{parts}</span>
						</label>
					</li>
				{/snippet}
				{#each drawers as drawer (drawer.id)}
					{@render row(drawer.id, drawer.name, drawerParts(drawer))}
				{/each}
				{#each boards as board (board.id)}
					{@render row(board.id, board.name, boardParts(board))}
				{/each}
			</ul>
			{#if anything}
				<FilamentGauge {grams} />
			{:else}
				<p class="nothing">Tick something to print.</p>
			{/if}
			<button
				class="primary"
				data-onboard="print-open"
				disabled={!anything || busy !== null}
				title="Opens the baseplates (cut to fit your printer), every bin and any holders in Bambu Studio, on as many plates as needed"
				onclick={() => run('print')}
			>
				<Icon name="print" />{busy === 'print' ? 'Preparing plates…' : 'Open in Bambu Studio'}
			</button>
			<button class="quiet" disabled={!anything || busy !== null} onclick={() => run('3mf')}>
				<Icon name="download" />{busy === '3mf' ? 'Exporting…' : 'Download 3MF'}
			</button>
		</div>
	{/if}
	<button
		class="key"
		data-onboard="print"
		class:open
		aria-expanded={open}
		aria-haspopup="dialog"
		onclick={() => {
			open = !open;
			if (open) track('print_panel_opened', { drawers: drawers.length, pegboards: boards.length });
		}}
		use:tip={() =>
			open
				? null
				: {
						title: 'Print',
						body: 'Sends the bins, baseplates and pegboard holders to Bambu Studio, laid out on plates. Or download them as a 3MF.',
						art: 'print'
					}}
	>
		<Icon name="print" />Print
	</button>
</div>

<style>
	/* No position of its own: the panel lines up with whatever the toolbar sets it in. */
	/* The orange domed key: the only coloured key on the strip, so the eye ends there. */
	.key {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 16px 0 13px;
		border: 1px solid color-mix(in srgb, var(--accent) 75%, black);
		border-radius: 10px;
		background: linear-gradient(color-mix(in srgb, var(--accent) 82%, white), var(--accent));
		box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.35);
		color: var(--on-accent);
		font-size: 13px;
		font-weight: 600;
	}
	.key:hover {
		border-color: color-mix(in srgb, var(--accent) 75%, black);
		filter: brightness(1.04);
	}
	/* Pressed, or latched while its panel is open: the key sinks into the strip. */
	.key:active,
	.key.open {
		transform: none;
		background: color-mix(in srgb, var(--accent) 88%, black);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.3);
	}

	/* Opens upward from the key, right edges lined up. */
	.panel {
		position: absolute;
		right: 0;
		bottom: calc(100% + 18px);
		z-index: 5;
		display: grid;
		/* On a canvas too short for it all, the list gives way: it scrolls sooner. */
		grid-template-rows: auto minmax(0, 1fr);
		gap: 12px;
		width: 264px;
		padding: 16px;
		border: 1px solid var(--border);
		border-radius: 18px;
		background: var(--surface);
		box-shadow: var(--shadow-float);
		color: var(--text);
		white-space: normal;
	}
	.legend {
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	/* Eight rows, and the top of a ninth to say there are more: past that the list scrolls. */
	ul {
		--fade: 28px;
		display: grid;
		gap: 2px;
		max-height: 436px;
		margin: 0;
		padding: 0;
		list-style: none;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	/* Rows out of sight past an edge: the list fades out towards it. */
	ul.above {
		mask-image: linear-gradient(transparent, #000 var(--fade));
	}
	ul.below {
		mask-image: linear-gradient(#000 calc(100% - var(--fade)), transparent);
	}
	ul.above.below {
		mask-image: linear-gradient(transparent, #000 var(--fade), #000 calc(100% - var(--fade)), transparent);
	}
	/* The tick beside the name; what gets printed underneath it. */
	label {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 2px 10px;
		padding: 7px 0;
		cursor: pointer;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 14px;
	}
	.parts {
		grid-column: 2;
		font-size: 12px;
		color: var(--text-muted);
	}
	label:has(input:not(:checked)) .parts {
		text-decoration: line-through;
		opacity: 0.6;
	}
	/* A small recessed window; ticked, it shows the signal light. */
	input[type='checkbox'] {
		appearance: none;
		display: grid;
		place-items: center;
		width: 16px;
		height: 16px;
		margin: 0;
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
	label:has(input:not(:checked)) .name {
		color: var(--text-muted);
	}
	.nothing {
		margin: 0;
		font-size: 12px;
		color: var(--text-muted);
	}
	.panel .primary {
		margin-top: 2px;
	}
	/* Second choice: just text, no key. */
	.quiet {
		justify-self: center;
		min-height: 28px;
		padding: 0 8px;
		border: 0;
		background: none;
		box-shadow: none;
		color: var(--text-muted);
		font-size: 13px;
	}
	.quiet:hover:not(:disabled) {
		background: none;
		color: var(--text);
	}
</style>

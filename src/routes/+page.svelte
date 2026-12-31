<script lang="ts">
	import AboutDialog from '#lib/components/AboutDialog.svelte';
	import GridEditor from '#lib/components/GridEditor.svelte';
	import Preview3D from '#lib/components/preview/Preview3D.svelte';
	import SmallScreen from '#lib/components/SmallScreen.svelte';
	import SplitDivider from '#lib/components/SplitDivider.svelte';
	import { photoIds } from '#lib/export/binto.ts';
	import { pickAll, removePieces, wallsOf } from '#lib/gridfinity/walls.ts';
	import { GRID } from '#lib/gridfinity/spec.ts';
	import { about } from '#lib/state/about.svelte.ts';
	import { ABOUT, HOME } from '#lib/head.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import { outlineEdit } from '#lib/state/outline-edit.svelte.ts';
	import { decodeClip, encodeClip } from '#lib/state/clip.ts';
	import { prunePhotos } from '#lib/state/photos.ts';
	import { toast } from '#lib/state/toast.svelte.ts';
	import { onMount } from 'svelte';
	import { startAnalytics } from '#lib/analytics.ts';
	import { leaveFirstHost } from '#lib/host.ts';
	import { MediaQuery } from 'svelte/reactivity';

	// --- The split between the 2D and 3D screens: draggable, and remembered in this browser.
	const SPLIT_KEY = 'udafy.split';
	const DEFAULT_SPLIT = 1.25 / 2.25;
	/** Side by side on wide windows, stacked below this; phone layouts have fixed heights. */
	const stacked = new MediaQuery('(max-width: 1100px)', false);
	const phone = new MediaQuery('(max-width: 700px)', false);
	/** Side by side, the layout keeps room for its toolbar and the 3D view stays usable.
	 *  Keep in step with the grid's clamp() below. */
	const EDITOR_MIN = 600;
	const PREVIEW_MIN = 320;
	let split = $state(DEFAULT_SPLIT);
	let mainWidth = $state(0);
	const splitMin = $derived(stacked.current || !mainWidth ? 0.2 : Math.max(0.2, EDITOR_MIN / mainWidth));
	const splitMax = $derived(stacked.current || !mainWidth ? 0.8 : Math.min(0.8, 1 - PREVIEW_MIN / mainWidth));
	onMount(() => {
		try {
			const saved = Number(localStorage.getItem(SPLIT_KEY));
			if (saved > 0 && saved < 1) split = saved;
		} catch {
			// Starting from the default is fine.
		}
	});
	function setSplit(value: number) {
		split = value;
		try {
			localStorage.setItem(SPLIT_KEY, String(value));
		} catch {
			// Not remembering it is fine.
		}
	}

	// A phone (narrow, or turned sideways with touch only) is asked to open Binto on a computer.
	const small = new MediaQuery('(max-width: 640px), (max-height: 500px) and (pointer: coarse)', false);

	// Ask the browser to keep Binto's storage (drawers and tool photos) rather than clearing it
	// when space runs low. Clearing site data by hand still removes it: Download keeps a copy.
	onMount(() => {
		navigator.storage?.persist?.().catch(() => {});
	});

	// The tab says which of Binto's two addresses it's on, as the About window opens and closes.
	$effect(() => {
		document.title = about.open ? ABOUT.title : HOME.title;
	});

	// Binto's first address sends people on to binto.studio (see host.ts).
	onMount(() => void leaveFirstHost());

	// Anonymous usage counts, once the page has settled (on the website only: see analytics.ts).
	onMount(startAnalytics);

	// Photos of tools that were deleted in earlier sessions are no longer needed.
	onMount(() => prunePhotos(new Set(photoIds(editor.project))));

	function isTyping(e: KeyboardEvent) {
		const el = e.target as HTMLElement;
		return el.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
	}

	const report = (problem: string | null) => problem && toast.show(problem, 'warning');

	/** What was just copied, onto the system clipboard too, to paste in another tab or browser. */
	function toSystemClipboard() {
		const clip = editor.clipboard;
		if (clip) navigator.clipboard?.writeText(encodeClip(clip)).catch(() => {});
	}

	let pasteWaiting = false;

	/** ⌘V, or Paste from the browser's menu: a copy from any Binto tab, else what was copied here. */
	function onpaste(e: ClipboardEvent) {
		const el = e.target as HTMLElement;
		if (holderEdit.active || outlineEdit.active || el.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
		e.preventDefault();
		pasteWaiting = false;
		const clip = decodeClip(e.clipboardData?.getData('text/plain') ?? '');
		report(editor.paste(clip ?? undefined));
	}

	function onkeydown(e: KeyboardEvent) {
		const mod = e.metaKey || e.ctrlKey;
		// Shaping a holder: keys act on its boxes; the canvas behind it (and its undo) waits.
		if (holderEdit.active) {
			if (isTyping(e) || holderEdit.selected === null) return;
			if (e.key === 'Delete' || e.key === 'Backspace') {
				e.preventDefault();
				holderEdit.removeBox(holderEdit.selected);
			} else if (e.key === 'Escape') holderEdit.selected = null;
			return;
		}
		if (mod && e.key.toLowerCase() === 'z') {
			if (isTyping(e)) return;
			e.preventDefault();
			if (e.shiftKey) editor.redo();
			else editor.undo();
			return;
		}
		if (isTyping(e)) return;

		// Editing a traced outline: keys act on its points, never on the cutout itself.
		if (outlineEdit.active) {
			if (e.key === 'Escape' || e.key === 'Enter') outlineEdit.finish();
			else if ((e.key === 'Delete' || e.key === 'Backspace') && outlineEdit.selected.size) {
				e.preventDefault();
				outlineEdit.removeSelected();
			}
			return;
		}

		// Copy, cut, paste and duplicate the selected bin or cutout.
		if (mod && !e.shiftKey && ['c', 'x', 'v', 'd'].includes(e.key.toLowerCase())) {
			// Leave the system's copy alone when there's text selected on the page.
			if (['c', 'x'].includes(e.key.toLowerCase()) && String(window.getSelection() ?? '')) return;
			const key = e.key.toLowerCase();
			if (key === 'v') {
				// Left to the browser, whose paste event brings what's on the system clipboard (a copy
				// from another tab, say). Where none comes, what was copied here.
				pasteWaiting = true;
				setTimeout(() => {
					if (!pasteWaiting) return;
					pasteWaiting = false;
					report(editor.paste());
				});
				return;
			}
			e.preventDefault();
			const before = editor.clipboard;
			const problem = key === 'c' ? (editor.copy(), null) : key === 'x' ? editor.cut() : editor.duplicate();
			// Something new copied (or cut): onto the system clipboard too. Duplicating leaves that alone.
			if (key !== 'd' && editor.clipboard !== before) toSystemClipboard();
			report(problem);
			return;
		}

		const bin = editor.selectedBin;
		const cutout = bin?.cutouts.find((c) => c.id === editor.selectedCutoutId);

		// ⌘A in a hollow bin: every divider in it.
		if (mod && !e.shiftKey && e.key.toLowerCase() === 'a' && bin?.style === 'hollow' && wallsOf(bin).length) {
			e.preventDefault();
			editor.selectedDividers = pickAll(bin);
			return;
		}

		if (e.key === 'Escape' && editor.labelPicked) editor.labelPick = null;
		else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.labelPicked) {
			// A picked label isn't taken out, nor its bin with it.
		} else if (e.key === 'Escape' && editor.selectedDivider) editor.selectedDivider = null;
		else if (e.key === 'Escape' && editor.selectedPegDivider !== null) editor.pegDivider = null;
		else if (e.key === 'Escape') editor.select(null);
		else if ((e.key === 'Delete' || e.key === 'Backspace') && bin && editor.selectedDivider) {
			const picks = editor.selectedDividers;
			editor.selectedDivider = null;
			removePieces(bin, picks);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.selectedPegDivider !== null) {
			editor.removePegDivider();
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.selectedHolder && editor.pegboard) {
			editor.removeHolder(editor.pegboard.id, editor.selectedHolder.id);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.pegboardSelected && editor.pegboard) {
			editor.removePegboard(editor.pegboard.id);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.cutoutPicks.length) {
			editor.removeCutoutPicks();
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.binPicks.length) {
			editor.removeBinPicks();
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.drawerSelected) {
			editor.removeDrawer(editor.layout.id);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && bin) {
			if (cutout) editor.removeCutout(bin.id, cutout.id);
			else editor.removeBin(bin.id);
		} else if (e.key.startsWith('Arrow') && bin) {
			e.preventDefault();
			const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
			const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
			if (editor.cutoutPicks.length) {
				// Picked cutouts move together.
				const step = e.shiftKey ? 5 : 1;
				for (const c of editor.pickedCutouts) {
					c.x = Math.min(bin.w * GRID, Math.max(0, c.x + dx * step));
					c.y = Math.min(bin.d * GRID, Math.max(0, c.y + dy * step));
				}
			} else if (cutout) {
				const step = e.shiftKey ? 5 : 1;
				cutout.x = Math.min(bin.w * GRID, Math.max(0, cutout.x + dx * step));
				cutout.y = Math.min(bin.d * GRID, Math.max(0, cutout.y + dy * step));
			} else {
				editor.placeBin(bin.id, { x: bin.x + dx, y: bin.y + dy, w: bin.w, d: bin.d });
			}
		}
	}
</script>

<svelte:window {onkeydown} {onpaste} />

<!-- About Binto, at binto.studio/about: over the app, or over the phone's screen. -->
<AboutDialog bind:open={() => about.open, (on) => (about.open = on)} />

{#if small.current}
	<SmallScreen />
{:else}
<div class="app">

	<main style:--split="{split * 100}%" bind:clientWidth={mainWidth}>
		<section class="pane editor-pane" aria-label="Layout">
			<div class="screen">
				<GridEditor />
			</div>
		</section>
		<SplitDivider
			{split}
			orientation={stacked.current ? 'horizontal' : 'vertical'}
			resizable={!phone.current}
			min={splitMin}
			max={splitMax}
			onchange={setSplit}
			onreset={() => setSplit(DEFAULT_SPLIT)}
		/>
		<section class="pane preview-pane" aria-label="3D preview">
			<Preview3D />
		</section>

	</main>
</div>
{/if}



<style>
	.app {
		display: grid;
		grid-template-rows: 1fr;
		height: 100dvh;
	}
	main {
		display: grid;
		/* The same minimums as EDITOR_MIN and PREVIEW_MIN, so resizing the window can't squeeze either pane. */
		grid-template-columns: minmax(0, clamp(600px, var(--split), 100% - 321px)) 1px minmax(0, 1fr);
		min-height: 0;
	}
	.pane {
		position: relative;
		min-height: 0;
		min-width: 0;
		overflow: hidden;
	}
	/* The layout sits on a dark screen inside a light bezel. */
	.editor-pane {
		background: var(--surface);
	}
	.screen {
		position: relative;
		height: 100%;
		overflow: hidden;
		background-color: var(--screen);
		background-image: repeating-linear-gradient(0deg, var(--scanline) 0 1px, transparent 1px 3px);

	}
	.preview-pane {
		background: var(--stage);
	}

	@media (max-width: 1100px) {
		main {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: minmax(0, var(--split)) 1px minmax(0, 1fr);
		}
	}

	@media (max-width: 700px) {
		.app {
			height: auto;
			min-height: 100dvh;
			padding: 8px;
		}
		main {
			grid-template-columns: 1fr;
			grid-template-rows: 60vh 1px 50vh;
		}
	}
</style>

<script lang="ts">
	import { editor } from '#lib/state/editor.svelte.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';
	import { toast } from '#lib/state/toast.svelte.ts';
	import { arrowPath } from './arrow.ts';
	import OnboardingSlip, { PITCH } from './OnboardingSlip.svelte';

	/**
	 * Getting started's note for a step done in the bin's card, the print panel or on the toolbar:
	 * handwritten on strips of paper (OnboardingSlip), beside the card or panel (or above a key), with an arrow at the part to use. It
	 * follows its target wherever it goes. Targets are marked data-onboard="…"; a step can list
	 * several, and the note goes to the first one on show, so it moves along as you do: the Print
	 * key, then, with the panel open, Open in Bambu Studio. Last, the save key.
	 */
	type Want = { target: string; lines: string[]; side: 'left' | 'top' };
	const wants = $derived.by((): Want[] => {
		// A message comes up over the toolbar, where the notes above its keys are: they wait for it to go.
		const clear = !toast.current;
		return wanted().filter((w) => clear || w.side !== 'top');
	});
	function wanted(): Want[] {
		if (!onboarding.visible) return [];
		const bin = editor.selectedBin;
		const step = onboarding.current;
		// Tracing happens in a bin's card: a hollow bin is made solid first, then a photo adds the tool.
		if (step === 'trace' && bin && !editor.selectedCutoutId)
			return [
				bin.style === 'solid'
					? { target: 'photo', lines: ['Add a cutout', 'from a photo'], side: 'left' }
					: { target: 'inside', lines: ['Make it solid, to cut', 'a tool into it'], side: 'left' }
			];
		// The size's second half: with the width and depth set, the height, in the drawer's card
		// (leaving the card is the step done).
		if (step === 'size' && onboarding.footprintSet)
			return [{ target: 'height', lines: ['Now its height, inside:', 'floor to the top edge'], side: 'left' }];
		if (step === 'print')
			return [
				{ target: 'print-open', lines: ['Sends your bins and baseplate', 'to Bambu Studio, ready to print'], side: 'left' },
				{ target: 'print', lines: ['Print your drawer'], side: 'top' }
			];
		// Binto keeps everything in this browser: a file is the copy that's safe anywhere.
		if (step === 'save') return [{ target: 'save', lines: ['Your work only lives in this browser.', 'Save a copy to keep it safe.'], side: 'top' }];
		return [];
	}
	/** The one shown: the first wanted whose target is on show. */
	let want = $state.raw<Want | null>(null);

	/** Where the target is on screen, followed every frame (cards move, scroll and resize). */
	let at = $state<{ x: number; y: number; w: number; h: number; edge: number } | null>(null);
	$effect(() => {
		const ws = wants;
		if (!ws.length) {
			want = null;
			return void (at = null);
		}
		let frame = 0;
		// Which one is shown, kept here: reading `want` would make this effect depend on what it sets.
		let shownTarget: string | null = null;
		const follow = () => {
			let found: { w: Want; at: NonNullable<typeof at> } | null = null;
			for (const w of ws) {
				const el = document.querySelector(`[data-onboard="${w.target}"]`);
				if (!el) continue;
				const r = el.getBoundingClientRect();
				const card = el.closest('.card-slot, [data-onboard-panel]')?.getBoundingClientRect();
				// Only while its target is on show: the card is hidden, not removed, while something's
				// dragged or once it's closed, and the note would float on its own.
				const shown = el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
				if (shown && r.height > 0 && (!card || (r.bottom > card.top && r.top < card.bottom))) {
					found = { w, at: { x: r.left, y: r.top, w: r.width, h: r.height, edge: card?.left ?? r.left } };
					break;
				}
			}
			const target = found?.w.target ?? null;
			if (target !== shownTarget) {
				shownTarget = target;
				want = found?.w ?? null;
			}
			at = found?.at ?? null;
			frame = requestAnimationFrame(follow);
		};
		follow();
		return () => cancelAnimationFrame(frame);
	});
</script>

{#if want && at}
	{#if want.side === 'left'}
		<!-- Beside the card, the arrow ending at its edge, level with the target. -->
		{@const mid = Math.min(at.h, 44) / 2}
		<svg class="note" style:left="{at.edge - 262}px" style:top="{at.y + mid - 92}px" width="256" height="114" aria-hidden="true">
			<OnboardingSlip x={236} y={26} anchor="end" lines={want.lines} />
			<!-- From under the slip, to the card's edge. -->
			<path class="pen" d={arrowPath([124, 26 + (want.lines.length - 1) * PITCH + 20], [250, 94], -10, 10)} />
		</svg>
	{:else}
		<!-- Above the key, the arrow pointing down at it. -->
		<svg class="note" style:left="{at.x + at.w / 2 - 128}px" style:top="{at.y - 104}px" width="256" height="100" aria-hidden="true">
			<OnboardingSlip x={128} y={22 - (want.lines.length - 1) * (PITCH - 12)} anchor="middle" lines={want.lines} />
			<!-- From just under the slip, down to the key. -->
			<path class="pen" d={arrowPath([130, 42 + (want.lines.length - 1) * 12], [128, 96], 6, 10)} />
		</svg>
	{/if}
{/if}

<style>
	.note {
		position: fixed;
		/* Over the card (5), under toasts and menus. */
		z-index: 6;
		pointer-events: none;
		overflow: visible;
	}
	.pen {
		fill: none;
		stroke: var(--guide);
		stroke-width: 2px;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>

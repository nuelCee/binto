import { track } from '../analytics';
import { editor } from './editor.svelte';

/**
 * Getting started: a short walkthrough that teaches Binto by doing it on your own drawer: draw
 * a bin (the quick win), size the drawer, trace a tool into the bin, print, and save it to a
 * file (it lives only in this browser otherwise).
 *
 * A first visit opens on a welcome (WelcomeDialog) that says what Binto is; Get started there
 * begins it. From then it's one handwritten note at a time, pointing at where the step is done:
 * on the canvas for canvas steps (OnboardingCanvas), beside the card or toolbar for the rest
 * (OnboardingNote). A line of small print under the canvas's title (OnboardingProgress) says which
 * step of five it is, with Hide to put the guide away. Each step ticks itself off
 * from what you actually do (not from clicking "next"), in any order. The app menu brings it
 * back. Progress is remembered in this browser.
 */

export type StepId = 'bin' | 'size' | 'trace' | 'print' | 'save';

export const STEPS: { id: StepId; title: string }[] = [
	{ id: 'bin', title: 'Draw a bin' },
	{ id: 'size', title: "Set your drawer's size" },
	{ id: 'trace', title: 'Trace a tool' },
	{ id: 'print', title: 'Print your drawer' },
	{ id: 'save', title: 'Save your project' }
];

const KEY = 'udafy.onboarding';

interface Saved {
	done: StepId[];
	/** Put away: hidden, or once finished. */
	hidden: boolean;
	/** A first visit's welcome is still to be answered. */
	welcome: boolean;
	/** A width or depth was typed in the size step, changed or not. */
	sized: boolean;
}

const IDS = new Set(STEPS.map((s) => s.id));
/** Earlier versions' steps: "Add a cutout" became tracing; the others are gone. */
const RENAMED: Record<string, StepId> = { cutout: 'trace' };
const known = (ids: unknown): StepId[] =>
	Array.isArray(ids) ? ids.map((id) => RENAMED[id] ?? id).filter((id): id is StepId => IDS.has(id)) : [];

function load(): Saved | null {
	try {
		const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		if (v && Array.isArray(v.done)) return { done: known(v.done), hidden: !!v.hidden, welcome: !!v.welcome, sized: !!v.sized };
	} catch {
		// No storage: start fresh.
	}
	return null;
}

class Onboarding {
	done = $state<StepId[]>([]);
	hidden = $state(true);
	/** A first visit's welcome is showing: the guide starts from its Get started. */
	welcome = $state(false);
	/** A width or depth was typed in the size step: the drawer is measured, even if it is the size a new one starts at. */
	sized = $state(false);
	/** Finished, and seeing it off: the short send-off before it goes. */
	celebrating = $state(false);

	/** Showing on the canvas. */
	visible = $derived(!this.hidden);
	/** The step being pointed at: the first one not done yet. */
	current = $derived(STEPS.find((s) => !this.done.includes(s.id))?.id ?? null);
	/** Which step of them all that is, counting from 1 (the last, once there's none). */
	number = $derived(this.current ? STEPS.findIndex((s) => s.id === this.current) + 1 : STEPS.length);
	/**
	 * The size step comes in two halves: the drawer's width and depth (typed on the canvas), then
	 * its height (in the drawer's card, which opens). This is the first half done.
	 */
	footprintSet = $derived(this.sized || editor.project.drawers.some((d) => d.drawer.width !== 400 || d.drawer.depth !== 300));
	/** Every step done: its progress line says so, until it's put away. */
	finished = $derived(this.current === null);
	count = $derived(this.done.length);

	constructor() {
		const saved = load();
		// A first visit (nothing saved yet, in Binto or here) is welcomed, and remembered as such
		// until the welcome is answered: a reload before then shows it again.
		if (saved) Object.assign(this, saved);
		// Nothing left to show: it's put away.
		if (saved && this.finished) this.hidden = true;
		else if (editor.firstRun) {
			this.welcome = true;
			this.#save();
		}

		// Steps tick themselves off from the drawers as they are.
		$effect.root(() => {
			$effect(() => this.sync());
		});
	}

	/** Tick off the steps the drawers show have been done. */
	sync() {
		const drawers = editor.project.drawers;
		const bins = drawers.flatMap((d) => d.bins);
		if (bins.length) this.complete('bin');
		// A new drawer is 400 × 300 mm: any other size was set on purpose (and so was that one, if
		// it was typed: see confirmSize). While its card is open
		// the step waits, pointing at the height there; nothing has to change, and leaving the card
		// (or the height field, see confirmHeight) is the step done.
		if (this.footprintSet && !editor.drawerSelected) this.complete('size');
		// A tool traced from a photo; a shape cutout doesn't count.
		if (bins.some((b) => b.cutouts.some((c) => c.source))) this.complete('trace');
	}

	#save() {
		try {
			localStorage.setItem(KEY, JSON.stringify({ done: this.done, hidden: this.hidden, welcome: this.welcome, sized: this.sized }));
		} catch {
			// Not remembered; it still works for now.
		}
	}

	/** A step was done, by whatever means. */
	complete(id: StepId) {
		if (this.done.includes(id)) return;
		this.done = [...this.done, id];
		this.#save();
		// Only while the guide is being followed: steps also tick themselves off for someone who put it away.
		if (!this.visible) return;
		track('getting_started_step', { step: id });
		// The last one: it sees itself off, with nothing to press.
		if (this.finished) this.finish();
	}

	/** Get started, on the welcome: the guide begins. */
	start() {
		this.welcome = false;
		this.hidden = false;
		this.#save();
		track('getting_started_begun');
	}

	/** The welcome closed any other way: no guide for now (it's in the app menu). */
	dismiss() {
		if (!this.welcome) return;
		this.welcome = false;
		this.#save();
	}

	/** A width or depth was typed on the canvas in the size step: measured, whatever was typed. A drawer can be 400 × 300. */
	confirmSize() {
		this.sized = true;
		this.#save();
	}

	/** The height field was visited after setting the width and depth: whatever it says, it's been seen to. */
	confirmHeight() {
		if (this.footprintSet) this.complete('size');
	}

	hide() {
		if (!this.hidden && !this.finished) track('getting_started_hidden', { done: this.count });
		this.hidden = true;
		this.#save();
	}

	/**
	 * Every step done: a short send-off, then it goes by itself. Long enough to catch after the
	 * last step, which downloads a file (shorter with reduced motion, where nothing fades).
	 */
	finish(ms = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 900 : 2400) {
		if (this.celebrating) return;
		this.celebrating = true;
		track('getting_started_finished', { done: this.count });
		setTimeout(() => {
			this.celebrating = false;
			this.hide();
		}, ms);
	}

	/** From the menu: show it again, where it was left. */
	show() {
		this.welcome = false;
		this.hidden = false;
		this.#save();
	}
}

export const onboarding = new Onboarding();

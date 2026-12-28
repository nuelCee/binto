/**
 * Tooltips that explain a key action: a title, a line on what it does, its shortcut, and
 * sometimes a small drawing of it. One shows at a time, in the layer TipLayer.svelte draws.
 *
 * Hover a key for a moment and its tip appears; move to the next key while one is up and
 * that one's appears straight away, like the menu bar. Pressing the key puts it away (and
 * keeps it away until the pointer leaves), and so does Escape. Keyboard focus shows it too.
 */

export type TipArt = 'download' | 'fit' | 'print';

export interface Tip {
	title: string;
	/** What it does, in a sentence. */
	body?: string;
	/** Its shortcut, as shown: '⌘S'. */
	keys?: string;
	art?: TipArt;
	/** A line of status, with a signal dot: 'Changed since your last download'. */
	note?: string;
}

/** A key: a button, or a part of a drawing (an SVG element). */
export type Anchor = HTMLElement | SVGElement;

/** Hover this long before the first tip shows (ms). */
const DELAY = 450;
/** A tip shown again within this long of the last one hiding needs no wait (ms). */
const WARM = 600;

class Tips {
	/** The key whose tip is up, and a getter for its tip, so the text follows the app's state. */
	current = $state<{ anchor: Anchor; get: () => Tip | null } | null>(null);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#hiddenAt = -Infinity;

	request(anchor: Anchor, get: () => Tip | null, immediate = false) {
		clearTimeout(this.#timer);
		const show = () => (this.current = { anchor, get });
		if (immediate || this.current || performance.now() - this.#hiddenAt < WARM) show();
		else this.#timer = setTimeout(show, DELAY);
	}

	/** Put away the tip (or the one waiting to show), if it's this key's, or any with no key given. */
	hide(anchor?: Anchor) {
		clearTimeout(this.#timer);
		if (!this.current || (anchor && this.current.anchor !== anchor)) return;
		this.current = null;
		this.#hiddenAt = performance.now();
	}
}

export const tips = new Tips();

/**
 * Give a key a tip: `use:tip={() => ({ title: 'Undo', keys: '⌘Z' })}`. The getter runs while the
 * tip is up, so it stays current. Return null for no tip right now (say, while its panel is open).
 */
export function tip(anchor: Anchor, get: () => Tip | null) {
	const node = anchor as HTMLElement;
	let current = get;
	const read = () => current();
	// Pressed: no tip until the pointer has left and come back.
	let pressed = false;

	const enter = (e: PointerEvent) => {
		if (e.pointerType !== 'touch' && !pressed && read()) tips.request(node, read);
	};
	const leave = () => {
		pressed = false;
		tips.hide(node);
	};
	const down = () => {
		pressed = true;
		tips.hide(node);
	};
	const focus = () => {
		if (node.matches(':focus-visible') && read()) tips.request(node, read, true);
	};
	const blur = () => tips.hide(node);

	node.addEventListener('pointerenter', enter);
	node.addEventListener('pointerleave', leave);
	node.addEventListener('pointerdown', down);
	node.addEventListener('focus', focus);
	node.addEventListener('blur', blur);
	return {
		update(next: () => Tip | null) {
			current = next;
		},
		destroy() {
			node.removeEventListener('pointerenter', enter);
			node.removeEventListener('pointerleave', leave);
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('focus', focus);
			node.removeEventListener('blur', blur);
			tips.hide(node);
		}
	};
}

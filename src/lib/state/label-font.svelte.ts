/**
 * Bin names on the canvas are drawn in the label font (Geist, as engraved), whose letters vary
 * in width: they're measured to centre the name and place its icon beside it, and measured
 * again once the font has loaded.
 */
class LabelFont {
	/** Bumped when the page's fonts have loaded, so widths measured before are worked out again. */
	loaded = $state(0);
	#ctx: CanvasRenderingContext2D | null = null;

	constructor() {
		if (typeof document !== 'undefined') document.fonts?.ready.then(() => this.loaded++);
	}

	/** A name's width in the label font, per unit of font size. */
	width(name: string): number {
		void this.loaded;
		this.#ctx ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
		if (!this.#ctx) return name.length * 0.55;
		this.#ctx.font = `600 100px ${getComputedStyle(document.documentElement).getPropertyValue('--font-sans')}`;
		return this.#ctx.measureText(name).width / 100;
	}
}

export const labelFont = new LabelFont();

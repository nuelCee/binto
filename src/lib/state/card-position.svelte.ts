/**
 * Where the floating settings card sits. It's docked in the canvas's top-right corner
 * until you drag it by its header; then it stays where you put it (anywhere on the
 * page) while it's open, even as it steps between a bin and its cutouts. Once it
 * closes, or you double-click its header, the next card docks again.
 */
class CardPosition {
	/** Viewport px of the card's top-left, or null when docked. */
	manual = $state<{ x: number; y: number } | null>(null);

	/** Keep a card of `w` × `h` px on screen. */
	clamp(x: number, y: number, w: number, h: number) {
		const top = 8;
		const maxX = Math.max(8, window.innerWidth - w - 8);
		const maxY = Math.max(top, window.innerHeight - Math.min(h, 120) - 8);
		return { x: Math.min(maxX, Math.max(8, x)), y: Math.min(maxY, Math.max(top, y)) };
	}

	/** Set by a bin's card just before it opens one of its cutouts (or adds one). */
	openingFromBin = false;
	/** The cutout whose card was opened from its bin's card: it gets a back arrow; others get a close. */
	fromBin = $state<string | null>(null);

	dock() {
		this.manual = null;
	}
}

export const cardPosition = new CardPosition();

import { warmUp } from '../trace/client';
import { editor } from './editor.svelte';

/**
 * How to get a clean trace (PhotoTips.svelte): one guide for the whole app, opened from the
 * bin card, from Getting started's "Trace a tool", or after a photo fails to trace (with why).
 * "Choose a photo" in it hands back to whoever opened it.
 */
class PhotoTips {
	open = $state(false);
	/** Why the last photo didn't trace, shown above the steps. */
	error = $state<string | null>(null);
	#choose: (() => void) | null = null;

	show(choose: () => void, error: string | null = null) {
		// A photo is on its way: the tracer starts coming down while the guide is read.
		warmUp(true);
		this.#choose = choose;
		this.error = error;
		this.open = true;
	}

	choose() {
		this.open = false;
		this.#choose?.();
	}
}

export const photoTips = new PhotoTips();

const PHOTO_ADDED = 'udafy.photoAdded';

/**
 * Whether a photo has been added before: then "From photo" goes straight to the file picker.
 * Until then the guide comes first, every time. A tool already traced in the drawers, or a
 * holder shaped from a photo on a pegboard, counts.
 */
export function photoAdded(): boolean {
	if (editor.project.drawers.some((d) => d.bins.some((b) => b.cutouts.some((c) => c.source)))) return true;
	if (editor.project.pegboards?.some((p) => p.holders.some((h) => h.source))) return true;
	try {
		return localStorage.getItem(PHOTO_ADDED) === '1';
	} catch {
		return false;
	}
}

export function markPhotoAdded() {
	try {
		localStorage.setItem(PHOTO_ADDED, '1');
	} catch {
		// Unremembered: the guide shows again next time.
	}
}

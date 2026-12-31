import { goto } from '$app/navigation';
import { page } from '$app/state';

/**
 * About Binto has its own address, binto.studio/about, so it can be linked to and found by a
 * search: the same app, with the About window open on it. Opening it from the menu moves the
 * address there without loading anything, and closing it moves it back.
 */
const PATH = '/about';

class About {
	/** It was opened from the menu, so the page before it in the browser's history is Binto's own. */
	#opened = false;

	get open(): boolean {
		return (page.shallow?.url ?? page.url).pathname.replace(/\/$/, '') === PATH;
	}

	set open(on: boolean) {
		if (on === this.open) return;
		if (on) {
			this.#opened = true;
			void goto(PATH, { shallow: true });
		} else if (this.#opened) {
			this.#opened = false;
			history.back();
		} else {
			// Arrived at the address itself: there's no page of Binto's to go back to.
			void goto('/', { shallow: true, replace: true });
		}
	}
}

export const about = new About();

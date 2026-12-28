/**
 * How the 3D views are steered: with a trackpad (Fusion 360's trackpad mode: swipe to pan,
 * Shift-swipe to orbit, pinch to zoom) or a mouse (drag to orbit, right- or middle-drag to pan,
 * the wheel to zoom). Browsers can't reliably tell a mouse wheel from a trackpad swipe, so it's
 * chosen, as in Fusion, and remembered in this browser.
 */
export type Pointing = 'trackpad' | 'mouse';

const KEY = 'udafy.navigation';

function load(): Pointing {
	try {
		return localStorage.getItem(KEY) === 'mouse' ? 'mouse' : 'trackpad';
	} catch {
		return 'trackpad';
	}
}

class Navigation {
	device = $state<Pointing>(load());

	use(device: Pointing) {
		this.device = device;
		try {
			localStorage.setItem(KEY, device);
		} catch {
			// Not remembered; it still works for now.
		}
	}
}

export const navigation = new Navigation();

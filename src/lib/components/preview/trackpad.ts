import { MOUSE } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Pointing } from '#lib/state/navigation.svelte.ts';

/** The steps OrbitControls takes for a drag or a wheel, which its damping then smooths out. */
type Steps = OrbitControls & {
	_rotateLeft(angle: number): void;
	_rotateUp(angle: number): void;
	_pan(deltaX: number, deltaY: number): void;
	_dollyIn(scale: number): void;
};

/**
 * Whether a wheel event comes from a trackpad rather than a mouse wheel. Browsers don't say;
 * the usual tell is the old wheelDelta, a whole notch (±120) for a wheel but exactly -3 × the
 * new delta for a trackpad. Without it (Firefox), a trackpad scrolls in pixels and a wheel in lines.
 */
function fromTrackpad(e: WheelEvent): boolean {
	const legacy = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
	return legacy ? legacy === -3 * e.deltaY : e.deltaMode === 0;
}

/**
 * Fusion 360's trackpad mode, on top of OrbitControls: swipe with two fingers to pan, hold Shift
 * and swipe to orbit, pinch to zoom. A mouse wheel still zooms, and dragging works as before.
 * Swipes go through the controls' own rotate and pan steps, so their damping keeps it smooth.
 * Listens on `dom`, which holds the canvas, ahead of the controls. Returns a function that detaches it.
 */
export function trackpadMode(dom: HTMLElement, controls: OrbitControls): () => void {
	const steps = controls as Steps;
	const element = () => controls.domElement ?? dom;

	function onwheel(e: WheelEvent) {
		// A pinch (a wheel with Ctrl held) and a mouse wheel are left to the controls: they zoom.
		if (e.ctrlKey || !fromTrackpad(e)) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.shiftKey) {
			// As if dragging the view the way the fingers go; some browsers turn a Shift-swipe sideways.
			const height = element().clientHeight;
			steps._rotateLeft((2 * Math.PI * -e.deltaX * controls.rotateSpeed) / height);
			steps._rotateUp((2 * Math.PI * -e.deltaY * controls.rotateSpeed) / height);
		} else steps._pan(-e.deltaX, -e.deltaY);
		controls.update();
	}

	// Safari reports a pinch as gesture events instead (scale relative to its start).
	let pinch = 1;
	const ongesturestart = (e: Event) => {
		e.preventDefault();
		pinch = 1;
	};
	const ongesturechange = (e: Event) => {
		const scale = (e as Event & { scale: number }).scale;
		e.preventDefault();
		if (!scale) return;
		steps._dollyIn(pinch / scale);
		pinch = scale;
		controls.update();
	};

	dom.addEventListener('wheel', onwheel, { capture: true, passive: false });
	dom.addEventListener('gesturestart', ongesturestart);
	dom.addEventListener('gesturechange', ongesturechange);
	return () => {
		dom.removeEventListener('wheel', onwheel, { capture: true });
		dom.removeEventListener('gesturestart', ongesturestart);
		dom.removeEventListener('gesturechange', ongesturechange);
	};
}

/** How fast a mouse wheel zooms, against the controls' own speed of 1. */
export const MOUSE_ZOOM = 2.5;

/**
 * Steer a 3D view with the chosen device. Either way the mouse buttons are the usual ones: left
 * drags to orbit, right and middle drag to pan. With a trackpad, trackpadMode does the rest; with
 * a mouse every wheel turn zooms (never taken for a swipe), towards what's under the pointer,
 * about 12% a click (the controls' own 5% feels slow on a wheel; a pinch keeps its own speed).
 * Returns a function that undoes it.
 */
export function navigate(dom: HTMLElement, controls: OrbitControls, device: Pointing): () => void {
	controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.PAN };
	controls.zoomToCursor = device === 'mouse';
	controls.zoomSpeed = device === 'mouse' ? MOUSE_ZOOM : 1;
	return device === 'trackpad' ? trackpadMode(dom, controls) : () => {};
}

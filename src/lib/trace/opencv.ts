import opencvUrl from '@techstark/opencv-js/dist/opencv.js?url';
import type { OpenCV } from './trace';

let loading: Promise<OpenCV> | null = null;

/** Wait for an Emscripten build of OpenCV to finish initialising. */
export async function readyOpenCV(exported: unknown): Promise<OpenCV> {
	let cv: OpenCV = await exported;
	if (!cv.Mat) await new Promise<void>((resolve) => (cv.onRuntimeInitialized = resolve));
	// Some builds leave a `then` on the module, which would make awaiting it loop.
	if (typeof cv.then === 'function') delete cv.then;
	return cv;
}

/**
 * Load OpenCV.js in the browser (~13 MB, fetched on first use and then cached).
 * The package's main export is a Promise, which bundlers' module interop mangles,
 * so we fetch the UMD script and run it against a CommonJS-style `module` object.
 */
export function loadOpenCV(): Promise<OpenCV> {
	loading ??= (async () => {
		const res = await fetch(opencvUrl);
		if (!res.ok) throw new Error(`Could not load OpenCV (${res.status})`);
		const module = { exports: {} as unknown };
		new Function('module', 'exports', await res.text())(module, module.exports);
		return readyOpenCV(module.exports);
	})();
	loading.catch(() => (loading = null));
	return loading;
}

import { download } from './files';
import type { PrintArea } from './printers';

/** Served by vite-plugins/open-in-slicer.ts when Binto runs locally. */
const ENDPOINT = '/api/open-in-slicer';

export type SlicerResult = { opened: true; path: string } | { opened: false; filename: string };

/**
 * Hand an STL to Bambu Studio. When Binto runs locally, its server saves the file
 * and opens it in the slicer. Without that server (a static deployment), the file
 * is downloaded instead, to open by hand.
 */
export async function sendToSlicer(data: Uint8Array, name: string): Promise<SlicerResult> {
	let res: Response | null = null;
	try {
		res = await fetch(`${ENDPOINT}?name=${encodeURIComponent(name)}`, {
			method: 'POST',
			headers: { 'Content-Type': 'model/stl' },
			body: data as BodyInit
		});
	} catch {
		// Network error: no local server.
	}
	if (!res || res.status === 404 || res.status === 405) {
		const filename = `${name}.stl`;
		download(data, filename, 'model/stl');
		return { opened: false, filename };
	}
	const body = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(body.error ?? `Could not open Bambu Studio (${res.status})`);
	return { opened: true, path: body.path };
}

/** Served by vite-plugins/bambu-project.ts when Binto runs locally on a Mac with Bambu Studio. */
const PRINTER_ENDPOINT = '/api/printer';
const PROJECT_ENDPOINT = '/api/print-project';
const DEFAULT_BED = { w: 256, d: 256 };

/**
 * Running locally: where parts may go on the bed of the printer selected in Bambu Studio. Null
 * on the website, where there's no local server to ask.
 */
export async function localPrinter(): Promise<{ area: PrintArea } | null> {
	try {
		const res = await fetch(PRINTER_ENDPOINT);
		if (res.ok) return { area: (await res.json()).bed ?? DEFAULT_BED };
		// The local server is there, but Bambu Studio isn't set up: a common bed.
		if (res.status === 501) return { area: DEFAULT_BED };
	} catch {
		// No local server.
	}
	return null;
}

export type ProjectResult = { opened: true; path: string } | { opened: false; reason: string };

/**
 * Open a multi-plate project in Bambu Studio. When that isn't possible here (no local
 * server, not a Mac, Bambu Studio missing), says why, so the caller can fall back.
 */
export async function sendProject(zip: Uint8Array, name: string): Promise<ProjectResult> {
	let res: Response | null = null;
	try {
		res = await fetch(`${PROJECT_ENDPOINT}?name=${encodeURIComponent(name)}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/zip' },
			body: zip as BodyInit
		});
	} catch {
		// Network error: no local server.
	}
	if (!res || res.status === 404 || res.status === 405) {
		return { opened: false, reason: 'Print plates need Binto running on your Mac.' };
	}
	const body = await res.json().catch(() => ({}));
	if (res.status === 501) return { opened: false, reason: body.error ?? 'Bambu Studio is not set up.' };
	if (!res.ok) throw new Error(body.error ?? `Could not open Bambu Studio (${res.status})`);
	return { opened: true, path: body.path };
}

/** Served by the Cloudflare Worker (worker/index.ts) when Binto runs on the website. */
const FILE_ENDPOINT = '/api/print-file';

/**
 * Bambu Studio's link for opening a 3MF from a web address, as MakerWorld's "Open in Bambu
 * Studio" uses it. On a Mac it's bambustudioopen://, then the address, encoded (tried: the
 * bambustudio://open?file= form opens nothing there). Elsewhere the second form is the guess.
 */
export function bambuLink(url: string): string {
	const mac = /Mac/i.test(navigator.platform || navigator.userAgent);
	return mac ? `bambustudioopen://${encodeURIComponent(url)}` : `bambustudio://open?file=${encodeURIComponent(url)}`;
}

/** The website took too many prints from this address in a minute (see worker/index.ts): none was kept. */
export class TooManyPrints extends Error {}

/**
 * On the website: keep a 3MF for a day where Bambu Studio can download it, and ask the browser
 * to open it there. False when there's nowhere to keep it (no Worker, e.g. a plain static host).
 */
export async function openFromWeb(file: Uint8Array, name: string): Promise<boolean> {
	let res: Response | null = null;
	try {
		res = await fetch(`${FILE_ENDPOINT}?name=${encodeURIComponent(name)}`, {
			method: 'POST',
			headers: { 'Content-Type': 'model/3mf' },
			body: file as BodyInit
		});
	} catch {
		// Network error: nowhere to keep it.
	}
	if (!res || res.status === 404 || res.status === 405) return false;
	const body = await res.json().catch(() => ({}));
	if (res.status === 429) throw new TooManyPrints(body.error ?? 'Too many prints at once.');
	if (!res.ok || !body.url) throw new Error(body.error ?? `Could not send the print (${res.status})`);
	location.assign(bambuLink(body.url));
	return true;
}

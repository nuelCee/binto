import { track } from '../analytics';
import type { TraceOptions, TraceResult } from './trace';
import type { TraceEvent, TraceRequest, TraceResponse } from './trace.worker';

type Pending = { resolve: (r: never) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, Pending>();

/**
 * The last photo traced, for `retrace`; and the one the worker holds, or will once it's done
 * what it's been asked (none after it's been let go, or when a photo wouldn't trace).
 */
let held: Blob | null = null;
let inWorker: Blob | null = null;

/**
 * The learned tracer's model holds a lot of memory (the graphics card's, mostly) while it's
 * loaded. Once nothing has been traced for this long (ms) the worker is let go, and all of it
 * with it; the next photo starts another, with the model's files already in the browser.
 */
const IDLE_MS = 5 * 60_000;
let modelReady = false;
let idle: ReturnType<typeof setTimeout> | undefined;

function letGo() {
	worker?.terminate();
	worker = null;
	inWorker = null;
	modelReady = false;
	heard?.(null);
}

/** Start (or stop) counting towards letting the worker go. */
function rest() {
	clearTimeout(idle);
	if (!modelReady || pending.size) return;
	idle = setTimeout(() => !pending.size && letGo(), IDLE_MS);
}

/** How far along the model's download is (0–1), or null when none is under way. */
let heard: ((share: number | null) => void) | null = null;
export function onModelDownload(listener: (share: number | null) => void) {
	heard = listener;
}

function getWorker(): Worker {
	if (worker) return worker;
	const made = new Worker(new URL('./trace.worker.ts', import.meta.url), { type: 'module' });
	made.onmessage = (e: MessageEvent<TraceResponse | TraceEvent>) => {
		const res = e.data;
		if ('event' in res) {
			modelReady = res.state === 'ready';
			heard?.(res.state === 'loading' ? res.progress.loaded / res.progress.total : null);
			rest();
			return;
		}
		const p = pending.get(res.id);
		if (!p) return;
		pending.delete(res.id);
		rest();
		if (res.ok) p.resolve(('result' in res ? res.result : res.photo) as never);
		else p.reject(res.userFacing ? new Error(res.error) : new Error(`Tracing failed: ${res.error}`));
	};
	// The worker itself broke (out of memory, say): whatever was waiting on it fails, and the next photo starts another.
	made.onerror = () => {
		if (worker !== made) return;
		const waiting = [...pending.values()];
		pending.clear();
		letGo();
		for (const p of waiting) p.reject(new Error('Tracing failed: the tracer stopped. Try again.'));
	};
	return (worker = made);
}

type Request = TraceRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

function send<T = TraceResult>(req: Request): Promise<T> {
	const id = nextId++;
	clearTimeout(idle);
	return new Promise<T>((resolve, reject) => {
		pending.set(id, { resolve, reject });
		getWorker().postMessage({ ...req, id });
	});
}

/**
 * Whether to try the learned tracer here: the browser lets a page use the graphics card, on a
 * computer (a phone or tablet hasn't the memory to spare for it). The worker still checks that
 * the card is a real one and that the model runs right on it; where it can't, the first tracer does.
 */
function canLearn(): boolean {
	if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false;
	const handheld = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	return !handheld && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) >= 4;
}

/** A photo every browser can open: HEIC is converted to JPEG (keeping its lens info); others pass through. */
export const preparePhoto = (file: Blob) => send<Blob>({ kind: 'prepare', file });

/** Whether a picked file looks like a photo: by its type, or by name for HEIC (often typeless outside Safari). */
export const isPhotoFile = (file: File) => file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name);

function load(file: Blob, options: TraceOptions) {
	// The worker drops the photo it had as soon as it starts on this one.
	inWorker = file;
	return send({ kind: 'load', file, options, learned: canLearn() }).then(
		(result) => ((held = file), result),
		(err: Error) => {
			// It may not have opened: the next trace of it starts afresh (unless another photo has been sent since).
			if (inWorker === file) inWorker = null;
			throw err;
		}
	);
}

/** Decode a photo and trace it. The photo is kept in the worker for `retrace`. Each try is counted. */
export const tracePhoto = (file: Blob, options: TraceOptions = {}) =>
	load(file, options).then(
		(result) => (track('photo_traced', { tracer: result.tracer, sheet: result.plain ? 'plain' : 'calibration' }), result),
		(err: Error) => {
			// What went wrong, in the words shown (no sheet found, too dark…): never the photo.
			track('trace_failed', { reason: err.message.slice(0, 120) });
			throw err;
		}
	);

/** Trace the last photo again with different options (e.g. a new threshold). */
export const retrace = (options: TraceOptions) =>
	// The worker may have been let go since: then the photo is opened in a new one.
	!inWorker && held ? load(held, options) : send({ kind: 'retrace', options, learned: canLearn() });

/**
 * Trace `file` again with different options: quickly if it's the photo the worker holds, else
 * by opening it again (another tool may have been traced since, or its trace remembered).
 */
export const retraceFor = (file: Blob, options: TraceOptions) => (file === inWorker ? retrace(options) : load(file, options));

/**
 * Get ready before the user picks a photo: OpenCV starts downloading, and with `model` (a
 * click that leads to picking one, not a mere hover) the learned tracer's model too.
 */
export function warmUp(model = false) {
	const w = getWorker();
	if (!model || !canLearn()) return;
	w.postMessage({ kind: 'warm' } satisfies TraceRequest);
	// A model already loaded is kept that much longer.
	rest();
}

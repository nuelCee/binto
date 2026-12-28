/**
 * Each photo's trace, kept in IndexedDB beside the photo, so editing a traced tool opens at
 * once rather than tracing the photo all over again. Its flattened photo is kept as a JPEG,
 * not the raw pixels (several MB). A database of its own: adding a store to the photos' one
 * would wait on any older tab still open. Fails soft, as photos.ts does: without it, the
 * photo is just traced again.
 */
import type { TraceResult } from '../trace/trace';

const DB_NAME = 'binto-traces';
const STORE = 'traces';
/** Bumped when what's kept changes: older records are traced again. */
const FORMAT = 1;
/** What a trace kept before the learned tracer leaves unsaid: found by its edges, on the calibration sheet as printed. */
const AS_BEFORE = { tracer: 'classic', scale: 1, plain: false, offPhoto: false } as const;

/** A trace as kept: the flattened photo comes back as an image, its pixels left out. */
export interface SavedTrace {
	result: TraceResult;
	image: Blob;
}

interface TraceRecord {
	format: number;
	result: Omit<TraceResult, 'preview'> & { preview: Omit<TraceResult['preview'], 'data'> };
	image: Blob;
}

let opening: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
	opening ??= new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
	opening.catch(() => (opening = null));
	return opening;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	return db().then(
		(d) =>
			new Promise<T>((resolve, reject) => {
				const req = fn(d.transaction(STORE, mode).objectStore(STORE));
				req.onsuccess = () => resolve(req.result);
				req.onerror = () => reject(req.error);
			})
	);
}

/** The flattened photo as a JPEG. */
export function previewImage({ width, height, data }: TraceResult['preview']): Promise<Blob> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
	return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No image'))), 'image/jpeg', 0.9));
}

/** Keep a trace under its key (its photo, then how it was read); the image is made from it if not given. */
export async function saveTrace(key: string, result: TraceResult, image?: Blob): Promise<void> {
	try {
		const { data: _, ...preview } = result.preview;
		const record: TraceRecord = { format: FORMAT, result: { ...result, preview }, image: image ?? (await previewImage(result.preview)) };
		await run('readwrite', (s) => s.put(record, key));
	} catch {
		// Not kept: it's traced again next time.
	}
}

export async function loadTrace(key: string): Promise<SavedTrace | null> {
	try {
		const record = (await run('readonly', (s) => s.get(key))) as TraceRecord | undefined;
		if (!record || record.format !== FORMAT || !(record.image instanceof Blob)) return null;
		return { result: { ...AS_BEFORE, ...record.result, preview: { ...record.result.preview, data: new Uint8ClampedArray(0) } }, image: record.image };
	} catch {
		return null;
	}
}

/** Delete traces of photos no cutout refers to any more (keys start with the photo's). */
export async function pruneTraces(inUse: Set<string>) {
	try {
		const keys = (await run('readonly', (s) => s.getAllKeys())) as string[];
		await Promise.all(keys.filter((k) => !inUse.has(k.split('|')[0])).map((k) => run('readwrite', (s) => s.delete(k))));
	} catch {
		// Nothing to clean up, or storage unavailable.
	}
}

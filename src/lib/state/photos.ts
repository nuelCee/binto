/**
 * Original photos of traced tools, kept in IndexedDB so the outline can be
 * edited against the photo later. Photos are a few MB each, far too big for
 * localStorage. Storage can be unavailable (private windows), so every call
 * fails soft: editing still works, just without the photo.
 */

/** Named for the app's earlier name (Udafy); renaming it would lose saved photos. */
import { pruneTraces } from './traces';

const DB_NAME = 'udafy';
const STORE = 'photos';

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

export async function savePhoto(id: string, photo: Blob): Promise<boolean> {
	try {
		await run('readwrite', (s) => s.put(photo, id));
		return true;
	} catch {
		return false;
	}
}

export async function loadPhoto(id: string): Promise<Blob | null> {
	try {
		return ((await run('readonly', (s) => s.get(id))) as Blob | undefined) ?? null;
	} catch {
		return null;
	}
}

/** Delete photos no cutout refers to any more, and their traces. */
export async function prunePhotos(inUse: Set<string>) {
	pruneTraces(inUse);
	try {
		const keys = (await run('readonly', (s) => s.getAllKeys())) as string[];
		await Promise.all(keys.filter((k) => !inUse.has(k)).map((k) => run('readwrite', (s) => s.delete(k))));
	} catch {
		// Nothing to clean up, or storage unavailable.
	}
}

/** Whether a photo is kept in this browser (a copy pasted from another browser leaves it there). */
export async function hasPhoto(id: string): Promise<boolean> {
	try {
		return (await run('readonly', (s) => s.count(id))) > 0;
	} catch {
		return false;
	}
}

/**
 * Whether a photo added again is the one a shape was traced from: its trace lies where the kept
 * shape is on the page (mm), each edge within a little (points moved by hand, rounded corners),
 * and the tool it finds falls inside the shape kept.
 */
export function sameTool(traced: [number, number][][], kept: [number, number][][]): boolean {
	if (!traced.flat().length || !kept.flat().length) return false;
	const a = bounds(traced);
	const b = bounds(kept);
	const near = (u: number, v: number, size: number) => Math.abs(u - v) <= Math.max(6, size * 0.1);
	const w = b.x1 - b.x0;
	const h = b.y1 - b.y0;
	if (!near(a.x0, b.x0, w) || !near(a.x1, b.x1, w) || !near(a.y0, b.y0, h) || !near(a.y1, b.y1, h)) return false;
	// Sampled across the traced tool: how much of it is inside what's kept.
	const step = Math.max(a.x1 - a.x0, a.y1 - a.y0) / 60;
	let tool = 0;
	let inside = 0;
	for (let x = a.x0 + step / 2; x < a.x1; x += step)
		for (let y = a.y0 + step / 2; y < a.y1; y += step) {
			if (!within(traced, x, y)) continue;
			tool++;
			if (within(kept, x, y)) inside++;
		}
	return tool > 0 && inside / tool > 0.85;
}

function bounds(polys: [number, number][][]) {
	const pts = polys.flat();
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Inside the shape: an odd number of its edges to the right (holes are loops too). */
function within(polys: [number, number][][], x: number, y: number): boolean {
	let odd = false;
	for (const poly of polys)
		for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
			const [xi, yi] = poly[i];
			const [xj, yj] = poly[j];
			if (yi > y !== yj > y && x < xi + ((y - yi) / (yj - yi)) * (xj - xi)) odd = !odd;
		}
	return odd;
}

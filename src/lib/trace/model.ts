import files from './tracer-files.json';
import type { ModelSpec, See } from './learned';

/**
 * The learned tracer's model, in the browser: ONNX Runtime on the graphics card (WebGPU), and
 * the model's file. Both come from the site itself (scripts/tracer-files.mjs puts them in
 * static/tracer/), so nothing is fetched from anyone else and a photo never leaves the browser.
 *
 * The files are big (about 80 MB down, once), so they're kept in the browser's cache storage
 * and checked each time they're opened. A browser that can't run the model, or a download that
 * fails, isn't an error to anyone: the first tracer (trace.ts) traces instead.
 */

export const MODEL: ModelSpec = { size: files.model.size, mean: files.model.mean, std: files.model.std };

/** How much of the model has come down (bytes). Told only while it's downloading. */
export interface Progress {
	loaded: number;
	total: number;
}

/** This browser can't run the model, however often it's asked. */
export class NoModel extends Error {}

/** Where the browser keeps the files between visits. */
const KEPT = 'binto-tracer';
/** The self-test's answer must cover its made-up shape this well (overlap over union). */
const SELF_TEST = 0.9;

type Bytes = Uint8Array<ArrayBuffer>;

/** The parts of ONNX Runtime used here. */
interface OrtTensor {
	type: string;
	data: unknown;
	dims: readonly number[];
}
interface OrtSession {
	inputNames: readonly string[];
	outputNames: readonly string[];
	inputMetadata?: readonly { type?: string }[];
	run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
	release(): Promise<void>;
}
interface Ort {
	env: { logLevel?: string; wasm: { numThreads?: number; wasmPaths?: string; wasmBinary?: ArrayBufferLike | Uint8Array } };
	Tensor: new (type: 'float32' | 'float16', data: Float32Array | Uint16Array, dims: number[]) => OrtTensor;
	InferenceSession: { create(model: Uint8Array, options: Record<string, unknown>): Promise<OrtSession> };
}

const site = () => self.location.origin + '/';

/** IEEE half → number, for a model that answers in half precision. */
function halfToFloat(h: number): number {
	const s = h & 0x8000 ? -1 : 1;
	const e = (h >> 10) & 0x1f;
	const f = h & 0x3ff;
	if (e === 0) return s * 2 ** -14 * (f / 1024);
	if (e === 31) return f ? NaN : s * Infinity;
	return s * 2 ** (e - 15) * (1 + f / 1024);
}

/** Number → IEEE half (round to nearest), for a model that takes half precision. */
function floatToHalf(v: number): number {
	if (Number.isNaN(v)) return 0x7e00;
	const s = v < 0 || Object.is(v, -0) ? 0x8000 : 0;
	const a = Math.abs(v);
	if (a >= 65520) return s | 0x7c00;
	if (a < 2 ** -24) return s;
	let e = Math.floor(Math.log2(a));
	if (e < -14) return s | Math.round(a / 2 ** -24);
	let f = Math.round((a / 2 ** e - 1) * 1024);
	if (f === 1024) ((f = 0), e++);
	return s | ((e + 15) << 10) | f;
}

/** The browser lets a page use a real graphics card (not one drawn by the processor). */
async function graphicsCard(): Promise<void> {
	type Adapter = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
	const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
	const adapter = await gpu?.requestAdapter().catch(() => null);
	if (!adapter) throw new NoModel('No graphics card for pages in this browser.');
	if (adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) throw new NoModel('Only a software graphics card in this browser.');
}

/**
 * One of the files: from the browser's cache storage if it's kept there (and the size it
 * should be), else downloaded and kept. `onBytes` hears of bytes as they arrive, and whether
 * they came down just now.
 */
async function file(url: string, bytes: number | null, kept: Cache | null, onBytes?: (n: number, fresh: boolean) => void): Promise<Bytes> {
	const had = await kept?.match(url).catch(() => undefined);
	if (had) {
		const data = new Uint8Array(await had.arrayBuffer());
		if (bytes === null || data.length === bytes) {
			onBytes?.(data.length, false);
			return data;
		}
		await kept?.delete(url).catch(() => {});
	}
	// Kept in cache storage, it needn't be in the browser's own cache as well: they're big.
	const res = await fetch(url, kept ? { cache: 'no-store' } : undefined);
	if (!res.ok || !res.body) throw new Error(`${url} answered ${res.status}`);
	const reader = res.body.getReader();
	const chunks: Uint8Array[] = [];
	let got = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		got += value.length;
		onBytes?.(value.length, true);
	}
	const data = new Uint8Array(got);
	let at = 0;
	for (const chunk of chunks) {
		data.set(chunk, at);
		at += chunk.length;
	}
	if (bytes !== null && got !== bytes) throw new Error(`${url} came down the wrong size (${got} bytes).`);
	await kept?.put(url, new Response(data, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
	return data;
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

/** The runtime's WebAssembly: sent gzipped (it's over the host's size for one file), unpacked here. */
async function runtimeWasm(url: string, kept: Cache | null): Promise<Bytes> {
	let data = await file(url, null, kept);
	// A server that unpacks it on the way hands over the WebAssembly itself.
	if (data[0] === 0x1f && data[1] === 0x8b) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
	const wasm = data[0] === 0x00 && data[1] === 0x61 && data[2] === 0x73 && data[3] === 0x6d;
	if (!wasm || data.length !== files.runtime.wasmBytes) {
		await kept?.delete(url).catch(() => {});
		throw new Error("The tracer's runtime didn't come down whole.");
	}
	return data;
}

/** The model's file: its parts, joined, and checked against the hash it's pinned to. */
async function modelFile(base: string, kept: Cache | null, onProgress?: (p: Progress) => void): Promise<Bytes> {
	const { file: name, bytes, partBytes, sha256 } = files.model;
	const count = Math.ceil(bytes / partBytes);
	const urls = Array.from({ length: count }, (_, i) => `${base}${name}.part${i}`);
	let loaded = 0;
	// Only a download is worth telling of: a model already kept opens in a moment.
	const heard = (n: number, fresh: boolean) => {
		loaded += n;
		if (fresh) onProgress?.({ loaded: Math.min(bytes, loaded), total: bytes });
	};
	const parts = await Promise.all(urls.map((url, i) => file(url, Math.min(partBytes, bytes - i * partBytes), kept, heard)));
	const whole = new Uint8Array(bytes);
	parts.forEach((part, i) => whole.set(part, i * partBytes));
	if (hex(await crypto.subtle.digest('SHA-256', whole)) !== sha256) {
		await Promise.all(urls.map((url) => kept?.delete(url).catch(() => {})));
		throw new Error("The tracer's model didn't come down whole.");
	}
	return whole;
}

/** A made-up picture with a known answer: a dark L on white. Graphics drivers differ; this tells one that gets the sums wrong. */
function selfTest(size: number): { picture: Float32Array; inside: (x: number, y: number) => boolean } {
	const inside = (x: number, y: number) => (Math.abs(x - 0.42) < 0.07 && Math.abs(y - 0.5) < 0.3) || (Math.abs(y - 0.73) < 0.07 && x > 0.35 && x < 0.75);
	const n = size * size;
	const picture = new Float32Array(3 * n);
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const v = (inside((x + 0.5) / size, (y + 0.5) / size) ? 40 : 235) / 255;
			for (let c = 0; c < 3; c++) picture[c * n + y * size + x] = (v - MODEL.mean[c]) / MODEL.std[c];
		}
	return { picture, inside };
}

/** A model made ready, and how to let go of it. */
export interface Loaded {
	see: See;
	release(): Promise<void>;
}

/**
 * Get the model ready: check the graphics card, fetch (or open) the files, build the model on
 * the card, and try it on a picture with a known answer. Throws `NoModel` where this browser
 * can't run it, and anything else where it might another time (the download failed).
 */
export async function loadModel(onProgress?: (p: Progress) => void): Promise<Loaded> {
	await graphicsCard();
	const [runtimeBase, modelBase] = [site() + files.runtime.dir, site() + files.model.dir];
	const kept = await (async () => {
		try {
			const cache = await caches.open(KEPT);
			// Files of an earlier version aren't needed again.
			for (const request of await cache.keys()) if (!request.url.startsWith(runtimeBase) && !request.url.startsWith(modelBase)) await cache.delete(request);
			return cache;
		} catch {
			return null; // No cache storage here (private browsing, some browsers): the browser's own cache will do.
		}
	})();
	const [wasm, model] = await Promise.all([runtimeWasm(runtimeBase + files.runtime.wasmGz, kept), modelFile(modelBase, kept, onProgress)]);

	// (A failed fetch of the runtime's code is a failed download, like the files above: it may work another time.)
	const ort = (await import(/* @vite-ignore */ runtimeBase + files.runtime.module)) as Ort;
	let session: OrtSession;
	try {
		ort.env.logLevel = 'error';
		// One thread: more would need the whole site served with cross-origin isolation, and the work is on the graphics card anyway.
		ort.env.wasm.numThreads = 1;
		ort.env.wasm.wasmPaths = runtimeBase;
		ort.env.wasm.wasmBinary = wasm.buffer;
		session = await ort.InferenceSession.create(model, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' });
		// Started: the runtime needn't hold its WebAssembly's bytes any longer.
		ort.env.wasm.wasmBinary = undefined;
	} catch (err) {
		throw new NoModel(`The model wouldn't start on this graphics card: ${err instanceof Error ? err.message : String(err)}`);
	}
	const half = session.inputMetadata?.[0]?.type === 'float16';
	const dims = [1, 3, MODEL.size, MODEL.size];

	// One picture at a time: the runtime won't take two at once.
	let last: Promise<unknown> = Promise.resolve();
	const see: See = (picture) => {
		const run = last.then(async () => {
			const tensor = half ? new ort.Tensor('float16', Uint16Array.from(picture, floatToHalf), dims) : new ort.Tensor('float32', picture, dims);
			const out = (await session.run({ [session.inputNames[0]]: tensor }))[session.outputNames[0]];
			const [height, width] = [out.dims[out.dims.length - 2], out.dims[out.dims.length - 1]];
			const raw = out.data as ArrayLike<number>;
			const data = out.type === 'float16' && raw instanceof Uint16Array ? Float32Array.from(raw, halfToFloat) : raw;
			return { data, width, height };
		});
		last = run.catch(() => {});
		return run;
	};
	const release = () => session.release().catch(() => {});

	try {
		const { picture, inside } = selfTest(MODEL.size);
		const { data, width, height } = await see(picture);
		// In logits or in 0–1, as learned.ts reads it.
		let logits = false;
		for (let i = 0; i < width * height && !logits; i++) logits = data[i] < -0.01 || data[i] > 1.01;
		let [both, either] = [0, 0];
		for (let y = 0; y < height; y++)
			for (let x = 0; x < width; x++) {
				const on = data[y * width + x] > (logits ? 0 : 0.5);
				const is = inside((x + 0.5) / width, (y + 0.5) / height);
				if (on && is) both++;
				if (on || is) either++;
			}
		if (!(both / Math.max(1, either) >= SELF_TEST)) throw new Error(`its test picture came out ${Math.round((100 * both) / Math.max(1, either))}% right`);
	} catch (err) {
		await release();
		throw new NoModel(`The model doesn't run right on this graphics card: ${err instanceof Error ? err.message : String(err)}`);
	}
	return { see, release };
}

import { isHeif, readExif, withFocal35 } from './exif';
import { traceLearned } from './learned';
import { loadModel, MODEL, NoModel, type Loaded, type Progress } from './model';
import { loadOpenCV } from './opencv';
import { locate, type Page } from './page';
import { MAX_PHOTO_EDGE, traceByEdges, TraceError, type OpenCV, type RgbaImage, type TraceOptions, type TraceResult } from './trace';

export type TraceRequest =
	| { id: number; kind: 'prepare'; file: Blob }
	/** `learned`: the learned tracer may be tried here (a computer whose browser lets a page use its graphics card). */
	| { id: number; kind: 'load'; file: Blob; options: TraceOptions; learned: boolean }
	| { id: number; kind: 'retrace'; options: TraceOptions; learned: boolean }
	/** Start getting the learned tracer's model ready, before a photo is picked. No answer. */
	| { kind: 'warm' };

export type TraceResponse =
	| { id: number; ok: true; result: TraceResult }
	| { id: number; ok: true; photo: Blob }
	| { id: number; ok: false; error: string; userFacing: boolean };

/** Told on its own, as the learned tracer's model comes and goes: coming down, ready, or not to be had here. */
export type TraceEvent = { event: 'model'; state: 'loading'; progress: Progress } | { event: 'model'; state: 'ready' | 'none' };

/**
 * A trace waits for the model while it's still coming (the first time it's most of 80 MB): until
 * nothing has been heard of it for `MODEL_STALL_MS`, or `MODEL_WAIT_MS` in all. Then it's traced
 * the first way, and the next photo gets the model.
 */
const MODEL_STALL_MS = 45_000;
const MODEL_WAIT_MS = 5 * 60_000;
/** A graphics card that takes this long over a photo (ms) is no help: the first tracer does the rest of the visit. */
const TOO_SLOW_MS = 30_000;

// Start fetching OpenCV as soon as the worker exists, before a photo is picked.
loadOpenCV().catch(() => {});

/** The last decoded photo, so changing settings doesn't re-decode it. */
let photo: RgbaImage | null = null;
/** Its lens focal length (35 mm-equivalent) from EXIF, if recorded. */
let focal35: number | null = null;
/** Where its page was found, by what was asked: finding it again for each setting would be wasted. */
let located: { asked: string; page: Page } | null = null;

const tell = (event: TraceEvent) => self.postMessage(event);

/** The learned tracer's model: coming, ready, or (`noModel`) not to be had this visit. */
let model: Promise<Loaded> | null = null;
let noModel = false;
let failures = 0;
/** When the model coming down was last heard of (`performance.now()`). */
let modelNews = 0;

function wantModel(): Promise<Loaded> | null {
	if (noModel) return null;
	if (!model) {
		modelNews = performance.now();
		const loading = loadModel((progress) => {
			modelNews = performance.now();
			tell({ event: 'model', state: 'loading', progress });
		}).then(
			(loaded) => (tell({ event: 'model', state: 'ready' }), loaded),
			(err) => {
				model = null;
				// A browser that can't run it never will; a download gets one more try.
				if (err instanceof NoModel || ++failures >= 2) noModel = true;
				console.warn('Binto: tracing the first way.', err);
				tell({ event: 'model', state: 'none' });
				throw err;
			}
		);
		loading.catch(() => {});
		model = loading;
	}
	return model;
}

/** No more of the model this visit: the graphics card gave out, or is too slow to help. */
function dropModel(why: unknown) {
	console.warn('Binto: tracing the first way from here.', why);
	noModel = true;
	model?.then((loaded) => loaded.release()).catch(() => {});
	model = null;
	tell({ event: 'model', state: 'none' });
}

/** The model once it's ready, or null if it isn't to be had, or has gone too quiet to wait for. */
function modelFor(loading: Promise<Loaded>): Promise<Loaded | null> {
	const started = performance.now();
	return new Promise((resolve) => {
		const done = (loaded: Loaded | null) => (clearInterval(watch), resolve(loaded));
		const watch = setInterval(() => {
			const now = performance.now();
			if (now - modelNews > MODEL_STALL_MS || now - started > MODEL_WAIT_MS) done(null);
		}, 1000);
		loading.then(done, () => done(null));
	});
}

async function traceOne(cv: OpenCV, image: RgbaImage, options: TraceOptions, learned: boolean): Promise<TraceResult> {
	const asked = JSON.stringify([options.paper ?? null, options.scale ?? null]);
	if (located?.asked !== asked) located = { asked, page: locate(cv, image, options) };
	const { page } = located;
	const loading = learned && options.tracer !== 'classic' ? wantModel() : null;
	if (loading) {
		const ready = await modelFor(loading);
		if (ready) {
			try {
				const started = performance.now();
				const result = await traceLearned(cv, ready.see, MODEL, image, page, options);
				if (performance.now() - started > TOO_SLOW_MS) dropModel('Too slow on this graphics card.');
				if (result.outlines.length) return result;
			} catch (err) {
				dropModel(err);
			}
		}
	}
	return traceByEdges(cv, image, page, options);
}

async function decode(file: Blob): Promise<RgbaImage> {
	// Applies the EXIF orientation, so portrait phone photos come out upright.
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
	const width = Math.round(bitmap.width * scale);
	const height = Math.round(bitmap.height * scale);
	const canvas = new OffscreenCanvas(width, height);
	const ctx = canvas.getContext('2d')!;
	ctx.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();
	return ctx.getImageData(0, 0, width, height);
}

/**
 * A photo every browser can open. HEIC (the iPhone's default) becomes a JPEG at the
 * size tracing uses, keeping its lens focal length; anything else is left as it is.
 * Safari decodes HEIC itself; elsewhere libheif does (fetched only now).
 */
async function prepare(file: Blob): Promise<Blob> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!isHeif(bytes)) return file;
	const focal = readExif(bytes).focal35;
	let source: ImageBitmap;
	try {
		source = await createImageBitmap(file);
	} catch {
		const { decodeHeic } = await import('./heic');
		let pixels: ImageData;
		try {
			pixels = await decodeHeic(bytes);
		} catch {
			throw new TraceError("Couldn't open that HEIC photo. Try exporting it as a JPEG.");
		}
		source = await createImageBitmap(pixels);
	}
	const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(source.width, source.height));
	const canvas = new OffscreenCanvas(Math.round(source.width * scale), Math.round(source.height * scale));
	canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
	source.close();
	const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
	return new Blob([withFocal35(new Uint8Array(await jpeg.arrayBuffer()), focal) as BlobPart], { type: 'image/jpeg' });
}

async function answer(req: Exclude<TraceRequest, { kind: 'warm' }>) {
	try {
		if (req.kind === 'prepare') {
			self.postMessage({ id: req.id, ok: true, photo: await prepare(req.file) } satisfies TraceResponse);
			return;
		}
		const cv = await loadOpenCV();
		if (req.kind === 'load') {
			photo = located = null;
			focal35 = readExif(new Uint8Array(await req.file.arrayBuffer())).focal35;
			photo = await decode(req.file);
		}
		if (!photo) throw new TraceError('No photo loaded.');
		const result = await traceOne(cv, photo, { ...req.options, focal35 }, req.learned);
		self.postMessage({ id: req.id, ok: true, result } satisfies TraceResponse, {
			transfer: [result.preview.data.buffer]
		});
	} catch (err) {
		const userFacing = err instanceof TraceError;
		self.postMessage({
			id: req.id,
			ok: false,
			error: err instanceof Error ? err.message : String(err),
			userFacing
		} satisfies TraceResponse);
	}
}

// One at a time, in the order asked: a trace can wait on the model, and the next must not overtake it.
let last: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<TraceRequest>) => {
	const req = e.data;
	if (req.kind === 'warm') wantModel();
	else last = last.then(() => answer(req));
};

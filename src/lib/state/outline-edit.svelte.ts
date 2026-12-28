import { centerOutline, uid } from '../gridfinity/factory';
import type { Cutout, TraceSource, Vec2 } from '../gridfinity/types';
import { isPhotoFile, preparePhoto, retraceFor, tracePhoto, warmUp } from '../trace/client';
import { toActualSize, toPhotoSize, type CameraPose } from '../trace/parallax';
import { joined, smoothOutline, smoothStretches } from '../trace/smooth';
import { howTraced, traceAgain, type Paper, type TraceHow, type TraceResult } from '../trace/trace';
import { editor } from './editor.svelte';
import { loadPhoto, sameTool, savePhoto } from './photos';
import { loadTrace, previewImage, saveTrace } from './traces';
import { PointEditor } from './point-editor.svelte';

/** Remembers how much the last tool was smoothed, for the next one; a new tool is smoothed by half otherwise. */
const SMOOTHING_KEY = 'udafy.traceSmoothing';
const SMOOTHING = 0.5;
/** Photo shown around the traced tool while editing (mm). */
export const PHOTO_MARGIN_MM = 12;
/** Wait for typing or sliding to pause before saving or re-tracing (ms). */
const SETTLE_MS = 250;

/**
 * The last few tools' photos and traces, by photo and setting: opening one again just after
 * shows its photo at once, rather than reading and tracing it all over again.
 */
const remembered = new Map<string, { photo: Blob; result: TraceResult; image?: Blob }>();
const REMEMBER = 4;
/**
 * A trace's key: its photo, then how it was read. By its edges at the sheet's own scale, that's
 * the key traces always had, so those kept before the learned tracer still open at once.
 */
const traceKey = (photoId: string, how: TraceHow, sensitivity: number) =>
	`${photoId}|${how.paper}|${sensitivity}` + (how.tracer || (how.scale ?? 1) !== 1 ? `|${how.tracer ?? 'classic'}|${how.scale ?? 1}` : '');
function remember(key: string, photo: Blob, result: TraceResult, image?: Blob) {
	remembered.delete(key);
	remembered.set(key, { photo, result, image });
	while (remembered.size > REMEMBER) remembered.delete(remembered.keys().next().value!);
}
/**
 * Remembered, and kept in browser storage too (see traces.ts), so it opens at once after a
 * reload. `asked` is how the photo was to be read: where this browser couldn't read it that way
 * (the learned tracer isn't everywhere), the trace is good for this visit only.
 */
function keep(photoId: string, asked: TraceHow, photo: Blob, result: TraceResult) {
	const key = traceKey(photoId, asked, result.sensitivity);
	remember(key, photo, result);
	if ((asked.tracer ?? 'classic') === result.tracer) saveTrace(key, result);
}

const copy = (polys: Vec2[][]) => polys.map((poly) => poly.map(([x, y]): Vec2 => [x, y]));
const shift = (polys: Vec2[][], [dx, dy]: Vec2) => polys.map((poly) => poly.map(([x, y]): Vec2 => [x + dx, y + dy]));

function rememberedSmoothing() {
	try {
		const kept = localStorage.getItem(SMOOTHING_KEY);
		const value = kept === null ? NaN : Number(kept);
		return value >= 0 && value <= 1 ? value : SMOOTHING;
	} catch {
		return SMOOTHING;
	}
}

/**
 * Tracing a tool from a photo and editing its outline, right on the canvas, like a
 * vector edit mode.
 *
 * Works exactly like the photo window did, so the cut comes out the same: the points
 * are in the photo's page mm, as the tool appears in the photo; the cut is those points
 * corrected to real size (tool height, and where the phone was) and the line through them
 * smoothed as much as is set, and each finished change is saved through
 * `editor.updateTracedCutout`. On the canvas the page mm sit inside the cutout's own frame,
 * offset by its outline centre. Moving, adding and deleting points comes from PointEditor;
 * each finished change is saved by `commit`.
 */
class OutlineEdit extends PointEditor {
	binId = $state<string | null>(null);
	cutoutId = $state<string | null>(null);

	// `points` (from PointEditor) are what the outline is drawn through: the line itself, until it's smoothed.
	/** What the points start from: the automatic trace, or the saved ones without a photo. */
	base = $state.raw<Vec2[][]>([]);
	/** How much the line through the points is smoothed, up to 1 (see trace/smooth.ts). The points stay as they are. */
	smoothing = $state(0);

	/** How tall the tool is where it's widest (mm); corrects for parallax. */
	toolHeight = $state(0);
	/** Where the phone was, worked out from the photo. */
	camera = $state<CameraPose | null>(null);
	sensitivity = $state(1);

	/** The photo's trace: the sheet, how well it fitted, and the automatic outline. */
	result = $state.raw<TraceResult | null>(null);
	/** The flattened photo behind the outline, in page mm, cropped to the tool. */
	photo = $state.raw<{ url: string; x: number; y: number; w: number; h: number; crop: { x: number; y: number; w: number; h: number } } | null>(null);
	loading = $state(false);
	/** Re-tracing the photo. */
	shaping = $state(false);
	/** Why there's no photo, when there isn't one. */
	note = $state('');
	/** Its photo was kept, but in another browser (it was pasted from there): it can be added again. */
	photoMissing = $state(false);
	/** A just-added tool: what happened to the bin, and the tool height still to fill in. */
	fresh = $state<{ text: string; before: string } | null>(null);

	/** A photo being traced for a bin, or why it failed. Shown on that bin's card. */
	adding = $state<{ binId: string; error: string | null } | null>(null);
	/** Bumped per photo added (and when one is called off), so a trace no longer wanted is ignored. */
	#adds = 0;

	/** Call off the photo being traced: nothing is added. */
	cancelAdd() {
		this.#adds++;
		this.adding = null;
	}

	/** A replacement photo, saved with the next change. */
	#newPhoto: { photoId: string } | null = null;
	/** The photo being edited, to trace again at another setting. */
	#photo: Blob | null = null;
	/** Bumped on every start/stop, so slow work for an old session is ignored. */
	#session = 0;
	#saveTimer: ReturnType<typeof setTimeout> | undefined;

	cutout = $derived.by((): Cutout | null => {
		if (!this.cutoutId) return null;
		const bin = editor.layout.bins.find((b) => b.id === this.binId);
		return bin?.cutouts.find((c) => c.id === this.cutoutId) ?? null;
	});
	active = $derived(this.cutout !== null);

	/** Page mm → the cutout's frame: the outline is stored relative to this centre. */
	center = $derived<Vec2>(this.cutout?.source?.center ?? [0, 0]);
	correcting = $derived(this.camera !== null && this.toolHeight > 0);

	/** The points at real size. */
	real = $derived(this.correcting ? toActualSize(this.points, this.camera!, this.toolHeight) : this.points);
	/** The line through them, as smooth as it's set, at real size (so it's as close to the tool as it's cut): the stretch after each point. */
	#stretches = $derived(this.real.map((poly) => smoothStretches(poly, this.smoothing)));
	/** The outline at real size: what gets cut. */
	actual = $derived(this.#stretches.map(joined));
	/** The outline as it appears in the photo. */
	shape = $derived(this.correcting ? toPhotoSize(this.actual, this.camera!, this.toolHeight) : this.actual);
	/** Hit areas for adding points: the line after each point, as it appears in the photo. */
	segments = $derived(this.correcting ? this.#stretches.map((poly) => toPhotoSize(poly, this.camera!, this.toolHeight)) : this.#stretches);

	/** Start editing a traced cutout on the canvas. */
	start(binId: string, cutout: Cutout, traced?: { result: TraceResult }) {
		if (cutout.shape !== 'outline') return;
		this.stop();
		const session = this.#session;
		this.binId = binId;
		this.cutoutId = cutout.id;
		editor.select(binId, cutout.id);
		this.resync();
		if (traced) this.#usePhoto(session, traced.result);
		else this.#loadPhoto(session);
	}

	/** Bumped when you click something that's out of bounds while editing: the card's Done key pulses. */
	nudge = $state(0);

	/**
	 * Finish editing (Done, the header key, Esc or Enter). Just imported from a photo:
	 * the tool's kept and the card closes. Otherwise it's back to the tool's settings.
	 */
	finish() {
		const imported = this.fresh !== null;
		this.stop();
		if (imported) editor.select(null);
	}

	/** Undo a photo import entirely: no tool, and the bin as it was. (The photo goes at the next tidy-up.) */
	discard() {
		const before = this.fresh?.before;
		this.stop();
		if (before) editor.restoreProject(before);
	}

	stop() {
		this.#flush();
		this.#session++;
		this.#newPhoto = null;
		this.#photo = null;
		if (this.photo) URL.revokeObjectURL(this.photo.url);
		this.photo = null;
		this.result = null;
		this.binId = this.cutoutId = null;
		this.points = [];
		this.base = [];
		this.selected = new Set();
		this.loading = this.shaping = false;
		this.note = '';
		this.photoMissing = false;
		this.fresh = null;
	}

	/** The points and settings as saved on the cutout (after starting, or an undo). */
	resync() {
		const c = this.cutout;
		if (!c) return;
		const s = c.source;
		this.camera = s?.camera ?? (this.result?.camera ? pose(this.result.camera) : null);
		this.toolHeight = s?.toolHeight ?? 0;
		this.sensitivity = s?.sensitivity ?? 1;
		// A smoothed outline keeps its points beside it; otherwise the outline's own are the points.
		const smoothed = !!c.points?.length;
		const real = shift((smoothed ? c.points : c.outline) ?? [], this.center);
		const saved = this.correcting ? toPhotoSize(real, this.camera!, this.toolHeight) : real;
		this.smoothing = smoothed ? (c.smoothing ?? 0) : 0;
		this.points = copy(saved);
		if (!this.result) this.base = saved;
		this.selected = new Set();
	}

	// --- The photo

	/** Trace a new photo for a bin, add the tool, and open it for editing. */
	async addFromPhoto(binId: string, picked: File) {
		if (!isPhotoFile(picked)) {
			this.adding = { binId, error: 'That file is not an image. Choose a JPEG, PNG or HEIC photo.' };
			return;
		}
		this.stop();
		const ticket = ++this.#adds;
		this.adding = { binId, error: null };
		let r: TraceResult;
		let file: Blob;
		try {
			file = await preparePhoto(picked);
			r = await tracePhoto(file);
		} catch (err) {
			if (ticket === this.#adds) this.adding = { binId, error: err instanceof Error ? err.message : String(err) };
			return;
		}
		// Called off, or another photo picked since.
		if (ticket !== this.#adds) return;
		this.adding = null;
		if (r.outlines.length === 0) {
			this.adding = { binId, error: 'No tool found on the sheet. Try a photo with more contrast.' };
			return;
		}
		// Smoothed as much as the last tool was; the bin is fitted to the shape it starts as.
		const smoothing = rememberedSmoothing();
		const shape = r.outlines.map((poly) => smoothOutline(poly, smoothing));
		const photoId = uid();
		// Without storage the tool still works; it just can't show the photo when edited later.
		const stored = await savePhoto(photoId, file);
		if (stored) keep(photoId, howTraced(r), file, r);
		const camera = r.camera ? pose(r.camera) : undefined;
		const source = stored ? { photoId, ...howTraced(r), sensitivity: r.sensitivity, ...(camera && { camera, toolHeight: 0 }) } : undefined;
		// The canvas as it was, so the import can be discarded whole (the bin may grow and turn solid too).
		const before = JSON.stringify(editor.project);
		const { fits, resized } = editor.addTracedCutout(binId, shape, 1, source, smoothing > 0 ? { smoothing, points: r.outlines } : undefined);
		const bin = editor.layout.bins.find((b) => b.id === binId);
		const cutout = bin?.cutouts.at(-1);
		if (!bin || !cutout) return;
		this.start(binId, cutout, { result: r });
		this.#photo = file;
		this.fresh = {
			before,
			text: !fits
				? 'Too big for this bin, with no room to grow it.'
				: resized
					? `Bin grew to ${bin.w}×${bin.d} to fit.`
					: ''
		};
	}

	/**
	 * Bring back the photo this tool was traced from, where it isn't in this browser: traced at
	 * the setting it was, and kept only if it shows the tool where the outline is. The outline
	 * stays as it is.
	 */
	async addPhotoAgain(picked: File) {
		const source = this.cutout?.source;
		if (!source || !isPhotoFile(picked)) {
			if (source) this.note = 'That file is not an image. Choose a JPEG, PNG or HEIC photo.';
			return;
		}
		const session = this.#session;
		const kept = this.base;
		this.loading = true;
		try {
			const file = await preparePhoto(picked);
			const r = await tracePhoto(file, traceAgain(source, source.sensitivity));
			if (session !== this.#session) return;
			if (!sameTool(r.outlines, kept)) {
				this.note = "That's not the photo this tool was traced from. Pick that one, or use a different photo to trace it again.";
				return;
			}
			await savePhoto(source.photoId, file);
			keep(source.photoId, source, file, r);
			this.#photo = file;
			this.camera ??= r.camera ? pose(r.camera) : null;
			this.note = '';
			this.photoMissing = false;
			await this.#usePhoto(session, r);
		} catch (err) {
			if (session === this.#session) this.note = err instanceof Error ? err.message : String(err);
		} finally {
			if (session === this.#session) this.loading = false;
		}
	}

	/** Swap the photo behind this tool: trace it again from scratch. */
	async replacePhoto(picked: File) {
		const c = this.cutout;
		if (!c || !this.binId || !isPhotoFile(picked)) return;
		const session = this.#session;
		this.shaping = true;
		this.note = '';
		try {
			const file = await preparePhoto(picked);
			const r = await tracePhoto(file);
			if (session !== this.#session) return;
			const photoId = uid();
			if (await savePhoto(photoId, file)) {
				this.#newPhoto = { photoId };
				keep(photoId, howTraced(r), file, r);
			}
			this.#photo = file;
			this.camera = r.camera ? pose(r.camera) : this.camera;
			this.sensitivity = r.sensitivity;
			await this.#usePhoto(session, r);
			// A new photo puts the tool somewhere else on the page; keep it where it is in the bin.
			this.reset(true);
		} catch (err) {
			if (session === this.#session) this.note = err instanceof Error ? err.message : String(err);
		} finally {
			if (session === this.#session) this.shaping = false;
		}
	}

	async #loadPhoto(session: number) {
		const source = this.cutout?.source;
		if (!source) {
			this.note = "No photo stored for this tool: editing the outline only.";
			return;
		}
		const key = traceKey(source.photoId, source, source.sensitivity);
		this.loading = true;
		try {
			// Opened just before, or traced in an earlier visit: no tracing again.
			const known = remembered.get(key) ?? (await loadTrace(key));
			if (!known) warmUp(source.tracer === 'learned');
			const stored = (known && 'photo' in known ? known.photo : null) ?? (await loadPhoto(source.photoId));
			if (session !== this.#session) return;
			if (!stored) {
				this.note = "The photo isn't in this browser: editing the outline only.";
				this.photoMissing = true;
				return;
			}
			let r = known?.result;
			if (r) remember(key, stored, r, known!.image);
			else {
				r = await tracePhoto(stored, traceAgain(source, source.sensitivity));
				if (session !== this.#session) return;
				keep(source.photoId, source, stored, r);
			}
			// Kept for tracing again at another setting.
			this.#photo = stored;
			// Older tools saved the phone position only with a tool height.
			this.camera ??= r.camera ? pose(r.camera) : null;
			await this.#usePhoto(session, r, known?.image);
		} catch {
			if (session === this.#session) this.note = "Couldn't open the photo: editing the outline only.";
		} finally {
			if (session === this.#session) this.loading = false;
		}
	}

	/** Show a trace's photo, from its pixels, or as kept (`image`) when it was opened from storage. */
	async #usePhoto(session: number, r: TraceResult, image?: Blob) {
		this.result = r;
		this.base = r.outlines;
		const { width, height, pxPerMm, origin } = r.preview;
		const url = URL.createObjectURL(image ?? (await previewImage(r.preview)));
		if (session !== this.#session) {
			URL.revokeObjectURL(url);
			return;
		}
		if (this.photo) URL.revokeObjectURL(this.photo.url);
		const [x, y] = origin;
		const [w, h] = [width / pxPerMm, height / pxPerMm];
		const a = r.area;
		const b = r.bounds ?? a;
		const m = PHOTO_MARGIN_MM;
		// Round the tool, within what's traced. Where it runs off that: the whole area inside the
		// corner marks (so the marks are the photo's corners), and past them where it runs off, as
		// far as the photo reaches.
		const cut = new Set(r.cutOff);
		const all = cut.size > 0;
		const x0 = cut.has('left') ? x : all ? a.x : Math.max(x, b.x - m);
		const y0 = cut.has('top') ? y : all ? a.y : Math.max(y, b.y - m);
		const x1 = cut.has('right') ? x + w : all ? a.x + a.w : Math.min(x + w, b.x + b.w + m);
		const y1 = cut.has('bottom') ? y + h : all ? a.y + a.h : Math.min(y + h, b.y + b.h + m);
		this.photo = { url, x, y, w, h, crop: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
	}

	// --- Settings that change the real size, the line, or the trace. Saved once typing or sliding pauses.

	setToolHeight(mm: number) {
		this.toolHeight = Math.max(0, mm);
		this.#saveSoon(true);
	}

	/** Smooth the line through the points more, or less: shown as the slider moves, and remembered for the next tool. */
	setSmoothing(amount: number) {
		this.smoothing = Math.min(1, Math.max(0, amount));
		try {
			localStorage.setItem(SMOOTHING_KEY, String(this.smoothing));
		} catch {
			// Not remembering it is fine.
		}
		this.#saveSoon(false);
	}

	/** Trace the photo again with a different edge sensitivity; replaces point edits. */
	setSensitivity(value: number) {
		this.sensitivity = value;
		clearTimeout(this.#saveTimer);
		this.#saveTimer = setTimeout(async () => {
			this.#saveTimer = undefined;
			if (!this.result) return;
			const session = this.#session;
			this.shaping = true;
			try {
				if (!this.#photo) return;
				const how = howTraced(this.result);
				const r = await retraceFor(this.#photo, traceAgain(how, value));
				if (session !== this.#session) return;
				const id = (this.#newPhoto ?? this.cutout?.source)?.photoId;
				if (id) keep(id, how, this.#photo, r);
				this.result = r;
				this.base = r.outlines;
				this.reset();
			} catch (err) {
				if (session === this.#session) this.note = err instanceof Error ? err.message : String(err);
			} finally {
				if (session === this.#session) this.shaping = false;
			}
		}, SETTLE_MS);
	}

	/**
	 * A plain sheet's size is told by its shape; this says it's the other one. Everything read off
	 * the photo changes size with it, so the photo is traced again; replaces point edits.
	 */
	async setPaper(paper: Paper) {
		const was = this.result;
		if (!was || !this.#photo || paper === was.paper || this.shaping) return;
		this.#flush();
		const session = this.#session;
		this.shaping = true;
		this.note = '';
		try {
			const how = { ...howTraced(was), paper };
			const r = await retraceFor(this.#photo, traceAgain(how, this.sensitivity));
			if (session !== this.#session) return;
			const id = (this.#newPhoto ?? this.cutout?.source)?.photoId;
			if (id) keep(id, how, this.#photo, r);
			this.camera = r.camera ? pose(r.camera) : this.camera;
			await this.#usePhoto(session, r);
			// The page is another size now, and the tool somewhere else on it; keep it where it is in the bin.
			this.reset(true);
		} catch (err) {
			if (session === this.#session) this.note = err instanceof Error ? err.message : String(err);
		} finally {
			if (session === this.#session) this.shaping = false;
		}
	}

	#pendingStay: boolean | null = null;

	#saveSoon(stay: boolean) {
		clearTimeout(this.#saveTimer);
		this.#pendingStay = stay;
		this.#saveTimer = setTimeout(() => this.#flush(), SETTLE_MS);
	}

	/** Save a pending change now (e.g. when leaving edit mode mid-typing). */
	#flush() {
		clearTimeout(this.#saveTimer);
		this.#saveTimer = undefined;
		if (this.#pendingStay === null) return;
		const stay = this.#pendingStay;
		this.#pendingStay = null;
		this.commit(stay);
	}

	// --- Editing points (see PointEditor). Each finished change is saved to the cutout as one undo step.

	/** Start again from the automatic trace's points (or the saved ones), smoothed as much as is set. */
	reset(stay = false) {
		this.points = copy(this.base);
		this.selected = new Set();
		this.commit(stay);
	}

	/**
	 * Save the outline and its settings to the cutout. `stay` keeps the tool's middle
	 * where it is in the bin (for size corrections); otherwise the parts you didn't
	 * edit stay put, as when dragging points.
	 */
	override commit(stay = false) {
		const c = this.cutout;
		if (!c || !this.binId || this.points.length === 0) return;
		const outlines = $state.snapshot(this.actual) as Vec2[][];
		// Smoothed, the outline is the line; the points it's drawn through are kept beside it.
		const smoothed = this.smoothing > 0 ? { smoothing: this.smoothing, points: $state.snapshot(this.real) as Vec2[][] } : undefined;
		let source: Omit<TraceSource, 'center'> | undefined;
		const photo = this.#newPhoto ?? c.source;
		if (photo) {
			// How the photo in hand was read; with no photo open, as it was saved.
			const kept = c.source;
			const how: TraceHow = this.result
				? howTraced(this.result)
				: { paper: kept?.paper ?? 'a4', ...(kept?.tracer && { tracer: kept.tracer }), ...(kept?.scale !== undefined && { scale: kept.scale }) };
			source = {
				photoId: photo.photoId,
				...how,
				sensitivity: this.sensitivity,
				...(this.camera && { camera: $state.snapshot(this.camera), toolHeight: this.toolHeight })
			};
		}
		const [x, y] = [c.x, c.y];
		const moved = centerOutline(outlines).center;
		editor.updateTracedCutout(this.binId, c.id, outlines, c.clearance ?? 0, source, smoothed);
		this.#newPhoto = null;
		if (stay) [c.x, c.y] = [x, y];
		// Without a photo the outline has no page position: it's re-centred on itself.
		if (!c.source) {
			const back: Vec2 = [-moved[0], -moved[1]];
			this.points = shift(this.points, back);
			this.base = shift(this.base, back);
		}
	}
}

const pose = (c: CameraPose): CameraPose => ({ x: c.x, y: c.y, height: c.height });

export const outlineEdit = new OutlineEdit();

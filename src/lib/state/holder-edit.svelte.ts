import { untrack } from 'svelte';
import { uid } from '../gridfinity/factory';
import type { Vec2 } from '../gridfinity/types';
import { buildFork } from '../pegboard/client';
import type { ForkPiece } from '../pegboard/build';
import { DEFAULT_FORK, guessBox, guessPegs, mountsOverlap, orientation, pegsBox, pegsPlate, place, type Box, type ForkSettings, type HolderStyle, type Orientation } from '../pegboard/fork';
import { holderPieces } from '../pegboard/holder-meshes';
import { joinedBoards, snapJoined } from '../pegboard/joined';
import { boardSlots, SKADIS, slotCentre } from '../pegboard/skadis';
import { freeSlotFor, shapesClash } from '../pegboard/space';
import { holderShape, holderShapeLocal, takenAround } from '../pegboard/zones.svelte';
import { holderFootprint, type Holder, type HolderSource } from '../pegboard/types';
import { isPhotoFile, preparePhoto, retrace, tracePhoto } from '../trace/client';
import { toActualSize } from '../trace/parallax';
import { howTraced, traceAgain, type Paper, type TraceResult } from '../trace/trace';
import { editor } from './editor.svelte';
import { loadPhoto, sameTool, savePhoto } from './photos';
import { toast } from './toast.svelte';

const NO_TOOL = 'No tool found on the sheet. Try a plainer background, or more light.';

/**
 * Shaping a holder from a photo, on the canvas on its board (as a traced tool is edited in its
 * bin): trace a tool lying on the calibration sheet, stand it the way it should hang, and draw a
 * box over each part it should rest on. Each box is a printed piece, carved round the tool; Done
 * hangs them all on the board together, where they're shown.
 */
const WRONG_PHOTO = "That's not the photo this holder was traced from.";

/** Whether a photo's first trace is the tool a holder was shaped round. */
function sameHolderTool(first: TraceResult, holder: Holder): boolean {
	const tool = first.outlines.slice(0, 1);
	const real = first.camera ? toActualSize(tool, first.camera, holder.thickness / 2) : tool;
	// Kept on the page as first traced: it should cover the same part of it.
	if (holder.traced) return sameTool(real, holder.traced.frame);
	// Older holders: the same size, stood up as it hangs.
	const o = holder.source!.orientation;
	const size = (polys: Vec2[][]) => {
		const pts = polys.flat();
		return [Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]))];
	};
	const [w, h] = size(place(real, orientation(real, o), o.flip));
	const [kw, kh] = size(holder.outline);
	return Math.abs(w - kw) < Math.max(4, kw * 0.1) && Math.abs(h - kh) < Math.max(4, kh * 0.1);
}

class HolderEdit {
	/** The board the holder goes on; null when nothing is being shaped. */
	boardId = $state<string | null>(null);
	/** The holder being reshaped, or null for a new one. */
	holderId = $state<string | null>(null);
	active = $derived(this.boardId !== null);

	trace = $state.raw<TraceResult | null>(null);
	/**
	 * The photo's first trace: the view and the boxes are framed on it, so tracing again at a
	 * new edge setting changes the outline without moving the boxes.
	 */
	first = $state.raw<Vec2[][]>([]);
	/**
	 * A holder being reshaped, as kept from when it was traced (its tool on the page at real size,
	 * and the trace it was framed on): it's shaped from this at once, while its photo opens behind.
	 */
	seed = $state.raw<NonNullable<Holder['traced']> | null>(null);
	/** The flattened sheet, to show under the outline. */
	photoUrl = $state<string | null>(null);
	/** The photo as kept in browser storage, if it could be. */
	photoId = $state<string | null>(null);
	tracing = $state(false);
	/** Opening a holder's photo again to reshape it (it can be reshaped meanwhile, if it was kept as traced). */
	loading = $state(false);
	traceError = $state<string | null>(null);
	/** Edge sensitivity: lower ignores shadows, higher picks up faint edges. */
	sensitivity = $state(1);

	o = $state<Orientation>({ turns: 0, tilt: 0, flip: false });
	/**
	 * Where it's shaped on its board: the board mm (y down) its wall frame's origin sits at. A new
	 * holder starts across the board's middle near its top; a reshaped one where it hangs.
	 */
	at = $state<Vec2 | null>(null);
	/** The holder's blocks, in wall mm: each drawn over the tool, carved round it, and printed as a piece. */
	boxes = $state<Box[]>([]);
	/** The box being adjusted, if any. */
	selected = $state<number | null>(null);
	settings = $state<ForkSettings>({ ...DEFAULT_FORK, look: { ...DEFAULT_FORK.look } });
	/** With the pegs style, where the two pegs are: their ends' middles, just under the tool (wall mm). */
	pegs = $state<Vec2[]>([]);
	/**
	 * With pegs, how the plate behind them was resized: how far each edge is moved out from just
	 * round them (mm), so it goes with them when they move.
	 */
	plateGrow = $state<Box>({ x0: 0, x1: 0, z0: 0, z1: 0 });
	/** With pegs, the plate behind them, as resized. */
	plate = $derived.by(() => {
		if (this.settings.style !== 'pegs' || !this.pegs.length) return null;
		const base = pegsBox(this.pegs, this.settings.thickness);
		const g = this.plateGrow;
		return pegsPlate(this.pegs, this.settings.thickness, { x0: base.x0 - g.x0, x1: base.x1 + g.x1, z0: base.z0 - g.z0, z1: base.z1 + g.z1 });
	});
	/** What's built: the boxes drawn, or with pegs, the plate behind them. */
	pieceBoxes = $derived(this.settings.style === 'pegs' ? (this.plate ? [this.plate] : []) : this.boxes);

	/** The last build: the boxes it was for, and a piece (or why not) for each. */
	built = $state.raw<{ boxes: Box[]; pieces: ForkPiece[] }>({ boxes: [], pieces: [] });
	buildError = $state<string | null>(null);
	building = $state(false);

	/** Ignores answers to anything started before the latest start, photo or edge setting. */
	#session = 0;
	#retraced = 0;
	#retraceTimer: ReturnType<typeof setTimeout> | undefined;
	#stopBuilding: (() => void) | null = null;

	// A drill's sides bulge: its silhouette is roughly its middle, half its thickness up.
	#toReal = (polys: Vec2[][]) => (this.trace?.camera ? toActualSize(polys, this.trace.camera, this.settings.thickness / 2) : polys);
	/** The traced outline at real size, on the page. */
	actual = $derived(this.trace ? this.#toReal(this.trace.outlines) : (this.seed?.page ?? []));
	/** The photo's first trace at real size, on the page: what the view and the boxes are framed on. */
	frame = $derived(this.first.length ? this.#toReal(this.first) : (this.seed?.frame ?? []));
	/** The same correction for the photo under the outline: a scale about the point below the phone. */
	photoFix = $derived.by(() => {
		const cam = this.trace?.camera;
		if (!cam) return '';
		const k = toActualSize([[[cam.x + 1, cam.y]]], cam, this.settings.thickness / 2)[0][0][0] - cam.x;
		return `translate(${cam.x} ${cam.y}) scale(${k}) translate(${-cam.x} ${-cam.y})`;
	});
	/** Page mm → wall mm, framed on the photo's first trace, so tracing again never shifts the view. */
	toWall = $derived(this.frame.length ? orientation(this.frame, this.o) : null);
	/** The tool as it hangs (wall mm, z up). */
	wall = $derived(this.toWall && this.actual.length ? place(this.actual, this.toWall, this.o.flip) : []);
	/** The upright tool's extent, from the first trace (wall mm). */
	size = $derived.by(() => {
		const pts = this.toWall ? place(this.frame, this.toWall, this.o.flip).flat() : [];
		return { w: Math.max(0, ...pts.map((p) => p[0])), h: Math.max(0, ...pts.map((p) => p[1])) };
	});

	/** Each built piece with its box, in the order drawn. */
	made = $derived(this.built.pieces.map((piece, i) => ({ piece, box: this.built.boxes[i], n: i + 1 })));
	mounted = $derived(this.made.flatMap(({ piece, box, n }) => (piece.ok ? [{ ...piece, box, n }] : [])));
	failed = $derived(this.made.flatMap(({ piece, n }) => (piece.ok ? [] : [{ n, error: piece.error }])));
	/** Pieces whose plates would sit on top of each other on the board. */
	clashes = $derived.by(() => {
		const pairs: [number, number][] = [];
		const m = this.mounted;
		for (let i = 0; i < m.length; i++)
			for (let j = i + 1; j < m.length; j++) if (mountsOverlap(m[i].mount, m[i].box.z0, m[j].mount, m[j].box.z0)) pairs.push([m[i].n, m[j].n]);
		return pairs;
	});
	hookCount = $derived(this.mounted.reduce((sum, p) => sum + p.mount.columns.length, 0));
	/**
	 * Where it hangs as built: the slot its first hook is in (its arm on the slot's bottom edge),
	 * counted from its board's, on that board or one joined to it. A reshaped one whose hook hasn't
	 * moved stays in its slot; else the slot nearest where its first hook shows that it can hang from.
	 */
	hang = $derived.by(() => {
		const board = this.boardId ? editor.pegboardById(this.boardId) : null;
		const m = this.mounted;
		if (!board || !m.length || !this.at) return null;
		const hook: Vec2 = [m[0].mount.columns[0], m[0].mount.hookZ];
		const front = m.flatMap((p) => [...p.plate, ...p.profile]);
		const [x, y] = [this.at[0] + hook[0], this.at[1] - hook[1] - SKADIS.slotHeight / 2];
		const old = board.holders.find((h) => h.id === this.holderId);
		if (old) {
			const [sx, sy] = slotCentre(old.slot);
			if (Math.hypot(sx - x, sy - y) < 1) return { slot: { ...old.slot }, hook, front };
		}
		const draft: Holder = {
			id: this.holderId ?? 'new',
			slot: old?.slot ?? { col: 0, row: 0 },
			hook,
			outline: this.wall,
			boxes: this.built.boxes,
			clearance: this.settings.clearance,
			thickness: this.settings.thickness,
			plateHeight: this.settings.plateHeight,
			...(this.settings.style === 'pegs' && { style: 'pegs' as const, pegs: this.pegs }),
			front
		};
		return { slot: snapJoined(joinedBoards(editor.project.pegboards ?? [], board), draft, x, y), hook, front };
	});
	/** The boxes the latest build was asked for. */
	#lastRequested = $state.raw<Box[] | null>(null);
	/** Built for the boxes as they are now, every piece made, none in another's way. */
	ready = $derived(
		!this.building &&
			this.pieceBoxes.length > 0 &&
			this.built.boxes === this.#lastRequested &&
			this.mounted.length === this.pieceBoxes.length &&
			!this.clashes.length
	);

	/** A photo being traced for a new holder on a board, or why it failed. Shown on that board's card. */
	adding = $state<{ boardId: string; error: string | null } | null>(null);
	/** Bumped per photo added, so a slow trace for an earlier one is ignored. */
	#adds = 0;

	/** Call off the photo being traced: nothing is added. */
	cancelAdd() {
		this.#adds++;
		this.adding = null;
	}

	/**
	 * Trace a photo for a new holder on a board (as a bin's card adds a tool from a photo): the
	 * board's card shows it tracing, or why it didn't; once traced, it's shaped on the canvas.
	 */
	async addFromPhoto(boardId: string, file: File) {
		if (!isPhotoFile(file)) {
			this.adding = { boardId, error: 'That file is not an image. Choose a JPEG, PNG or HEIC photo.' };
			return;
		}
		this.stop();
		const ticket = ++this.#adds;
		this.adding = { boardId, error: null };
		let prepared: Blob;
		let result: TraceResult;
		try {
			prepared = await preparePhoto(file);
			result = await tracePhoto(prepared, { sensitivity: 1 });
			if (!result.outlines.length) throw new Error(NO_TOOL);
		} catch (err) {
			if (ticket === this.#adds) this.adding = { boardId, error: err instanceof Error ? err.message : String(err) };
			return;
		}
		if (ticket !== this.#adds) return;
		this.adding = null;
		this.boardId = boardId;
		const session = this.#session;
		this.#usePhoto(result);
		this.guessAgain();
		const board = editor.pegboardById(boardId);
		if (board) this.at = [(board.width - this.size.w) / 2, Math.min(board.height, 40 + this.size.h)];
		this.#watch();
		// Kept so the holder can be reshaped later; without storage it still works, just not that.
		const photoId = uid();
		this.photoId = (await savePhoto(photoId, prepared)) && session === this.#session ? photoId : null;
	}

	/**
	 * Reshape a holder already on a board, from its photo. Where that isn't in this browser (it was
	 * pasted from another), the photo `again` is kept as its photo if it's the one it was traced from.
	 */
	async reshape(boardId: string, holder: Holder, again?: File) {
		const source = holder.source;
		if (!source) return;
		this.#reset();
		this.adding = null;
		const session = this.#session;
		this.boardId = boardId;
		this.holderId = holder.id;
		this.loading = true;
		// As it was kept when traced, it's shaped at once, where it hangs; its photo opens behind.
		const kept = !again && holder.traced ? ($state.snapshot(holder.traced) as NonNullable<Holder['traced']>) : null;
		if (kept) {
			this.seed = kept;
			this.#open(holder);
		}
		try {
			if (again && !isPhotoFile(again)) throw new Error("That doesn't look like a photo.");
			const photo = again ? await preparePhoto(again) : await loadPhoto(source.photoId);
			if (!photo) throw new Error('This holder’s photo isn’t in this browser, so it can’t be reshaped.');
			// Traced as it first was, so the boxes land where they were drawn.
			const first = await tracePhoto(photo, traceAgain(source, 1));
			if (session !== this.#session) return;
			if (!first.outlines.length) throw new Error(again ? WRONG_PHOTO : NO_TOOL);
			if (again) {
				if (!sameHolderTool(first, holder)) throw new Error(WRONG_PHOTO);
				await savePhoto(source.photoId, photo);
				if (session !== this.#session) return;
			}
			const now = source.sensitivity !== 1 ? await retrace(traceAgain(howTraced(first), source.sensitivity)) : null;
			if (session !== this.#session) return;
			this.#usePhoto(first);
			this.photoId = source.photoId;
			if (now?.outlines.length) this.trace = { ...now, outlines: now.outlines.slice(0, 1) };
			this.sensitivity = source.sensitivity;
			if (!kept) this.#open(holder);
		} catch (err) {
			if (session !== this.#session) return;
			toast.show(err instanceof Error ? err.message : String(err), 'error');
			this.stop();
		} finally {
			if (session === this.#session) this.loading = false;
		}
	}

	/** Set out a holder to reshape as it is: the way up it hangs, where, its boxes or pegs, and its settings. */
	#open(holder: Holder) {
		if (holder.source) this.o = { ...holder.source.orientation };
		// Where it hangs: its hook's arm on its slot's bottom edge.
		const [sx, sy] = slotCentre(holder.slot);
		this.at = [sx - holder.hook[0], sy + SKADIS.slotHeight / 2 + holder.hook[1]];
		this.boxes = holder.boxes.map((b) => ({ ...b }));
		// Pegs keep where they were; a fitted holder gets a guess, should it switch.
		this.pegs = holder.pegs?.map((p): Vec2 => [p[0], p[1]]) ?? [];
		// Its pegs' plate, as it was resized.
		const base = holder.style === 'pegs' && this.pegs.length && holder.boxes[0] ? pegsBox(this.pegs, holder.thickness) : null;
		const b = holder.boxes[0];
		this.plateGrow = base ? { x0: base.x0 - b.x0, x1: b.x1 - base.x1, z0: base.z0 - b.z0, z1: b.z1 - base.z1 } : { x0: 0, x1: 0, z0: 0, z1: 0 };
		this.selected = null;
		this.settings = {
			...DEFAULT_FORK,
			clearance: holder.clearance,
			thickness: holder.thickness,
			plateHeight: holder.plateHeight,
			liftOut: holder.liftOut ?? 'forward',
			style: holder.style ?? 'fitted',
			look: { ...DEFAULT_FORK.look }
		};
		this.#watch();
	}

	/** Trace a new photo of the tool, and start again from one guessed box. */
	async pick(file: File) {
		if (!isPhotoFile(file)) {
			this.traceError = "That doesn't look like a photo.";
			return;
		}
		const session = this.#session;
		this.tracing = true;
		this.traceError = null;
		try {
			const prepared = await preparePhoto(file);
			const result = await tracePhoto(prepared, { sensitivity: 1 });
			if (session !== this.#session) return;
			if (!result.outlines.length) throw new Error(NO_TOOL);
			this.#usePhoto(result);
			this.sensitivity = 1;
			this.o = { turns: 0, tilt: 0, flip: false };
			this.guessAgain();
			// Kept so the holder can be reshaped later; without storage it still works, just not that.
			const photoId = uid();
			this.photoId = (await savePhoto(photoId, prepared)) && session === this.#session ? photoId : null;
		} catch (err) {
			if (session === this.#session) this.traceError = err instanceof Error ? err.message : String(err);
		} finally {
			if (session === this.#session) this.tracing = false;
		}
	}

	/** Trace the same photo again once the edge setting settles; ignore answers to older ones. */
	setSensitivity(value: number) {
		this.sensitivity = value;
		clearTimeout(this.#retraceTimer);
		const id = ++this.#retraced;
		const session = this.#session;
		this.#retraceTimer = setTimeout(async () => {
			if (!this.trace) return;
			this.tracing = true;
			try {
				const result = await retrace(traceAgain(howTraced(this.trace), value));
				if (id !== this.#retraced || session !== this.#session) return;
				if (!result.outlines.length) throw new Error('No tool found at this setting. Try it a little higher.');
				this.trace = { ...result, outlines: result.outlines.slice(0, 1) };
				this.traceError = null;
			} catch (err) {
				if (id === this.#retraced) this.traceError = err instanceof Error ? err.message : String(err);
			} finally {
				if (id === this.#retraced) this.tracing = false;
			}
		}, 250);
	}

	/**
	 * A plain sheet's size is told by its shape; this says it's the other one. The tool changes
	 * size with it, so the photo is traced again, and it starts again from one guessed box.
	 */
	async setPaper(paper: Paper) {
		const was = this.trace;
		if (!was || paper === was.paper || this.tracing) return;
		clearTimeout(this.#retraceTimer);
		const id = ++this.#retraced;
		const session = this.#session;
		this.tracing = true;
		try {
			const how = { ...howTraced(was), paper };
			const first = await retrace(traceAgain(how, 1));
			if (id !== this.#retraced || session !== this.#session) return;
			if (!first.outlines.length) throw new Error(NO_TOOL);
			const now = this.sensitivity !== 1 ? await retrace(traceAgain(how, this.sensitivity)) : first;
			if (id !== this.#retraced || session !== this.#session) return;
			this.#usePhoto(first);
			if (now !== first && now.outlines.length) this.trace = { ...now, outlines: now.outlines.slice(0, 1) };
			this.traceError = null;
			this.guessAgain();
		} catch (err) {
			if (id === this.#retraced) this.traceError = err instanceof Error ? err.message : String(err);
		} finally {
			if (id === this.#retraced) this.tracing = false;
		}
	}

	// A new way up starts again from one guessed box.
	turn(by: number) {
		this.o.turns = (this.o.turns + by + 4) % 4;
		this.guessAgain();
	}
	flip() {
		this.o.flip = !this.o.flip;
		this.guessAgain();
	}
	setTilt(degrees: number) {
		this.o.tilt = degrees;
		this.guessAgain();
	}

	guessAgain() {
		const guess = this.wall.length ? guessBox(this.wall, this.settings.clearance) : null;
		this.boxes = guess ? [guess] : [];
		this.pegs = (this.wall.length && guessPegs(this.wall, this.settings.clearance)) || [];
		this.plateGrow = { x0: 0, x1: 0, z0: 0, z1: 0 };
		this.selected = guess ? 0 : null;
	}

	/** Resize the plate behind the pegs to this (wall mm). */
	resizePlate(next: Box) {
		if (!this.pegs.length) return;
		const base = pegsBox(this.pegs, this.settings.thickness);
		this.plateGrow = { x0: base.x0 - next.x0, x1: next.x1 - base.x1, z0: base.z0 - next.z0, z1: next.z1 - base.z1 };
	}

	/** Switch between prongs fitted round the tool and plain pegs; pegs not yet placed are guessed. */
	setStyle(style: HolderStyle) {
		this.settings.style = style;
		this.selected = null;
		if (style === 'pegs' && !this.pegs.length && this.wall.length) this.pegs = guessPegs(this.wall, this.settings.clearance) ?? [];
	}

	removeBox(index: number) {
		this.boxes.splice(index, 1);
		this.selected = null;
	}

	/**
	 * Hang the holder on its board: a reshaped one where it was (on a board joined to its own, if
	 * that's where it hangs), a new one where it was shaped, or in the first free spot if that's taken.
	 */
	done() {
		const board = this.boardId ? editor.pegboardById(this.boardId) : null;
		const hang = this.hang;
		if (!board || !this.ready || !hang) return;
		const { hook, front } = hang;
		const old = board.holders.find((h) => h.id === this.holderId);
		// Room for the tool too: it mustn't hang off the board, or into another tool.
		const footprint = holderFootprint({ front, outline: this.wall });
		// The others by their real shapes (the screws too).
		const taken = takenAround(editor.project.pegboards ?? [], board, this.holderId ?? undefined);
		const shape = holderShapeLocal({ front, outline: this.wall });
		let slot = hang.slot;
		if (!old && taken.some((t) => shapesClash(holderShape({ front, outline: this.wall, hook, slot }), t))) {
			// In another's way there: the first free spot, or (no room left) over another, to be moved.
			const free = freeSlotFor(board, footprint, shape, hook, taken);
			slot = free ?? freeSlotFor(board, footprint, shape, hook, []) ?? boardSlots(board.width, board.height)[0];
			if (!free) toast.show(`No free room on ${board.name}: the holder is hung over another. Move one, or use a wider board.`, 'warning');
		}
		const source: HolderSource | undefined =
			this.photoId && this.trace
				? { photoId: this.photoId, ...howTraced(this.trace), sensitivity: this.sensitivity, orientation: { ...this.o } }
				: // Its photo not open yet: as it was traced, the way up it hangs now.
					old?.source && { ...$state.snapshot(old.source), orientation: { ...this.o } };
		const traced = this.trace ? { page: $state.snapshot(this.actual) as Vec2[][], frame: this.#toReal(this.first) } : this.seed;
		const holder: Holder = {
			id: this.holderId ?? uid(),
			slot,
			hook,
			outline: this.wall,
			boxes: $state.snapshot(this.pieceBoxes),
			clearance: this.settings.clearance,
			thickness: this.settings.thickness,
			plateHeight: this.settings.plateHeight,
			...(this.settings.liftOut === 'up' && { liftOut: 'up' as const }),
			...(this.settings.style === 'pegs' && { style: 'pegs' as const, pegs: $state.snapshot(this.pegs) }),
			front,
			...(source && { source }),
			...(traced && { traced }),
			// Its name and label are set from its card, so reshaping keeps them.
			...(old?.name && { name: old.name }),
			...(old?.label && { label: old.label }),
			...(old?.icon && { icon: old.icon }),
			...(old?.twoColourLabel && { twoColourLabel: true }),
			...(old?.labelAt && { labelAt: [...old.labelAt] as Vec2 })
		};
		const boardId = board.id;
		this.stop();
		editor.saveHolder(boardId, holder);
		editor.selectPegboard(boardId);
		// Shaped where it hangs on a board joined to this one: it's that board's now.
		const went = editor.settleHolders().find((m) => m.holderId === holder.id);
		if (went) editor.selectPegboard(went.to);
	}

	/** Bumped per change made from a holder's card, so only the latest is kept. */
	#adjusts = 0;

	/**
	 * Change a shaped holder from its card, as a traced tool's card changes it: which way up it
	 * hangs (a new way up guesses its boxes, or its pegs, again), its clearance and its plate height. It's built again, and the change applies (one undo step) once it
	 * builds; if it can't be built, nothing changes and the reason shows.
	 */
	async adjust(
		boardId: string,
		holderId: string,
		change: { orientation?: Orientation; clearance?: number; plateHeight?: number }
	): Promise<void> {
		const ticket = ++this.#adjusts;
		const old = editor.pegboardById(boardId)?.holders.find((h) => h.id === holderId);
		if (!old || old.bin || old.rack || old.hanger) return;
		try {
			const clearance = change.clearance ?? old.clearance;
			let { outline, boxes, pegs, traced, source } = old;
			const o = change.orientation;
			if (o && old.source) {
				traced ??= await this.#tracedFor(old);
				outline = place(traced.page, orientation(traced.frame, o), o.flip);
				pegs = old.style === 'pegs' ? (guessPegs(outline, clearance) ?? []) : old.pegs;
				const guess = guessBox(outline, clearance);
				boxes = old.style === 'pegs' ? (pegs?.length ? [pegsBox(pegs, old.thickness)] : []) : guess ? [guess] : [];
				source = { ...old.source, orientation: { ...o } };
			}
			const draft: Holder = {
				...$state.snapshot(old),
				outline,
				boxes,
				...(pegs && { pegs }),
				clearance,
				plateHeight: change.plateHeight ?? old.plateHeight,
				...(source && { source }),
				...(traced && { traced })
			};
			const built = await holderPieces(draft);
			if (ticket !== this.#adjusts) return;
			const failed = built.find((p) => !p.ok);
			if (failed && !failed.ok) throw new Error(failed.error);
			const made = built.flatMap((p) => (p.ok ? [p] : []));
			if (!made.length) throw new Error('Nothing to build: edit the holder to draw a box over the tool.');
			const first = made[0].mount;
			draft.hook = [first.columns[0], first.hookZ];
			draft.front = made.flatMap((p) => [...p.plate, ...p.profile]);
			editor.checkpoint();
			const live = editor.pegboardById(boardId)?.holders.find((h) => h.id === holderId);
			if (!live) return;
			Object.assign(live, draft);
		} catch (err) {
			if (ticket === this.#adjusts) toast.show(err instanceof Error ? err.message : String(err), 'error');
		}
	}

	/** A holder's tool as traced, for one saved before it was kept: traced again from its photo. */
	async #tracedFor(holder: Holder): Promise<NonNullable<Holder['traced']>> {
		const source = holder.source!;
		const photo = await loadPhoto(source.photoId);
		if (!photo) throw new Error('This holder’s photo isn’t in this browser any more, so it can’t be turned.');
		const first = await tracePhoto(photo, traceAgain(source, 1));
		if (!first.outlines.length) throw new Error(NO_TOOL);
		const now = source.sensitivity !== 1 ? await retrace(traceAgain(howTraced(first), source.sensitivity)) : first;
		const real = (polys: Vec2[][], cam = first.camera) => (cam ? toActualSize(polys, cam, holder.thickness / 2) : polys);
		return { page: real((now.outlines.length ? now : first).outlines.slice(0, 1)), frame: real(first.outlines.slice(0, 1)) };
	}

	/** Leave without changing the board. */
	stop() {
		this.#reset();
	}

	#usePhoto(result: TraceResult) {
		// Only the biggest shape: the tool.
		this.trace = { ...result, outlines: result.outlines.slice(0, 1) };
		this.first = this.trace.outlines;
		this.photoUrl = toDataUrl(result.preview);
	}

	/** Rebuild the pieces whenever the boxes, outline or settings change, once edits settle. */
	#watch() {
		this.#stopBuilding?.();
		this.#stopBuilding = $effect.root(() => {
			let latest = 0;
			$effect(() => {
				const pegs = this.settings.style === 'pegs' ? { pegs: this.pegs } : {};
				const req =
					this.pieceBoxes.length && this.wall.length ? $state.snapshot({ outline: this.wall, boxes: this.pieceBoxes, settings: this.settings, ...pegs }) : null;
				const asked = req?.boxes ?? null;
				this.#lastRequested = asked;
				if (!req) {
					this.built = { boxes: [], pieces: [] };
					return;
				}
				const id = ++latest;
				// The first build at once (a holder being reshaped shows as it was till then); later ones once edits settle.
				const wait = untrack(() => this.built.pieces.length) ? 120 : 0;
				const t = setTimeout(() => {
					this.building = true;
					buildFork(req)
						.then((pieces) => {
							if (id !== latest || !this.active) return;
							this.built = { boxes: asked!, pieces };
							this.buildError = null;
						})
						.catch((err) => {
							if (id !== latest) return;
							this.built = { boxes: [], pieces: [] };
							this.buildError = err instanceof Error ? err.message : String(err);
						})
						.finally(() => id === latest && (this.building = false));
				}, wait);
				return () => clearTimeout(t);
			});
		});
	}

	#reset() {
		this.#session++;
		this.#retraced++;
		clearTimeout(this.#retraceTimer);
		this.#stopBuilding?.();
		this.#stopBuilding = null;
		this.boardId = null;
		this.holderId = null;
		this.trace = null;
		this.first = [];
		this.seed = null;
		this.photoUrl = null;
		this.photoId = null;
		this.tracing = false;
		this.loading = false;
		this.traceError = null;
		this.sensitivity = 1;
		this.o = { turns: 0, tilt: 0, flip: false };
		this.at = null;
		this.boxes = [];
		this.pegs = [];
		this.plateGrow = { x0: 0, x1: 0, z0: 0, z1: 0 };
		this.selected = null;
		this.settings = { ...DEFAULT_FORK, look: { ...DEFAULT_FORK.look } };
		this.built = { boxes: [], pieces: [] };
		this.#lastRequested = null;
		this.buildError = null;
		this.building = false;
	}
}

function toDataUrl({ width, height, data }: TraceResult['preview']): string {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
	return canvas.toDataURL('image/jpeg', 0.85);
}

export const holderEdit = new HolderEdit();

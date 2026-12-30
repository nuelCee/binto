import {
	centerOutline,
	createBin,
	createCutout,
	createOutlineCutout,
	defaultLayout,
	emptyDrawer,
	placeDrawer,
	uid
} from '../gridfinity/factory';
import {
	autoFillRects,
	baseFor,
	binBases,
	canPlace,
	canShift,
	cellsCovered,
	cellsToFit,
	computeGrid,
	cutoutFootprint,
	findFreeSpot,
	layerOf,
	lowerToFit,
	maxUnitsAt,
	outOfBoundsBins,
	seats,
	stackOn,
	topFills,
	topLayer,
	widenToSeats
} from '../gridfinity/layout';
import { toast } from './toast.svelte';
import type { Clip } from './clip';
import type { ModelRead } from '../models/read';
import type { ImportedModel } from '../models/types';
import { importedHolder } from '../models/holder';
import type { WallPick } from '../gridfinity/walls';
import { cutoutBox, cutoutSpotFree, findCutoutSpot, MIN_CUTOUT, readGrid, tidyInArea } from '../gridfinity/snap';
import { BIN_CLEARANCE, FOOT, GRID, HEIGHT_UNIT } from '../gridfinity/spec';
import type { Bin, Cutout, CutoutShape, Drawer, Layout, PlacedDrawer, Project, Rect, Smoothed, TraceSource, Vec2 } from '../gridfinity/types';
import { binHolder, PEG_BIN, rehungBin, relayBins, type PegBin } from '../pegboard/bin';
import { hangerHolder, HANGER, relayHooks, type Hanger } from '../pegboard/hanger';
import { rackHolder, relayRacks, TOOL_RACK, type ToolRack } from '../pegboard/rack';
import { BOARD_SIZES, boardSlots, holderRect, type Slot } from '../pegboard/skadis';
import { freeSlotFor, shapesClash } from '../pegboard/space';
import { rehomeHolders } from '../pegboard/joined';
import { holderShape, holderShapeLocal, takenAround } from '../pegboard/zones.svelte';
import { holderFootprint, type Holder, type PlacedPegboard } from '../pegboard/types';
import { track } from '../analytics';

/** Storage names keep the app's earlier name (Udafy) so saved work still loads. */
const STORAGE_KEY = 'udafy.project.v2';
/** A fingerprint of the project as last downloaded, to tell whether it has changed since. */
const DOWNLOADED_KEY = 'udafy.downloaded';

/** A short fingerprint of a string (FNV-1a), enough to tell two saves of a project apart. */
function fingerprint(s: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
	return (h >>> 0).toString(36) + s.length.toString(36);
}

function storageGet(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function storageSet(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Unavailable storage (a private window): nothing is remembered.
	}
}
/** Where the single-drawer layout lived before the canvas held several drawers. */
const LEGACY_KEY = 'udafy.layout.v1';
/** Space left between drawers placed side by side on the canvas (mm). */
const DRAWER_GAP = 80;
const HISTORY_LIMIT = 100;
/** Edits within this window (e.g. one drag) become a single undo step. */
const COMMIT_DELAY = 300;

function isLayout(v: unknown): v is Layout {
	return !!v && typeof v === 'object' && (v as Layout).version === 1 && Array.isArray((v as Layout).bins);
}

function isProject(v: unknown): v is Project {
	const p = v as Project;
	return !!p && typeof p === 'object' && p.version === 2 && Array.isArray(p.drawers) && p.drawers.length > 0;
}

/**
 * Magnets are the drawer's choice, and its bins follow. A drawer saved before that, with magnet
 * holes switched on bin by bin, has magnets if any of its bins had.
 */
function magnetsByDrawer(project: Project) {
	for (const d of project.drawers) {
		const turnedOn = d.drawer.magnets === undefined && d.bins.some((b) => b.magnets);
		if (turnedOn) d.drawer.magnets = true;
		for (const b of d.bins) b.magnets = !!d.drawer.magnets;
		if (turnedOn) lowerToFit(d);
	}
	return project;
}

/** Nothing saved in this browser yet: a first visit. */
let firstVisit = false;

function loadProject(): Project {
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
		if (isProject(saved)) {
			magnetsByDrawer(saved);
			relayBins(saved);
			relayRacks(saved);
			relayHooks(saved);
			rehomeHolders(saved.pegboards ?? []);
			return saved;
		}
		// Bring an older single-drawer layout onto the canvas as the first drawer.
		const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? 'null');
		if (isLayout(legacy)) return magnetsByDrawer({ version: 2, drawers: [placeDrawer(legacy, 'Drawer 1')] });
		// A first visit starts on an empty drawer, for the getting-started walkthrough to fill, with
		// an empty pegboard beside it: both things Binto makes are there to see from the start.
		firstVisit = true;
		const drawer = emptyDrawer('Drawer 1', 0, 0);
		const { width, height } = BOARD_SIZES[1];
		const board: PlacedPegboard = { id: uid(), name: 'Pegboard 1', x: drawer.drawer.width + DRAWER_GAP, y: 0, width, height, holders: [] };
		return { version: 2, drawers: [drawer], pegboards: [board] };
	} catch {
		// Unavailable storage or bad JSON: start fresh.
	}
	return { version: 2, drawers: [placeDrawer(defaultLayout(), 'Drawer 1')] };
}

function saveProject(json: string) {
	try {
		localStorage.setItem(STORAGE_KEY, json);
	} catch {
		// Private mode etc. The layout still works, it just isn't remembered.
	}
}

class Editor {
	project = $state<Project>(loadProject());
	/** Nothing was saved in this browser before this visit. */
	readonly firstRun = firstVisit;
	/** The drawer being worked on: its bins can be selected, and it's the one shown in 3D. */
	activeDrawerId = $state<string>('');
	/** The drawer itself is selected (rather than one of its bins). */
	drawerSelected = $state(false);
	selectedBinId = $state<string | null>(null);
	selectedCutoutId = $state<string | null>(null);
	/** A piece of a divider in the selected bin, picked on the canvas: drag to move its divider, Delete to take the piece out. */
	/** Dividers picked in the selected hollow bin (Shift adds more): the first is the one measured and typed into. */
	selectedDividers = $state<WallPick[]>([]);
	get selectedDivider(): WallPick | null {
		return this.selectedDividers[0] ?? null;
	}
	set selectedDivider(pick: WallPick | null) {
		this.selectedDividers = pick ? [pick] : [];
	}
	/** The pegboard being worked on, if any: it's the one shown in 3D while it has the focus. */
	activePegboardId = $state<string | null>(null);
	/** The pegboard itself is selected, which shows its settings. */
	pegboardSelected = $state(false);
	/** A holder on the active pegboard is selected, which shows its card. */
	selectedHolderId = $state<string | null>(null);
	/** What's being worked on, and shown in 3D: the active drawer, or the active pegboard. */
	focus = $state<'drawer' | 'pegboard'>('drawer');
	/** Cutouts in the selected bin picked together (Shift-click adds and takes off), to move, line up or delete at once. */
	cutoutPicks = $state<string[]>([]);
	/** Bins in the active drawer picked together (Shift-click adds and takes off), to delete at once. */
	binPicks = $state<string[]>([]);
	/** Drawers and pegboards picked together on the canvas (dragged a box round, as in Figma), to move as one. */
	canvasPicks = $state<string[]>([]);
	/** The layer of the active drawer being edited: 1 is the floor, higher ones are stacked on it. */
	layer = $state(1);
	canUndo = $state(false);
	canRedo = $state(false);

	/** The active drawer. */
	layout = $derived<PlacedDrawer>(
		this.project.drawers.find((d) => d.id === this.activeDrawerId) ?? this.project.drawers[0]
	);
	grid = $derived(computeGrid(this.layout.drawer));
	/** The active pegboard. */
	pegboard = $derived<PlacedPegboard | null>(this.project.pegboards?.find((p) => p.id === this.activePegboardId) ?? null);
	selectedHolder = $derived<Holder | null>(this.pegboard?.holders.find((h) => h.id === this.selectedHolderId) ?? null);
	/** A divider picked in a pegboard bin: which bin, and which divider (left to right). */
	pegDivider = $state<{ holderId: string; index: number } | null>(null);
	/** The picked divider in the selected pegboard bin, if there is one: its index, left to right. */
	get selectedPegDivider(): number | null {
		const h = this.selectedHolder;
		const p = this.pegDivider;
		return h?.bin && p && p.holderId === h.id && p.index < (h.bin.dividers?.length ?? 0) ? p.index : null;
	}
	/** A label picked on the canvas, to type its distances: its bin's id, or its pegboard bin's. */
	labelPick = $state<string | null>(null);
	/** Whose label is picked, if the selected bin's (a drawer's) or the selected pegboard bin's is. */
	get labelPicked(): 'bin' | 'peg' | null {
		const id = this.labelPick;
		if (!id) return null;
		if (this.selectedBin?.id === id) return 'bin';
		return this.selectedHolder?.bin && this.selectedHolder.id === id ? 'peg' : null;
	}
	/** Take the picked divider out of the selected pegboard bin. */
	removePegDivider() {
		const h = this.selectedHolder;
		const i = this.selectedPegDivider;
		if (!h?.bin || i === null) return;
		this.checkpoint();
		const rest = [...(h.bin.dividers ?? [])].sort((a, b) => a - b).filter((_, k) => k !== i);
		if (rest.length) h.bin.dividers = rest;
		else delete h.bin.dividers;
		this.pegDivider = null;
	}
	selectedBin = $derived(this.layout.bins.find((b) => b.id === this.selectedBinId) ?? null);
	invalidBins = $derived(outOfBoundsBins(this.layout, this.grid));
	/** Where each bin in the active drawer stands (mm up), or null if it has nothing to stand on. */
	bases = $derived(binBases(this.layout.bins));
	/**
	 * The layers a bin can go on: up to the highest with bins, and the next one up only once
	 * there's a lipped top free to stand on there.
	 */
	#reach = $derived.by(() => {
		const top = topLayer(this.layout.bins);
		return seats(this.layout.bins, top + 1).size ? top + 1 : top;
	});
	/** The active drawer's layers, counting the one being edited (it may have just lost its last seat, as by an undo). */
	layers = $derived(Math.max(this.#reach, this.layer));

	/** The project has changed since it was last downloaded (or opened from a file). */
	unsaved = $state(false);

	#past: string[] = [];
	#future: string[] = [];
	#committed: string;
	#downloaded: string;

	constructor() {
		this.activeDrawerId = this.project.drawers[0].id;
		this.#committed = JSON.stringify(this.project);
		// Never downloaded: start from what's here, so a fresh canvas doesn't ask to be saved.
		this.#downloaded = storageGet(DOWNLOADED_KEY) ?? fingerprint(this.#committed);
		storageSet(DOWNLOADED_KEY, this.#downloaded);
		this.#syncFlags();
		// Any change to the project is saved and becomes an undo step once edits settle.
		$effect.root(() => {
			$effect(() => {
				const snapshot = JSON.stringify(this.project);
				const t = setTimeout(() => this.#commit(snapshot), COMMIT_DELAY);
				return () => clearTimeout(t);
			});
		});
	}

	#commit(snapshot: string) {
		if (snapshot === this.#committed) return;
		this.#past.push(this.#committed);
		if (this.#past.length > HISTORY_LIMIT) this.#past.shift();
		this.#future = [];
		this.#committed = snapshot;
		saveProject(snapshot);
		this.#syncFlags();
	}

	#restore(snapshot: string) {
		this.#committed = snapshot;
		this.project = JSON.parse(snapshot);
		saveProject(snapshot);
		if (!this.project.drawers.some((d) => d.id === this.activeDrawerId)) {
			this.activeDrawerId = this.project.drawers[0].id;
			this.drawerSelected = false;
		}
		this.#checkPegboard();
		if (!this.selectedBin) this.select(null);
		this.#syncFlags();
	}

	/** After the project is replaced: the active pegboard may be gone. */
	#checkPegboard() {
		if (this.pegboard) return;
		this.activePegboardId = null;
		this.pegboardSelected = false;
		this.focus = 'drawer';
	}

	#syncFlags() {
		this.canUndo = this.#past.length > 0;
		this.canRedo = this.#future.length > 0;
		this.unsaved = fingerprint(this.#committed) !== this.#downloaded;
	}

	/** The project as it is now is in a file: downloaded, or just opened from one. */
	markDownloaded() {
		this.#downloaded = fingerprint(JSON.stringify(this.project));
		storageSet(DOWNLOADED_KEY, this.#downloaded);
		this.unsaved = false;
	}

	/**
	 * Close the current undo step now, so the next change starts a new one.
	 * Called before discrete actions and at the start of drags.
	 */
	checkpoint() {
		this.#commit(JSON.stringify(this.project));
	}

	undo() {
		this.checkpoint();
		const prev = this.#past.pop();
		if (prev === undefined) return;
		this.#future.push(this.#committed);
		this.#restore(prev);
	}

	redo() {
		const next = this.#future.pop();
		if (next === undefined) return;
		this.#past.push(this.#committed);
		this.#restore(next);
	}

	/** Put the whole canvas back as it was in `snapshot` (from `JSON.stringify(project)`), as one undo step. */
	restoreProject(snapshot: string) {
		this.checkpoint();
		this.project = JSON.parse(snapshot);
		if (!this.project.drawers.some((d) => d.id === this.activeDrawerId)) this.activeDrawerId = this.project.drawers[0].id;
		this.#checkPegboard();
		this.select(null);
		this.checkpoint();
	}

	/** Select a bin (and cutout) in the active drawer, or clear the selection. A bin's layer becomes the one being edited. */
	select(binId: string | null, cutoutId: string | null = null) {
		this.selectedBinId = binId;
		this.selectedCutoutId = cutoutId;
		this.selectedDivider = null;
		this.drawerSelected = false;
		this.pegboardSelected = false;
		this.selectedHolderId = null;
		this.canvasPicks = [];
		this.binPicks = [];
		this.cutoutPicks = [];
		if (binId) this.focus = 'drawer';
		const bin = binId ? this.layout.bins.find((b) => b.id === binId) : null;
		if (bin) this.layer = layerOf(bin);
	}

	/** Edit another layer of the active drawer (a new one above the top, at most). */
	setLayer(layer: number) {
		this.layer = Math.max(1, Math.min(layer, this.#reach));
		if (this.selectedBin && layerOf(this.selectedBin) !== this.layer) this.select(null);
	}

	/** Make a drawer the one being worked on. */
	activate(drawerId: string) {
		this.focus = 'drawer';
		if (drawerId === this.activeDrawerId) return;
		this.activeDrawerId = drawerId;
		this.layer = 1;
		this.select(null);
	}

	/** Select a whole drawer, which shows its settings. */
	selectDrawer(drawerId: string) {
		this.activate(drawerId);
		this.select(null);
		this.drawerSelected = true;
	}

	drawerById(id: string) {
		return this.project.drawers.find((d) => d.id === id) ?? null;
	}

	/** A spot for a new drawer or pegboard: to the right of everything on the canvas. */
	#nextDrawerSpot() {
		const boards = this.project.pegboards ?? [];
		const right = Math.max(...this.project.drawers.map((d) => d.x + d.drawer.width), ...boards.map((p) => p.x + p.width));
		const top = Math.min(...this.project.drawers.map((d) => d.y), ...boards.map((p) => p.y));
		return { x: right + DRAWER_GAP, y: top };
	}

	pegboardById(id: string) {
		return this.project.pegboards?.find((p) => p.id === id) ?? null;
	}

	/** Make a pegboard the one being worked on, and select it, which shows its settings. */
	selectPegboard(id: string) {
		if (!this.pegboardById(id)) return;
		this.select(null);
		this.activePegboardId = id;
		this.focus = 'pegboard';
		this.pegboardSelected = true;
	}

	/** Select a holder on a board, which makes that board the one being worked on. */
	selectHolder(boardId: string, holderId: string) {
		if (!this.pegboardById(boardId)?.holders.some((h) => h.id === holderId)) return;
		this.selectPegboard(boardId);
		this.pegboardSelected = false;
		this.selectedHolderId = holderId;
	}

	/** A new IKEA board (56 × 56 cm) beside everything else, selected. */
	addPegboard(): PlacedPegboard {
		this.checkpoint();
		const { x, y } = this.#nextDrawerSpot();
		const names = new Set((this.project.pegboards ?? []).map((p) => p.name));
		let n = (this.project.pegboards?.length ?? 0) + 1;
		while (names.has(`Pegboard ${n}`)) n++;
		const { width, height } = BOARD_SIZES[1];
		const board: PlacedPegboard = { id: uid(), name: `Pegboard ${n}`, x, y, width, height, holders: [] };
		// Assign first, then push: `(pegboards ??= []).push()` would push onto the plain array, not
		// the reactive one it becomes, and the first board wouldn't show (or save) until a reload.
		if (!this.project.pegboards) this.project.pegboards = [];
		this.project.pegboards.push(board);
		this.selectPegboard(board.id);
		track('pegboard_added', { how: 'new' });
		return board;
	}

	/** Delete a pegboard and its holders. */
	removePegboard(id: string) {
		if (!this.pegboardById(id)) return;
		this.checkpoint();
		this.project.pegboards = this.project.pegboards!.filter((p) => p.id !== id);
		if (this.activePegboardId === id) this.#checkPegboard();
		this.select(null);
	}

	/** Hang a holder on a board, or put a reshaped one back in its place (same id). */
	saveHolder(boardId: string, holder: Holder) {
		const board = this.pegboardById(boardId);
		if (!board) return;
		this.checkpoint();
		const i = board.holders.findIndex((h) => h.id === holder.id);
		if (i >= 0) board.holders[i] = holder;
		else {
			board.holders.push(holder);
			track('holder_added', { kind: 'photo' });
		}
	}

	/**
	 * Hand holders carried onto a board joined to their own over to it (see rehomeHolders), once
	 * they've been let go: the selected one stays selected, on its new board.
	 */
	settleHolders() {
		const moved = rehomeHolders(this.project.pegboards ?? []);
		const mine = moved.find((m) => m.from === this.activePegboardId && m.holderId === this.selectedHolderId);
		if (mine) this.selectHolder(mine.to, mine.holderId);
		return moved;
	}

	/** A new bin on a board, in the first spot from the top left where it fits clear of the rest (and the screws), selected. */
	addPegBin(boardId: string) {
		this.#hangNew(boardId, binHolder(PEG_BIN.start, uid(), { col: 0, row: 0 }));
		track('holder_added', { kind: 'bin' });
	}

	/** A new tool rack on a board, placed and selected like a new bin. */
	addPegRack(boardId: string) {
		this.#hangNew(boardId, rackHolder(TOOL_RACK.start, uid(), { col: 0, row: 0 }));
		track('holder_added', { kind: 'rack' });
	}

	/** A new single hook on a board, placed and selected like a new bin. */
	addPegHook(boardId: string) {
		this.#hangNew(boardId, hangerHolder(HANGER.start, uid(), { col: 0, row: 0 }));
		track('holder_added', { kind: 'hook' });
	}

	#hangNew(boardId: string, holder: Holder) {
		const board = this.pegboardById(boardId);
		if (!board) return;
		// Clear of the others and the screws by their real shapes; no room left, it still goes on, at
		// the top left, and shows red until it's moved.
		holder.slot = freeSlotFor(board, holderFootprint(holder), holderShapeLocal(holder), holder.hook, takenAround(this.project.pegboards ?? [], board)) ?? boardSlots(board.width, board.height)[0];
		this.saveHolder(boardId, holder);
		this.selectHolder(boardId, holder.id);
	}

	/** A model brought in for a board (see import-stl.svelte.ts), hung and selected like a new bin. */
	addImportedHolder(boardId: string, model: ImportedModel, read: ModelRead) {
		this.#hangNew(boardId, { ...importedHolder(model, read, uid(), { col: 0, row: 0 }), name: model.name });
		track('holder_added', { kind: 'imported' });
	}

	/** An imported holder turned another way round, where it hangs. */
	turnImportedHolder(holder: Holder, read: ModelRead) {
		if (!holder.model) return;
		this.checkpoint();
		Object.assign(holder, importedHolder(holder.model, read, holder.id, holder.slot));
	}

	/** Change a rack's holes or spacing where it hangs. */
	setPegRack(holder: Holder, rack: Partial<ToolRack>) {
		if (!holder.rack) return;
		Object.assign(holder, rackHolder({ ...holder.rack, ...rack }, holder.id, holder.slot));
	}

	/** Change how far a hook reaches out, where it hangs. */
	setPegHook(holder: Holder, change: Partial<Hanger>) {
		if (!holder.hanger) return;
		Object.assign(holder, hangerHolder({ ...holder.hanger, ...change }, holder.id, holder.slot));
	}

	/** Change a bin where it hangs (its size, its sides…): its top stays put, and a wider one grows about its middle. */
	resizePegBin(holder: Holder, size: Partial<PegBin>) {
		if (!holder.bin) return;
		Object.assign(holder, rehungBin(holder, size));
	}

	/** A bin sized and hung in a given slot, as its resize handles leave it. */
	placePegBin(holder: Holder, bin: PegBin, slot: Slot) {
		Object.assign(holder, binHolder(bin, holder.id, slot));
	}

	/** Name a holder; blank goes back to its kind and number ("Bin 2"). */
	renameHolder(holder: Holder, name: string) {
		const text = name.trim();
		if ((holder.name ?? '') === text) return;
		this.checkpoint();
		if (text) holder.name = text;
		else delete holder.name;
	}

	removeHolder(boardId: string, holderId: string) {
		const board = this.pegboardById(boardId);
		if (!board?.holders.some((h) => h.id === holderId)) return;
		this.checkpoint();
		board.holders = board.holders.filter((h) => h.id !== holderId);
		// Back to the board's own card.
		if (this.selectedHolderId === holderId) this.selectPegboard(boardId);
	}

	#nextDrawerName() {
		const names = new Set(this.project.drawers.map((d) => d.name));
		let n = this.project.drawers.length + 1;
		while (names.has(`Drawer ${n}`)) n++;
		return `Drawer ${n}`;
	}

	addDrawer(): PlacedDrawer {
		this.checkpoint();
		const { x, y } = this.#nextDrawerSpot();
		const d = emptyDrawer(this.#nextDrawerName(), x, y);
		this.project.drawers.push(d);
		this.selectDrawer(d.id);
		track('drawer_added', { how: 'new' });
		return d;
	}

	duplicateDrawer(id: string) {
		const src = this.drawerById(id);
		if (!src) return;
		this.checkpoint();
		const { x, y } = this.#nextDrawerSpot();
		const copy: PlacedDrawer = JSON.parse(JSON.stringify(src));
		Object.assign(copy, { id: uid(), name: `${src.name} copy`, x, y });
		for (const b of copy.bins) {
			b.id = uid();
			for (const c of b.cutouts) c.id = uid();
		}
		this.project.drawers.push(copy);
		this.selectDrawer(copy.id);
		track('drawer_added', { how: 'duplicated' });
	}

	/** Delete a drawer and its bins. The canvas always keeps at least one drawer. */
	removeDrawer(id: string) {
		if (this.project.drawers.length <= 1) return;
		this.checkpoint();
		this.project.drawers = this.project.drawers.filter((d) => d.id !== id);
		if (this.activeDrawerId === id) this.activeDrawerId = this.project.drawers[0].id;
		this.select(null);
	}

	setDrawer(drawer: Partial<Drawer>) {
		Object.assign(this.layout.drawer, drawer);
	}

	/** Whether `rect` is free on a layer (the one being edited, by default) with something to stand on. */
	canPlace(rect: Rect, ignoreId?: string, layer = this.layer) {
		return canPlace(this.layout.bins, rect, this.grid, ignoreId, layer);
	}

	/** Height for a new bin: 3 units, or less where there's less room (standing `base` mm up). */
	defaultHeight(base = 0) {
		return Math.max(1, Math.min(3, maxUnitsAt(this.layout.drawer, base, false)));
	}

	/** A new bin of `rect` on a layer (the one being edited, by default). */
	#newBin(rect: Rect, layer = this.layer): Bin {
		const bin = createBin(rect, this.defaultHeight(baseFor(this.layout.bins, rect, layer) ?? 0));
		bin.magnets = !!this.layout.drawer.magnets;
		if (layer > 1) bin.layer = layer;
		return bin;
	}

	/**
	 * Magnets for the active drawer, or none: its baseplate and every bin in it get the holes. The
	 * plate's floor raises the bins, so one that then reaches past the drawer's top is lowered to fit.
	 */
	setMagnets(on: boolean) {
		const { drawer, bins } = this.layout;
		if (!!drawer.magnets === on) return;
		this.checkpoint();
		if (on) drawer.magnets = true;
		else delete drawer.magnets;
		for (const bin of bins) bin.magnets = on;
		if (on) lowerToFit(this.layout);
	}

	/** A rect drawn on the layer being edited, as wide as a stacked bin there must be. */
	widen(rect: Rect): Rect {
		return widenToSeats(this.layout.bins, rect, this.layer);
	}

	addBin(drawn: Rect): Bin | null {
		const rect = this.widen(drawn);
		if (!this.canPlace(rect)) return null;
		this.checkpoint();
		const bin = this.#newBin(rect);
		this.layout.bins.push(bin);
		this.select(bin.id);
		track('bin_added', { how: 'drawn' });
		return bin;
	}

	/** A model brought in as a bin, in the first free spot on the layer being edited, selected. Returns why it couldn't be, or null. */
	addImportedBin(model: ImportedModel, read: ModelRead): string | null {
		const { w, d } = cellsCovered(read.size[0], read.size[1]);
		const spot = findFreeSpot(this.layout.bins, w, d, this.grid, this.layer);
		if (!spot) return `No room for ${model.name} (${w}×${d}) ${this.layer > 1 ? `on layer ${this.layer}` : `in ${this.layout.name}`}.`;
		this.checkpoint();
		const bin: Bin = { ...createBin({ ...spot, w, d }, read.size[2] / HEIGHT_UNIT), style: 'solid', model: { id: model.id, name: model.name, ...read } };
		if (this.layer > 1) bin.layer = this.layer;
		this.layout.bins.push(bin);
		this.select(bin.id);
		track('bin_added', { how: 'imported' });
		return null;
	}

	/** An imported bin turned another way round: where it is, or in the first free spot that takes it. Returns why it couldn't be, or null. */
	turnImportedBin(id: string, read: ModelRead): string | null {
		const bin = this.layout.bins.find((b) => b.id === id);
		if (!bin?.model) return null;
		const { w, d } = cellsCovered(read.size[0], read.size[1]);
		const layer = layerOf(bin);
		const others = this.layout.bins.filter((b) => b.id !== id);
		const spot = canPlace(others, { x: bin.x, y: bin.y, w, d }, this.grid, undefined, layer) ? bin : findFreeSpot(others, w, d, this.grid, layer);
		if (!spot) return 'No room to turn it here.';
		this.checkpoint();
		Object.assign(bin, { x: spot.x, y: spot.y, w, d, heightUnits: read.size[2] / HEIGHT_UNIT, model: { id: bin.model.id, name: bin.model.name, ...read } });
		return null;
	}

	renameImportedBin(id: string, name: string) {
		const model = this.layout.bins.find((b) => b.id === id)?.model;
		const text = name.trim();
		if (!model || !text || model.name === text) return;
		this.checkpoint();
		model.name = text;
	}

	/** An imported model's file added again (it wasn't in this browser): every copy of it on the canvas uses that. */
	replaceModel(from: string, to: string) {
		this.checkpoint();
		const items = [...this.project.drawers.flatMap((d) => d.bins), ...(this.project.pegboards ?? []).flatMap((p) => p.holders)];
		for (const { model } of items) if (model?.id === from) model.id = to;
	}

	/**
	 * Start a bin on top of a lipped one: the same size if its top is free, or else filling the
	 * free rows at the back of it. Either way, the layer above is the one edited.
	 */
	stackOn(id: string): Bin | null {
		const under = this.layout.bins.find((b) => b.id === id);
		if (!under?.lip) return null;
		const layer = layerOf(under) + 1;
		const whole = { x: under.x, y: under.y, w: under.w, d: under.d };
		const rect = this.canPlace(whole, undefined, layer) ? whole : topFills(this.layout.bins, this.grid, layer, under)[0];
		this.layer = layer;
		if (!rect) {
			this.select(null);
			return null;
		}
		this.checkpoint();
		const bin = this.#newBin(rect, layer);
		this.layout.bins.push(bin);
		this.select(bin.id);
		return bin;
	}

	/**
	 * Moves or resizes a bin if the new rect is free; returns whether it changed. A bin with
	 * others stacked on it keeps its size, and moving it carries them along. `over`: a bin it may
	 * pass over (a copy being dragged out, over its original).
	 */
	placeBin(id: string, rect: Rect, over?: string): boolean {
		const bin = this.layout.bins.find((b) => b.id === id);
		if (!bin) return false;
		const stack = stackOn(this.layout.bins, bin);
		if (stack.length) {
			if (rect.w !== bin.w || rect.d !== bin.d) return false;
			const [dx, dy] = [rect.x - bin.x, rect.y - bin.y];
			if (!canShift(this.layout.bins, new Set([bin, ...stack].map((b) => b.id)), dx, dy, this.grid)) return false;
			for (const b of [bin, ...stack]) {
				b.x += dx;
				b.y += dy;
			}
			return true;
		}
		const others = over ? this.layout.bins.filter((b) => b.id !== over) : this.layout.bins;
		if (!canPlace(others, rect, this.grid, id, layerOf(bin))) return false;
		Object.assign(bin, rect);
		// Keep cutouts inside the bin when it shrinks.
		for (const c of bin.cutouts) {
			c.x = Math.min(c.x, rect.w * GRID);
			c.y = Math.min(c.y, rect.d * GRID);
		}
		return true;
	}

	/**
	 * Resize a bin, possibly from its left or top edge. Cutouts are positioned from
	 * the bin's top-left corner, so they're shifted to stay put in the drawer.
	 */
	resizeBin(id: string, rect: Rect): boolean {
		const bin = this.layout.bins.find((b) => b.id === id);
		if (!bin || stackOn(this.layout.bins, bin).length || !this.canPlace(rect, id, layerOf(bin))) return false;
		const dx = (rect.x - bin.x) * GRID;
		const dy = (rect.y - bin.y) * GRID;
		for (const c of bin.cutouts) {
			c.x -= dx;
			c.y -= dy;
		}
		return this.placeBin(id, rect);
	}

	/** Shift-click on a bin: add it to what's picked, or take it off. One left is simply selected. */
	toggleBinPick(id: string) {
		const had = this.binPicks.length ? this.binPicks : this.selectedBinId && !this.selectedCutoutId ? [this.selectedBinId] : [];
		const picks = had.includes(id) ? had.filter((b) => b !== id) : [...had, id];
		if (picks.length === 1) return this.select(picks[0]);
		this.select(null);
		this.binPicks = picks;
	}

	/** Shift-click on a cutout: add it to what's picked in its bin, or take it off. One left is simply selected. */
	toggleCutoutPick(binId: string, cutoutId: string) {
		const same = this.selectedBinId === binId;
		const had = !same ? [] : this.cutoutPicks.length ? this.cutoutPicks : this.selectedCutoutId ? [this.selectedCutoutId] : [];
		const picks = had.includes(cutoutId) ? had.filter((c) => c !== cutoutId) : [...had, cutoutId];
		if (picks.length <= 1) return this.select(binId, picks[0] ?? null);
		this.select(binId);
		this.cutoutPicks = picks;
	}

	/** The picked cutouts, in the selected bin. */
	get pickedCutouts(): Cutout[] {
		return this.selectedBin?.cutouts.filter((c) => this.cutoutPicks.includes(c.id)) ?? [];
	}

	/**
	 * Line the picked cutouts up, as in Figma: their left, right, top or bottom edges, or their
	 * centres, with each other's; or the lot moved, as they are, to the middle of the bin.
	 */
	alignCutouts(how: 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom' | 'bin') {
		const bin = this.selectedBin;
		const picked = this.pickedCutouts;
		if (!bin || picked.length < 2) return;
		this.checkpoint();
		const boxes = picked.map(cutoutBox);
		const all = { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) };
		const [W, D] = [bin.w * GRID, bin.d * GRID];
		const round = (v: number) => Math.round(v * 2) / 2;
		picked.forEach((c, i) => {
			const b = boxes[i];
			const dx =
				how === 'left' ? all.x0 - b.x0 : how === 'right' ? all.x1 - b.x1 : how === 'centre' ? (all.x0 + all.x1 - b.x0 - b.x1) / 2 : how === 'bin' ? W / 2 - (all.x0 + all.x1) / 2 : 0;
			const dy =
				how === 'top' ? all.y0 - b.y0 : how === 'bottom' ? all.y1 - b.y1 : how === 'middle' ? (all.y0 + all.y1 - b.y0 - b.y1) / 2 : how === 'bin' ? D / 2 - (all.y0 + all.y1) / 2 : 0;
			c.x = Math.min(W, Math.max(0, round(c.x + dx)));
			c.y = Math.min(D, Math.max(0, round(c.y + dy)));
		});
	}

	/** The picked cutouts read as a grid: how many columns and rows, and the gaps between them. */
	get cutoutGrid() {
		const picked = this.pickedCutouts;
		const bin = this.selectedBin;
		if (!bin || picked.length < 2) return null;
		const boxes = picked.map(cutoutBox);
		const g = readGrid(boxes);
		const area = this.#tidyArea(bin);
		const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
		// The most they can be spaced and still fit in the bin.
		const most = (sizes: number[], extent: number) => (sizes.length > 1 ? Math.max(0, (extent - sum(sizes)) / (sizes.length - 1)) : 0);
		// Spaced evenly across the bin (the gaps to its sides the same as between them), as Tidy up leaves them.
		const even = (sizes: number[], extent: number, gap: number, from: number) => {
			const want = Math.max(2, (extent - sum(sizes)) / (sizes.length + 1));
			return Math.abs(gap - want) < 0.3 && Math.abs(from - want) < 0.3;
		};
		const [W, D] = [area.x1 - area.x0, area.y1 - area.y0];
		const left = Math.min(...boxes.map((b) => b.x0)) - area.x0;
		const top = Math.min(...boxes.map((b) => b.y0)) - area.y0;
		return {
			cols: g.widths.length,
			rows: g.heights.length,
			gaps: g.gaps,
			most: { x: most(g.widths, W), y: most(g.heights, D) },
			auto: { x: g.widths.length > 1 && even(g.widths, W, g.gaps.x, left), y: g.heights.length > 1 && even(g.heights, D, g.gaps.y, top) }
		};
	}

	/** Where cutouts are tidied in a bin: its whole top. */
	#tidyArea(bin: Bin) {
		return { x0: BIN_CLEARANCE / 2, y0: BIN_CLEARANCE / 2, x1: bin.w * GRID - BIN_CLEARANCE / 2, y1: bin.d * GRID - BIN_CLEARANCE / 2 };
	}

	/**
	 * Tidy up, as in Figma: the picked cutouts in neat rows and columns, read from where they are.
	 * Each way, `'auto'` spaces them evenly across the bin (the gaps between them the same as to
	 * its sides), a number that far apart; left out, as far apart as they are. The grid sits in
	 * the middle of the bin.
	 */
	tidyCutouts(gaps: { x?: number | 'auto'; y?: number | 'auto' } = { x: 'auto', y: 'auto' }, { undoable = true } = {}) {
		const bin = this.selectedBin;
		const picked = this.pickedCutouts;
		if (!bin || picked.length < 2) return;
		// A drag checkpoints once, when it starts.
		if (undoable) this.checkpoint();
		const round = (v: number) => Math.round(v * 2) / 2;
		const now = readGrid(picked.map(cutoutBox)).gaps;
		const way = (g: number | 'auto' | undefined, current: number) => (g === 'auto' ? undefined : (g ?? current));
		tidyInArea(picked.map(cutoutBox), this.#tidyArea(bin), { x: way(gaps.x, now.x), y: way(gaps.y, now.y) }).forEach(({ dx, dy }, i) => {
			picked[i].x = Math.min(bin.w * GRID, Math.max(0, round(picked[i].x + dx)));
			picked[i].y = Math.min(bin.d * GRID, Math.max(0, round(picked[i].y + dy)));
		});
	}

	/** Delete the picked cutouts, as one step. */
	removeCutoutPicks() {
		const bin = this.selectedBin;
		if (!bin || !this.cutoutPicks.length) return;
		this.checkpoint();
		const n = this.cutoutPicks.length;
		bin.cutouts = bin.cutouts.filter((c) => !this.cutoutPicks.includes(c.id));
		this.select(bin.id);
		toast.show(`Deleted ${n} cutouts. ⌘Z brings them back.`);
	}

	/** Delete the picked bins, and everything stacked on them, as one step. */
	removeBinPicks() {
		const picked = this.layout.bins.filter((b) => this.binPicks.includes(b.id));
		if (!picked.length) return;
		this.checkpoint();
		const gone = new Set(picked.flatMap((b) => [b, ...stackOn(this.layout.bins, b)]).map((b) => b.id));
		this.layout.bins = this.layout.bins.filter((b) => !gone.has(b.id));
		this.select(null);
		toast.show(`Deleted ${gone.size} bins. ⌘Z brings them back.`);
	}

	/** Delete a bin, and everything stacked on it (it would have nothing to stand on). */
	removeBin(id: string) {
		const bin = this.layout.bins.find((b) => b.id === id);
		if (!bin) return;
		this.checkpoint();
		const gone = new Set([bin, ...stackOn(this.layout.bins, bin)].map((b) => b.id));
		this.layout.bins = this.layout.bins.filter((b) => !gone.has(b.id));
		if (this.selectedBinId && gone.has(this.selectedBinId)) this.select(null);
		if (gone.size > 1) toast.show(`Deleted ${gone.size} bins: this one and what was stacked on it. ⌘Z brings them back.`);
	}

	duplicateBin(id: string) {
		this.checkpoint();
		const src = this.layout.bins.find((b) => b.id === id);
		if (!src) return;
		const spot = findFreeSpot(this.layout.bins, src.w, src.d, this.grid, layerOf(src));
		if (!spot) return;
		const copy: Bin = {
			...$state.snapshot(src),
			...spot,
			id: crypto.randomUUID(),
			cutouts: src.cutouts.map((c) => ({ ...c, id: crypto.randomUUID() }))
		};
		this.layout.bins.push(copy);
		this.select(copy.id);
		track('bin_added', { how: 'duplicated' });
	}

	// --- Copy and paste. What's copied is kept here, and put on the system clipboard too (see
	// clip.ts) by the page, so it pastes in another tab or browser.

	#clipboard: Clip | null = null;

	/** What was last copied, to put on the system clipboard. */
	get clipboard(): Clip | null {
		return this.#clipboard;
	}

	/** Copy the selected holder on a pegboard, or the selected cutout, or else the selected bin. Returns what was copied. */
	copy(): 'bin' | 'cutout' | 'holder' | null {
		if (this.focus === 'pegboard') {
			const holder = this.selectedHolder;
			if (!holder) return null;
			this.#clipboard = { kind: 'holder', holder: $state.snapshot(holder) as Holder };
			return 'holder';
		}
		const bin = this.selectedBin;
		if (!bin) return null;
		const cutout = bin.cutouts.find((c) => c.id === this.selectedCutoutId);
		this.#clipboard = cutout
			? { kind: 'cutout', cutout: $state.snapshot(cutout) as Cutout }
			: { kind: 'bin', bin: $state.snapshot(bin) as Bin };
		return this.#clipboard.kind;
	}

	/**
	 * Cut the selected holder, cutout or bin: copied, then taken out, to paste somewhere else (another
	 * drawer or board). Returns why it couldn't, to tell the user, or null when it worked.
	 */
	cut(): string | null {
		const bin = this.focus === 'pegboard' ? null : this.selectedBin;
		// What stands on a bin would be left with nothing under it, and can't go with it.
		if (bin && !bin.cutouts.some((c) => c.id === this.selectedCutoutId) && stackOn(this.layout.bins, bin).length)
			return 'Take the bins stacked on this one off first, or copy it instead.';
		const kind = this.copy();
		if (kind === 'holder') this.removeHolder(this.pegboard!.id, this.selectedHolderId!);
		else if (kind === 'cutout') this.removeCutout(bin!.id, this.selectedCutoutId!);
		else if (kind === 'bin') this.removeBin(bin!.id);
		return null;
	}

	/**
	 * Paste what was copied: a cutout into the selected solid bin, a bin into the
	 * active drawer. Each goes where it was if that's free, else in the first free
	 * spot. A copy from the system clipboard (another tab, say) is pasted instead, and kept as
	 * what's copied. Returns why it couldn't, to tell the user, or null when it worked.
	 */
	paste(from?: Clip): string | null {
		if (from) this.#clipboard = from;
		const clip = this.#clipboard;
		if (!clip) return 'Nothing copied yet.';
		if (clip.kind === 'holder') {
			const board = this.focus === 'pegboard' ? this.pegboard : null;
			if (!board) return 'Select a pegboard to paste the holder onto.';
			const copy: Holder = { ...structuredClone(clip.holder), id: uid() };
			// Where it was, if that's clear on this board; else the first clear spot.
			const taken = takenAround(this.project.pegboards ?? [], board);
			const at = holderRect(holderFootprint(copy), copy.hook, copy.slot);
			const fits = at.x0 >= 0 && at.y0 >= 0 && at.x1 <= board.width && at.y1 <= board.height && !taken.some((t) => shapesClash(holderShape(copy), t));
			if (!fits) {
				const slot = freeSlotFor(board, holderFootprint(copy), holderShapeLocal(copy), copy.hook, taken);
				if (!slot) return `No room left on ${board.name}.`;
				copy.slot = slot;
			}
			this.checkpoint();
			board.holders.push(copy);
			this.selectHolder(board.id, copy.id);
			track('holder_added', { kind: 'pasted' });
			return null;
		}
		if (clip.kind === 'cutout') {
			const bin = this.selectedBin;
			if (!bin) return 'Select a solid bin to paste the cutout into.';
			if (bin.style !== 'solid' || bin.model) return bin.model ? 'An imported bin can’t be cut into.' : 'Cutouts go in solid bins.';
			const c: Cutout = { ...structuredClone(clip.cutout), id: uid() };
			const box = cutoutBox(c);
			if (!cutoutSpotFree(bin, box)) {
				const spot = findCutoutSpot(bin, box.x1 - box.x0, box.y1 - box.y0);
				if (!spot) return 'No room for that cutout in this bin.';
				// The box may not be centred on the cutout's own centre (a traced tool), so move by the difference.
				c.x += spot.x - (box.x0 + box.x1) / 2;
				c.y += spot.y - (box.y0 + box.y1) / 2;
			}
			this.checkpoint();
			bin.cutouts.push(c);
			this.select(bin.id, c.id);
			track('cutout_added', { shape: 'pasted' });
			return null;
		}
		const src = clip.bin;
		// Onto the layer being edited.
		const fits = this.canPlace({ x: src.x, y: src.y, w: src.w, d: src.d });
		const spot = fits ? { x: src.x, y: src.y } : findFreeSpot(this.layout.bins, src.w, src.d, this.grid, this.layer);
		if (!spot) return `No room for a ${src.w}×${src.d} bin ${this.layer > 1 ? `on layer ${this.layer}` : `in ${this.layout.name}`}.`;
		const base = baseFor(this.layout.bins, { ...spot, w: src.w, d: src.d }, this.layer) ?? 0;
		const copy: Bin = {
			...structuredClone(src),
			...spot,
			id: uid(),
			magnets: !!this.layout.drawer.magnets,
			// (An imported one is as tall as its model is.)
			heightUnits: src.model ? src.heightUnits : Math.min(src.heightUnits, Math.max(1, maxUnitsAt(this.layout.drawer, base, !!src.lip)))
		};
		if (this.layer > 1) copy.layer = this.layer;
		else delete copy.layer;
		for (const c of copy.cutouts) c.id = uid();
		this.checkpoint();
		this.layout.bins.push(copy);
		this.select(copy.id);
		track('bin_added', { how: 'pasted' });
		return null;
	}

	/** Copy and paste in one go (⌘D). */
	duplicate(): string | null {
		return this.copy() ? this.paste() : null;
	}

	// --- Copies dragged out with Alt (or Shift) held, as in Figma. Each is made right where its
	// original is and selected, so the drag moves the copy and leaves the original. No checkpoint
	// of their own: the drag's covers them. Let go where it can't stay, the copy is let go too.

	cloneBinHere(id: string): Bin | null {
		const src = this.layout.bins.find((b) => b.id === id);
		if (!src) return null;
		const copy: Bin = { ...structuredClone($state.snapshot(src) as Bin), id: uid() };
		for (const c of copy.cutouts) c.id = uid();
		this.layout.bins.push(copy);
		this.select(copy.id);
		return copy;
	}

	cloneCutoutHere(binId: string, cutoutId: string): Cutout | null {
		const bin = this.layout.bins.find((b) => b.id === binId);
		const src = bin?.cutouts.find((c) => c.id === cutoutId);
		if (!bin || !src) return null;
		const copy: Cutout = { ...structuredClone($state.snapshot(src) as Cutout), id: uid() };
		bin.cutouts.push(copy);
		this.select(bin.id, copy.id);
		return copy;
	}

	cloneHolderHere(boardId: string, holderId: string): Holder | null {
		const board = this.pegboardById(boardId);
		const src = board?.holders.find((h) => h.id === holderId);
		if (!board || !src) return null;
		const copy: Holder = { ...structuredClone($state.snapshot(src) as Holder), id: uid() };
		board.holders.push(copy);
		this.selectHolder(board.id, copy.id);
		return copy;
	}

	cloneDrawerHere(id: string): PlacedDrawer | null {
		const src = this.drawerById(id);
		if (!src) return null;
		const copy: PlacedDrawer = { ...structuredClone($state.snapshot(src) as PlacedDrawer), id: uid(), name: `${src.name} copy` };
		for (const b of copy.bins) {
			b.id = uid();
			for (const c of b.cutouts) c.id = uid();
		}
		this.project.drawers.push(copy);
		this.selectDrawer(copy.id);
		return copy;
	}

	clonePegboardHere(id: string): PlacedPegboard | null {
		const src = this.pegboardById(id);
		if (!src) return null;
		const copy: PlacedPegboard = { ...structuredClone($state.snapshot(src) as PlacedPegboard), id: uid(), name: `${src.name} copy` };
		for (const h of copy.holders) h.id = uid();
		this.project.pegboards!.push(copy);
		this.selectPegboard(copy.id);
		return copy;
	}

	/** A dragged-out copy that had nowhere to go: gone again, the original selected. */
	dropClone(clone: { bin?: string; cutout?: [string, string]; holder?: [string, string]; drawer?: string; pegboard?: string }, original: string) {
		if (clone.bin) {
			this.layout.bins = this.layout.bins.filter((b) => b.id !== clone.bin);
			this.select(original);
		} else if (clone.cutout) {
			const [binId, cutoutId] = clone.cutout;
			const bin = this.layout.bins.find((b) => b.id === binId);
			if (bin) bin.cutouts = bin.cutouts.filter((c) => c.id !== cutoutId);
			this.select(binId, original);
		} else if (clone.holder) {
			const [boardId, holderId] = clone.holder;
			const board = this.pegboardById(boardId);
			if (board) board.holders = board.holders.filter((h) => h.id !== holderId);
			this.selectHolder(boardId, original);
		} else if (clone.drawer) {
			this.project.drawers = this.project.drawers.filter((d) => d.id !== clone.drawer);
			this.selectDrawer(original);
		} else if (clone.pegboard) {
			this.project.pegboards = this.project.pegboards!.filter((p) => p.id !== clone.pegboard);
			this.selectPegboard(original);
		}
	}

	/**
	 * Add a rectangle or circle in a free spot of the bin, shrinking it from its
	 * default size if that's what fits. In a full bin it goes in the middle.
	 */
	addCutout(binId: string, shape: CutoutShape) {
		const bin = this.layout.bins.find((b) => b.id === binId);
		if (!bin) return;
		this.checkpoint();
		const cutout = createCutout(bin, shape);
		const ratio = cutout.height / cutout.width;
		for (let w = cutout.width; w >= MIN_CUTOUT; w = w > MIN_CUTOUT ? Math.max(MIN_CUTOUT, Math.floor(w * 0.85)) : 0) {
			const d = shape === 'circle' ? w : Math.max(MIN_CUTOUT, Math.round(w * ratio));
			const spot = findCutoutSpot(bin, w, d);
			if (spot) {
				Object.assign(cutout, spot, { width: w, height: d });
				break;
			}
		}
		bin.cutouts.push(cutout);
		this.select(binId, cutout.id);
		track('cutout_added', { shape });
	}

	/**
	 * Add a traced tool to a bin as a pocket. Picks the orientation that fits the
	 * bin (or matches its shape), grows the bin if it's too small and there's room,
	 * and makes it a solid insert. `smoothed`: the points a smoothed outline is drawn through.
	 */
	addTracedCutout(
		binId: string,
		outlines: Vec2[][],
		clearance: number,
		source?: Omit<TraceSource, 'center'>,
		smoothed?: Smoothed
	): { fits: boolean; resized: boolean } {
		const bin = this.layout.bins.find((b) => b.id === binId);
		if (!bin || outlines.length === 0) return { fits: false, resized: false };
		this.checkpoint();
		const maxDepth = Math.max(1, bin.heightUnits * HEIGHT_UNIT - FOOT.height - 1);
		const cutout = createOutlineCutout(bin, outlines, clearance, Math.min(15, Math.floor(maxDepth)), source, smoothed);

		const options = [0, 90].map((rotation) => {
			const need = cellsToFit(cutoutFootprint({ ...cutout, rotation }));
			return { rotation, need, fits: need.w <= bin.w && need.d <= bin.d };
		});
		// Prefer an orientation that already fits; otherwise the one needing the smallest bin.
		const choice =
			options.find((o) => o.fits) ?? options.reduce((a, b) => (a.need.w * a.need.d <= b.need.w * b.need.d ? a : b));
		cutout.rotation = choice.rotation;

		let resized = false;
		if (!choice.fits) {
			resized = this.placeBin(bin.id, {
				x: bin.x,
				y: bin.y,
				w: Math.max(bin.w, choice.need.w),
				d: Math.max(bin.d, choice.need.d)
			});
		}
		// Beside the bin's other cutouts if there's room; otherwise in the middle.
		const size = cutoutFootprint(cutout);
		const spot = findCutoutSpot(bin, size.w, size.d) ?? { x: (bin.w * GRID) / 2, y: (bin.d * GRID) / 2 };
		cutout.x = spot.x;
		cutout.y = spot.y;

		bin.style = 'solid';
		bin.cutouts.push(cutout);
		this.select(binId, cutout.id);
		track('cutout_added', { shape: 'traced' });
		return { fits: choice.fits || resized, resized };
	}

	/**
	 * Replace a traced cutout's outline after editing (outlines in the photo's page mm).
	 * The tool stays where it was in the bin: only the edited parts move. `smoothed`: the
	 * points a smoothed outline is drawn through, in the same page mm.
	 */
	updateTracedCutout(
		binId: string,
		cutoutId: string,
		outlines: Vec2[][],
		clearance: number,
		source?: Omit<TraceSource, 'center'>,
		smoothed?: Smoothed
	) {
		const cutout = this.layout.bins.find((b) => b.id === binId)?.cutouts.find((c) => c.id === cutoutId);
		if (!cutout || outlines.length === 0) return;
		this.checkpoint();
		const { center, width, height, outline, points } = centerOutline(outlines, smoothed?.points);
		// Without a photo, the outline was edited in its own centred coordinates.
		const oldCenter = cutout.source?.center ?? [0, 0];
		// How far the outline's centre moved, turned by the cutout's rotation (clockwise, y down).
		const [dx, dy] = [center[0] - oldCenter[0], center[1] - oldCenter[1]];
		const t = (cutout.rotation * Math.PI) / 180;
		cutout.x += dx * Math.cos(t) - dy * Math.sin(t);
		cutout.y += dx * Math.sin(t) + dy * Math.cos(t);
		Object.assign(cutout, { outline, width, height, clearance });
		// Its finger grip stays where it was on the tool.
		if (cutout.grip) cutout.grip = { x: cutout.grip.x - dx, y: cutout.grip.y - dy };
		if (smoothed) Object.assign(cutout, { smoothing: smoothed.smoothing, points });
		else {
			delete cutout.smoothing;
			delete cutout.points;
		}
		cutout.source = source ? { ...source, center } : cutout.source && { ...cutout.source, center };
	}

	/** Resize a bin to the smallest size that holds all its cutouts where they are. */
	fitBinToCutouts(binId: string): boolean {
		const bin = this.layout.bins.find((b) => b.id === binId);
		if (!bin || bin.cutouts.length === 0) return false;
		this.checkpoint();
		let w = 1;
		let d = 1;
		for (const c of bin.cutouts) {
			const need = cellsToFit(cutoutFootprint(c));
			w = Math.max(w, need.w);
			d = Math.max(d, need.d);
		}
		const dx = (w - bin.w) * (GRID / 2);
		const dy = (d - bin.d) * (GRID / 2);
		// placeBin clamps cutouts into a shrunk bin, so remember where they were.
		const before = bin.cutouts.map((c) => [c.x, c.y]);
		if (!this.placeBin(bin.id, { x: bin.x, y: bin.y, w, d })) return false;
		// Keep cutouts in the same place relative to the bin centre.
		bin.cutouts.forEach((c, i) => {
			c.x = before[i][0] + dx;
			c.y = before[i][1] + dy;
		});
		return true;
	}

	/**
	 * Move a cutout from a bin in the active drawer into another solid bin (in any
	 * drawer), centred at `at` (mm in that bin), and select it there.
	 */
	moveCutout(fromBinId: string, cutoutId: string, toDrawerId: string, toBinId: string, at: { x: number; y: number }) {
		const from = this.layout.bins.find((b) => b.id === fromBinId);
		const to = this.drawerById(toDrawerId)?.bins.find((b) => b.id === toBinId);
		const cutout = from?.cutouts.find((c) => c.id === cutoutId);
		if (!from || !to || !cutout || to.style !== 'solid' || to.model) return;
		this.checkpoint();
		from.cutouts = from.cutouts.filter((c) => c.id !== cutoutId);
		to.cutouts.push({ ...($state.snapshot(cutout) as Cutout), ...at });
		this.activate(toDrawerId);
		this.select(toBinId, cutoutId);
	}

	removeCutout(binId: string, cutoutId: string) {
		this.checkpoint();
		const bin = this.layout.bins.find((b) => b.id === binId);
		if (!bin) return;
		bin.cutouts = bin.cutouts.filter((c) => c.id !== cutoutId);
		if (this.selectedCutoutId === cutoutId) this.selectedCutoutId = null;
	}

	/** Fill the empty floor with bins of `sizes`; above the floor, fill the tops there are to stand on. */
	autoFill(sizes: [number, number][]) {
		this.checkpoint();
		const rects = this.layer === 1 ? autoFillRects(this.layout.bins, this.grid, sizes) : topFills(this.layout.bins, this.grid, this.layer);
		for (const r of rects) this.layout.bins.push(this.#newBin(r));
		if (rects.length) track('bins_filled', { count: rects.length });
	}

	removeInvalidBins() {
		this.checkpoint();
		const bad = new Set(this.invalidBins.map((b) => b.id));
		this.layout.bins = this.layout.bins.filter((b) => !bad.has(b.id));
	}

	clear() {
		this.checkpoint();
		this.layout.bins = [];
		this.layer = 1;
		this.select(null);
	}

	/**
	 * Open a saved file: a whole canvas replaces the current one; a single-drawer
	 * layout (the older format) is added as a new drawer.
	 */
	openFile(data: unknown): boolean {
		if (isProject(data)) {
			this.checkpoint();
			magnetsByDrawer(data);
			relayBins(data);
			relayRacks(data);
			relayHooks(data);
			rehomeHolders(data.pegboards ?? []);
			this.project = data;
			this.activeDrawerId = data.drawers[0].id;
			this.#checkPegboard();
			this.select(null);
			this.markDownloaded();
			track('project_opened', { drawers: data.drawers.length, pegboards: data.pegboards?.length ?? 0 });
			return true;
		}
		if (isLayout(data)) {
			this.checkpoint();
			const { x, y } = this.#nextDrawerSpot();
			const d = placeDrawer(data, this.#nextDrawerName(), x, y);
			magnetsByDrawer({ version: 2, drawers: [d] });
			this.project.drawers.push(d);
			this.selectDrawer(d.id);
			track('project_opened', { drawers: 1, pegboards: 0 });
			return true;
		}
		return false;
	}
}

export const editor = new Editor();

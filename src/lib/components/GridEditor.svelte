<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { binIcon } from '#lib/icons/binIcons.ts';
	import { onMount, untrack } from 'svelte';
	import { Tween } from 'svelte/motion';
	import { cubicInOut, cubicOut } from 'svelte/easing';
	import { fade, scale } from 'svelte/transition';
	import { MediaQuery } from 'svelte/reactivity';
	import { bodyCornerRadius, bodyHeight, computeGrid, cutoutLabelRow, labelBounds, labelCentre, labelRow, layerOf, onLayer, outOfBoundsBins, rectFromCells, seats, stackOn, tapeArea } from '#lib/gridfinity/layout.ts';
	import { outlinePath } from '#lib/gridfinity/outline.ts';
	import { cutoutOutline } from '#lib/geometry/client.ts';
	import { addWall, binWalls, compartments, continuations, pickAll, drawStops, evenGrid, fitNew, extendEnd, insideSize, insideSpan, moveWall, moveWalls, pieceOf, roomBeside, wallAt, wallsOf, type Base, type Gap, type WallPick } from '#lib/gridfinity/walls.ts';
	import { cutoutBox, snapBox, spacingGuides, type Box, type Guide } from '#lib/gridfinity/snap.ts';
	import { BIN_CLEARANCE, BIN_LABEL, BIN_RADIUS, DIVIDER, GRID, STACKING_LIP, WALL } from '#lib/gridfinity/spec.ts';
	import type { Bin, Cutout, DividerWall, PlacedDrawer, Rect, Vec2 } from '#lib/gridfinity/types.ts';
	import { binCompartments, binDividers, binInside, binLabelBounds, binLabelCentre, binLabelRow, binRect, dividerShares, fitDivider, holderName, PEG_BIN, resizeBinTo, type PegBin } from '#lib/pegboard/bin.ts';
	import { slotCentre, type Slot } from '#lib/pegboard/skadis.ts';
	import { holdersAcross, joinedBoards, onBoards, snapJoined } from '#lib/pegboard/joined.ts';
	import { parseLength } from '#lib/units.ts';
	import { holderFootprint, type Holder } from '#lib/pegboard/types.ts';
	import { downloadBinto, readLayoutFile } from '#lib/export/actions.ts';
	import { track } from '#lib/analytics.ts';
	import { bintoName } from '#lib/export/binto.ts';
	import { cardPosition } from '#lib/state/card-position.svelte.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import { labelFont } from '#lib/state/label-font.svelte.ts';
	import { outlineEdit } from '#lib/state/outline-edit.svelte.ts';
	import type { PointDrag } from '#lib/state/point-editor.svelte.ts';
	import { toast } from '#lib/state/toast.svelte.ts';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { hugText } from './hug-text';
	import BinCard from './BinCard.svelte';
	import ImportedBinCard from './ImportedBinCard.svelte';
	import { isModel, stlImport } from '#lib/state/import-stl.svelte.ts';
	import CutoutCard from './CutoutCard.svelte';
	import CutoutsCard from './CutoutsCard.svelte';
	import DrawerCard from './DrawerCard.svelte';
	import AddMenu from './AddMenu.svelte';
	import HolderCard from './HolderCard.svelte';
	import HolderEditCard from './HolderEditCard.svelte';
	import HolderEditLayer from './HolderEditLayer.svelte';
	import PegboardCard from './PegboardCard.svelte';
	import PegboardShape from './PegboardShape.svelte';
	import OutlineEditLayer from './OutlineEditLayer.svelte';
	import MakerMenu from './MakerMenu.svelte';
	import PrintPanel from './PrintPanel.svelte';
	import Toast from './Toast.svelte';
	import TipLayer from './TipLayer.svelte';
	import AboutDialog from './AboutDialog.svelte';
	import WelcomeDialog from './WelcomeDialog.svelte';
	import PrivacyDialog from './PrivacyDialog.svelte';
	import OnboardingCanvas from './OnboardingCanvas.svelte';
	import OnboardingNote from './OnboardingNote.svelte';
	import OnboardingProgress from './OnboardingProgress.svelte';
	import PhotoTips from './PhotoTips.svelte';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';

	/**
	 * The infinite canvas: every drawer, placed where you put it. Pan by dragging empty
	 * space (or scrolling), zoom with pinch or ⌘/Ctrl + scroll. Drawers move by their
	 * name tab or edge; inside a drawer you draw, move and resize bins as before.
	 * Canvas coordinates are mm; a drawer's contents use its own mm from its top-left.
	 */

	type Point = { x: number; y: number };
	/** Which side(s) of a bin a resize handle moves: n/s/e/w, or a corner like 'se'. */
	type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
	type Field = 'width' | 'depth' | 'name';

	const HANDLES: { edge: Edge; fx: number; fy: number }[] = [
		{ edge: 'nw', fx: 0, fy: 0 },
		{ edge: 'n', fx: 0.5, fy: 0 },
		{ edge: 'ne', fx: 1, fy: 0 },
		{ edge: 'e', fx: 1, fy: 0.5 },
		{ edge: 'se', fx: 1, fy: 1 },
		{ edge: 's', fx: 0.5, fy: 1 },
		{ edge: 'sw', fx: 0, fy: 1 },
		{ edge: 'w', fx: 0, fy: 0.5 }
	];
	/** A copy being dragged out with Alt (or Shift) held: the original it was made from, which stays put. */
	type Clone = { original: string };
	/** A bin's dividers as they were when a drag began, to go from as it goes on. */
	type WallsBefore = Pick<Bin, 'walls' | 'dividersX' | 'dividersY'>;
	type Drag =
		| { kind: 'pan'; startX: number; startY: number; camX: number; camY: number; moved: boolean }
		/** A box dragged out on the empty canvas, picking the drawers and boards it touches (adding to `base`, with Shift). */
		| { kind: 'select'; start: Point; end: Point; base: string[]; moved: boolean }
		/** Drawers and boards picked together, moved as one, from where each was. */
		| { kind: 'group'; start: Point; orig: { id: string; x: number; y: number }[]; held?: string }
		| { kind: 'drawer'; id: string; start: Point; origX: number; origY: number; clone?: Clone }
		/** `held`: why it can't be pulled away from the boards it's joined to (said once it's dragged). */
		| { kind: 'pegboard'; id: string; start: Point; origX: number; origY: number; clone?: Clone; held?: string }
		/** A holder carried across its board, its hook snapping from slot to slot. */
		| { kind: 'holder'; boardId: string; holderId: string; start: Point; orig: Slot; clone?: Clone }
		/** A pegboard bin resized by one of its handles, from its size and slot when the drag began. */
		| { kind: 'pegbin'; boardId: string; holderId: string; edge: Edge; orig: { bin: PegBin; slot: Slot } }
		| { kind: 'label'; binId: string; start: { x: number; y: number }; orig: { x: number; y: number } }
		| { kind: 'peg-label'; boardId: string; holderId: string; start: { x: number; y: number }; orig: { x: number; y: number } }
		| { kind: 'holder-label'; boardId: string; holderId: string; start: Point; orig: Vec2 }
		| { kind: 'peg-divider'; boardId: string; holderId: string; index: number; orig: number[]; moved: boolean }
		| { kind: 'draw'; start: Point; end: Point; moved: boolean; hadSelection: boolean }
		| { kind: 'move'; binId: string; startCell: Point; orig: Rect; clone?: Clone }
		| { kind: 'resize'; binId: string; orig: Rect; edge: Edge }
		/** A divider in a hollow bin, moved across: `grab` is where on it it was taken (mm off its middle). */
		/** A new divider drawn from the + beside a line: across from `base` at `at`, going `dir`, as far as `to`. */
		// A + pressed: let go where it is, the divider goes in; pulled away, what it's on is picked up instead.
		| { kind: 'divider-add'; binId: string; base: Base; at: number; dir: 1 | -1; to: number; press: Point }
		| { kind: 'gap-add'; binId: string; gap: Gap; press: Point }
		| { kind: 'peg-add'; boardId: string; holderId: string; x: number; dividers: number[]; start: { x: number; y: number } }
		| { kind: 'divider'; binId: string; grab: number; orig: WallsBefore; ats: number[]; shift: boolean }
		/** Cutouts picked together in a bin, moved as one from where each was (bin mm). */
		| { kind: 'cutouts'; binId: string; start: Point; orig: { id: string; x: number; y: number }[] }
		/** The picked divider's end, taken on or back from stop to stop; its walls as they were, to go from. */
		| {
				kind: 'cutout';
				binId: string;
				cutoutId: string;
				start: Point;
				origX: number;
				origY: number;
				/** For carrying it to another bin: where the pointer and the cutout's centre started (canvas mm). */
				startWorld: Point;
				origCenter: Point;
				/** The other bin under the pointer, if any, and whether it can take a cutout. */
				over: { drawerId: string; binId: string; ok: boolean } | null;
				ghost: Point;
				clone?: Clone;
		  }
		/** Points of a traced outline being edited (see OutlineEditLayer): the one grabbed and any others selected with it. */
		| ({ kind: 'point' } & PointDrag)
		/**
		 * A circle or rectangle resized by a handle on its selection box: its size and centre
		 * (drawer mm) when the drag started, and the size readout's spot.
		 */
		| { kind: 'cutout-resize'; binId: string; cutoutId: string; edge: Edge; orig: { w: number; h: number }; center: Point; at: Point }
		/** A cutout turned by a corner: its centre (drawer mm), where the pointer started, and the angle readout's spot. */
		| { kind: 'rotate'; binId: string; cutoutId: string; center: Point; startAngle: number; orig: number; at: Point; angle: number }
		/** A selection box dragged over an outline's points, in canvas mm. */
		| { kind: 'marquee'; start: Point; end: Point; additive: boolean; base: Set<string>; moved: boolean; inBin: boolean };

	/** How close (screen px) a cutout must come to a guide to snap to it. */
	const SNAP_PX = 6;

	/**
	 * A bin's label as it's drawn, to scale: its row (icon and name, as engraved), its middle, and
	 * the box round it, in the bin's mm (as its cutouts are). Null when it has none.
	 */
	function labelPlace(bin: Bin) {
		const icon = binIcon(bin.icon);
		const name = bin.label?.trim() ?? '';
		if (!bin.blankLabel && !name && !icon) return null;
		// The label font's capitals are 0.72 of its size.
		const row = labelRow(bin, !!icon, (n, cap) => labelFont.width(n) * (cap / 0.72));
		const tape = tapeArea(bin);
		const size = bin.blankLabel ? tape : { width: row.width, height: bin.style === 'hollow' ? tape.height : row.height };
		const at = labelCentre(bin, size);
		const [w, h] = bin.blankLabel ? [tape.width, tape.height] : [row.width, row.height];
		const box = { x0: at.x - w / 2, x1: at.x + w / 2, y0: at.y - h / 2, y1: at.y + h / 2 };
		// Over a solid bin's cutout, where it would be cut away with it.
		const clash =
			bin.style === 'solid' && !bin.blankLabel && bin.cutouts.map(cutoutBox).some((o) => box.x0 < o.x1 && o.x0 < box.x1 && box.y0 < o.y1 && o.y0 < box.y1);
		return { icon, name, row, at, box, clash };
	}
	/**
	 * A pegboard bin's label as it's drawn: its row, its middle (wall mm, seen from the front, y up)
	 * and the box round it on its board (board mm). Null when it has none.
	 */
	function pegLabelPlace(holder: Holder) {
		const bin = holder.bin;
		const icon = binIcon(bin?.icon);
		if (!bin || (!bin.label?.trim() && !icon)) return null;
		const row = binLabelRow(bin, !!icon, (n, cap) => labelFont.width(n) * (cap / 0.72));
		const at = binLabelCentre(bin, row);
		const r = binRect(bin, holder.slot);
		const [x, y] = [(r.x0 + r.x1) / 2 + at.x, r.y1 - at.y];
		return { row, at, box: { x0: x - row.width / 2, x1: x + row.width / 2, y0: y - row.height / 2, y1: y + row.height / 2 } };
	}
	/** What a drawer bin's label is measured from: the sides of where it can go, and a solid bin's cutouts (bin mm). */
	function labelObstacles(bin: Bin): Box[] {
		const hollow = bin.style === 'hollow';
		const b = labelBounds(bin);
		const [W, D] = [bin.w * GRID, bin.d * GRID];
		return [
			...(hollow ? [] : bin.cutouts.map(cutoutBox)),
			{ x0: b.x0 - 1, x1: b.x0, y0: 0, y1: D },
			{ x0: b.x1, x1: b.x1 + 1, y0: 0, y1: D },
			...(hollow ? [] : [{ x0: 0, x1: W, y0: b.y0 - 1, y1: b.y0 }, { x0: 0, x1: W, y0: b.y1, y1: b.y1 + 1 }])
		];
	}
	/** How far a drawer bin's label is from them (a hollow bin's only along its shelf). */
	function labelGaps(bin: Bin): Guide[] {
		const place = labelPlace(bin);
		if (!place) return [];
		return spacingGuides(place.box, labelObstacles(bin)).filter((g) => bin.style !== 'hollow' || g.axis === 'x');
	}
	/**
	 * A pegboard bin's label is worked out on its front's flat: its top left at 0, y down (as
	 * snapping works). What it's measured from there: the flat's edges, and the dividers.
	 */
	function pegLabelObstacles(bin: PegBin): Box[] {
		const b = binLabelBounds(bin);
		const [W, H] = [b.x1 - b.x0, b.y1 - b.y0];
		const half = PEG_BIN.divider / 2;
		return [
			...binDividers(bin).map((x) => ({ x0: x - half - b.x0, x1: x + half - b.x0, y0: 0, y1: H })),
			{ x0: -1, x1: 0, y0: 0, y1: H },
			{ x0: W, x1: W + 1, y0: 0, y1: H },
			{ x0: 0, x1: W, y0: -1, y1: 0 },
			{ x0: 0, x1: W, y0: H, y1: H + 1 }
		];
	}
	/** A pegboard bin's label's box on its front's flat. */
	function pegLabelBox(holder: Holder): Box | null {
		const place = pegLabelPlace(holder);
		if (!holder.bin || !place) return null;
		const b = binLabelBounds(holder.bin);
		const [x, y] = [place.at.x - b.x0, b.y1 - place.at.y];
		const [hw, hh] = [place.row.width / 2, place.row.height / 2];
		return { x0: x - hw, x1: x + hw, y0: y - hh, y1: y + hh };
	}
	function pegLabelGaps(holder: Holder): Guide[] {
		const box = pegLabelBox(holder);
		return box && holder.bin ? spacingGuides(box, pegLabelObstacles(holder.bin)) : [];
	}
	/** The picked label's distances. */
	const pickedLabelGaps = () =>
		editor.labelPicked === 'bin' && editor.selectedBin
			? labelGaps(editor.selectedBin)
			: editor.labelPicked === 'peg' && editor.selectedHolder
				? pegLabelGaps(editor.selectedHolder)
				: [];
	/**
	 * Where a label's distance shows: in the middle of its gap, or, where it doesn't fit there,
	 * just past the gap's far end, clear of the label.
	 */
	function labelPillAt(g: Guide, box: Box): [number, number] {
		if (g.type !== 'gap') return [0, 0];
		const [sg] = g.segments;
		const across = g.axis === 'x';
		const size = across ? pillW(g.size) : PILL_H * u;
		const before = sg.to <= (across ? box.x0 : box.y0) + 1e-6;
		const m = size + 4 * u <= sg.to - sg.from ? (sg.from + sg.to) / 2 : before ? sg.from - size / 2 - 2 * u : sg.to + size / 2 + 2 * u;
		return across ? [m, sg.at] : [sg.at, m];
	}
	/** How far to move a label (along the gap's axis) to leave `v` mm in that gap. */
	function gapShift(g: Guide, box: Box, v: number) {
		if (g.type !== 'gap') return 0;
		const [lo, hi] = g.axis === 'x' ? [box.x0, box.x1] : [box.y0, box.y1];
		const [sg] = g.segments;
		return sg.to <= lo + 1e-6 ? sg.from + v - lo : sg.to - v - hi;
	}
	/** Space around things the view zooms to (mm). */
	const FIT_MARGIN = 40;
	const ZOOM_MIN = 0.15;
	const ZOOM_MAX = 25;
	/** Room kept clear for the toolbar along the bottom when framing (px). */
	const TOOLBAR_H = 72;
	/** Room kept clear along the top for the screen's title (px). */
	const TITLE_H = 96;
	/** Space between the selected drawer and its settings card (px). */
	const CARD_GAP = 16;
	const CARD_W = 264;

	let wrap: HTMLDivElement;
	let svg: SVGSVGElement;
	let drag = $state<Drag | null>(null);
	/** Smart guides shown while dragging a cutout, in that bin's local mm. */
	let guides = $state<{ binId: string; list: Guide[] } | null>(null);
	/** A holder's label being dragged: how far it's been moved (wall mm, z up), until it's let go. */
	let holderLabelShift = $state<{ holderId: string; dx: number; dz: number } | null>(null);
	/** Guides for a drawer or pegboard being dragged: what it lines up with, and the space to its neighbours. */
	let drawerGuides = $state<Guide[] | null>(null);
	let spaceHeld = $state(false);
	/** ⌘ (or Ctrl) held: a drag moves the canvas, as Space does. */
	let modHeld = $state(false);
	/** A size or name being typed in place on the canvas. */
	let editing = $state<{ drawerId: string; field: Field; value: string } | null>(null);
	/** A pegboard's name being typed in place, like a drawer's. */
	let renaming = $state<{ boardId: string; value: string } | null>(null);
	/** A + beside the divider (or inside wall) the pointer is near, in the selected hollow bin: press it and drag to draw a new one across. */
	let addHover = $state<{ binId: string; base: Base; at: number; dir: 1 | -1; to: number } | null>(null);
	/** Where a line could carry on (across the next compartment) that the pointer is over: a dashed
	 *  line there with a + in its middle to put it in. */
	let gapHover = $state<{ binId: string; gap: Gap } | null>(null);
	/** In the selected pegboard bin, where a divider would go under the pointer: a dashed line, a + to put it in. */
	let pegAdd = $state<{ holderId: string; x: number; dividers: number[] } | null>(null);
	/** The divider the pointer is on or near, in the selected hollow bin: it lights up. */
	let hoverWall = $state<{ binId: string; axis: 'x' | 'y'; at: number; from: number } | null>(null);
	// Anything changed under it (a divider taken out, the bin let go): they go until the pointer moves again.
	$effect(() => {
		void editor.selectedBinId;
		void editor.selectedBin?.walls;
		void editor.selectedBin?.dividersX;
		void editor.selectedBin?.dividersY;
		addHover = null;
		gapHover = null;
		hoverWall = null;
	});
	/** A picked divider's size on one side, being typed on the canvas, where it shows. */
	let measureEdit = $state<{ binId: string; side: 'before' | 'after'; value: string } | null>(null);
	/** One of the picked label's distances, being typed: which (as `pickedLabelGaps` lists them). */
	let labelEdit = $state<{ index: number; value: string } | null>(null);

	let viewW = $state(0);
	let viewH = $state(0);
	let cardH = $state(0);
	/** The canvas's top-left on the page (px): cards are fixed to the window so they can be dragged anywhere. */
	let origin = $state({ x: 0, y: 0 });
	function measureOrigin() {
		const r = wrap?.getBoundingClientRect();
		if (r) origin = { x: r.left, y: r.top };
	}
	$effect(() => {
		void viewW;
		void viewH;
		measureOrigin();
	});
	/** The view: canvas mm at the top-left corner, and pixels per mm. */
	let cam = $state({ x: 0, y: 0, zoom: 1 });


	const viewBox = $derived({ x: cam.x, y: cam.y, w: (viewW || 1) / cam.zoom, h: (viewH || 1) / cam.zoom });
	/** Millimetres per screen pixel, so labels and handles keep their on-screen size at any zoom. */
	const u = $derived(1 / cam.zoom);
	/** Keys on the bins (the divider +, select all) grow a little as you zoom in, so they stay easy
	 *  to hit next to bins that have grown, and shrink a little zoomed out: a size in px times this. */
	const keyScale = $derived(Math.min(1.5, Math.max(0.85, (cam.zoom / 1.7) ** 0.4)));
	/** The round + keys (draw a divider; carry one on): their radius, and the + key's gap off the
	 *  line it starts from, in mm. */
	const plusR = $derived(8.5 * keyScale * u);
	const plusGap = $derived(2.25 * keyScale * u);
	/** The draw-a-divider key: a capsule standing off the line, the + nearest it and a chevron the
	 *  way the divider goes. Sized in px as drawn at 200% (Figma), times the zoom growth there. */
	const addPx = $derived((keyScale / (2 / 1.7) ** 0.4) * u);
	/** Bins' size tags shrink with the plan once zoomed out past their full size (7.5 mm type):
	 *  under 9 px they're too small to read, so they fade out until zoomed back in. */
	const tagsShown = $derived(7.5 * cam.zoom >= 9);

	const active = $derived(editor.layout);
	const grid = $derived(editor.grid);
	/**
	 * Each drawer as drawn: the bins of the layer shown (the one being edited in the active
	 * drawer, the floor in the others). Above the floor, the layer below shows as a guide, with
	 * the cells bins can stand on. A bin with another stacked on it carries a badge, keyed to
	 * the first bin standing on it.
	 */
	const drawers = $derived(
		editor.project.drawers.map((dr) => {
			const isActive = dr.id === active.id;
			const g = isActive ? grid : computeGrid(dr.drawer);
			const layer = isActive ? editor.layer : 1;
			return {
				dr,
				grid: g,
				layer,
				bins: onLayer(dr.bins, layer),
				below: layer > 1 ? onLayer(dr.bins, layer - 1) : [],
				topped: toppedBy(onLayer(dr.bins, layer), onLayer(dr.bins, layer + 1)),
				seats: layer > 1 ? [...seats(dr.bins, layer).keys()].map((k) => k.split(',').map(Number)) : [],
				invalid: new Set(outOfBoundsBins(dr, g).map((b) => b.id))
			};
		})
	);
	/** Each bin with another standing on it, and the first one that does. */
	function toppedBy(bins: (Rect & { id: string })[], above: (Rect & { id: string })[]) {
		const topped = new Map<string, string>();
		for (const b of bins) {
			const on = above.find((a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d);
			if (on) topped.set(b.id, on.id);
		}
		return topped;
	}
	/** The layer switch shows once the active drawer has a lipped bin to stack on, or a stack. */
	const layered = $derived(editor.layers > 1);
	/**
	 * The layer tabs along the active drawer's top edge, just after its name (mm): their height,
	 * width (named, or just the number when there's no room), corner radius, the flare where the
	 * open one meets the drawer, and how far in from its corner they stop. They zoom with the
	 * drawer, but never get shorter than `minPx` on screen; zoomed out past `minZoom`, or with
	 * no room for even the numbers, they put themselves away.
	 */
	const TABS = { h: 12, w: 34, short: 16, r: 3, flare: 2.5, inset: 4, minPx: 16, minZoom: 0.55 };
	/** The active drawer's name, as long as it's printed (mm): the layer tabs start after it. */
	let nameLength = $state(0);
	let fontsReady = $state(false);
	onMount(() => void document.fonts?.ready.then(() => (fontsReady = true)));
	$effect(() => {
		void [active.name, u, layered, fontsReady];
		const name = svg?.querySelector<SVGTextElement>(`[data-drawer="${active.id}"] [data-role="drawer-tab"]`);
		nameLength = name?.getComputedTextLength() ?? 0;
	});
	/** The tabs for a drawer, laid out from the floor up, starting just after its name. */
	function layerTabs(dr: PlacedDrawer, n: number) {
		if (cam.zoom < TABS.minZoom) return null;
		const k = Math.max(1, (TABS.minPx * u) / TABS.h);
		const x0 = (nameLength || dr.name.length * 7 * u) + 10 * u + TABS.flare * k;
		const fits = (w: number) => x0 + n * w * k + (TABS.inset + TABS.flare) * k <= dr.drawer.width;
		const named = fits(TABS.w);
		if (!named && !fits(TABS.short)) return null;
		const w = (named ? TABS.w : TABS.short) * k;
		return {
			k,
			h: TABS.h * k,
			x0,
			w,
			tabs: Array.from({ length: n }, (_, i) => ({ layer: i + 1, x: x0 + i * w, label: named ? `Layer ${i + 1}` : `${i + 1}` }))
		};
	}
	/**
	 * Where the open tab's notch is, as a layer number: it slides across to the tab clicked (a
	 * fraction on the way). It jumps there instead for another drawer, or when the tabs first show.
	 */
	const notch = new Tween(1, { duration: 260, easing: cubicOut });
	let notchFor = '';
	$effect(() => {
		const [layer, id] = [editor.layer, active.id];
		if (id !== notchFor || !layered || still.current) {
			notchFor = layered ? id : '';
			notch.set(layer, { duration: 0 });
		} else notch.target = layer;
	});
	/**
	 * How far the layer tabs have gone into the drawer's top edge (0 out, 1 in). They sit just
	 * after the name, so while it's being typed they put themselves away, and come back out once
	 * it's done (after the new name, wherever that ends). The tabs go one after another, like
	 * dominoes: in from the far end toward the name, back out from the name.
	 */
	const tucked = new Tween(0);
	$effect(() => {
		const typing = editing?.drawerId === active.id && editing.field === 'name';
		tucked.set(typing ? 1 : 0, { duration: still.current ? 0 : typing ? 380 : 520 });
	});
	/** How far in tab `i` of `n` is (0–1): its own stretch of `tucked`, overlapping its neighbours'. */
	function tabTucked(i: number, n: number) {
		const overlap = 0.4;
		const span = 1 / (1 + (n - 1) * overlap);
		const start = (n - 1 - i) * overlap * span;
		return cubicInOut(Math.min(1, Math.max(0, (tucked.current - start) / span)));
	}
	/**
	 * A tab's outline: rounded on top, flaring out into the drawer's edge at the bottom like a
	 * browser tab. `rise` (0–1) lowers it into the edge like a rubber band pulled taut: its sides
	 * lean out, its shoulders spread along the edge and its top rounds off as it flattens, until
	 * at 0 it's just the drawer's straight edge. The spread stays on the edge between `from` and
	 * `to` (inside the drawer's corners), so it never runs out past the drawer.
	 */
	function tabPath(x: number, w: number, h: number, k: number, closed: boolean, rise = 1, from = -Infinity, to = Infinity) {
		const [r, f] = [TABS.r * k, TABS.flare * k];
		const slack = 1 - rise;
		const top = -h * rise;
		const [ry, fy] = [r * rise, f * rise];
		const rx = r + (w / 2 - r) * slack;
		// Each side's lean and shoulder, shrunk together to the room there is on that side.
		const side = (room: number) => {
			const [lean, fx] = [w * 0.3 * slack, f + w * 0.9 * slack];
			const fit = Math.min(1, Math.max(0, room) / (lean + fx));
			return [lean * fit, fx * fit];
		};
		const [leanL, fxL] = side(x - from);
		const [leanR, fxR] = side(to - x - w);
		const [l, rt] = [x - leanL, x + w + leanR];
		const d = `M ${l - fxL} 0 Q ${l} 0 ${l} ${-fy} L ${x} ${top + ry} Q ${x} ${top} ${x + rx} ${top} H ${x + w - rx} Q ${x + w} ${top} ${x + w} ${top + ry} L ${rt} ${-fy} Q ${rt} 0 ${rt + fxR} 0`;
		// Filled, it reaches over the drawer's edge, so the open tab and the drawer are one surface:
		// 3 px down, clear of a selected drawer's 2 px outline (1 px inside the edge) and its soft edge.
		return closed ? `${d} V ${3 * u} H ${l - fxL} Z` : d;
	}
	/** The selected bin has others stacked on it, so it can't be resized (no handles). */
	/** A copy being dragged out that's still over the bin it was copied from. */
	function overOriginal(bin: Bin) {
		const d = drag;
		if (d?.kind !== 'move' || d.binId !== bin.id || !d.clone) return false;
		const o = active.bins.find((b) => b.id === d.clone?.original);
		return !!o && o.x < bin.x + bin.w && bin.x < o.x + o.w && o.y < bin.y + bin.d && bin.y < o.y + o.d;
	}
	const selectedCarries = $derived(!!editor.selectedBin && stackOn(active.bins, editor.selectedBin).length > 0);
	/** A stacked bin spans the width of what it stands on, so only its front edge moves. */
	const handlesFor = (bin: Pick<Bin, 'layer' | 'model'>) => (bin.model ? [] : (bin.layer ?? 1) > 1 ? HANDLES.filter((h) => h.edge === 's') : HANDLES);

	// Above the floor, a drawn bin widens to the bins it stands on.
	const drawRect = $derived(drag?.kind === 'draw' && drag.moved ? editor.widen(rectFromCells(drag.start, drag.end)) : null);
	const drawValid = $derived(drawRect ? editor.canPlace(drawRect) : false);

	const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
	const toScreen = (x: number, y: number) => ({ x: (x - cam.x) * cam.zoom, y: (y - cam.y) * cam.zoom });

	// --- The view

	/**
	 * The view that frames a canvas rect: below the title, above the toolbar, clear of a docked
	 * card. `share` is how much of that space the rect fills (all of it, unless asked for less).
	 */
	function framing(rect: { x: number; y: number; w: number; h: number }, share = 1) {
		const right = card && !cardPosition.manual ? CARD_W + 2 * CARD_GAP : 0;
		const w = Math.max(1, viewW - right);
		const h = Math.max(1, viewH - TOOLBAR_H - TITLE_H);
		const zoom = clamp(share * Math.min(w / rect.w, h / rect.h), ZOOM_MIN, ZOOM_MAX);
		return { x: rect.x + rect.w / 2 - w / 2 / zoom, y: rect.y + rect.h / 2 - (TITLE_H + h / 2) / zoom, zoom };
	}

	/** Frame a canvas rect in the view. */
	function fit(rect: { x: number; y: number; w: number; h: number }) {
		if (!viewW || !viewH) return;
		cam = framing(rect);
	}

	/** Move the view to `to` smoothly (at once, with reduced motion); grabbing the canvas stops it. */
	let glide = 0;
	function glideTo(to: typeof cam, ms = 560) {
		const from = cam;
		const run = ++glide;
		if (still.current) return void (cam = to);
		const start = performance.now();
		// Gentle at both ends, with no sudden middle.
		const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
		const cx = (c: typeof cam) => c.x + viewW / 2 / c.zoom;
		const cy = (c: typeof cam) => c.y + viewH / 2 / c.zoom;
		const step = (now: number) => {
			if (run !== glide) return;
			const k = ease(Math.min(1, (now - start) / ms));
			// Zoom eases on a log scale, so it feels even in and out.
			const zoom = from.zoom * (to.zoom / from.zoom) ** k;
			// The view's centre travels with the zoom, as far as it's come in 1/zoom: most of the way
			// while zoomed out, settling as it zooms in. Blended evenly instead, the last of the
			// journey happens zoomed in, where it's a long way on screen, and the view swerves.
			const along = Math.abs(1 / from.zoom - 1 / to.zoom) < 1e-9 ? k : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / to.zoom);
			const [mx, my] = [cx(from) + (cx(to) - cx(from)) * along, cy(from) + (cy(to) - cy(from)) * along];
			cam = { x: mx - viewW / 2 / zoom, y: my - viewH / 2 / zoom, zoom };
			if (k < 1) requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}

	/**
	 * A traced tool's outline being edited, just added from a photo or opened again: bring its bin
	 * to the middle of the view, filling about half of it, so the eye goes there without losing the
	 * drawer round it. Never zooms out to do it.
	 */
	let framedOutline: string | null = null;
	$effect(() => {
		const cutoutId = outlineEdit.active ? outlineEdit.cutoutId : null;
		const binId = outlineEdit.binId;
		if (!cutoutId) return void (framedOutline = null);
		if (cutoutId === framedOutline || !binId || !viewW || !viewH) return;
		framedOutline = cutoutId;
		untrack(() => {
			const bin = editor.layout.bins.find((b) => b.id === binId);
			if (!bin) return;
			const rect = { x: active.x + grid.offsetX + bin.x * GRID, y: active.y + grid.offsetY + bin.y * GRID, w: bin.w * GRID, h: bin.d * GRID };
			const to = framing(rect, 0.5);
			glideTo(to.zoom >= cam.zoom ? to : framing(rect, (0.5 * cam.zoom) / to.zoom));
		});
	});

	/**
	 * A holder starting to be shaped: bring it to the middle of the view, filling about half of
	 * it, with its board round it, as a just-traced tool in its bin. Never zooms out to do it.
	 */
	let framedShaping: unknown = null;
	$effect(() => {
		const at = holderEdit.at;
		const board = holderEdit.active ? editor.pegboardById(holderEdit.boardId ?? '') : null;
		if (!at || !board || at === framedShaping || !viewW || !viewH) return;
		framedShaping = at;
		untrack(() => {
			const { w, h } = holderEdit.size;
			const rect = { x: board.x + at[0] - 20, y: board.y + at[1] - h - 20, w: w + 40, h: h + 40 };
			const to = framing(rect, 0.6);
			glideTo(to.zoom >= cam.zoom ? to : framing(rect, (0.6 * cam.zoom) / to.zoom));
		});
	});

	function addDrawer() {
		editor.addDrawer();
		fitAll();
	}

	function addPegboard() {
		editor.addPegboard();
		fitAll();
	}

	// --- Opening and saving layout files

	let fileInput: HTMLInputElement;
	let aboutOpen = $state(false);
	let privacyOpen = $state(false);
	/** Reduced motion: the getting-started send-off is a quick fade. */
	const still = new MediaQuery('prefers-reduced-motion: reduce');

	async function saveLayout() {
		await downloadBinto($state.snapshot(editor.project));
		editor.markDownloaded();
		onboarding.complete('save');
		track('project_saved', { drawers: editor.project.drawers.length, pegboards: editor.project.pegboards?.length ?? 0 });
	}
	const fileName = $derived(bintoName(editor.project));

	// A narrow canvas folds the toolbar in stages, so Print always stays in reach: first the
	// Drawer label and the zoom figure go, then the fit key, and the wordmark shrinks to its b.
	// (The toolbar measures about 580, 436 and 330 px wide at each stage.)
	const compact = $derived(viewW > 0 && viewW < 620);
	const tight = $derived(viewW > 0 && viewW < 470);

	function openPicked(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) openLayout(file);
	}

	// A .binto (or .json) dropped anywhere on the canvas opens, like picking it with Open; an STL or STEP file is hung on the pegboard.
	let dropping = $state(false);
	const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
	function ondragover(e: DragEvent) {
		if (!carriesFiles(e)) return;
		e.preventDefault();
		e.dataTransfer!.dropEffect = 'copy';
		dropping = true;
	}
	function ondrop(e: DragEvent) {
		dropping = false;
		const file = e.dataTransfer?.files[0];
		if (!file) return;
		e.preventDefault();
		if (isModel(file)) stlImport.add(file);
		else openLayout(file);
	}

	async function openLayout(file: File) {
		let layout: unknown;
		try {
			layout = await readLayoutFile(file);
		} catch {
			return toast.show(`Couldn't read ${file.name}. It isn't a Binto layout, or it's damaged.`, 'error');
		}
		if (!editor.openFile(layout)) return toast.show(`${file.name} isn't a Binto layout.`, 'error');
		fitAll();
		toast.show(`Opened ${file.name}. ⌘Z goes back to what you had.`);
	}

	/**
	 * Getting started stays with the first drawer, whichever drawer is being worked on: adding
	 * another doesn't carry it off. (If the first is deleted, the one that's first now has it.)
	 */
	const gettingStarted = $derived(editor.project.drawers[0]);
	const gettingStartedGrid = $derived(computeGrid(gettingStarted.drawer));

	/**
	 * Getting started begins (or comes back): bring its drawer up close, filling about two thirds
	 * of the view, with room round it for the notes.
	 */
	function frameGuide() {
		const d = gettingStarted;
		const m = FIT_MARGIN;
		glideTo(framing({ x: d.x - m, y: d.y - m, w: d.drawer.width + 2 * m, h: d.drawer.depth + 2 * m }, 0.66));
	}

	export function fitAll() {
		const boxes = editor.project.drawers.map((d) => ({ x: d.x, y: d.y, w: d.drawer.width, h: d.drawer.depth }));
		for (const p of editor.project.pegboards ?? []) boxes.push({ x: p.x, y: p.y, w: p.width, h: p.height });
		const x0 = Math.min(...boxes.map((b) => b.x));
		const y0 = Math.min(...boxes.map((b) => b.y));
		const x1 = Math.max(...boxes.map((b) => b.x + b.w));
		const y1 = Math.max(...boxes.map((b) => b.y + b.h));
		const m = FIT_MARGIN;
		fit({ x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m });
	}

	// Frame everything once the canvas has a size. If Getting started is still on its first step,
	// drawing a bin, come in on its drawer a moment later, as Get started does.
	let framed = false;
	$effect(() => {
		if (framed || !viewW || !viewH) return;
		framed = true;
		untrack(() => {
			fitAll();
			if (onboarding.visible && onboarding.current === 'bin') setTimeout(frameGuide, 450);
		});
	});

	/** Zoom by `factor`, keeping the canvas point under (sx, sy) screen px still. */
	function zoomAt(sx: number, sy: number, factor: number) {
		const zoom = clamp(cam.zoom * factor, ZOOM_MIN, ZOOM_MAX);
		const mx = cam.x + sx / cam.zoom;
		const my = cam.y + sy / cam.zoom;
		cam = { x: mx - sx / zoom, y: my - sy / zoom, zoom };
	}

	function zoomStep(factor: number) {
		zoomAt(viewW / 2, viewH / 2, factor);
	}

	/**
	 * ⌘+ / ⌘− zoom in steps, ⌘0 or ⇧1 fits everything in view (as in most design tools);
	 * ⌘O and ⌘S open and save layout files; D and P add a drawer or a pegboard.
	 * While a holder is shaped, the view keys and saving still work, but nothing's added or opened.
	 */
	function toolbarKeys(e: KeyboardEvent) {
		const mod = e.metaKey || e.ctrlKey;
		if (holderEdit.active && !mod && !e.shiftKey) return;
		if (holderEdit.active && mod && e.key.toLowerCase() === 'o') return;
		const plain = !mod && !e.altKey && !e.shiftKey && !isTyping(e) && !editing && !outlineEdit.active && !holderEdit.active;
		if (plain && e.key.toLowerCase() === 'd') addDrawer();
		else if (plain && e.key.toLowerCase() === 'p') addPegboard();
		else if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') fileInput.click();
		else if (mod && !e.shiftKey && e.key.toLowerCase() === 's') saveLayout();
		else if (mod && (e.key === '=' || e.key === '+')) zoomStep(1.25);
		else if (mod && e.key === '-') zoomStep(1 / 1.25);
		else if ((mod && e.key === '0') || (e.shiftKey && !mod && e.code === 'Digit1')) fitAll();
		else return;
		e.preventDefault();
	}

	// Wheel: scroll to pan, pinch (or ⌘/Ctrl + scroll) to zoom. Needs a non-passive listener.
	$effect(() => {
		const onwheel = (e: WheelEvent) => {
			e.preventDefault();
			glide++;
			if (e.ctrlKey || e.metaKey) {
				const r = wrap.getBoundingClientRect();
				// A pinch sends small steps; a wheel (or a scroll with ⌘ held) sends big ones, many at
				// once as it coasts. Each step is capped, and those gentler, so a flick doesn't fly
				// right in or out.
				const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewH : 1);
				const pinch = e.ctrlKey && !e.metaKey && Math.abs(px) < 12;
				const step = pinch ? px * 0.01 : clamp(px, -100, 100) * 0.0015;
				zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-step));
			} else {
				cam = { ...cam, x: cam.x + e.deltaX / cam.zoom, y: cam.y + e.deltaY / cam.zoom };
			}
		};
		wrap.addEventListener('wheel', onwheel, { passive: false });
		return () => wrap.removeEventListener('wheel', onwheel);
	});

	// --- Pointer handling

	function toMM(e: PointerEvent | MouseEvent): Point {
		const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
		return { x: pt.x, y: pt.y };
	}

	/** A canvas point in the active drawer's own mm. */
	function local(p: Point): Point {
		return { x: p.x - active.x, y: p.y - active.y };
	}

	function cellAt(p: Point): Point {
		return { x: Math.floor((p.x - grid.offsetX) / GRID), y: Math.floor((p.y - grid.offsetY) / GRID) };
	}

	function clampCell(c: Point): Point {
		return { x: clamp(c.x, 0, grid.cols - 1), y: clamp(c.y, 0, grid.rows - 1) };
	}

	const inGrid = (c: Point) => c.x >= 0 && c.y >= 0 && c.x < grid.cols && c.y < grid.rows;

	/** The pointer in the canvas's own px, for things drawn over it (like the angle readout). */
	const screenAt = (e: PointerEvent) => ({ x: e.clientX - origin.x, y: e.clientY - origin.y });

	/** The bin under a canvas point (mm), in any drawer, with its drawer. */
	function binAtCanvas(pt: Point) {
		for (const { dr, grid: g, bins } of drawers) {
			const cx = Math.floor((pt.x - dr.x - g.offsetX) / GRID);
			const cy = Math.floor((pt.y - dr.y - g.offsetY) / GRID);
			const bin = bins.find((b) => cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.d);
			if (bin) return { drawer: dr, bin };
		}
		return null;
	}

	/**
	 * The rotate cursor: a quarter arc with an arrowhead at each end, curving round the
	 * corner it's at. Drawn for the top-right corner and turned for the others (and with
	 * the cutout). Black with a white edge, so it shows on any background.
	 */
	const cursorCache = new Map<number, string>();
	function rotateCursor(deg: number) {
		const a = Math.round(deg / 5) * 5;
		let css = cursorCache.get(a);
		if (!css) {
			const shape = `<path d='M9 12.5 A10.5 10.5 0 0 1 19.5 23' fill='none'/><path d='M5.5 12.5 9.5 9.5v6z'/><path d='M19.5 26.5 16.5 22.5h6z'/>`;
			const svg =
				`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32' stroke-linejoin='round' stroke-linecap='round'>` +
				`<g transform='rotate(${a} 16 16)'>` +
				`<g fill='white' stroke='white' stroke-width='3.5'>${shape}</g>` +
				`<g fill='black' stroke='black' stroke-width='1.4'>${shape}</g>` +
				`</g></svg>`;
			css = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16, alias`;
			cursorCache.set(a, css);
		}
		return css;
	}

	/** Degrees between −180 and 180. */
	const wrapAngle = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

	/** Each handle's direction from the centre, in degrees clockwise from east (y is down). */
	const EDGE_ANGLE: Record<Edge, number> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
	/** A resize cursor pointing the way a handle moves, once its cutout is turned. */
	function resizeCursor(edge: Edge, rotation: number) {
		const a = ((((EDGE_ANGLE[edge] + rotation) % 180) + 180) % 180) / 45;
		return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(a) % 4];
	}

	/**
	 * Resize a circle or rectangle by one of its handles, like a bin: the opposite side stays
	 * put (Alt: the centre does), in 0.5 mm steps. Shift on a corner keeps the proportions.
	 * Works in the cutout's own turned frame, so the handles follow it when it's rotated.
	 */
	function resizeCutout(
		c: Cutout,
		bin: { w: number; d: number; x: number; y: number },
		d: { edge: Edge; orig: { w: number; h: number }; center: Point },
		p: Point,
		e: PointerEvent
	) {
		const t = (c.rotation * Math.PI) / 180;
		const [cos, sin] = [Math.cos(t), Math.sin(t)];
		// The pointer in the cutout's frame, from its centre when the drag started.
		const [dx, dy] = [p.x - d.center.x, p.y - d.center.y];
		const q = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
		const { w: w0, h: h0 } = d.orig;
		const [sx, sy] = [d.edge.includes('e') ? 1 : d.edge.includes('w') ? -1 : 0, d.edge.includes('s') ? 1 : d.edge.includes('n') ? -1 : 0];
		const round = (v: number) => Math.max(1, Math.round(v * 2) / 2);
		// New size along each axis the handle moves: from the fixed side (or the centre, with Alt).
		let w = sx ? round(e.altKey ? 2 * sx * q.x : sx * q.x + w0 / 2) : w0;
		let h = sy ? round(e.altKey ? 2 * sy * q.y : sy * q.y + h0 / 2) : h0;
		if (c.shape === 'circle') w = h = sx && sy ? Math.max(w, h) : sx ? w : h;
		else if (sx && sy && e.shiftKey) {
			const k = Math.max(w / w0, h / h0);
			[w, h] = [round(w0 * k), round(h0 * k)];
		}
		w = Math.min(w, bin.w * GRID);
		h = Math.min(h, bin.d * GRID);
		if (c.shape === 'circle') w = h = Math.min(w, h);
		// The centre moves half the growth toward the handle (a circle grows evenly across it).
		const [mx, my] = e.altKey ? [0, 0] : [(sx * (w - w0)) / 2, (sy * (h - h0)) / 2];
		const cx = d.center.x + mx * cos - my * sin;
		const cy = d.center.y + mx * sin + my * cos;
		c.width = w;
		if (c.shape === 'rect') c.height = h;
		c.x = clamp(cx - grid.offsetX - bin.x * GRID, 0, bin.w * GRID);
		c.y = clamp(cy - grid.offsetY - bin.y * GRID, 0, bin.d * GRID);
	}

	/** Where each picked drawer and board is now. */
	function picksAt() {
		return editor.canvasPicks.flatMap((id) => {
			const thing = editor.drawerById(id) ?? editor.pegboardById(id);
			return thing ? [{ id, x: thing.x, y: thing.y }] : [];
		});
	}
	/** The size of a drawer or board on the canvas. */
	function sizeOf(id: string) {
		const dr = editor.drawerById(id);
		if (dr) return { w: dr.drawer.width, h: dr.drawer.depth };
		const b = editor.pegboardById(id);
		return b ? { w: b.width, h: b.height } : { w: 0, h: 0 };
	}
	/** Why the picked can't move: something hangs across one of their boards and a board left behind. */
	function heldApart(): string | undefined {
		const boards = editor.project.pegboards ?? [];
		for (const id of editor.canvasPicks) {
			const board = editor.pegboardById(id);
			const across = board && holdersAcross(boards, board).find((a) => !editor.canvasPicks.includes(a.on.id) || !editor.canvasPicks.includes(a.other.id));
			if (across) return `${holderName(across.on.holders, across.holder)} hangs across ${across.on.name} and ${across.other.name}. Move it onto one board, or delete it, to pull them apart.`;
		}
	}
	/** The drawers and boards a box on the canvas touches. */
	function touchedBy(a: Point, b: Point): string[] {
		const [x0, x1, y0, y1] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
		const things = [...editor.project.drawers.map((d) => d.id), ...(editor.project.pegboards ?? []).map((p) => p.id)];
		return things.filter((id) => {
			const t = editor.drawerById(id) ?? editor.pegboardById(id)!;
			const { w, h } = sizeOf(id);
			return t.x < x1 && x0 < t.x + w && t.y < y1 && y0 < t.y + h;
		});
	}

	function startPan(e: PointerEvent) {
		drag = { kind: 'pan', startX: e.clientX, startY: e.clientY, camX: cam.x, camY: cam.y, moved: false };
	}

	function onpointerdown(e: PointerEvent) {
		glide++;
		if (editing) return;
		// A layer tab on the drawer's top edge.
		const layerTab = (e.target as Element).closest<SVGElement>('[data-layer]')?.dataset.layer;
		if (layerTab) {
			e.preventDefault();
			editor.setLayer(Number(layerTab));
			return;
		}
		downAt = { x: e.clientX, y: e.clientY };
		dragging = false;
		downTarget = (e.target as Element).closest<SVGElement>('[data-role]');
		downRole = downTarget?.dataset.role ?? null;
		pressingSize = downRole === 'dim';
		svg.setPointerCapture(e.pointerId);
		e.preventDefault();
		// The canvas moves under the middle button, or with Space or ⌘ held, as in Figma.
		if (e.button === 1 || (e.button === 0 && (spaceHeld || e.metaKey || e.ctrlKey))) return startPan(e);
		if (e.button !== 0) return;
		if (outlineEdit.active) return outlinePointerDown(e);
		// Shaping a holder: its photo, boxes and pegs take their own presses; anywhere else pans.
		if (holderEdit.active) return startPan(e);

		const target = (e.target as Element).closest<SVGElement>('[data-role]');
		const role = target?.dataset.role;
		// A selected pegboard bin's handles: resize it, like a drawer's bins.
		const pegBin = editor.selectedHolder;
		// A picked label's distance: type it.
		if (role === 'label-measure') {
			const index = Number(target!.dataset.index);
			const g = pickedLabelGaps()[index];
			labelEdit = { index, value: g?.type === 'gap' ? String(+g.size.toFixed(1)) : '' };
			return;
		}
		if (role !== 'bin-label' && role !== 'peg-label') editor.labelPick = null;
		// Its dividers: the + puts one in where it shows (picked); one pressed is picked, and drags.
		if (role !== 'peg-divider') editor.pegDivider = null;
		if (role === 'peg-divider-add' && editor.pegboard && pegBin?.bin && pegAdd?.holderId === pegBin.id) {
			editor.checkpoint();
			drag = { kind: 'peg-add', boardId: editor.pegboard.id, holderId: pegBin.id, x: pegAdd.x, dividers: pegAdd.dividers, start: toMM(e) };
			return;
		}
		// A holder's label: drag it to wherever on the holder it should go.
		if (role === 'holder-label' && editor.pegboard && pegBin && pegBin.id === target!.dataset.holder) {
			editor.checkpoint();
			drag = { kind: 'holder-label', boardId: editor.pegboard.id, holderId: pegBin.id, start: toMM(e), orig: [Number(target!.dataset.x), Number(target!.dataset.z)] };
			return;
		}
		// Its label: drag it about its front.
		if (role === 'peg-label' && editor.pegboard && pegBin?.bin) {
			const place = pegLabelPlace(pegBin);
			if (place) {
				editor.checkpoint();
				editor.labelPick = pegBin.id;
				drag = { kind: 'peg-label', boardId: editor.pegboard.id, holderId: pegBin.id, start: toMM(e), orig: place.at };
				return;
			}
		}
		if (role === 'peg-divider' && editor.pegboard && pegBin?.bin) {
			const index = Number(target!.dataset.index);
			editor.checkpoint();
			editor.pegDivider = { holderId: pegBin.id, index };
			drag = { kind: 'peg-divider', boardId: editor.pegboard.id, holderId: pegBin.id, index, orig: binDividers(pegBin.bin), moved: false };
			return;
		}
		if (role === 'peg-handle' && editor.pegboard && pegBin?.bin) {
			editor.checkpoint();
			drag = {
				kind: 'pegbin',
				boardId: editor.pegboard.id,
				holderId: pegBin.id,
				edge: target!.dataset.edge as Edge,
				orig: { bin: { ...pegBin.bin }, slot: { ...pegBin.slot } }
			};
			return;
		}
		// A pegboard: select it, and drag it anywhere to move it. A holder on it moves from slot to slot.
		const pegboardId = target?.closest<SVGElement>('[data-pegboard]')?.dataset.pegboard;
		const holderId = role === 'holder' ? target!.dataset.holder : undefined;
		const holder = holderId ? editor.pegboardById(pegboardId!)?.holders.find((h) => h.id === holderId) : null;
		// Alt (or Shift) held: drag out a copy, as in Figma, leaving the original where it is.
		const copying = e.altKey || e.shiftKey;
		// One of several picked together, taken by the board or the drawer's tab or edge: they all move.
		const grabbed = !holder && pegboardId ? pegboardId : ['drawer-tab', 'drawer-edge', 'dim'].includes(role ?? '') ? target?.closest<SVGElement>('[data-drawer]')?.dataset.drawer : undefined;
		if (grabbed && editor.canvasPicks.length > 1 && editor.canvasPicks.includes(grabbed) && !copying) {
			editor.checkpoint();
			drag = { kind: 'group', start: toMM(e), orig: picksAt(), ...(heldApart() && { held: heldApart() }) };
			return;
		}
		if (pegboardId && holder) {
			editor.checkpoint();
			const copy = copying ? editor.cloneHolderHere(pegboardId, holder.id) : null;
			if (!copy) editor.selectHolder(pegboardId, holder.id);
			const moving = copy ?? holder;
			drag = { kind: 'holder', boardId: pegboardId, holderId: moving.id, start: toMM(e), orig: { ...holder.slot }, ...(copy && { clone: { original: holder.id } }) };
			return;
		}
		if (pegboardId) {
			const board = editor.pegboardById(pegboardId)!;
			editor.checkpoint();
			const copy = copying ? editor.clonePegboardHere(pegboardId) : null;
			if (!copy) editor.selectPegboard(pegboardId);
			// Something hung across it and a board joined to it holds the two together.
			const across = copy ? undefined : holdersAcross(editor.project.pegboards ?? [], board)[0];
			const held = across && `${holderName(across.on.holders, across.holder)} hangs across ${across.on.name} and ${across.other.name}. Move it onto one board, or delete it, to pull them apart.`;
			drag = { kind: 'pegboard', id: copy?.id ?? pegboardId, start: toMM(e), origX: board.x, origY: board.y, ...(copy && { clone: { original: pegboardId } }), ...(held && { held }) };
			return;
		}
		const drawerId = target?.closest<SVGElement>('[data-drawer]')?.dataset.drawer;
		// The empty canvas: drag a box round what to pick (Shift adds to what's picked).
		if (!drawerId) {
			const at = toMM(e);
			drag = { kind: 'select', start: at, end: at, base: e.shiftKey ? [...editor.canvasPicks] : [], moved: false };
			return;
		}

		const hadSelection = editor.selectedBinId !== null || editor.drawerSelected || editor.binPicks.length > 0;
		editor.checkpoint();

		if (role === 'drawer-tab' || role === 'drawer-edge' || role === 'dim') {
			const dr = editor.drawerById(drawerId)!;
			const copy = copying ? editor.cloneDrawerHere(drawerId) : null;
			if (!copy) editor.selectDrawer(drawerId);
			drag = { kind: 'drawer', id: copy?.id ?? drawerId, start: toMM(e), origX: dr.x, origY: dr.y, ...(copy && { clone: { original: drawerId } }) };
			return;
		}

		editor.activate(drawerId);
		const p = local(toMM(e));
		const binId = target?.closest<SVGElement>('[data-bin]')?.dataset.bin;
		const bin = editor.layout.bins.find((b) => b.id === binId);

		const pick = editor.selectedDivider;
		if (role === 'divider-gap' && bin && gapHover?.binId === bin.id) {
			drag = { kind: 'gap-add', binId: bin.id, gap: gapHover.gap, press: p };
			return;
		}

		if (role === 'divider-all' && bin) {
			// Every divider, picked whole (Delete takes them all out); again, back to the bin.
			const all = pickAll(bin);
			const had = editor.selectedDividers.length >= all.length && editor.selectedDividers.every((pk) => pk.whole);
			editor.selectedDividers = had ? [] : all;
			return;
		}

		if (role === 'divider-add' && bin && addHover?.binId === bin.id) {
			const { base, at, dir, to } = addHover;
			drag = { kind: 'divider-add', binId: bin.id, base, at, dir, to, press: p };
			return;
		}

		if (role === 'divider-measure' && bin && pick) {
			// Click a size to type it.
			const side = target!.dataset.side as 'before' | 'after';
			const g = dividerMarks(bin, pick).find((_, k) => k === (side === 'before' ? 0 : 1));
			measureEdit = { binId: bin.id, side, value: g && g.type === 'gap' ? String(+g.size.toFixed(1)) : '' };
			return;
		}

		if (role === 'bin-label' && bin) {
			// A selected bin's label: drag it about its top (along its shelf, if it's hollow).
			const place = labelPlace(bin);
			if (place) {
				editor.select(bin.id);
				editor.labelPick = bin.id;
				drag = { kind: 'label', binId: bin.id, start: p, orig: place.at };
				return;
			}
		}

		if (role === 'rotate' && bin) {
			const cutout = bin.cutouts.find((c) => c.id === target!.dataset.cutout)!;
			const center = { x: grid.offsetX + bin.x * GRID + cutout.x, y: grid.offsetY + bin.y * GRID + cutout.y };
			const startAngle = (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
			drag = { kind: 'rotate', binId: bin.id, cutoutId: cutout.id, center, startAngle, orig: cutout.rotation, at: screenAt(e), angle: cutout.rotation };
		} else if (role === 'cutout-handle' && bin) {
			const cutout = bin.cutouts.find((c) => c.id === target!.dataset.cutout)!;
			const center = { x: grid.offsetX + bin.x * GRID + cutout.x, y: grid.offsetY + bin.y * GRID + cutout.y };
			const orig = { w: cutout.width, h: cutout.shape === 'circle' ? cutout.width : cutout.height };
			drag = { kind: 'cutout-resize', binId: bin.id, cutoutId: cutout.id, edge: target!.dataset.edge as Edge, orig, center, at: screenAt(e) };
		} else if (role === 'cutout' && bin && e.shiftKey) {
			// Shift-click: add the cutout to what's picked in its bin, or take it off (Alt-drag still copies).
			editor.toggleCutoutPick(bin.id, target!.dataset.cutout!);
		} else if (role === 'cutout' && bin && editor.cutoutPicks.length > 1 && editor.cutoutPicks.includes(target!.dataset.cutout!) && !e.altKey) {
			// One of the picked: they all move.
			drag = { kind: 'cutouts', binId: bin.id, start: p, orig: editor.pickedCutouts.map((c) => ({ id: c.id, x: c.x, y: c.y })) };
		} else if (role === 'cutout' && bin) {
			const original = bin.cutouts.find((c) => c.id === target!.dataset.cutout)!;
			const copy = e.altKey ? editor.cloneCutoutHere(bin.id, original.id) : null;
			const cutout = copy ?? original;
			if (!copy) editor.select(bin.id, cutout.id);
			const origCenter = { x: active.x + grid.offsetX + bin.x * GRID + cutout.x, y: active.y + grid.offsetY + bin.y * GRID + cutout.y };
			drag = {
				kind: 'cutout',
				binId: bin.id,
				cutoutId: cutout.id,
				start: p,
				origX: cutout.x,
				origY: cutout.y,
				startWorld: toMM(e),
				origCenter,
				over: null,
				ghost: origCenter,
				...(copy && { clone: { original: original.id } })
			};
		} else if (role === 'divider' && bin) {
			// A selected hollow bin's divider: pick it where it was clicked (its sizes show there), and
			// drag to move it. Shift adds it to those picked (or takes it off), and they all move together.
			const axis = target!.dataset.axis as 'x' | 'y';
			const at = Number(target!.dataset.at);
			const [from, to] = [Number(target!.dataset.from), Number(target!.dataset.to)];
			const q = inBin(bin, p);
			const along = clamp((axis === 'x' ? q.y : q.x) - INSIDE, from, to);
			const walls = wallsOf(bin);
			const sameWall = (o: WallPick) => o.axis === axis && wallAt(walls, o) === wallAt(walls, { axis, at, along });
			const picked = editor.selectedDividers.filter((o) => o.axis === axis);
			const was = picked.find(sameWall);
			if (e.shiftKey && was && picked.length > 1) {
				// Taken off: nothing to drag.
				editor.selectedDividers = picked.filter((o) => o !== was);
				return;
			}
			const pick = { axis, at, along };
			const others = picked.filter((o) => !sameWall(o));
			editor.selectedDividers = e.shiftKey || was ? [pick, ...others] : [pick];
			drag = { kind: 'divider', binId: bin.id, grab: q[axis] - INSIDE - at, orig: snapshotWalls(bin), ats: editor.selectedDividers.map((o) => o.at), shift: e.shiftKey };
		} else if (role === 'handle' && bin) {
			const edge = target!.dataset.edge as Edge;
			drag = { kind: 'resize', binId: bin.id, orig: { x: bin.x, y: bin.y, w: bin.w, d: bin.d }, edge };
		} else if (role === 'below') {
			// Down to a bin on the layer below, picked up as if it was clicked there.
			const under = editor.layout.bins.find((b) => b.id === target!.dataset.below)!;
			editor.select(under.id);
			drag = { kind: 'move', binId: under.id, startCell: cellAt(p), orig: { x: under.x, y: under.y, w: under.w, d: under.d } };
		} else if (role === 'stacked' && bin) {
			// Up to the bin standing on this one, picked up as if it was clicked.
			const on = editor.layout.bins.find((b) => b.id === target!.dataset.above)!;
			editor.select(on.id);
			drag = { kind: 'move', binId: on.id, startCell: cellAt(p), orig: { x: on.x, y: on.y, w: on.w, d: on.d } };
		} else if (role === 'bin' && bin && e.shiftKey) {
			// Shift-click: add the bin to what's picked, or take it off, as in Figma (Alt-drag still copies).
			editor.toggleBinPick(bin.id);
		} else if (role === 'bin' && bin) {
			const copy = e.altKey ? editor.cloneBinHere(bin.id) : null;
			if (!copy) editor.select(bin.id);
			drag = { kind: 'move', binId: copy?.id ?? bin.id, startCell: cellAt(p), orig: { x: bin.x, y: bin.y, w: bin.w, d: bin.d }, ...(copy && { clone: { original: bin.id } }) };
		} else {
			const cell = cellAt(p);
			if (!inGrid(cell)) {
				// The thin margin around the grid: treat it like the drawer's edge.
				editor.selectDrawer(drawerId);
				drag = { kind: 'drawer', id: drawerId, start: toMM(e), origX: active.x, origY: active.y };
				return;
			}
			editor.select(null);
			drag = { kind: 'draw', start: cell, end: cell, moved: false, hadSelection };
		}
	}

	// --- Editing a traced outline: drag points, click the line to add one, drag a box to select several.

	/** Pointer position in the edited outline's page mm. */
	function toPage(e: PointerEvent | MouseEvent): Vec2 {
		const frame = svg.querySelector<SVGGElement>('[data-outline-frame]');
		const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(frame!.getScreenCTM()!.inverse());
		return [pt.x, pt.y];
	}

	function outlinePointerDown(e: PointerEvent) {
		const target = (e.target as Element).closest<SVGElement>('[data-role]');
		const role = target?.dataset.role;
		if (role === 'outline-point' || role === 'outline-segment') {
			const grabbed = outlineEdit.grab(role, Number(target!.dataset.p), Number(target!.dataset.i), toPage(e), e.shiftKey);
			if (grabbed) drag = { kind: 'point', ...grabbed };
			return;
		}
		// Anywhere else, drag a box to select points. (A plain click there clears the selection, below.)
		const binId = (e.target as Element).closest<SVGElement>('[data-bin]')?.dataset.bin;
		const at = toMM(e);
		drag = {
			kind: 'marquee',
			start: at,
			end: at,
			additive: e.shiftKey,
			base: new Set(outlineEdit.selected),
			moved: false,
			inBin: binId === outlineEdit.binId
		};
	}

	/** The points inside the selection box, as `p:i` keys. The outline may be turned, so each point is mapped to the canvas. */
	function pointsInBox(a: Point, b: Point): Set<string> {
		const frame = svg.querySelector<SVGGElement>('[data-outline-frame]');
		if (!frame) return new Set();
		const m = svg.getScreenCTM()!.inverse().multiply(frame.getScreenCTM()!);
		return outlineEdit.pointsInBox([a.x, a.y], [b.x, b.y], ([x, y]) => {
			const q = new DOMPoint(x, y).matrixTransform(m);
			return [q.x, q.y];
		});
	}

	// Leave edit mode when the selection moves on (another cutout, the bin, another drawer).
	$effect(() => {
		if (outlineEdit.active && (editor.selectedCutoutId !== outlineEdit.cutoutId || editor.selectedBinId !== outlineEdit.binId)) {
			untrack(() => outlineEdit.stop());
		} else if (outlineEdit.cutoutId && !outlineEdit.active) {
			untrack(() => outlineEdit.stop());
		}
	});

	// After an undo or redo the whole project is replaced: pick the points up from the cutout again.
	$effect(() => {
		void editor.project;
		untrack(() => outlineEdit.active && outlineEdit.resync());
	});

	/** Inside the selected pegboard bin, away from its dividers: where a new one would go, and a + for it. */
	function hoverPegAdd(e: PointerEvent) {
		const role = (e.target as Element).closest<SVGElement>('[data-role]')?.dataset.role ?? '';
		// On the + itself: it stays where it is, to be pressed.
		if (role === 'peg-divider-add' && pegAdd) return;
		pegAdd = null;
		const holder = editor.selectedHolder;
		const board = editor.pegboard;
		if (!holder?.bin || !board || spaceHeld || holderEdit.active || ['peg-divider', 'peg-handle', 'peg-label', 'label-measure'].includes(role)) return;
		const r = binRect(holder.bin, holder.slot);
		const p = toMM(e);
		const [x, z] = [p.x - board.x - (r.x0 + r.x1) / 2, r.y1 - (p.y - board.y)];
		const { x0, x1 } = binInside(holder.bin);
		if (x < x0 || x > x1 || z < PEG_BIN.floor || z > holder.bin.height) return;
		const was = binDividers(holder.bin);
		if (was.some((w) => Math.abs(w - x) < 8 * u)) return;
		const at = fitDivider(holder.bin, was, x);
		if (at === null) return;
		pegAdd = { holderId: holder.id, x: at, dividers: dividerShares(holder.bin, [...was, at]) };
	}

	/** Near a divider or the inside of a wall of the selected hollow bin: a + to draw a new one from there. */
	function hoverAdd(e: PointerEvent) {
		const role = (e.target as Element).closest<SVGElement>('[data-role]')?.dataset.role ?? '';
		// On a + itself: it stays where it is, to be pressed.
		if ((role === 'divider-add' && addHover) || (role === 'divider-gap' && gapHover)) return;
		addHover = null;
		gapHover = null;
		hoverWall = null;
		const bin = editor.selectedBin;
		if (!bin || bin.style !== 'hollow' || selectedCarries || measureEdit || outlineEdit.active || spaceHeld) return;
		if (['divider-measure', 'divider-all', 'handle', 'bin-label', 'label-measure'].includes(role)) return;
		const q = inBin(bin, local(toMM(e)));
		const [x, y] = [q.x - INSIDE, q.y - INSIDE];
		const [sx, sy] = [insideSpan(bin, 'x'), insideSpan(bin, 'y')];
		if (x < 0 || y < 0 || x > sx || y > sy) return;
		// Over the unseen line where a divider could carry on: that first.
		for (const gap of continuations(bin)) {
			const [perp, along] = gap.axis === 'x' ? [x, y] : [y, x];
			if (Math.abs(perp - gap.at) <= 6 * u && along > gap.from && along < gap.to) {
				gapHover = { binId: bin.id, gap };
				return;
			}
		}
		let best: { base: Base; dir: 1 | -1; along: number; d: number } | null = null;
		for (const base of [...wallsOf(bin), ...binWalls(bin)]) {
			const [perp, along] = base.axis === 'x' ? [x, y] : [y, x];
			const d = perp - base.at;
			if (Math.abs(d) > Math.max(12 * u, 28.35 * addPx) || along < base.from || along > base.to) continue;
			if (!best || Math.abs(d) < best.d) best = { base, dir: d >= 0 ? 1 : -1, along, d: Math.abs(d) };
		}
		if (!best) return;
		const { base, dir } = best;
		if (base.at > 0 && base.at < (base.axis === 'x' ? sx : sy)) hoverWall = { binId: bin.id, axis: base.axis, at: base.at, from: base.from };
		const axis = base.axis === 'x' ? 'y' : 'x';
		const [to] = drawStops(bin, base, best.along, dir);
		// In line with another divider, when near; else whole mm of room before it.
		let fit = fitNew(bin, axis, best.along, base.at, to);
		if (!fit) return;
		const line = wallsOf(bin).find((w) => w.axis === axis && Math.abs(w.at - best.along) < 5 * u);
		const t = line ? line.at : fit.before[0] + DIVIDER / 2 + Math.round(best.along - fit.before[0] - DIVIDER / 2);
		fit = fitNew(bin, axis, t, base.at, to);
		if (!fit || fit.at < base.from || fit.at > base.to) return;
		addHover = { binId: bin.id, base, at: fit.at, dir, to };
	}

	/** The sizes either side of a divider being drawn, measured across it where the pointer is. */
	function addMarks(bin: Bin, d: { base: Base; at: number; to: number; run: number }): Guide[] {
		const axis = d.base.axis === 'x' ? 'y' : 'x';
		const fit = fitNew(bin, axis, d.at, d.base.at, d.to);
		if (!fit) return [];
		const at = INSIDE + d.run;
		return [fit.before, fit.after].map(([from, to]) => ({ type: 'gap', axis, size: to - from, segments: [{ from: INSIDE + from, to: INSIDE + to, at }] }));
	}

	function onpointermove(e: PointerEvent) {
		if (!drag) {
			hoverPegAdd(e);
			return hoverAdd(e);
		}
		if (!dragging && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 3) dragging = true;
		// A + pressed and pulled away: it's the bin it's on being picked up, not a divider wanted (a click puts one in).
		if (dragging && (drag.kind === 'divider-add' || drag.kind === 'gap-add')) {
			const { binId, press } = drag;
			const bin = editor.layout.bins.find((b) => b.id === binId);
			addHover = gapHover = null;
			drag = bin ? { kind: 'move', binId, startCell: cellAt(press), orig: { x: bin.x, y: bin.y, w: bin.w, d: bin.d } } : null;
			if (!drag) return;
		} else if (dragging && drag.kind === 'peg-add') {
			const { boardId, holderId, start } = drag;
			const holder = editor.pegboardById(boardId)?.holders.find((h) => h.id === holderId);
			pegAdd = null;
			drag = holder ? { kind: 'holder', boardId, holderId, start, orig: { ...holder.slot } } : null;
			if (!drag) return;
		}
		// Things that move freely (not cell by cell or slot by slot) wait for a real drag: a click's
		// wobble would otherwise nudge them, and bring up the spacing guides for a moment.
		if (!dragging && (drag.kind === 'drawer' || drag.kind === 'pegboard' || drag.kind === 'cutout' || drag.kind === 'label' || drag.kind === 'peg-label' || drag.kind === 'holder-label')) return;
		if (drag.kind === 'point') {
			outlineEdit.dragTo(drag, toPage(e));
			return;
		}
		if (drag.kind === 'marquee') {
			drag.end = toMM(e);
			if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 3) drag.moved = true;
			if (!drag.moved) return;
			const hits = pointsInBox(drag.start, drag.end);
			outlineEdit.selected = drag.additive ? new Set([...drag.base, ...hits]) : hits;
			return;
		}
		if (drag.kind === 'select') {
			drag.end = toMM(e);
			if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 3) drag.moved = true;
			if (!drag.moved) return;
			// Picked as the box goes over them, as in Figma.
			editor.canvasPicks = [...new Set([...drag.base, ...touchedBy(drag.start, drag.end)])];
			return;
		}
		if (drag.kind === 'group') {
			if (drag.held) {
				toast.show(drag.held, 'warning');
				drag.held = '';
			}
			if (drag.held !== undefined || !dragging) return;
			const p = toMM(e);
			let [dx, dy] = [Math.round(p.x - drag.start.x), Math.round(p.y - drag.start.y)];
			// All of them as one box, snapped and measured against everything else, as one drawer is.
			const boxes = drag.orig.map((o) => ({ ...o, ...sizeOf(o.id) }));
			const whole: Box = {
				x0: Math.min(...boxes.map((b) => b.x)) + dx,
				y0: Math.min(...boxes.map((b) => b.y)) + dy,
				x1: Math.max(...boxes.map((b) => b.x + b.w)) + dx,
				y1: Math.max(...boxes.map((b) => b.y + b.h)) + dy
			};
			const snap = snapOnCanvas(e, whole, new Set(drag.orig.map((o) => o.id)));
			dx += snap.dx;
			dy += snap.dy;
			for (const o of drag.orig) {
				const thing = editor.drawerById(o.id) ?? editor.pegboardById(o.id);
				if (thing) Object.assign(thing, { x: o.x + dx, y: o.y + dy });
			}
			return;
		}
		if (drag.kind === 'pan') {
			const dx = e.clientX - drag.startX;
			const dy = e.clientY - drag.startY;
			if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
			cam = { ...cam, x: drag.camX - dx / cam.zoom, y: drag.camY - dy / cam.zoom };
			return;
		}
		if (drag.kind === 'pegboard') {
			const board = editor.pegboardById(drag.id);
			if (!board) return;
			if (drag.held) {
				toast.show(drag.held, 'warning');
				drag.held = '';
			}
			if (drag.held !== undefined) return;
			Object.assign(board, placeOnCanvas(e, drag, board.id, board.width, board.height));
			return;
		}
		if (drag.kind === 'holder-label') {
			// It follows the pointer; let go, it settles on the face it fits nearest.
			const p = toMM(e);
			holderLabelShift = { holderId: drag.holderId, dx: p.x - drag.start.x, dz: drag.start.y - p.y };
			return;
		}
		if (drag.kind === 'peg-label') {
			// About its front's flat, snapped and measured as a drawer bin's label is. Worked out with
			// the flat's top left at 0, y down, as snapping works; kept as its middle, wall mm, y up.
			const d = drag;
			const holder = editor.pegboardById(d.boardId)?.holders.find((h) => h.id === d.holderId);
			const place = holder && pegLabelPlace(holder);
			if (!holder?.bin || !place) return;
			const bin = holder.bin;
			const p = toMM(e);
			const step = e.shiftKey ? 0.5 : 1;
			const round = (v: number) => Math.round(v / step) * step;
			const b = binLabelBounds(bin);
			const [W, H] = [b.x1 - b.x0, b.y1 - b.y0];
			const [hw, hh] = [place.row.width / 2, place.row.height / 2];
			let fx = round(d.orig.x + p.x - d.start.x) - b.x0;
			let fy = b.y1 - round(d.orig.y - (p.y - d.start.y));
			const keepIn = () => {
				fx = clamp(fx, Math.min(hw, W / 2), Math.max(W - hw, W / 2));
				fy = clamp(fy, Math.min(hh, H / 2), Math.max(H - hh, H / 2));
			};
			const boxAt = () => ({ x0: fx - hw, x1: fx + hw, y0: fy - hh, y1: fy + hh });
			keepIn();
			// Its dividers, in the flat's frame: their faces, and the middles of the compartments between.
			const half = PEG_BIN.divider / 2;
			const walls: Box[] = binDividers(bin).map((x) => ({ x0: x - half - b.x0, x1: x + half - b.x0, y0: 0, y1: H }));
			const middles = walls.length ? binCompartments(bin).map(([a, z]) => (a + z) / 2 - b.x0) : [];
			let list: Guide[] = [];
			if (!e.altKey) {
				// The middle of the front, or of a compartment; an end against a divider.
				const snapped = snapBox(boxAt(), [], { w: W, d: H }, SNAP_PX * u);
				const lines = [...middles.map((at) => ({ at, d: at - fx })), ...walls.flatMap((w) => [w.x0, w.x1].flatMap((at) => [{ at, d: at - (fx - hw) }, { at, d: at - (fx + hw) }]))];
				const near = lines.filter((l) => Math.abs(l.d) <= SNAP_PX * u).sort((p, q) => Math.abs(p.d) - Math.abs(q.d))[0];
				const xFromBox = snapped.guides.some((g) => g.axis === 'x');
				if (near && (!xFromBox || Math.abs(near.d) < Math.abs(snapped.dx))) {
					fx += near.d;
					list.push({ type: 'line', axis: 'x', at: near.at, from: 0, to: H });
				} else {
					fx += snapped.dx;
					list.push(...snapped.guides.filter((g) => g.axis === 'x'));
				}
				fy += snapped.dy;
				list.push(...snapped.guides.filter((g) => g.axis === 'y'));
				keepIn();
			}
			// How far it is from the edges of the flat, and from the dividers beside it.
			const shown = new Set(list.flatMap((g) => (g.type === 'gap' ? g.segments.map((sg) => `${g.axis}${sg.from.toFixed(2)}`) : [])));
			const spacing = spacingGuides(boxAt(), pegLabelObstacles(bin)).filter((g) => g.type === 'gap' && !shown.has(`${g.axis}${g.segments[0].from.toFixed(2)}`));
			guides = { binId: holder.id, list: [...list, ...spacing] };
			const [x, y] = [fx + b.x0, b.y1 - fy];
			if (Math.abs(x - place.at.x) > 1e-6 || Math.abs(y - place.at.y) > 1e-6) bin.labelAt = { x, y };
			return;
		}
		if (drag.kind === 'peg-divider') {
			// Along between its neighbours, a whole mm of room on its left, a compartment's room either side.
			const d = drag;
			const board = editor.pegboardById(d.boardId);
			const holder = board?.holders.find((h) => h.id === d.holderId);
			if (!board || !holder?.bin) return;
			const r = binRect(holder.bin, holder.slot);
			const others = d.orig.filter((_, i) => i !== d.index);
			const at = fitDivider(holder.bin, others, toMM(e).x - board.x - (r.x0 + r.x1) / 2);
			if (at === null || Math.abs(at - binDividers(holder.bin)[d.index]) < 1e-6) return;
			holder.bin.dividers = dividerShares(holder.bin, [...others, at]);
			editor.pegDivider = { holderId: holder.id, index: [...others, at].sort((a, b) => a - b).indexOf(at) };
			d.moved = true;
			return;
		}
		if (drag.kind === 'pegbin') {
			const d = drag;
			const board = editor.pegboardById(d.boardId);
			const holder = board?.holders.find((h) => h.id === d.holderId);
			if (!board || !holder?.bin) return;
			const p = toMM(e);
			// On its board, or across onto one joined to it.
			const group = joinedBoards(editor.project.pegboards ?? [], board);
			const next = resizeBinTo(board, d.orig, d.edge, p.x - board.x, p.y - board.y, (r) => onBoards(group, r));
			const { bin } = holder;
			const same = next.bin.width === bin.width && next.bin.height === bin.height && next.slot.col === holder.slot.col && next.slot.row === holder.slot.row;
			if (!same) {
				editor.placePegBin(holder, next.bin, next.slot);
			}
			return;
		}
		if (drag.kind === 'holder') {
			const d = drag;
			const board = editor.pegboardById(d.boardId);
			const holder = board?.holders.find((h) => h.id === d.holderId);
			if (!board || !holder) return;
			const p = toMM(e);
			const [sx, sy] = slotCentre(d.orig);
			// Onto any board joined to its own, too: it can hang across the join.
			const slot = snapJoined(joinedBoards(editor.project.pegboards ?? [], board), holder, sx + p.x - d.start.x, sy + p.y - d.start.y);
			if (slot.col !== holder.slot.col || slot.row !== holder.slot.row) holder.slot = slot;
			return;
		}
		if (drag.kind === 'drawer') {
			const dr = editor.drawerById(drag.id);
			if (!dr) return;
			Object.assign(dr, placeOnCanvas(e, drag, dr.id, dr.drawer.width, dr.drawer.depth));
			return;
		}
		const p = local(toMM(e));
		if (drag.kind === 'draw') {
			const end = clampCell(cellAt(p));
			// A real drag shows the new bin straight away, even while it's still one cell.
			if (dragging || end.x !== drag.start.x || end.y !== drag.start.y) drag.moved = true;
			drag.end = end;
		} else if (drag.kind === 'move') {
			const c = cellAt(p);
			// A copy being dragged out may pass over its original (let go there, it isn't made).
			editor.placeBin(
				drag.binId,
				{
					...drag.orig,
					x: drag.orig.x + c.x - drag.startCell.x,
					y: drag.orig.y + c.y - drag.startCell.y
				},
				drag.clone?.original
			);
		} else if (drag.kind === 'divider') {
			const d = drag;
			const bin = editor.layout.bins.find((b) => b.id === d.binId);
			const picks = editor.selectedDividers;
			const pick = picks[0];
			if (!bin || !pick || !dragging) return;
			// From the walls as they were, all the picked ones moved the same way.
			restoreWalls(bin, d.orig);
			picks.forEach((o, k) => (o.at = d.ats[k]));
			const q = inBin(bin, p);
			const walls = wallsOf(bin);
			const w = walls[wallAt(walls, pick)];
			if (!w) return;
			// The sizes follow the pointer along it.
			pick.along = clamp((pick.axis === 'x' ? q.y : q.x) - INSIDE, w.from, w.to);
			const want = q[pick.axis] - INSIDE - d.grab;
			// In line with another divider, or halfway between its neighbours, when near; else whole mm of room before it.
			const room = roomBeside(bin, walls, w, pick.along);
			const mid = (room.before[0] + room.after[1]) / 2;
			const lines = walls.filter((o) => o.axis === pick.axis && o !== w).map((o) => o.at);
			const line = lines.find((l) => Math.abs(want - l) < 5 * u && Math.abs(l - w.at) > DIVIDER);
			const snapped = line ?? (Math.abs(want - mid) < 5 * u ? mid : room.before[0] + DIVIDER / 2 + Math.round(want - room.before[0] - DIVIDER / 2));
			moveWalls(bin, picks, snapped - w.at);
		} else if (drag.kind === 'resize') {
			const { orig, edge } = drag;
			// The grid line nearest the pointer becomes the dragged edge; the opposite edge stays put.
			const lineX = clamp(Math.round((p.x - grid.offsetX) / GRID), 0, grid.cols);
			const lineY = clamp(Math.round((p.y - grid.offsetY) / GRID), 0, grid.rows);
			let [x0, y0, x1, y1] = [orig.x, orig.y, orig.x + orig.w, orig.y + orig.d];
			if (edge.includes('w')) x0 = Math.min(lineX, x1 - 1);
			if (edge.includes('e')) x1 = Math.max(lineX, x0 + 1);
			if (edge.includes('n')) y0 = Math.min(lineY, y1 - 1);
			if (edge.includes('s')) y1 = Math.max(lineY, y0 + 1);
			const rect = { x: x0, y: y0, w: x1 - x0, d: y1 - y0 };
			const now = editor.selectedBin ?? orig;
			// Try both axes, then each alone, so a corner handle slides along a blocked edge.
			editor.resizeBin(drag.binId, rect) ||
				editor.resizeBin(drag.binId, { ...rect, y: now.y, d: now.d }) ||
				editor.resizeBin(drag.binId, { ...rect, x: now.x, w: now.w });
		} else if (drag.kind === 'cutout-resize') {
			const d = drag;
			const bin = editor.layout.bins.find((b) => b.id === d.binId);
			const cutout = bin?.cutouts.find((c) => c.id === d.cutoutId);
			if (!bin || !cutout) return;
			resizeCutout(cutout, bin, d, p, e);
			d.at = screenAt(e);
		} else if (drag.kind === 'rotate') {
			const d = drag;
			const cutout = editor.layout.bins.find((b) => b.id === d.binId)?.cutouts.find((c) => c.id === d.cutoutId);
			if (!cutout) return;
			const now = (Math.atan2(p.y - d.center.y, p.x - d.center.x) * 180) / Math.PI;
			// Shift turns in 15° steps, like the knob.
			const step = e.shiftKey ? 15 : 1;
			cutout.rotation = wrapAngle(Math.round((d.orig + now - d.startAngle) / step) * step);
			d.angle = cutout.rotation;
			d.at = screenAt(e);
		} else if (drag.kind === 'label') {
			const d = drag;
			const bin = editor.layout.bins.find((b) => b.id === d.binId);
			const place = bin && labelPlace(bin);
			if (!bin || !place) return;
			const hollow = bin.style === 'hollow';
			const step = e.shiftKey ? 0.5 : 1;
			const round = (v: number) => Math.round(v / step) * step;
			const [hw, hh] = [(place.box.x1 - place.box.x0) / 2, (place.box.y1 - place.box.y0) / 2];
			let x = round(d.orig.x + p.x - d.start.x);
			let y = hollow ? d.orig.y : round(d.orig.y + p.y - d.start.y);
			const boxAt = (x: number, y: number) => ({ x0: x - hw, x1: x + hw, y0: y - hh, y1: y + hh });
			// Kept where it can go, then snapped (Alt places it freely), as a cutout is.
			const b = labelBounds(bin);
			const keepIn = () => {
				x = clamp(x, Math.min(b.x0 + hw, (b.x0 + b.x1) / 2), Math.max(b.x1 - hw, (b.x0 + b.x1) / 2));
				if (!hollow) y = clamp(y, Math.min(b.y0 + hh, (b.y0 + b.y1) / 2), Math.max(b.y1 - hh, (b.y0 + b.y1) / 2));
			};
			keepIn();
			const others = hollow ? [] : bin.cutouts.map(cutoutBox);
			let list: Guide[] = [];
			if (!e.altKey) {
				const snapped = snapBox(boxAt(x, y), others, { w: bin.w * GRID, d: bin.d * GRID }, SNAP_PX * u);
				x += snapped.dx;
				if (!hollow) y += snapped.dy;
				keepIn();
				list = snapped.guides.filter((g) => !hollow || g.axis === 'x');
			}
			// How far it is from the sides it can go to, and from the cutouts beside it.
			const shown = new Set(list.flatMap((g) => (g.type === 'gap' ? g.segments.map((sg) => `${g.axis}${sg.from.toFixed(2)}`) : [])));
			const spacing = spacingGuides(boxAt(x, y), labelObstacles(bin)).filter(
				(g) => g.type === 'gap' && !shown.has(`${g.axis}${g.segments[0].from.toFixed(2)}`) && (!hollow || g.axis === 'x')
			);
			guides = { binId: bin.id, list: [...list, ...spacing] };
			if (x !== place.at.x || y !== place.at.y) bin.labelAt = { x, y };
		} else if (drag.kind === 'cutouts') {
			const d = drag;
			const bin = editor.layout.bins.find((b) => b.id === d.binId);
			if (!bin || !dragging) return;
			const step = e.shiftKey ? 0.5 : 1;
			let dx = Math.round((p.x - d.start.x) / step) * step;
			let dy = Math.round((p.y - d.start.y) / step) * step;
			const ids = new Set(d.orig.map((o) => o.id));
			const moving = d.orig.flatMap((o) => {
				const c = bin.cutouts.find((x) => x.id === o.id);
				return c ? [{ c, o }] : [];
			});
			// All of them as one box, snapped to the bin's middle and edges and to the other cutouts; Alt places freely.
			guides = null;
			if (!e.altKey) {
				const boxes = moving.map(({ c, o }) => cutoutBox({ ...c, x: o.x + dx, y: o.y + dy }));
				const whole = { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) };
				const others = bin.cutouts.filter((c) => !ids.has(c.id)).map(cutoutBox);
				const snapped = snapBox(whole, others, { w: bin.w * GRID, d: bin.d * GRID }, SNAP_PX * u);
				dx += snapped.dx;
				dy += snapped.dy;
				if (snapped.guides.length) guides = { binId: bin.id, list: snapped.guides };
			}
			for (const { c, o } of moving) {
				c.x = clamp(o.x + dx, 0, bin.w * GRID);
				c.y = clamp(o.y + dy, 0, bin.d * GRID);
			}
		} else if (drag.kind === 'cutout') {
			const d = drag;
			const bin = editor.layout.bins.find((b) => b.id === d.binId);
			const cutout = bin?.cutouts.find((c) => c.id === d.cutoutId);
			if (!bin || !cutout) return;
			// Over another bin: carry a copy there (dropped in on release); this one waits where it was.
			const world = toMM(e);
			d.ghost = { x: d.origCenter.x + world.x - d.startWorld.x, y: d.origCenter.y + world.y - d.startWorld.y };
			const other = binAtCanvas(world);
			d.over = other && other.bin.id !== bin.id ? { drawerId: other.drawer.id, binId: other.bin.id, ok: other.bin.style === 'solid' && !other.bin.model } : null;
			if (d.over) {
				guides = null;
				cutout.x = d.origX;
				cutout.y = d.origY;
				return;
			}
			const step = e.shiftKey ? 0.5 : 1;
			const round = (v: number) => Math.round(v / step) * step;
			let x = round(d.origX + p.x - d.start.x);
			let y = round(d.origY + p.y - d.start.y);
			// Smart guides; hold Alt/Option to place freely.
			guides = null;
			if (!e.altKey) {
				const box = cutoutBox({ ...cutout, x, y });
				const others = bin.cutouts.filter((c) => c.id !== cutout.id).map(cutoutBox);
				const snapped = snapBox(box, others, { w: bin.w * GRID, d: bin.d * GRID }, SNAP_PX * u);
				x += snapped.dx;
				y += snapped.dy;
				if (snapped.guides.length) guides = { binId: bin.id, list: snapped.guides };
			}
			cutout.x = clamp(x, 0, bin.w * GRID);
			cutout.y = clamp(y, 0, bin.d * GRID);
		}
	}

	/**
	 * Where a drawer or pegboard being dragged goes (`w` × `h` mm, id `id`): like moving frames in
	 * Figma, it snaps to the other drawers' and pegboards' edges, centres and spacing, and the space
	 * to the nearest ones is shown. Hold Alt/Option to place freely.
	 */
	function placeOnCanvas(e: PointerEvent, d: { start: Point; origX: number; origY: number }, id: string, w: number, h: number) {
		const p = toMM(e);
		const [x, y] = [Math.round(d.origX + p.x - d.start.x), Math.round(d.origY + p.y - d.start.y)];
		const { dx, dy } = snapOnCanvas(e, { x0: x, y0: y, x1: x + w, y1: y + h }, new Set([id]));
		return { x: x + dx, y: y + dy };
	}

	/**
	 * Something being moved about the canvas (`moving`: drawers and boards, as one box): snapped to
	 * line up with everything else, unless Alt's held, with the lines it meets and the spacing to its
	 * neighbours shown. How far it snapped.
	 */
	function snapOnCanvas(e: PointerEvent, at: Box, moving: Set<string>): { dx: number; dy: number } {
		const box = (bx: number, by: number, bw: number, bh: number): Box => ({ x0: bx, y0: by, x1: bx + bw, y1: by + bh });
		const others = [
			...editor.project.drawers.filter((o) => !moving.has(o.id)).map((o) => box(o.x, o.y, o.drawer.width, o.drawer.depth)),
			...(editor.project.pegboards ?? []).filter((o) => !moving.has(o.id)).map((o) => box(o.x, o.y, o.width, o.height))
		];
		if (e.altKey) {
			drawerGuides = spacingGuides(at, others);
			return { dx: 0, dy: 0 };
		}
		const snapped = snapBox(at, others, null, SNAP_PX * u);
		const placed = { x0: at.x0 + snapped.dx, x1: at.x1 + snapped.dx, y0: at.y0 + snapped.dy, y1: at.y1 + snapped.dy };
		// The spacing to each neighbour, unless a spacing guide already shows it.
		const shown = new Set(snapped.guides.flatMap((g) => (g.type === 'gap' ? g.segments.map((sg) => `${g.axis}${sg.from}:${sg.to}`) : [])));
		const spacing = spacingGuides(placed, others).filter((g) => g.type === 'gap' && !shown.has(`${g.axis}${g.segments[0].from}:${g.segments[0].to}`));
		drawerGuides = [...snapped.guides, ...spacing];
		return { dx: snapped.dx, dy: snapped.dy };
	}

	/**
	 * A copy dragged out with Alt held stays only where it can: a bin clear of the others, a holder
	 * off its original's slot, anything moved at all. Otherwise it goes again.
	 */
	function dropOrKeepCopy(d: Drag) {
		if (!('clone' in d) || !d.clone) return;
		const { original } = d.clone;
		if (d.kind === 'move') {
			const copy = editor.layout.bins.find((b) => b.id === d.binId);
			const clear = copy && editor.canPlace({ x: copy.x, y: copy.y, w: copy.w, d: copy.d }, copy.id, layerOf(copy));
			if (!clear) editor.dropClone({ bin: d.binId }, original);
			else track('bin_added', { how: 'dragged copy' });
		} else if (d.kind === 'cutout') {
			const c = editor.layout.bins.find((b) => b.id === d.binId)?.cutouts.find((x) => x.id === d.cutoutId);
			// Carried into another bin it has moved; left where it started, it hasn't.
			if (c && Math.hypot(c.x - d.origX, c.y - d.origY) < 0.5) editor.dropClone({ cutout: [d.binId, d.cutoutId] }, original);
			else track('cutout_added', { shape: 'dragged copy' });
		} else if (d.kind === 'holder') {
			const h = editor.pegboardById(d.boardId)?.holders.find((x) => x.id === d.holderId);
			if (h && h.slot.col === d.orig.col && h.slot.row === d.orig.row) editor.dropClone({ holder: [d.boardId, d.holderId] }, original);
			else track('holder_added', { kind: 'dragged copy' });
		} else if (d.kind === 'drawer') {
			const dr = editor.drawerById(d.id);
			if (dr && dr.x === d.origX && dr.y === d.origY) editor.dropClone({ drawer: d.id }, original);
			else track('drawer_added', { how: 'dragged copy' });
		} else if (d.kind === 'pegboard') {
			const b = editor.pegboardById(d.id);
			if (b && b.x === d.origX && b.y === d.origY) editor.dropClone({ pegboard: d.id }, original);
			else track('pegboard_added', { how: 'dragged copy' });
		}
	}

	function onpointerup(e: PointerEvent) {
		// A drag leaves the card closed; a plain click (no movement) opens it, at once. A click on
		// a drawer's size types a new one instead (a double-click, as in Fusion, does the same).
		if (drag && CARD_DRAGS.includes(drag.kind)) {
			const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 3;
			const dim = !moved && downRole === 'dim' ? downTarget : null;
			const dr = dim ? editor.drawerById(dim.closest<SVGElement>('[data-drawer]')?.dataset.drawer ?? '') : null;
			if (dim && dr) {
				const field = dim.dataset.axis as 'width' | 'depth';
				editing = { drawerId: dr.id, field, value: String(dr.drawer[field]) };
			}
			cardClosed = moved || !!(dim && dr);
		}
		if (drag?.kind === 'cutout' && drag.over) {
			// Dropped on another bin: a solid one takes it where it was let go; anything else, it stays home.
			const { over, ghost, binId, cutoutId } = drag;
			const at = drawers.find((d) => d.dr.id === over.drawerId);
			const dest = at?.dr.bins.find((b) => b.id === over.binId);
			if (over.ok && at && dest) {
				const corner = { x: at.dr.x + at.grid.offsetX + dest.x * GRID, y: at.dr.y + at.grid.offsetY + dest.y * GRID };
				editor.moveCutout(binId, cutoutId, over.drawerId, over.binId, {
					x: clamp(ghost.x - corner.x, 0, dest.w * GRID),
					y: clamp(ghost.y - corner.y, 0, dest.d * GRID)
				});
			}
		}
		if (drag && 'clone' in drag && drag.clone) dropOrKeepCopy(drag);
		// Let go on a board joined to its own, a holder is that board's from here on.
		if (drag?.kind === 'holder' || drag?.kind === 'pegbin') editor.settleHolders();
		if (drag?.kind === 'holder-label' && holderLabelShift) {
			const { boardId, holderId, orig } = drag;
			const holder = editor.pegboardById(boardId)?.holders.find((h) => h.id === holderId);
			if (holder) holder.labelAt = [orig[0] + holderLabelShift.dx, orig[1] + holderLabelShift.dz];
		}
		holderLabelShift = null;
		addHover = null;
		gapHover = null;
		pegAdd = null;
		hoverWall = null;
		if (drag?.kind === 'divider-add') {
			// Clicked: it goes in, picked, so its sizes show to type.
			const { binId, base, at, to } = drag;
			const bin = editor.layout.bins.find((b) => b.id === binId);
			const axis = base.axis === 'x' ? 'y' : 'x';
			const fit = bin ? fitNew(bin, axis, at, base.at, to) : null;
			if (bin && fit) {
				addWall(bin, { axis, at: fit.at, from: Math.min(base.at, to), to: Math.max(base.at, to) });
				editor.selectedDivider = { axis, at: fit.at, along: (base.at + to) / 2 };
			}
			addHover = null;
		} else if (drag?.kind === 'gap-add') {
			// Clicked: the line carries on across this compartment; the new piece is picked.
			const { binId, gap } = drag;
			const bin = editor.layout.bins.find((b) => b.id === binId);
			if (bin) {
				extendEnd(bin, gap.pick, gap.which, false);
				editor.selectedDivider = { axis: gap.axis, at: gap.at, along: (gap.from + gap.to) / 2 };
			}
		} else if (drag?.kind === 'peg-add') {
			const { boardId, holderId, x, dividers } = drag;
			const holder = editor.pegboardById(boardId)?.holders.find((h) => h.id === holderId);
			if (holder?.bin) {
				holder.bin.dividers = dividers;
				editor.pegDivider = { holderId, index: binDividers(holder.bin).findIndex((v) => Math.abs(v - x) < 0.01) };
			}
		}
		if (drag?.kind === 'divider' && !dragging && !drag.shift && editor.selectedDividers.length > 1) {
			// A plain click on one of several picked: just it, now.
			editor.selectedDividers = editor.selectedDividers.slice(0, 1);
		}
		if (drag?.kind === 'point') {
			outlineEdit.drop(drag);
		} else if (drag?.kind === 'marquee' && !drag.moved) {
			// A plain click anywhere just drops the point selection. Editing ends only from the card (or Esc/Enter):
			// outside the tool's bin, where everything's dimmed, the card's Done key pulses to show the way out.
			if (!drag.additive) outlineEdit.selected = new Set();
			if (!drag.inBin) outlineEdit.nudge++;
		} else if (drag?.kind === 'draw') {
			const rect = rectFromCells(drag.start, drag.end);
			// A plain click on empty space only clears the selection if there was one.
			if (drag.moved || !drag.hadSelection) editor.addBin(rect);
		} else if (drag?.kind === 'pan' && !drag.moved) {
			editor.select(null);
		} else if (drag?.kind === 'select') {
			// A click on the empty canvas lets go of everything; a box round one thing picks it as a click would.
			const picked = drag.moved ? editor.canvasPicks : drag.base;
			if (picked.length === 1 && editor.drawerById(picked[0])) editor.selectDrawer(picked[0]);
			else if (picked.length === 1) editor.selectPegboard(picked[0]);
			else {
				editor.select(null);
				editor.canvasPicks = picked;
			}
		}
		drag = null;
		pressingSize = false;
		guides = null;
		drawerGuides = null;
	}

	/**
	 * Double-click a drawer's size or name to type a new one; double-click a bin to zoom
	 * to it. Pointer capture retargets the event, so look up what's under the pointer.
	 */
	function ondblclick(e: MouseEvent) {
		const under = document.elementFromPoint(e.clientX, e.clientY);
		const el = under?.closest<SVGElement>('[data-role]');
		if (el?.dataset.role === 'outline-point') {
			outlineEdit.removePoint(Number(el.dataset.p), Number(el.dataset.i));
			return;
		}
		if (el?.dataset.role === 'cutout' && !outlineEdit.active) {
			const bin = editor.selectedBin;
			const cutout = bin?.cutouts.find((c) => c.id === el.dataset.cutout);
			if (bin && cutout?.shape === 'outline') outlineEdit.start(bin.id, cutout);
			return;
		}
		if (el?.dataset.role === 'pegboard-tab') {
			const board = editor.pegboardById(el.closest<SVGElement>('[data-pegboard]')?.dataset.pegboard ?? '');
			if (board) renaming = { boardId: board.id, value: board.name };
			return;
		}
		const drawerId = el?.closest<SVGElement>('[data-drawer]')?.dataset.drawer;
		const dr = drawerId ? editor.drawerById(drawerId) : null;
		if (!el || !dr) return;
		const role = el.dataset.role;
		if (role === 'dim') {
			const field = el.dataset.axis as 'width' | 'depth';
			editing = { drawerId: dr.id, field, value: String(dr.drawer[field]) };
		} else if (role === 'drawer-tab') {
			editing = { drawerId: dr.id, field: 'name', value: dr.name };
		} else if (role === 'bin') {
			const bin = dr.bins.find((b) => b.id === el.closest<SVGElement>('[data-bin]')?.dataset.bin);
			if (!bin) return;
			const g = computeGrid(dr.drawer);
			const m = 10;
			fit({ x: dr.x + g.offsetX + bin.x * GRID - m, y: dr.y + g.offsetY + bin.y * GRID - m, w: bin.w * GRID + 2 * m, h: bin.d * GRID + 2 * m });
		}
	}

	// --- Typing a size or name in place

	function commitEdit() {
		if (!editing) return;
		const { drawerId, field, value } = editing;
		editing = null;
		// Typing was the point: done, so nothing stays selected (and no card opens).
		cardClosed = true;
		editor.select(null);
		const dr = editor.drawerById(drawerId);
		if (!dr) return;
		// Except in Getting started's size step: the drawer's card opens, for its height next.
		const sizing = onboarding.visible && onboarding.current === 'size' && field !== 'name';
		editor.checkpoint();
		if (field === 'name') {
			if (value.trim()) dr.name = value.trim();
			return;
		}
		// In any unit ("40 cm", "16 in", "1' 4\""), kept in mm.
		const mm = parseLength(value);
		if (mm !== null) dr.drawer[field] = clamp(Math.round(mm * 10) / 10, GRID, 2000);
		// A size typed in that step is the drawer measured, even if it's the size it already had.
		if (sizing && mm !== null) onboarding.confirmSize();
		if (sizing && onboarding.footprintSet) {
			editor.selectDrawer(dr.id);
			cardClosed = false;
		}
	}

	function editPosition(dr: PlacedDrawer, field: Field) {
		if (field === 'name') return toScreen(dr.x, dr.y - 10 * u);
		if (field === 'width') return toScreen(dr.x + dr.drawer.width / 2, dr.y + dr.drawer.depth + 20 * u);
		return toScreen(dr.x - 10 * u, dr.y + dr.drawer.depth / 2);
	}

	/** Where a picked divider's size on one side is shown, on screen: the middle of its display. */
	function measurePosition(bin: Bin, side: 'before' | 'after') {
		const pick = editor.selectedDivider;
		const g = pick ? dividerMarks(bin, pick)[side === 'before' ? 0 : 1] : undefined;
		if (!pick || !g || g.type !== 'gap') return null;
		const [sg] = g.segments;
		const m = (sg.from + sg.to) / 2;
		const [x, y] = g.axis === 'x' ? [m, sg.at] : [sg.at, m];
		return toScreen(active.x + grid.offsetX + bin.x * GRID + x, active.y + grid.offsetY + bin.y * GRID + y);
	}

	/** The size typed beside a divider: it moves (with any others picked) to leave that much room. */
	function commitMeasure() {
		if (!measureEdit) return;
		const { binId, side, value } = measureEdit;
		measureEdit = null;
		const bin = editor.layout.bins.find((b) => b.id === binId);
		const pick = editor.selectedDivider;
		const v = parseLength(value);
		if (!bin || !pick || v === null) return;
		const walls = wallsOf(bin);
		const w = walls[wallAt(walls, pick)];
		if (!w) return;
		const room = roomBeside(bin, walls, w, pick.along);
		const to = side === 'before' ? room.before[0] + v + DIVIDER / 2 : room.after[1] - v - DIVIDER / 2;
		editor.checkpoint();
		moveWalls(bin, editor.selectedDividers, to - w.at);
	}

	/** Where one of the picked label's distances shows, on screen. */
	function labelMeasurePosition(index: number) {
		const g = pickedLabelGaps()[index];
		if (!g || g.type !== 'gap') return null;
		const bin = editor.selectedBin;
		const box = editor.labelPicked === 'bin' && bin ? labelPlace(bin)?.box : editor.selectedHolder ? pegLabelBox(editor.selectedHolder) : null;
		if (!box) return null;
		const [x, y] = labelPillAt(g, box);
		if (editor.labelPicked === 'bin' && bin) return toScreen(active.x + grid.offsetX + bin.x * GRID + x, active.y + grid.offsetY + bin.y * GRID + y);
		const holder = editor.selectedHolder;
		const board = editor.pegboard;
		if (!holder?.bin || !board) return null;
		const r = binRect(holder.bin, holder.slot);
		const b = binLabelBounds(holder.bin);
		return toScreen(board.x + (r.x0 + r.x1) / 2 + b.x0 + x, board.y + r.y1 - b.y1 + y);
	}

	/** A distance typed for the picked label: it moves to leave that much, as far as it can go. */
	function commitLabelMeasure() {
		if (!labelEdit) return;
		const { index, value } = labelEdit;
		labelEdit = null;
		const v = parseLength(value);
		const g = pickedLabelGaps()[index];
		if (v === null || !g || g.type !== 'gap') return;
		const bin = editor.selectedBin;
		const holder = editor.selectedHolder;
		if (editor.labelPicked === 'bin' && bin) {
			const place = labelPlace(bin);
			if (!place) return;
			const d = gapShift(g, place.box, v);
			if (Math.abs(d) < 1e-6) return;
			editor.checkpoint();
			bin.labelAt = { x: place.at.x + (g.axis === 'x' ? d : 0), y: place.at.y + (g.axis === 'y' ? d : 0) };
			const kept = labelPlace(bin)?.at;
			if (kept) bin.labelAt = kept;
		} else if (editor.labelPicked === 'peg' && holder?.bin) {
			const place = pegLabelPlace(holder);
			const box = pegLabelBox(holder);
			if (!place || !box) return;
			const d = gapShift(g, box, v);
			if (Math.abs(d) < 1e-6) return;
			editor.checkpoint();
			// The flat's y runs down; the label's is up.
			holder.bin.labelAt = { x: place.at.x + (g.axis === 'x' ? d : 0), y: place.at.y - (g.axis === 'y' ? d : 0) };
			const kept = pegLabelPlace(holder)?.at;
			if (kept) holder.bin.labelAt = kept;
		}
	}

	function onlabelmeasurekey(e: KeyboardEvent) {
		if (e.key === 'Enter') commitLabelMeasure();
		else if (e.key === 'Escape') labelEdit = null;
		e.stopPropagation();
	}

	function onmeasurekey(e: KeyboardEvent) {
		if (e.key === 'Enter') commitMeasure();
		else if (e.key === 'Escape') measureEdit = null;
		e.stopPropagation();
	}

	function commitRename() {
		if (!renaming) return;
		const { boardId, value } = renaming;
		renaming = null;
		const board = editor.pegboardById(boardId);
		if (!board || !value.trim() || value.trim() === board.name) return;
		editor.checkpoint();
		board.name = value.trim();
	}

	function onrenamekey(e: KeyboardEvent) {
		if (e.key === 'Enter') commitRename();
		else if (e.key === 'Escape') renaming = null;
		e.stopPropagation();
	}

	function focusInput(el: HTMLInputElement) {
		el.focus();
		el.select();
	}

	function oneditkey(e: KeyboardEvent) {
		if (e.key === 'Enter') commitEdit();
		else if (e.key === 'Escape') {
			editing = null;
			cardClosed = true;
			editor.select(null);
		}
		e.stopPropagation();
	}

	// --- The settings card for what's selected (drawer, bin or cutout), next to it on screen

	/**
	 * A card changes what it's given (a bin's style, a drawer's corners), so it's given it bound.
	 * It never swaps it for another, so there's nothing to set back.
	 */
	const kept = () => {};

	const selectedCutout = $derived(
		editor.selectedBin?.style === 'solid' ? (editor.selectedBin.cutouts.find((c) => c.id === editor.selectedCutoutId) ?? null) : null
	);
	const card = $derived.by(() => {
		if (holderEdit.active) return { kind: 'holder-edit' as const, id: holderEdit.holderId ?? 'new-holder' };
		if (editor.selectedHolder) return { kind: 'holder' as const, id: editor.selectedHolder.id };
		if (editor.pegboardSelected && editor.pegboard) return { kind: 'pegboard' as const, id: editor.pegboard.id };
		if (editor.drawerSelected) return { kind: 'drawer' as const, id: active.id };
		const bin = editor.selectedBin;
		if (!bin) return null;
		if (selectedCutout) return { kind: 'cutout' as const, id: selectedCutout.id };
		if (editor.cutoutPicks.length > 1) return { kind: 'cutouts' as const, id: editor.cutoutPicks.join() };
		// A divider picked: it's sized and typed on the canvas, so no card.
		if (editor.selectedDividers.length) return null;
		return { kind: 'bin' as const, id: bin.id };
	});

	/** Drags that move things on the canvas: the card stays closed during and after them. */
	const CARD_DRAGS: Drag['kind'][] = ['group', 'drawer', 'pegboard', 'holder', 'pegbin', 'peg-divider', 'label', 'peg-label', 'holder-label', 'move', 'resize', 'divider', 'cutout', 'cutouts', 'cutout-resize', 'draw'];
	let downAt = { x: 0, y: 0 };
	let downRole: string | null = null;
	let downTarget: SVGElement | null = null;
	/**
	 * The pointer has moved since it went down: it's a drag, not a click. Until then nothing
	 * steps aside for it (the card, the sizes), or a plain click makes them flicker.
	 */
	let dragging = $state(false);
	/** A press on a drawer's size: it's for typing, so the drawer's card doesn't show meanwhile. */
	let pressingSize = $state(false);
	/** The last drag moved something, so its card stays closed until the next plain click. */
	let cardClosed = $state(false);
	// Something else selected another way (a card, a key, undo) opens normally.
	$effect(() => {
		void card?.id;
		untrack(() => {
			if (!drag) cardClosed = false;
		});
	});

	// A card dragged somewhere is only there while it's open; the next one opens docked.
	$effect(() => {
		if (!card || cardClosed) untrack(() => cardPosition.dock());
	});

	/** The card steps aside while you type a size in place or drag something around. */
	const cardHidden = $derived(
		editing !== null || renaming !== null || cardClosed || pressingSize || (dragging && drag !== null && CARD_DRAGS.includes(drag.kind))
	);

	/**
	 * Where the card goes on the page: docked in the canvas's top-right corner, so it's
	 * always in the same place, or wherever it was dragged to.
	 */
	const slot = $derived.by(() => {
		if (!card || !viewW) return null;
		const winH = typeof window === 'undefined' ? viewH : window.innerHeight;
		if (cardPosition.manual) {
			const { x, y } = cardPosition.clamp(cardPosition.manual.x, cardPosition.manual.y, CARD_W, cardH);
			return { x, y, maxH: winH - y - 8 };
		}
		return { x: origin.x + viewW - CARD_W - CARD_GAP, y: origin.y + CARD_GAP, maxH: viewH - 2 * CARD_GAP };
	});

	/**
	 * Pockets with a finger grip, drawn as they're cut: the grip and the tool one outline, soft where
	 * they meet. That outline is made where the pocket is (the geometry worker), so it's asked for
	 * whenever such a cutout's shape changes, and kept by cutout id; until it's back, the tool is drawn alone.
	 */
	let gripped = $state<Record<string, { key: string; polys: Vec2[][] }>>({});
	const asked = new Map<string, string>();
	$effect(() => {
		for (const dr of editor.project.drawers) {
			for (const bin of dr.bins) {
				for (const c of bin.cutouts) {
					if (!c.grip) continue;
					const shape = { shape: c.shape, width: c.width, height: c.height, cornerRadius: c.cornerRadius, clearance: c.clearance, grip: c.grip, outline: c.outline };
					const key = JSON.stringify(shape);
					if (asked.get(c.id) === key) continue;
					asked.set(c.id, key);
					const id = c.id;
					cutoutOutline($state.snapshot(shape) as Cutout).then(
						(polys) => asked.get(id) === key && (gripped[id] = { key, polys }),
						() => {}
					);
				}
			}
		}
	});

	/** A cutout's extent in its own (unrotated) frame, including a traced tool's clearance. */
	function localBounds(c: Cutout) {
		if (c.shape === 'circle') {
			const r = c.width / 2;
			return { x0: -r, y0: -r, x1: r, y1: r };
		}
		if (c.shape === 'rect') return { x0: -c.width / 2, y0: -c.height / 2, x1: c.width / 2, y1: c.height / 2 };
		const pts = (c.outline ?? []).flat();
		const pad = c.clearance ?? 0;
		const xs = pts.map((p) => p[0]);
		const ys = pts.map((p) => p[1]);
		return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad };
	}

	/** Where a bin's inside starts, from the corner of its cells (mm): divider spots are measured from here. */
	const INSIDE = BIN_CLEARANCE / 2 + WALL;

	/** A point in the active drawer's mm, in a bin's own (from the corner of its cells). */
	function inBin(bin: Rect, p: Point): Point {
		return { x: p.x - grid.offsetX - bin.x * GRID, y: p.y - grid.offsetY - bin.y * GRID };
	}

	/** A bin's dividers as they are, and putting them back so. */
	const snapshotWalls = (bin: Bin): WallsBefore => ({ walls: bin.walls?.map((w) => ({ ...w })), dividersX: bin.dividersX, dividersY: bin.dividersY });
	function restoreWalls(bin: Bin, was: WallsBefore) {
		if (was.walls) bin.walls = was.walls.map((w) => ({ ...w }));
		else delete bin.walls;
		bin.dividersX = was.dividersX;
		bin.dividersY = was.dividersY;
	}

	/** Where a divider wall is drawn, in the bin's mm: carried on half its thickness where it meets another, so the two join. */
	/** How far a divider reaches into the bin's wall: up to the inner edge of the outline as drawn
	 *  (its stroke is thicker on a selected bin), so it meets the outline without crossing it. */
	const wallReach = (lit: boolean) => WALL - (lit ? Math.min(1.6, 2.5 * u) : Math.min(0.8, 1.25 * u)) / 2;

	/** A divider's line: as fine as the bin's outline, so they read as one drawing. */
	const lineW = $derived(Math.min(0.8, 1.25 * u));
	/** Where dividers join (each other, or the bin's wall): a short, bolder stub on each arm,
	 *  like the bin's frame handles on its outline. Its width and reach, in mm. */
	const jointW = $derived(lineW * 2.6);
	const jointL = $derived(Math.max(5 * u, jointW * 2.5));

	/** Where the bin's dividers join, and the arms leaving each join (inside coordinates). */
	function joints(bin: Bin): { x: number; y: number; arms: { dx: number; dy: number; len: number; wall: boolean }[] }[] {
		const walls = wallsOf(bin);
		const [sx, sy] = [insideSpan(bin, 'x'), insideSpan(bin, 'y')];
		const E = 0.01;
		const pts = new Map<string, { x: number; y: number }>();
		const add = (x: number, y: number) => pts.set(`${x.toFixed(2)},${y.toFixed(2)}`, { x, y });
		for (const w of walls) {
			for (const t of [w.from, w.to]) add(w.axis === 'x' ? w.at : t, w.axis === 'x' ? t : w.at);
		}
		const out = [];
		for (const { x, y } of pts.values()) {
			const arms: { dx: number; dy: number; len: number; wall: boolean }[] = [];
			for (const w of walls) {
				const [perp, along] = w.axis === 'x' ? [x, y] : [y, x];
				if (Math.abs(w.at - perp) > E || along < w.from - E || along > w.to + E) continue;
				const [ux, uy] = w.axis === 'x' ? [0, 1] : [1, 0];
				if (w.to > along + E) arms.push({ dx: ux, dy: uy, len: w.to - along, wall: along < E });
				if (w.from < along - E) arms.push({ dx: -ux, dy: -uy, len: along - w.from, wall: along > (w.axis === 'x' ? sy : sx) - E });
			}
			const unique = arms.filter((a, i) => arms.findIndex((b) => b.dx === a.dx && b.dy === a.dy) === i);
			const onWall = unique.some((a) => a.wall);
			// Only where lines meet across, or a line meets the bin's wall: not where a line just carries on.
			const bothWays = unique.some((a) => a.dx !== 0) && unique.some((a) => a.dy !== 0);
			if (onWall || bothWays) out.push({ x, y, arms: unique });
		}
		return out;
	}

	/** Stubs at both ends of each place a line could carry on: a hint it can go there. */
	function gapJoints(bin: Bin): ReturnType<typeof joints> {
		const span = (a: 'x' | 'y') => insideSpan(bin, a === 'x' ? 'y' : 'x');
		return continuations(bin).flatMap((g) => {
			const [dx, dy] = g.axis === 'x' ? [0, 1] : [1, 0];
			const pt = (t: number) => (g.axis === 'x' ? { x: g.at, y: t } : { x: t, y: g.at });
			const len = g.to - g.from;
			return [
				{ ...pt(g.from), arms: [{ dx, dy, len, wall: g.from < 0.01 }] },
				{ ...pt(g.to), arms: [{ dx: -dx, dy: -dy, len, wall: g.to > span(g.axis) - 0.01 }] }
			];
		});
	}

	function wallBox(bin: Bin, w: DividerWall, thick = lineW, reach = wallReach(false), over = lineW / 2) {
		const run = insideSpan(bin, w.axis === 'x' ? 'y' : 'x');
		// On into the bin's own wall where it meets it, to the outline; at a join, `over` past the
		// crossing line's middle (half a line: flush with its far side; less: short of it).
		const t = thick;
		const a = w.from > 0.01 ? w.from - over : -reach;
		const b = w.to < run - 0.01 ? w.to + over : run + reach;
		const across = INSIDE + w.at - t / 2;
		return w.axis === 'x' ? { x: across, y: INSIDE + a, w: t, h: b - a } : { x: INSIDE + a, y: across, w: b - a, h: t };
	}

	/**
	 * The room either side of the picked divider, measured across it where it was picked: to the
	 * next divider alongside, or the wall (inside the lip, if there is one, as the tag measures).
	 */
	function dividerMarks(bin: Bin, pick: WallPick): Guide[] {
		const walls = wallsOf(bin);
		const w = walls[wallAt(walls, pick)];
		if (!w) return [];
		const room = roomBeside(bin, walls, w, pick.along);
		const at = INSIDE + pick.along;
		return [room.before, room.after].map(([from, to]) => ({ type: 'gap', axis: w.axis, size: to - from, segments: [{ from: INSIDE + from, to: INSIDE + to, at }] }));
	}

	/** A divider's size as it's shown, and the small display it's shown on (screen px, × u for mm). */
	const PILL_H = 16;
	const PILL_FONT = 10.5;
	const sizeText = (mm: number) => `${+mm.toFixed(1)} mm`;
	const pillW = (mm: number) => (sizeText(mm).length * 0.6 * PILL_FONT + 12) * u;

	/** Where the sizes' displays sit (bin mm), so the rooms' own sizes keep clear of them. */
	function pillBoxes(list: Guide[]) {
		return list.flatMap((g) => {
			if (g.type !== 'gap') return [];
			const sg = g.segments[0];
			const m = (sg.from + sg.to) / 2;
			const [cx, cy] = g.axis === 'x' ? [m, sg.at] : [sg.at, m];
			const [hw, hh] = [pillW(g.size) / 2, (PILL_H * u) / 2];
			return [{ x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh }];
		});
	}

	/** The select-every-divider key: a small square in the bin's top-right corner, mirroring the
	 *  tag's place in the bottom-left. None if the bin is too small to hold it clear of the tag. */
	function allKey(W: number, tag: { x0: number; y0: number; x1: number; y1: number }, inset: number, label?: Box | null) {
		const s = Math.min(22 * keyScale * u, 14);
		const right = W - inset - 4 - 4 * u - s;
		const top = inset + 4 + 4 * u;
		if (right < tag.x0 || (right < tag.x1 + 2 * u && top + s > tag.y0 - 2 * u)) return null;
		// Top right; where the label's there, top left, or just under the label.
		const pad = 2 * u;
		const clear = (x: number, y: number) =>
			!label || x > label.x1 + pad || x + s < label.x0 - pad || y > label.y1 + pad || y + s < label.y0 - pad;
		const spot = [
			[right, top],
			[inset + 4 + 4 * u, top],
			[right, (label?.y1 ?? 0) + pad]
		].find(([x, y]) => clear(x, y) && !(x < tag.x1 + pad && y + s > tag.y0 - pad));
		return spot ? { x: spot[0], y: spot[1], s } : null;
	}

	function isTyping(e: KeyboardEvent) {
		const el = e.target as HTMLElement;
		return el.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
	}
</script>

<svelte:window
	onresize={measureOrigin}
	onscroll={measureOrigin}
	onkeydown={(e) => {
		modHeld = e.metaKey || e.ctrlKey;
		if (isTyping(e)) return;
		if (e.key === ' ') {
			spaceHeld = true;
			e.preventDefault();
		} else toolbarKeys(e);
	}}
	onkeyup={(e) => {
		modHeld = e.metaKey || e.ctrlKey;
		if (e.key === ' ') spaceHeld = false;
	}}
	onblur={() => (modHeld = spaceHeld = false)}
/>

<div
	class="wrap"
	class:dropping
	bind:this={wrap}
	bind:clientWidth={viewW}
	bind:clientHeight={viewH}
	role="presentation"
	{ondragover}
	ondragleave={(e) => {
		if (!wrap.contains(e.relatedTarget as Node)) dropping = false;
	}}
	{ondrop}
>
	<svg
		bind:this={svg}
		class="editor"
		class:dragging={drag !== null && drag.kind !== 'pan'}
		class:moving-drawer={dragging && (drag?.kind === 'drawer' || drag?.kind === 'pegboard' || drag?.kind === 'group')}
		class:panning={drag?.kind === 'pan'}
		class:moving-divider={drag?.kind === 'divider' || drag?.kind === 'peg-divider'}
		class:y={drag?.kind === 'divider' && editor.selectedDivider?.axis === 'y'}
		class:space={spaceHeld || modHeld}
		class:outline-editing={outlineEdit.active}
		style:--u={u}
		viewBox="{viewBox.x} {viewBox.y} {viewBox.w} {viewBox.h}"
		role="application"
		aria-label="Drawers canvas"
		{onpointerdown}
		{onpointermove}
		onpointerleave={() => ((addHover = null), (gapHover = null), (pegAdd = null), (hoverWall = null))}
		{onpointerup}
		onpointercancel={onpointerup}
		{ondblclick}
	>
		<defs>
			<pattern id="cell" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
				<rect x="1" y="1" width={GRID - 2} height={GRID - 2} rx="3" class="cell" />
			</pattern>
			<!-- Pockets: hatched where the tool goes, as on a pegboard, over the bin's own face. -->
			<pattern id="pocket-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
				<rect width="4" height="4" class="pocket-ground" />
				<line x1="0" y1="0" x2="0" y2="4" class="pocket-hatch" />
			</pattern>
			<!-- Above the floor: hatching where there's nothing to stand on. -->
			<pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
				<line x1="0" y1="0" x2="0" y2="4" class="hatch" />
			</pattern>
		</defs>

		<!-- A selected bin's handles, like a crop frame: a bracket round each corner (following its
		     curve) and a short bar in the middle of each side long enough to tell it from them. -->
		{#snippet frameHandles(x0: number, y0: number, x1: number, y1: number, r: number, edges: { edge: Edge; fx: number; fy: number }[], role: string)}
			{@const [w, h] = [x1 - x0, y1 - y0]}
			{@const rr = Math.min(r, w / 2, h / 2)}
			{#each edges as e (e.edge)}
				{@const cx = x0 + e.fx * w}
				{@const cy = y0 + e.fy * h}
				{@const corner = e.edge.length === 2}
				{@const side = e.fx === 0.5 ? w : h}
				{#if corner || side > 60 * u}
					{@const d = corner
						? (() => {
								const [sx, sy] = [e.fx === 0 ? 1 : -1, e.fy === 0 ? 1 : -1];
								const arm = Math.min(14 * u, Math.min(w, h) * 0.22);
								return `M${cx} ${cy + sy * (rr + arm)}L${cx} ${cy + sy * rr}A${rr} ${rr} 0 0 ${sx * sy > 0 ? 1 : 0} ${cx + sx * rr} ${cy}L${cx + sx * (rr + arm)} ${cy}`;
							})()
						: e.fx === 0.5
							? `M${cx - Math.min(12 * u, w * 0.14)} ${cy}H${cx + Math.min(12 * u, w * 0.14)}`
							: `M${cx} ${cy - Math.min(12 * u, h * 0.14)}V${cy + Math.min(12 * u, h * 0.14)}`}
					<g data-role={role} data-edge={e.edge} class="frame-handle {e.edge}">
						<circle class="handle-zone" {cx} {cy} r={9 * u} />
						<path class="frame-under" {d} />
						<path class="frame-line" {d} />
					</g>
				{/if}
			{/each}
		{/snippet}

		<!-- A divider wall in a hollow bin. -->
		{#snippet wallRect(bin: Bin, w: DividerWall, cls: string, chosen: boolean, reach: number)}
			{@const r = wallBox(bin, w, undefined, reach)}
			<rect class={cls} class:chosen x={r.x} y={r.y} width={r.w} height={r.h} />
		{/snippet}

		<!-- The draw-a-divider key: a capsule standing off a line at `edge`, centred on `a` across it, the
		     + nearest the line and a chevron the way (`dir`) the new divider runs, `vertical` or not. -->
		{#snippet addCapsule(a: number, edge: number, dir: 1 | -1, vertical: boolean)}
			{@const t0 = edge + dir * 2.35 * addPx}
			<!-- A point `c` across the new divider's line and `t` along it, as x y. -->
			{@const P = (c: number, t: number) => (vertical ? `${a + c} ${t}` : `${t} ${a + c}`)}
			{@const [len, half, k] = [26 * addPx, 7 * addPx, 3 * addPx]}
			{@const tp = t0 + dir * 9 * addPx}
			{@const tc = t0 + dir * 19 * addPx}
			{@const [lo, hi] = [Math.min(t0, t0 + dir * len), Math.max(t0, t0 + dir * len)]}
			<rect
				class="plus-dot"
				x={vertical ? a - half : lo}
				y={vertical ? lo : a - half}
				width={vertical ? 2 * half : hi - lo}
				height={vertical ? hi - lo : 2 * half}
				rx={half}
			/>
			<path class="plus" style:stroke-width="{1.4 * keyScale}px" d="M{P(-k, tp)}L{P(k, tp)}M{P(0, tp - k)}L{P(0, tp + k)}" />
			<path class="chevron" style:stroke-width="{1.1 * keyScale}px" d="M{P(-2 * addPx, tc - dir * addPx)}L{P(0, tc + dir * addPx)}L{P(2 * addPx, tc - dir * addPx)}" />
		{/snippet}

		<!-- A selected bin's label, to grab and move: outlined on hover and while it moves, red over a cutout. -->
		{#snippet labelHit(bin: Bin, lp: ReturnType<typeof labelPlace>, on: boolean)}
			{#if lp && on && bin.id === editor.selectedBinId && !outlineEdit.active}
				{@const pad = 1.5}
				<rect
					class="label-hit"
					class:moving={drag?.kind === 'label' && drag.binId === bin.id && dragging}
					class:picked={editor.labelPick === bin.id}
					class:clash={lp.clash}
					data-role="bin-label"
					x={lp.box.x0 - pad}
					y={lp.box.y0 - pad}
					width={lp.box.x1 - lp.box.x0 + 2 * pad}
					height={lp.box.y1 - lp.box.y0 + 2 * pad}
					rx={1.5}
				/>
			{/if}
		{/snippet}

		<!-- A pegboard bin's put-a-divider-in key: a capsule centred on the dashed line at (x, y), the +
		     in its middle and a chevron each way, as the divider runs from the floor to the rim. -->
		{#snippet runsBothWays(x: number, y: number)}
			{@const k = addPx}
			<rect class="plus-dot" x={x - 7 * k} y={y - 17 * k} width={14 * k} height={34 * k} rx={7 * k} />
			<path class="chevron soft" style:stroke-width="{1.08 * keyScale}px" d="M{x - 2 * k} {y - 9 * k}L{x} {y - 11 * k}L{x + 2 * k} {y - 9 * k}M{x + 2 * k} {y + 9 * k}L{x} {y + 11 * k}L{x - 2 * k} {y + 9 * k}" />
			<path class="plus" style:stroke-width="{1.39 * keyScale}px" d="M{x - 3 * k} {y}H{x + 3 * k}M{x} {y - 3 * k}V{y + 3 * k}" />
		{/snippet}

		<!-- A round + key in the accent; `ring`: set in a ring of the bin's colour, to sit on a dashed line. -->
		{#snippet plusKey(cx: number, cy: number, ring: boolean)}
			{@const k = plusR / 3}
			{#if ring}<circle class="plus-ring" {cx} {cy} r={plusR + 4 * keyScale * u} />{/if}
			<circle class="plus-dot" {cx} {cy} r={plusR} />
			<path class="plus" style:stroke-width="{1.4 * keyScale}px" d="M{cx - k} {cy}h{2 * k}M{cx} {cy - k}v{2 * k}" />
		{/snippet}

		<!-- The picked piece of a divider: the same line in the accent (the joins stay on top of it). -->
		{#snippet pickedRect(bin: Bin, w: DividerWall, reach: number)}
			{@const r = wallBox(bin, w, lineW, reach, -lineW / 2)}
			<rect class="divider picked" x={r.x} y={r.y} width={r.w} height={r.h} />
		{/snippet}

		<!-- A divider's sizes: a dimension line across the room, its size on a small display in the middle. -->
		{#snippet sizeMarks(list: Guide[], editable: boolean, binId: string)}
			<g class="sizes">
				{#each list as gd, k (k)}
					{#if gd.type === 'gap'}
						{@const side = k ? 'after' : 'before'}
						{@const sg = gd.segments[0]}
						{@const m = (sg.from + sg.to) / 2}
						{@const across = gd.axis === 'x'}
						{@const [cx, cy] = across ? [m, sg.at] : [sg.at, m]}
						{@const pw = pillW(gd.size)}
						{@const ph = PILL_H * u}
						{#if across}
							<line x1={sg.from} y1={sg.at} x2={sg.to} y2={sg.at} />
							<line x1={sg.from} y1={sg.at - 3.5 * u} x2={sg.from} y2={sg.at + 3.5 * u} />
							<line x1={sg.to} y1={sg.at - 3.5 * u} x2={sg.to} y2={sg.at + 3.5 * u} />
						{:else}
							<line x1={sg.at} y1={sg.from} x2={sg.at} y2={sg.to} />
							<line x1={sg.at - 3.5 * u} y1={sg.from} x2={sg.at + 3.5 * u} y2={sg.from} />
							<line x1={sg.at - 3.5 * u} y1={sg.to} x2={sg.at + 3.5 * u} y2={sg.to} />
						{/if}
						{#if !(editable && measureEdit?.binId === binId && measureEdit.side === side)}
							<g class="size" class:editable data-role={editable ? 'divider-measure' : undefined} data-side={side} use:tip={() => (editable ? { title: 'Type a size' } : null)}>
								<rect x={cx - pw / 2} y={cy - ph / 2} width={pw} height={ph} rx={4 * u} />
								<text x={cx} y={cy} text-anchor="middle" dominant-baseline="central" font-size={PILL_FONT * u}>{sizeText(gd.size)}</text>
							</g>
						{/if}
					{/if}
				{/each}
			</g>
		{/snippet}

		<!-- A picked label's distances, as a divider's sizes: click one to type it. -->
		{#snippet labelSizes(list: Guide[], box: Box)}
			<g class="sizes">
				{#each list as gd, k (k)}
					{#if gd.type === 'gap'}
						{@const sg = gd.segments[0]}
						{@const across = gd.axis === 'x'}
						{@const [cx, cy] = labelPillAt(gd, box)}
						{@const pw = pillW(gd.size)}
						{@const ph = PILL_H * u}
						{#if across}
							<line x1={sg.from} y1={sg.at} x2={sg.to} y2={sg.at} />
							<line x1={sg.from} y1={sg.at - 3.5 * u} x2={sg.from} y2={sg.at + 3.5 * u} />
							<line x1={sg.to} y1={sg.at - 3.5 * u} x2={sg.to} y2={sg.at + 3.5 * u} />
						{:else}
							<line x1={sg.at} y1={sg.from} x2={sg.at} y2={sg.to} />
							<line x1={sg.at - 3.5 * u} y1={sg.from} x2={sg.at + 3.5 * u} y2={sg.from} />
							<line x1={sg.at - 3.5 * u} y1={sg.to} x2={sg.at + 3.5 * u} y2={sg.to} />
						{/if}
						{#if labelEdit?.index !== k}
							<g class="size editable" data-role="label-measure" data-index={k} use:tip={() => ({ title: 'Type a distance' })}>
								<rect x={cx - pw / 2} y={cy - ph / 2} width={pw} height={ph} rx={4 * u} />
								<text x={cx} y={cy} text-anchor="middle" dominant-baseline="central" font-size={PILL_FONT * u}>{sizeText(gd.size)}</text>
							</g>
						{/if}
					{/if}
				{/each}
			</g>
		{/snippet}

		<!-- Smart guides: alignment lines, and spacing measured between ticks. -->
		{#snippet guideMarks(list: Guide[], label: (mm: number) => string)}
			<g class="guides">
				{#each list as gd, gi (gi)}
					{#if gd.type === 'line'}
						{#if gd.axis === 'x'}
							<line x1={gd.at} y1={gd.from} x2={gd.at} y2={gd.to} />
						{:else}
							<line x1={gd.from} y1={gd.at} x2={gd.to} y2={gd.at} />
						{/if}
					{:else}
						{#each gd.segments as sgm, si (si)}
							{@const m = (sgm.from + sgm.to) / 2}
							{#if gd.axis === 'x'}
								<line class="gap" x1={sgm.from} y1={sgm.at} x2={sgm.to} y2={sgm.at} />
								<line class="tick" x1={sgm.from} y1={sgm.at - 4 * u} x2={sgm.from} y2={sgm.at + 4 * u} />
								<line class="tick" x1={sgm.to} y1={sgm.at - 4 * u} x2={sgm.to} y2={sgm.at + 4 * u} />
								<text x={m} y={sgm.at - 6 * u} text-anchor="middle" font-size={11 * u}>{label(gd.size)}</text>
							{:else}
								<line class="gap" x1={sgm.at} y1={sgm.from} x2={sgm.at} y2={sgm.to} />
								<line class="tick" x1={sgm.at - 4 * u} y1={sgm.from} x2={sgm.at + 4 * u} y2={sgm.from} />
								<line class="tick" x1={sgm.at - 4 * u} y1={sgm.to} x2={sgm.at + 4 * u} y2={sgm.to} />
								<text x={sgm.at + 6 * u} y={m} dominant-baseline="middle" font-size={11 * u}>{label(gd.size)}</text>
							{/if}
						{/each}
					{/if}
				{/each}
			</g>
		{/snippet}

		{#each drawers as { dr, grid: g, invalid, layer, bins, below, topped, seats: seatCells } (dr.id)}
			{@const isActive = dr.id === active.id}
			{@const selectedDrawer = isActive && editor.drawerSelected}
			{@const lt = isActive && layered ? layerTabs(dr, editor.layers) : null}
			<g
				transform="translate({dr.x} {dr.y})"
				data-drawer={dr.id}
				class="drawer-group"
				class:active={isActive}
				class:selected={selectedDrawer || editor.canvasPicks.includes(dr.id)}
			>
				<!-- Name tab (drag to move, double-click to rename) and width, above the drawer -->
				<!-- Hidden (but still measured) while it's being renamed: the input hugs the new name, so it doesn't cover the old one. -->
				<text
					class="tab"
					data-role="drawer-tab"
					data-onboard="drawer-tab"
					x="0"
					y={-8 * u}
					font-size={12 * u}
					style:visibility={editing?.drawerId === dr.id && editing.field === 'name' ? 'hidden' : null}
				>
					<title>Drag to move · double-click to rename</title>{dr.name}
				</text>
				<!-- The sizes: click one to type a new one. Each sits on a wider target than its digits, so a
				     click a little off still lands. -->
				{#if !(editing?.drawerId === dr.id && editing.field === 'width')}
					<rect class="dim-hit" data-role="dim" data-axis="width" x={dr.drawer.width / 2 - 50 * u} y={dr.drawer.depth + 4 * u} width={100 * u} height={20 * u} />
					<text class="dim" data-role="dim" data-axis="width" x={dr.drawer.width / 2} y={dr.drawer.depth + 18 * u} text-anchor="middle" font-size={11 * u}>
						<title>Click to change the width</title>{dr.drawer.width} mm
					</text>
				{/if}
				{#if !(editing?.drawerId === dr.id && editing.field === 'depth')}
					<rect
						class="dim-hit"
						data-role="dim"
						data-axis="depth"
						x={-58 * u}
						y={dr.drawer.depth / 2 - 14 * u}
						width={100 * u}
						height={20 * u}
						transform="rotate(-90 {-8 * u} {dr.drawer.depth / 2})"
					/>
					<text
						class="dim"
						data-role="dim"
						data-axis="depth"
						x={-8 * u}
						y={dr.drawer.depth / 2}
						text-anchor="middle"
						font-size={11 * u}
						transform="rotate(-90 {-8 * u} {dr.drawer.depth / 2})"
					>
						<title>Click to change the depth</title>{dr.drawer.depth} mm
					</text>
				{/if}

				<rect class="drawer" data-role="drawer-body" x="0" y="0" width={dr.drawer.width} height={dr.drawer.depth} rx="2" />
				{#if lt}
					<!-- How far up the open tab stands: it lowers into the edge while the name's typed. -->
					{@const rise = 1 - tabTucked(editor.layer - 1, lt.tabs.length)}
					<!-- The layers as tabs: the open one is the drawer's face carried up in a notch that
					     slides to whichever is clicked; the others are just their names, a fine line between
					     two closed ones. -->
					<g class="layer-tabs" role="radiogroup" aria-label="Layer" transition:fade={{ duration: 160 }}>
						<!-- While the name's typed they go into the edge: the open one's outline flattens into it, the
						     others fold down onto it, one after another. -->
						<!-- 2 mm in from each end: the drawer's rounded corners. -->
						<path class="notch-face" d={tabPath(lt.x0 + (notch.current - 1) * lt.w, lt.w, lt.h, lt.k, true, rise, 2, dr.drawer.width - 2)} />
						<path class="notch-edge" d={tabPath(lt.x0 + (notch.current - 1) * lt.w, lt.w, lt.h, lt.k, false, rise, 2, dr.drawer.width - 2)} />
						{#each lt.tabs as t, i (t.layer)}
							{@const open = t.layer === editor.layer}
							<g transform="scale(1 {Math.max(0.001, 1 - tabTucked(i, lt.tabs.length))})">
								{#if i > 0}
									<line
										class="tab-divider"
										class:hidden={open || t.layer - 1 === editor.layer}
										x1={t.x}
										x2={t.x}
										y1={-lt.h * 0.72}
										y2={-lt.h * 0.28}
									/>
								{/if}
								<g
									class="layer-tab"
									class:open
									data-layer={t.layer}
									role="radio"
									aria-checked={open}
									aria-label={t.layer === 1 ? 'Layer 1, the floor' : `Layer ${t.layer}`}
									tabindex="0"
									onkeydown={(e) => {
										if (e.key !== 'Enter' && e.key !== ' ') return;
										e.preventDefault();
										editor.setLayer(t.layer);
									}}
								>
									<title>{t.layer === 1 ? 'The floor' : `Layer ${t.layer}: bins standing on the layer below`}</title>
									<rect x={t.x} y={-lt.h} width={lt.w} height={lt.h} rx={TABS.r * lt.k} />
									<text x={t.x + lt.w / 2} y={-lt.h / 2} text-anchor="middle" dominant-baseline="central" font-size={5.2 * lt.k}>{t.label}</text>
								</g>
							</g>
						{/each}
					</g>
				{/if}
				<!-- A wide, invisible edge to grab the drawer by -->
				<rect
					class="edge-hit"
					data-role="drawer-edge"
					x="0"
					y="0"
					width={dr.drawer.width}
					height={dr.drawer.depth}
					rx="2"
					stroke-width={12 * u}
				/>

				<g transform="translate({g.offsetX} {g.offsetY})">
					<rect data-role="cells" width={g.cols * GRID} height={g.rows * GRID} fill={layer > 1 ? 'url(#hatch)' : 'url(#cell)'} />
					{#if layer > 1}
						<!-- The layer below, as a guide, and the cells on its lipped tops where bins can stand. -->
						<!-- A faint bin without a lip is nothing to stand on: click it to go down to it. A lipped
						     one's free top is where bins are drawn, so it takes clicks for that instead. -->
						{#each below as b (b.id)}
							<rect
								class="below"
								class:pick={!b.lip}
								data-role={b.lip ? undefined : 'below'}
								data-below={b.id}
								x={b.x * GRID + BIN_CLEARANCE / 2}
								y={b.y * GRID + BIN_CLEARANCE / 2}
								width={b.w * GRID - BIN_CLEARANCE}
								height={b.d * GRID - BIN_CLEARANCE}
								rx={BIN_RADIUS}
							>
								{#if !b.lip}<title>On layer {layer - 1} · click to go down to it</title>{/if}
							</rect>
						{/each}
						{#each seatCells as [x, y] (x + ',' + y)}
							<rect class="seat" x={x * GRID + 3} y={y * GRID + 3} width={GRID - 6} height={GRID - 6} rx="2.5" />
						{/each}
					{/if}

					{#each bins as bin (bin.id)}
						<!-- Like Figma: selecting a cutout selects only it, not the bin around it. -->
						{@const selected = isActive && bin.id === editor.selectedBinId && !editor.selectedCutoutId && !editor.cutoutPicks.length}
						<!-- A divider picked: only it lights up, the bin around it looks as it does unselected. -->
						{@const lit = selected && !editor.selectedDividers.length}
						{@const W = bin.w * GRID}
						{@const D = bin.d * GRID}
						{@const cutouts = bin.style === 'solid' ? bin.cutouts : []}
						{@const fs = Math.min(12 * u, 7.5)}
						<!-- The grid size, then in mm: the room inside × the height (a solid bin: just its height),
						     with how many compartments when it's divided. -->
						{@const inside = bin.style === 'hollow' ? insideSize(bin) : null}
						{@const parts = (bin.dividersX + 1) * (bin.dividersY + 1)}
						{@const heightLine = `${bodyHeight(bin)} mm`}
						<!-- Dividers laid out by hand: the room inside the whole bin (each compartment's shows when it's selected). -->
						{@const whole = bin.style === 'hollow' && !evenGrid(bin) ? insideSize({ ...bin, dividersX: 0, dividersY: 0 }) : null}
						{@const mmLine = whole ? `${whole[0]}×${whole[1]}×${bodyHeight(bin)}` : inside ? `${parts > 1 ? `${parts} × ` : ''}${inside[0]}×${inside[1]}×${bodyHeight(bin)}` : heightLine}
						<!-- Rounder corners curve further in: move the label in with them, so its tag stays inside the bin. -->
						{@const inset = Math.max(0, bodyCornerRadius(bin, dr.corners) - BIN_RADIUS) * (1 - Math.SQRT1_2)}
						{@const toppedWith = topped.get(bin.id)}
						<!-- The stacked badge sits in the other corner: leave it room. -->
						{@const badge = toppedWith ? fs * 1.7 + 3 * u : 0}
						<!-- Just the height where a narrow bin hasn't room for the mm. -->
						{@const fits = (lines: string[]) =>
							Math.max(...lines.map((l) => l.length)) * fs * 0.62 + fs * 0.9 <= W - BIN_CLEARANCE - 8 * u - inset - badge &&
							fs * (0.5 + 1.2 * lines.length) <= D * 0.55}
						{@const labelLines = [`${bin.w}×${bin.d}`, fits([`${bin.w}×${bin.d}`, mmLine]) ? mmLine : heightLine]}
						{@const tagH = fs * (0.5 + 1.2 * labelLines.length)}
						{@const tagTop = D - inset - 3 - 4 * u - tagH}
						{@const tagX = inset + 3 + 4 * u}
						{@const tagBox = { x0: tagX, y0: tagTop, x1: tagX + Math.max(...labelLines.map((l) => l.length)) * fs * 0.62 + fs * 0.9, y1: tagTop + tagH }}
						{@const lp = labelPlace(bin)}
						<!-- A copy being dragged out, still over its original: faint, as it won't be made if let go there. -->
						{@const homeless = isActive && overOriginal(bin)}
						<g
							transform="translate({bin.x * GRID} {bin.y * GRID})"
							data-bin={bin.id}
							class="bin"
							class:selected={lit || (isActive && editor.binPicks.includes(bin.id))}
							class:solid={bin.style === 'solid'}
							class:invalid={invalid.has(bin.id)}
							class:homeless
							class:editing={isActive && bin.id === outlineEdit.binId}
							class:drop-ok={drag?.kind === 'cutout' && drag.over?.binId === bin.id && drag.over.ok}
							class:drop-bad={drag?.kind === 'cutout' && drag.over?.binId === bin.id && !drag.over.ok}
						>
							<rect
								data-role="bin"
								x={BIN_CLEARANCE / 2}
								y={BIN_CLEARANCE / 2}
								width={W - BIN_CLEARANCE}
								height={D - BIN_CLEARANCE}
								rx={bodyCornerRadius(bin, dr.corners)}
								class="body"
							/>
							{#if bin.style === 'hollow'}
								{@const walls = wallsOf(bin)}
								{@const picks = selected ? editor.selectedDividers : []}
								{@const chosen = picks.map((pk) => ({ pk, w: walls[wallAt(walls, pk)] })).filter((c) => c.w)}
								{@const hovered = selected && hoverWall?.binId === bin.id && !drag ? hoverWall : null}
								{@const reach = wallReach(lit)}
								<g clip-path="url(#pockets-{bin.id})">
									{#each walls as w, i (i)}
										{@const on = hovered && w.axis === hovered.axis && Math.abs(w.at - hovered.at) < 0.01 && Math.abs(w.from - hovered.from) < 0.01}
										{@render wallRect(bin, w, on ? 'divider hovered' : 'divider', chosen.some((c) => c.w === w), reach)}
									{/each}
									{#each chosen as { pk, w }, k (k)}
										{@const piece = pk.whole ? [w.from, w.to] : pieceOf(walls, w, pk.along)}
										{@render pickedRect(bin, { ...w, from: piece[0], to: piece[1] }, reach)}
									{/each}
									<!-- The joins: a bolder stub on each arm, from the join (or the outline) a little way along;
									     in the selected bin, also at each end of where a line could carry on, as a hint. -->
									{#each selected ? [...joints(bin), ...gapJoints(bin)] : joints(bin) as j, i (i)}
										{#each j.arms as a, k (k)}
											{@const back = a.wall ? reach : jointW / 2}
											{@const len = Math.min(jointL, a.len / 2)}
											{@const [x0, x1] = [j.x - a.dx * back, j.x + a.dx * len].sort((p, q) => p - q)}
											{@const [y0, y1] = [j.y - a.dy * back, j.y + a.dy * len].sort((p, q) => p - q)}
											<rect
												class="divider joint"
												x={INSIDE + (a.dx ? x0 : j.x - jointW / 2)}
												y={INSIDE + (a.dy ? y0 : j.y - jointW / 2)}
												width={a.dx ? x1 - x0 : jointW}
												height={a.dy ? y1 - y0 : jointW}
											/>
										{/each}
									{/each}
								</g>
							{/if}
							{#if bin.model?.plan}
								<!-- An imported bin: its own walls and pockets, cut across below its rim. -->
								<path class="imported" transform="translate({W / 2} {D / 2})" d={bin.model.plan.map((l) => 'M' + l.map((p) => p.join(',')).join('L')).join('')} />
							{/if}
							{#if bin.lip}
								<!-- The stacking lip's inner edge: a fine line just inside the rim. -->
								{@const inset = BIN_CLEARANCE / 2 + STACKING_LIP.depth}
								<rect class="lip" x={inset} y={inset} width={W - 2 * inset} height={D - 2 * inset} rx={BIN_RADIUS - STACKING_LIP.depth + 0.6} />
							{/if}
							<!-- Pockets are cut only inside the bin, so they're drawn only there (except while editing one). -->
							<clipPath id="pockets-{bin.id}">
								<rect x={BIN_CLEARANCE / 2} y={BIN_CLEARANCE / 2} width={W - BIN_CLEARANCE} height={D - BIN_CLEARANCE} rx={bodyCornerRadius(bin, dr.corners)} />
							</clipPath>
							<g clip-path={isActive && bin.id === outlineEdit.binId ? undefined : `url(#pockets-${bin.id})`}>
							{#each cutouts as c (c.id)}
								{@const active = isActive && (c.id === editor.selectedCutoutId || (bin.id === editor.selectedBinId && editor.cutoutPicks.includes(c.id)))}
								{@const editingThis = active && c.id === outlineEdit.cutoutId && outlineEdit.active}
								{@const named = editingThis ? null : cutoutLabelRow(c, (n, cap) => labelFont.width(n) * (cap / 0.72))}
								<g
									transform="translate({c.x} {c.y}) rotate({c.rotation})"
									class="cutout"
									class:active
									class:editing={editingThis}
									class:leaving={drag?.kind === 'cutout' && drag.over !== null && drag.cutoutId === c.id}
								>
									{#if editingThis}
										<OutlineEditLayer {u} clearance={c.clearance ?? 0} />
									{:else if c.grip && gripped[c.id]}
										<!-- With a finger grip: the pocket as it's cut, grip and tool one outline. -->
										<path data-role="cutout" data-cutout={c.id} d={outlinePath(gripped[c.id].polys)} />
									{:else if c.shape === 'circle'}
										<circle data-role="cutout" data-cutout={c.id} r={c.width / 2} />
									{:else if c.shape === 'outline'}
										{@const d = outlinePath(c.outline ?? [])}
										{@const band = Math.max(0.5, (c.clearance ?? 0) * 2)}
										<!-- The pocket is the tool plus its clearance: a wide stroke. The slightly wider
										     one underneath shows as a 1 px rim around the pocket's real edge. -->
										<path class="rim" {d} style:stroke-width={band + 2 * u} />
										<path data-role="cutout" data-cutout={c.id} class="traced" {d} style:stroke-width={band} />
									{:else}
										<rect
											data-role="cutout"
											data-cutout={c.id}
											x={-c.width / 2}
											y={-c.height / 2}
											width={c.width}
											height={c.height}
											rx={Math.min(c.cornerRadius, c.width / 2, c.height / 2)}
										/>
									{/if}
									{#if named}
										<!-- Its name, on the pocket's floor, as it's engraved: reading along it, up it when it's tall. -->
										<text
											class="cutout-name"
											text-anchor="middle"
											y={named.cap / 2}
											font-size={named.cap / 0.72}
											transform={named.upright ? 'rotate(-90)' : undefined}>{named.name}</text
										>
									{/if}
									{#if active && !editingThis}
										<!-- Selection box, turned with the cutout. Its handles are drawn below, outside the pocket clip. -->
										{@const b = localBounds(c)}
										{@const m = 2 * u}
										<rect class="select-box" x={b.x0 - m} y={b.y0 - m} width={b.x1 - b.x0 + 2 * m} height={b.y1 - b.y0 + 2 * m} />
									{/if}
								</g>
							{/each}
							</g>
							<!-- A selected circle or rectangle resizes like a bin: by the handles on its box, or anywhere
							     along its sides. Just outside a corner (past the handle) turns it instead, like Figma; a
							     traced tool has no handles, so a ring on each corner shows where to turn it. Circles
							     don't turn: it changes nothing. Drawn outside the pocket clip so it all works at the
							     bin's edge too. -->
							{#each cutouts as c (c.id)}
								{#if isActive && c.id === editor.selectedCutoutId && !(outlineEdit.active && c.id === outlineEdit.cutoutId)}
									{@const b = localBounds(c)}
									{@const m = 2 * u}
									{@const [x0, y0, x1, y1] = [b.x0 - m, b.y0 - m, b.x1 + m, b.y1 + m]}
									{@const resizable = c.shape !== 'outline'}
									<g transform="translate({c.x} {c.y}) rotate({c.rotation})">
										{#if c.shape !== 'circle'}
											{#each [[-1, -1], [1, -1], [1, 1], [-1, 1]] as [sx, sy], k (k)}
												{@const x = sx < 0 ? x0 : x1}
												{@const y = sy < 0 ? y0 : y1}
												{@const cursor = rotateCursor(k * 90 - 90 + c.rotation)}
												{@const reach = 16 * u}
												<g class="rotate-corner" class:on={drag?.kind === 'rotate'} data-role="rotate" data-cutout={c.id} style:cursor={cursor}>
													<title>Drag to rotate · Shift for 15° steps</title>
													{#if resizable}
														<!-- The square just past the corner, outside the box. -->
														<rect class="rotate-zone" x={Math.min(x, x + sx * reach)} y={Math.min(y, y + sy * reach)} width={reach} height={reach} />
													{:else}
														<circle class="rotate-zone" cx={x + sx * 7 * u} cy={y + sy * 7 * u} r={10 * u} />
														<circle class="rotate-zone" cx={x} cy={y} r={5 * u} />
														<circle class="rotate-dot" cx={x} cy={y} r={4 * u} />
													{/if}
												</g>
											{/each}
										{/if}
										{#if resizable}
											<!-- The sides: a thin grab strip along each. -->
											{#each [['n', x0, y0, x1, y0], ['e', x1, y0, x1, y1], ['s', x0, y1, x1, y1], ['w', x0, y0, x0, y1]] as const as [edge, ax, ay, bx, by] (edge)}
												<line
													data-role="cutout-handle"
													data-cutout={c.id}
													data-edge={edge}
													class="resize-edge"
													style:cursor={resizeCursor(edge, c.rotation)}
													x1={ax}
													y1={ay}
													x2={bx}
													y2={by}
													stroke-width={8 * u}
												/>
											{/each}
											{#each HANDLES as h (h.edge)}
												<!-- Side handles only where the side is long enough to tell them from the corners. -->
												{#if h.edge.length === 2 || (h.fx === 0.5 ? x1 - x0 : y1 - y0) > 30 * u}
													{@const cx = x0 + h.fx * (x1 - x0)}
													{@const cy = y0 + h.fy * (y1 - y0)}
													<g data-role="cutout-handle" data-cutout={c.id} data-edge={h.edge} style:cursor={resizeCursor(h.edge, c.rotation)}>
														<title>Drag to resize · Alt from the centre{c.shape === 'rect' && h.edge.length === 2 ? ' · Shift keeps proportions' : ''}</title>
														<circle class="handle-zone" {cx} {cy} r={7 * u} />
														<circle class="handle" {cx} {cy} r={4 * u} />
													</g>
												{/if}
											{/each}
										{/if}
									</g>
								{/if}
							{/each}
							<!-- The label, to scale, where it's been put: a blank one's tape, or its icon and name. -->
							{#if lp && bin.blankLabel}
								<rect class="bin-tape" x={lp.box.x0} y={lp.box.y0} width={lp.box.x1 - lp.box.x0} height={lp.box.y1 - lp.box.y0} rx="1" />
							{:else if lp}
								{@const { row, icon, name } = lp}
								{#if icon}
									<svg class="bin-icon" x={lp.box.x0} y={lp.at.y - row.iconSize / 2} width={row.iconSize} height={row.iconSize} viewBox="0 0 24 24">
										<path d={icon.d} stroke-width={Math.max(BIN_LABEL.iconStroke, (BIN_LABEL.iconMinStroke * 24) / row.iconSize)} />
									</svg>
								{/if}
								{#if name}
									<text class="bin-name" x={lp.box.x1 - row.nameWidth} y={lp.at.y + row.cap / 2} font-size={row.cap / 0.72}>{name}</text>
								{/if}
							{/if}
							<!-- Size and height, in the bottom-left corner (the name is engraved along the back), on a
							     small tag that keeps divider lines off it. Not while a tool in it is being shaped:
							     its photo and notes are over the bin then. -->
							{#if !(isActive && outlineEdit.active && bin.id === outlineEdit.binId)}
							<rect
								class="label-tag"
								class:off={!tagsShown}
								x={tagX}
								y={tagTop}
								width={Math.max(...labelLines.map((l) => l.length)) * fs * 0.62 + fs * 0.9}
								height={tagH}
								rx={fs * 0.35}
							/>
							<text
								class="label"
								class:off={!tagsShown}
								x={tagX + fs * 0.45}
								y={tagTop + fs * 0.85}
								text-anchor="start"
								dominant-baseline="middle"
								font-size={fs}
							>
								{#each labelLines as line, k (k)}
									<tspan class:sub={k > 0} x={tagX + fs * 0.45} dy={k === 0 ? 0 : fs * 1.2}>{line}</tspan>
								{/each}
							</text>
							{/if}
							{#if toppedWith}
								<!-- Another bin stands on this one: a stack badge in the corner, opposite the size. Click it to go up to that bin. -->
								{@const s = fs * 1.7}
								{@const bx = W - inset - 4 - 4 * u - s}
								{@const by = D - inset - 4 - 4 * u - s}
								<g class="stacked" data-role="stacked" data-above={toppedWith}>
									<title>A bin is stacked on this one · click to go up to it</title>
									<rect x={bx} y={by} width={s} height={s} rx={fs * 0.35} />
									<svg x={bx + s * 0.15} y={by + s * 0.15} width={s * 0.7} height={s * 0.7} viewBox="0 0 24 24">
										<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
										<path class="under" d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
										<path class="under" d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />
									</svg>
								</g>
							{/if}
							{#if selected && !selectedCarries && bin.style === 'hollow'}
								<!-- The dividers of the selected bin, wall by wall: wide enough to catch. Click one to
								     pick it where clicked (its sizes show there), drag to move it; Delete takes out the
								     piece clicked. -->
								{@const walls = wallsOf(bin)}
								{@const reach = Math.max(DIVIDER, 9 * u)}
								{#each walls as w, i (i)}
									{@const r = wallBox(bin, w)}
									<rect
										data-role="divider"
										data-axis={w.axis}
										data-at={w.at}
										data-from={w.from}
										data-to={w.to}
										class="divider-hit {w.axis}"
										x={w.axis === 'x' ? INSIDE + w.at - reach / 2 : r.x}
										y={w.axis === 'y' ? INSIDE + w.at - reach / 2 : r.y}
										width={w.axis === 'x' ? reach : r.w}
										height={w.axis === 'y' ? reach : r.h}
									/>
								{/each}
								{@const pick = editor.selectedDivider}
								{@const add = drag?.kind === 'divider-add' && drag.binId === bin.id ? drag : !drag && addHover?.binId === bin.id ? addHover : null}
								<!-- The sizes showing: the picked divider's, or a new one's while it's drawn. -->
								{@const oneWay = editor.selectedDividers.every((pk) => pk.axis === pick?.axis)}
								{@const marks = drag?.kind === 'divider-add' && drag.binId === bin.id ? addMarks(bin, { ...drag, run: (drag.base.at + drag.to) / 2 }) : pick && oneWay ? dividerMarks(bin, pick) : []}
								{@const key = walls.length && !drag ? allKey(W, tagBox, inset, lp?.box) : null}
								<!-- The room in each compartment, in its middle (the biggest box that fits, if it isn't one):
								     not where a size or the select-all key would sit on it. -->
								{#if walls.length}
									{@const rfs = 10 * u}
									{@const gp = gapHover?.binId === bin.id && (!drag || drag.kind === 'gap-add') ? gapHover.gap : null}
									<!-- Where a line could carry on, under the pointer: its + sits in the middle, over the room's size. -->
									{@const gm = gp ? INSIDE + (gp.from + gp.to) / 2 : 0}
									{@const [gx, gy] = gp ? (gp.axis === 'x' ? [INSIDE + gp.at, gm] : [gm, INSIDE + gp.at]) : [0, 0]}
									{@const gr = plusR + 4 * keyScale * u}
									{@const taken = [...pillBoxes(marks), tagBox, ...(key ? [{ x0: key.x, x1: key.x + key.s, y0: key.y, y1: key.y + key.s }] : []), ...(gp ? [{ x0: gx - gr, x1: gx + gr, y0: gy - gr, y1: gy + gr }] : [])]}
									{#each compartments(bin) as box, i (i)}
										{@const text = `${Math.floor(box.x1 - box.x0 + 1e-6)}×${Math.floor(box.y1 - box.y0 + 1e-6)}`}
										{@const tw = text.length * rfs * 0.62}
										{@const [cx, cy] = [INSIDE + (box.x0 + box.x1) / 2, INSIDE + (box.y0 + box.y1) / 2]}
										{@const clear = !taken.some((t) => t.x0 < cx + tw / 2 && t.x1 > cx - tw / 2 && t.y0 < cy + rfs && t.y1 > cy - rfs)}
										{#if tw < box.x1 - box.x0 - 4 * u && rfs * 1.6 < box.y1 - box.y0 && clear}
											<text class="room" x={cx} y={cy} text-anchor="middle" dominant-baseline="central" font-size={rfs}>{text}</text>
										{/if}
									{/each}
								{/if}
								<!-- Where a new divider would go, while the + is near or it's being drawn. -->
								{#if add}
									{@const across = add.base.axis === 'y'}
									{@const ok = !!fitNew(bin, across ? 'x' : 'y', add.at, add.base.at, add.to)}
									{@const [gx0, gy0, gx1, gy1] = across ? [add.at, add.base.at, add.at, add.to] : [add.base.at, add.at, add.to, add.at]}
									<line class="divider-ghost" class:bad={!ok} x1={INSIDE + gx0} y1={INSIDE + gy0} x2={INSIDE + gx1} y2={INSIDE + gy1} />
								{/if}
								<!-- The sizes either side: click one (the picked divider's) to type it. -->
								{@render sizeMarks(marks, drag?.kind !== 'divider-add' && !!pick, bin.id)}
								{@render labelHit(bin, lp, isActive)}
								<!-- A capsule just off the line the pointer is near, on its side: a + and a chevron the way the
								     divider would go, the dashed line running on from it. Click it to put it in. -->
								{#if add}
									{@const across = add.base.axis === 'y'}
									{@const outer = add.base.at < 0.01 || add.base.at > insideSpan(bin, add.base.axis) - 0.01}
									{@const edge = INSIDE + add.base.at + add.dir * (outer ? -wallReach(lit) : lineW / 2)}
									<g data-role="divider-add" class="divider-add plus-key" class:held={drag?.kind === 'divider-add'}>
										{@render addCapsule(INSIDE + add.at, edge, add.dir, across)}
									</g>
								{/if}
								<!-- Where a line could carry on, under the pointer: dashed, with a + in its middle. -->
								{#if gapHover?.binId === bin.id && (!drag || drag.kind === 'gap-add')}
									{@const g = gapHover.gap}
									{@const m = INSIDE + (g.from + g.to) / 2}
									{@const [x0, y0, x1, y1] = g.axis === 'x' ? [g.at, g.from, g.at, g.to] : [g.from, g.at, g.to, g.at]}
									<line class="divider-ghost" x1={INSIDE + x0} y1={INSIDE + y0} x2={INSIDE + x1} y2={INSIDE + y1} />
									<g data-role="divider-gap" class="plus-key">
										{@render plusKey(g.axis === 'x' ? INSIDE + g.at : m, g.axis === 'x' ? m : INSIDE + g.at, true)}
									</g>
								{/if}
								<!-- In the top-right corner: pick every divider at once (again: back to the bin). -->
								{#if key}
									{@const all = editor.selectedDividers.length > 0 && editor.selectedDividers.length >= walls.length && editor.selectedDividers.every((pk) => pk.whole)}
									{@const k = key.s / 24}
									<g data-role="divider-all" class="divider-all" class:on={all} use:tip={() => ({ title: all ? 'Back to the bin' : 'Select every divider', keys: all ? undefined : '⌘A' })}>
										<rect x={key.x} y={key.y} width={key.s} height={key.s} rx={key.s * 0.28} />
										<g transform="translate({key.x} {key.y}) scale({k})">
											<rect class="glyph" x="5.5" y="5.5" width="13" height="13" rx="2.5" />
											<path class="glyph" d="M12 5.5v13M5.5 12h13" />
										</g>
									</g>
								{/if}
							{/if}
							{#if lit && !selectedCarries}
								{@const bx = BIN_CLEARANCE / 2}
								{@render frameHandles(bx, bx, W - bx, D - bx, bodyCornerRadius(bin, dr.corners), handlesFor(bin), 'handle')}
							{/if}
							<!-- A selected bin's label can be picked up and moved (a hollow bin's goes over its dividers, under its keys). -->
							{#if bin.style !== 'hollow'}{@render labelHit(bin, lp, isActive)}{/if}
							{#if isActive && guides?.binId === bin.id}
								{@render guideMarks(guides.list, (n) => n.toFixed(1))}
							{/if}
							<!-- A picked label's distances: over everything in the bin, its keys too. -->
							{#if lp && isActive && editor.labelPicked === 'bin' && bin.id === editor.selectedBinId && !outlineEdit.active && !(dragging && drag?.kind === 'label')}
								{@render labelSizes(labelGaps(bin), lp.box)}
							{/if}
						</g>
					{/each}


					{#if isActive && drawRect}
						<rect
							class="preview"
							class:blocked={!drawValid}
							x={drawRect.x * GRID + 0.25}
							y={drawRect.y * GRID + 0.25}
							width={drawRect.w * GRID - 0.5}
							height={drawRect.d * GRID - 0.5}
							rx={BIN_RADIUS}
						/>
					{/if}
				</g>
			</g>
		{/each}
		<!-- Every board, then everything hung on them: a holder reaching across onto the next board shows over it. -->
		{#each ['board', 'holders'] as const as layer (layer)}
			{#each editor.project.pegboards ?? [] as board (board.id)}
				<PegboardShape
					{board}
					{layer}
					boards={editor.project.pegboards}
					active={editor.focus === 'pegboard' && board.id === editor.pegboard?.id}
					selected={(editor.pegboardSelected && board.id === editor.pegboard?.id) || editor.canvasPicks.includes(board.id)}
					selectedHolder={board.id === editor.pegboard?.id ? editor.selectedHolderId : null}
					hidden={holderEdit.active && holderEdit.boardId === board.id && holderEdit.hang ? holderEdit.holderId : null}
					renaming={renaming?.boardId === board.id}
					labelShift={holderLabelShift}
					{u}
				/>
			{/each}
		{/each}
		{#if holderEdit.active}
			<!-- A holder being shaped, on its board where it'll hang. -->
			{@const shaping = editor.pegboardById(holderEdit.boardId ?? '')}
			{#if shaping}
				<g transform="translate({shaping.x} {shaping.y})"><HolderEditLayer {u} /></g>
			{/if}
		{/if}
		{#if editor.pegboard && editor.selectedHolder?.bin && !(dragging && drag?.kind === 'holder') && !holderEdit.active}
			<!-- A selected bin on a pegboard: the same handles as a drawer's bins, to size it on the board. -->
			{@const board = editor.pegboard}
			{@const holder = editor.selectedHolder}
			{@const pb = editor.selectedHolder.bin}
			{@const r = binRect(pb, holder.slot)}
			{@const mid = (r.x0 + r.x1) / 2}
			<!-- Its dividers run from its floor to a little below its rim. -->
			{@const [top, bottom] = [r.y1 - (pb.height - PEG_BIN.dividerDrop), r.y1 - PEG_BIN.floor]}
			{@const adding = pegAdd?.holderId === holder.id && (!drag || drag.kind === 'peg-add')}
			{@const shown = adding ? { ...pb, dividers: pegAdd!.dividers } : pb}
			<g transform="translate({board.x} {board.y})">
				{@render frameHandles(r.x0, r.y0, r.x1, r.y1, PEG_BIN.radius, HANDLES, 'peg-handle')}
				<!-- The room in each compartment, side to side, near its top. -->
				<!-- While a divider's being put in, the rooms it would make. Where "mm" doesn't fit, just the
				     number; where that doesn't either, nothing. -->
				{#if shown.dividers?.length}
					{#each binCompartments(shown) as [a, b], i (i)}
						{@const n = String(Math.floor(b - a + 1e-6))}
						{@const text = b - a > (n.length + 4) * 6.5 * u ? `${n} mm` : b - a > (n.length + 1) * 6.5 * u ? n : ''}
						{#if text}
							<text class="room" x={mid + (a + b) / 2} y={top + 12 * u} text-anchor="middle" font-size={10 * u}>{text}</text>
						{/if}
					{/each}
				{/if}
				<!-- Each divider: pick it (Delete takes it out), or drag it along. -->
				{#each binDividers(pb) as x, i (i)}
					{#if editor.selectedPegDivider === i}
						<line class="peg-divider picked" x1={mid + x} x2={mid + x} y1={top} y2={bottom} />
					{/if}
					<rect class="divider-hit" data-role="peg-divider" data-index={i} x={mid + x - 5 * u} y={top} width={10 * u} height={bottom - top} />
				{/each}
				<!-- Its label, to grab and move about its front; what it lines up with, and how far it is from things, as it moves. -->
				{#if pegLabelPlace(holder)}
					{@const lp = pegLabelPlace(holder)!}
					{@const pad = 1.5}
					<rect
						class="label-hit"
						class:moving={drag?.kind === 'peg-label' && drag.holderId === holder.id && dragging}
						class:picked={editor.labelPick === holder.id}
						data-role="peg-label"
						x={lp.box.x0 - pad}
						y={lp.box.y0 - pad}
						width={lp.box.x1 - lp.box.x0 + 2 * pad}
						height={lp.box.y1 - lp.box.y0 + 2 * pad}
						rx={1.5}
					/>
				{/if}
				{#if editor.labelPicked === 'peg' && !(dragging && drag?.kind === 'peg-label')}
					<g transform="translate({mid + binLabelBounds(pb).x0} {r.y1 - binLabelBounds(pb).y1})">{@render labelSizes(pegLabelGaps(holder), pegLabelBox(holder)!)}</g>
				{/if}
				{#if guides?.binId === holder.id}
					<g transform="translate({mid + binLabelBounds(pb).x0} {r.y1 - binLabelBounds(pb).y1})">{@render guideMarks(guides.list, (n) => n.toFixed(1))}</g>
				{/if}
				<!-- Where a new one would go: dashed, the + in its middle. -->
				{#if adding && pegAdd}
					<line class="divider-ghost" x1={mid + pegAdd.x} x2={mid + pegAdd.x} y1={top} y2={bottom} />
					<g data-role="peg-divider-add" class="divider-add plus-key">
						{@render runsBothWays(mid + pegAdd.x, (top + bottom) / 2)}
					</g>
				{/if}
			</g>
		{/if}
		{#if onboarding.visible}
			<OnboardingCanvas drawer={gettingStarted} grid={gettingStartedGrid} {u} binSelected={!!editor.selectedBin} />
		{/if}
		<!-- A drawer or pegboard being moved: what it lines up with, and the space to its neighbours (whole mm). -->
		{#if (drag?.kind === 'drawer' || drag?.kind === 'pegboard' || drag?.kind === 'group') && drawerGuides?.length}
			{@render guideMarks(drawerGuides, (n) => `${Math.round(n)} mm`)}
		{/if}
		<!-- A cutout being carried to another bin, drawn over everything. -->
		{#if drag?.kind === 'cutout' && drag.over}
			{@const d = drag}
			{@const c = editor.layout.bins.find((b) => b.id === d.binId)?.cutouts.find((x) => x.id === d.cutoutId)}
			{#if c}
				<g class="cutout ghost" class:bad={!d.over?.ok} transform="translate({d.ghost.x} {d.ghost.y}) rotate({c.rotation})">
					{#if c.shape === 'circle'}
						<circle r={c.width / 2} />
					{:else if c.shape === 'outline'}
						<path class="traced" d={outlinePath(c.outline ?? [])} style:stroke-width={Math.max(0.5, (c.clearance ?? 0) * 2)} />
					{:else}
						<rect x={-c.width / 2} y={-c.height / 2} width={c.width} height={c.height} rx={Math.min(c.cornerRadius, c.width / 2, c.height / 2)} />
					{/if}
				</g>
			{/if}
		{/if}
		{#if (drag?.kind === 'marquee' || drag?.kind === 'select') && drag.moved}
			<rect
				class="marquee"
				x={Math.min(drag.start.x, drag.end.x)}
				y={Math.min(drag.start.y, drag.end.y)}
				width={Math.abs(drag.end.x - drag.start.x)}
				height={Math.abs(drag.end.y - drag.start.y)}
			/>
		{/if}
	</svg>
	<Toast />
	<TipLayer />
	{#if onboarding.visible}
		<OnboardingProgress />
	{/if}
	<OnboardingNote />
	<PhotoTips />
	<AboutDialog bind:open={aboutOpen} />
	<WelcomeDialog onstart={frameGuide} />
	<PrivacyDialog bind:open={privacyOpen} />
	{#if drag?.kind === 'rotate'}
		<span class="angle readout" style:left="{drag.at.x + 16}px" style:top="{drag.at.y + 16}px">{Math.round(drag.angle)}°</span>
	{:else if drag?.kind === 'cutout-resize'}
		{@const d = drag}
		{@const c = editor.layout.bins.find((b) => b.id === d.binId)?.cutouts.find((x) => x.id === d.cutoutId)}
		{#if c}
			<span class="angle readout" style:left="{d.at.x + 16}px" style:top="{d.at.y + 16}px">
				{c.shape === 'circle' ? `⌀ ${c.width} mm` : `${c.width} × ${c.height} mm`}
			</span>
		{/if}
	{/if}

	{#if editing}
		{@const dr = editor.drawerById(editing.drawerId)}
		{#if dr}
			{@const at = editPosition(dr, editing.field)}
			<input
				class="inline-edit readout"
				class:name={editing.field === 'name'}
				class:centre={editing.field === 'width'}
				class:mid={editing.field === 'depth'}
				style:left="{at.x}px"
				style:top="{at.y}px"
				aria-label={editing.field === 'name' ? 'Drawer name' : `Drawer ${editing.field} in mm`}
				inputmode={editing.field === 'name' ? 'text' : 'decimal'}
				bind:value={() => editing?.value ?? '', (v) => editing && (editing.value = v)}
				onkeydown={oneditkey}
				onblur={commitEdit}
				{@attach focusInput}
				{@attach editing.field === 'name' && hugText}
			/>
		{/if}
	{/if}
	{#if renaming}
		{@const board = editor.pegboardById(renaming.boardId)}
		{#if board}
			{@const at = toScreen(board.x, board.y - 10 * u)}
			<input
				class="inline-edit name"
				style:left="{at.x}px"
				style:top="{at.y}px"
				aria-label="Pegboard name"
				bind:value={() => renaming?.value ?? '', (v) => renaming && (renaming.value = v)}
				onkeydown={onrenamekey}
				onblur={commitRename}
				{@attach focusInput}
				{@attach hugText}
			/>
		{/if}
	{/if}

	{#if measureEdit}
		{@const mb = editor.layout.bins.find((b) => b.id === measureEdit?.binId)}
		{@const at = mb ? measurePosition(mb, measureEdit.side) : null}
		{#if at}
			<input
				class="size-edit readout"
				style:left="{at.x}px"
				style:top="{at.y}px"
				style:width="{Math.max(3, (measureEdit.value ?? '').length + 1)}ch"
				aria-label="Room {editor.selectedDivider?.axis === 'x' ? (measureEdit.side === 'before' ? 'left of' : 'right of') : measureEdit.side === 'before' ? 'above' : 'below'} the divider, in mm"
				inputmode="decimal"
				bind:value={() => measureEdit?.value ?? '', (v) => measureEdit && (measureEdit.value = v)}
				onkeydown={onmeasurekey}
				onblur={commitMeasure}
				{@attach focusInput}
			/>
		{/if}
	{/if}
	{#if labelEdit}
		{@const at = labelMeasurePosition(labelEdit.index)}
		{#if at}
			<input
				class="size-edit readout"
				style:left="{at.x}px"
				style:top="{at.y}px"
				style:width="{Math.max(3, (labelEdit.value ?? '').length + 1)}ch"
				aria-label="Distance from the label, in mm"
				inputmode="decimal"
				bind:value={() => labelEdit?.value ?? '', (v) => labelEdit && (labelEdit.value = v)}
				onkeydown={onlabelmeasurekey}
				onblur={commitLabelMeasure}
				{@attach focusInput}
			/>
		{/if}
	{/if}
	{#if card && slot}
		<div
			class="card-slot"
			class:hidden={cardHidden}
			style:left="{slot.x}px"
			style:top="{slot.y}px"
			style:max-height="{slot.maxH}px"
			bind:clientHeight={cardH}
		>
			{#key card.id}
				{#if card.kind === 'holder-edit'}
					<HolderEditCard />
				{:else if card.kind === 'holder' && editor.pegboard && editor.selectedHolder}
					<HolderCard board={editor.pegboard} bind:holder={() => editor.selectedHolder!, kept} />
				{:else if card.kind === 'pegboard' && editor.pegboard}
					<PegboardCard bind:board={() => editor.pegboard!, kept} />
				{:else if card.kind === 'drawer'}
					<DrawerCard bind:drawer={() => active, kept} />
				{:else if card.kind === 'bin' && editor.selectedBin?.model}
					<ImportedBinCard bin={editor.selectedBin} model={editor.selectedBin.model} />
				{:else if card.kind === 'bin' && editor.selectedBin}
					<BinCard bind:bin={() => editor.selectedBin!, kept} />
				{:else if card.kind === 'cutouts' && editor.selectedBin}
					<CutoutsCard bin={editor.selectedBin} />
				{:else if editor.selectedBin && selectedCutout}
					<CutoutCard bin={editor.selectedBin} bind:cutout={() => selectedCutout!, kept} />
				{/if}
			{/key}
		</div>
	{/if}

	<!-- The screen's title, printed in its corner (the 3D screen has the drawer's name). -->
	<div class="title" aria-hidden="true">
		<span class="name">Plan</span>
		<span class="specs">
			<span class="led"></span>
			{editor.project.drawers.length}
			{editor.project.drawers.length === 1 ? 'drawer' : 'drawers'}
		</span>
	</div>

	<!-- One floating toolbar, centred along the bottom of the canvas: a moulded strip of
	     key clusters, like the controls on a bench instrument. -->
	<div class="toolbar" class:compact class:tight role="toolbar" aria-label="Canvas">
		<!-- This file: the maker's mark, moulded into the strip, opens the app menu (Open is in
		     there, or drop a file on the canvas); beside it, the key that downloads it. A dot on the
		     key means there are changes since the last download. -->
		<div class="file">
			<MakerMenu
				onopen={() => fileInput.click()}
				onsave={saveLayout}
				onabout={() => (aboutOpen = true)}
				onprivacy={() => (privacyOpen = true)}
				ongettingstarted={() => (onboarding.show(), frameGuide())}
				compact={tight}
			/>
			<div class="keys">
				<button
					class="download"
					data-onboard="save"
					onclick={saveLayout}
					aria-label={editor.unsaved ? `Download ${fileName}, changed since your last download` : `Download ${fileName}`}
					use:tip={() => ({
						title: `Download ${fileName}`,
						body: 'The layout and its tool photos in one file. Open it anywhere, or drop it on the canvas.',
						keys: '⌘S',
						art: 'download',
						note: editor.unsaved ? 'Changed since your last download' : undefined
					})}
				>
					<Icon name="download" />
					{#if editor.unsaved}<span class="unsaved" transition:scale={{ duration: 160 }}></span>{/if}
				</button>
			</div>
		</div>
		<div class="cluster">
			<div class="keys">
				<button onclick={() => editor.undo()} disabled={!editor.canUndo} aria-label="Undo" use:tip={() => ({ title: 'Undo', keys: '⌘Z' })}><Icon name="undo" /></button>
				<button onclick={() => editor.redo()} disabled={!editor.canRedo} aria-label="Redo" use:tip={() => ({ title: 'Redo', keys: '⇧⌘Z' })}><Icon name="redo" /></button>
			</div>
		</div>
		<div class="cluster">
			<!-- One Add key; its menu offers a drawer or a pegboard (D, P add them straight away). -->
			<AddMenu
				items={[
					{ icon: 'drawer', label: 'Drawer', key: 'D', action: addDrawer },
					{ icon: 'pegboard', label: 'Pegboard', key: 'P', action: addPegboard }
				]}
			>
				{#snippet trigger({ open, toggle })}
					<div class="keys">
						<button
							class:open
							onclick={toggle}
							aria-haspopup="menu"
							aria-expanded={open}
							aria-label="Add a drawer or pegboard"
							use:tip={() =>
								open ? null : { title: 'Add a drawer or pegboard', body: 'Another drawer, with its own baseplate and bins, or an IKEA Skådis pegboard for holders.', keys: 'D · P' }}
						>
							<Icon name="plus" />
						</button>
					</div>
				{/snippet}
			</AddMenu>
		</div>
		<div class="cluster fit">
			<div class="keys">
				<!-- One key: the figure in its display window, and a click fits everything in view.
				     Zooming itself is a pinch, ⌘-scroll or ⌘+/⌘−. -->
				<button
					class="zoom"
					onclick={fitAll}
					aria-label="Zoom {Math.round(cam.zoom * 100)}%. Fit all drawers in view"
					use:tip={() => ({ title: 'Fit all drawers', body: 'Brings every drawer into view. To zoom, pinch or ⌘‑scroll.', keys: '⇧1', art: 'fit' })}
				>
					<Icon name="frame" /><span class="display readout">{Math.round(cam.zoom * 100)}%</span>
				</button>
			</div>
		</div>
		<!-- Set apart: the way out. -->
		<div class="out">
			<PrintPanel />
		</div>
		<input bind:this={fileInput} type="file" accept=".binto,.json,application/json" hidden onchange={openPicked} />
	</div>
</div>

<style>
	.wrap {
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}
	/* A file held over the canvas: an inset ring says it can be dropped here to open. */
	.wrap.dropping::after {
		content: '';
		position: absolute;
		inset: 8px;
		border: 2px dashed var(--accent);
		border-radius: 16px;
		pointer-events: none;
	}
	.editor {
		width: 100%;
		height: 100%;
		display: block;
		touch-action: none;
		user-select: none;
		cursor: default;
	}
	.editor.space,
	.editor.space * {
		cursor: grab;
	}
	.editor.panning,
	.editor.panning * {
		cursor: grabbing;
	}
	.drawer {
		fill: var(--drawer);
		stroke: var(--drawer-stroke);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	.drawer-group.selected .drawer {
		stroke: var(--accent);
		stroke-width: 2;
	}
	.edge-hit {
		fill: none;
		stroke: transparent;
		pointer-events: stroke;
		cursor: move;
	}
	[data-role='cells'] {
		cursor: crosshair;
	}
	.cell {
		fill: var(--cell);
	}
	.hatch {
		stroke: color-mix(in srgb, var(--screen-text) 14%, transparent);
		stroke-width: 0.6;
	}
	/* A shade below the bin's face, so the pocket reads as sunk into it. */
	.pocket-ground {
		fill: color-mix(in srgb, black 5%, var(--bin-solid));
	}
	.pocket-hatch {
		stroke: color-mix(in srgb, var(--screen-text) 30%, transparent);
		stroke-width: 0.9;
	}
	/* The layer below, faint, and where bins can stand on it. */
	.below {
		fill: color-mix(in srgb, var(--bin) 55%, transparent);
		stroke: color-mix(in srgb, var(--bin-stroke) 30%, transparent);
		stroke-width: 0.5;
		pointer-events: none;
	}
	.below.pick {
		pointer-events: auto;
		cursor: pointer;
	}
	.below.pick:hover {
		fill: color-mix(in srgb, var(--bin) 85%, transparent);
		stroke: color-mix(in srgb, var(--bin-stroke) 60%, transparent);
	}
	.seat {
		fill: color-mix(in srgb, var(--accent) 14%, var(--cell));
		stroke: color-mix(in srgb, var(--accent) 45%, transparent);
		stroke-width: 0.4;
		stroke-dasharray: 1.5 1;
		pointer-events: none;
	}
	/* A bin with another stacked on it: the layers glyph on a tag like the size's. */
	.stacked {
		cursor: pointer;
	}
	.stacked rect {
		fill: color-mix(in srgb, var(--accent) 16%, var(--bin));
	}
	.stacked path {
		fill: color-mix(in srgb, var(--accent) 35%, transparent);
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.stacked path.under {
		fill: none;
	}
	.stacked:hover rect {
		fill: color-mix(in srgb, var(--accent) 28%, var(--bin));
	}
	/* Layer tabs: the open one is the drawer's own face carried up in a notch, the rest just names
	   on the canvas, a fine line between two closed ones. */
	.notch-face {
		fill: var(--drawer);
		pointer-events: none;
	}
	.notch-edge {
		fill: none;
		stroke: var(--drawer-stroke);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.drawer-group.selected .notch-edge {
		stroke: var(--accent);
		stroke-width: 2;
	}
	.tab-divider {
		stroke: var(--drawer-stroke);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
		transition: opacity 0.2s;
	}
	.tab-divider.hidden {
		opacity: 0;
	}
	.layer-tab {
		cursor: pointer;
		outline: none;
	}
	/* Only there to be clicked, or to show focus. */
	.layer-tab rect {
		fill: transparent;
		stroke: none;
	}
	.layer-tab:focus-visible rect {
		stroke: var(--accent);
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
	}
	.layer-tab text {
		fill: var(--screen-muted);
		font-family: var(--font-mono);
		pointer-events: none;
		transition: fill 0.2s;
	}
	.layer-tab:not(.open):hover text {
		fill: var(--screen-text);
	}
	.layer-tab.open text {
		fill: var(--accent);
		font-weight: 600;
	}
	.tab {
		fill: var(--screen-text);
		font-family: var(--font-sans);
		font-weight: 500;
		cursor: move;
	}
	.drawer-group:not(.active) .tab {
		fill: var(--screen-muted);
	}
	.drawer-group.selected .tab {
		fill: var(--accent);
	}
	.dim {
		fill: var(--screen-muted);
		font-family: var(--font-mono);
		cursor: text;
	}
	/* Moving a drawer: its spacing reads clearer without the size labels in the way. */
	.moving-drawer .dim,
	.moving-drawer :global(.pegboard .dim) {
		visibility: hidden;
	}
	.dim:hover,
	.dim-hit:hover + .dim {
		fill: var(--screen-text);
	}
	.dim-hit {
		fill: transparent;
		cursor: text;
	}
	/* Its face's colour, for what's drawn solid on it (its label). */
	.bin {
		--face: var(--bin);
	}
	.bin.solid {
		--face: var(--bin-solid);
	}
	.bin.invalid {
		--face: var(--danger-soft);
	}
	.bin .body {
		fill: var(--bin);
		stroke: var(--bin-stroke);
		stroke-width: min(0.8, calc(var(--u) * 1.25));
		cursor: grab;
	}
	.dragging .bin .body {
		cursor: grabbing;
	}
	.bin.solid .body {
		fill: var(--bin-solid);
	}
	/* Zoomed right in, the outline stays a line on screen rather than a band (as does the bin's own). */
	.bin.selected .body {
		stroke: var(--accent);
		stroke-width: min(1.6, calc(var(--u) * 2.5));
	}
	/* Carrying a cutout over another bin: orange if it can go in, red if not (hollow). */
	.bin.drop-ok .body {
		stroke: var(--accent);
		stroke-width: 2;
	}
	.bin.drop-bad .body {
		stroke: var(--danger);
		stroke-width: 2;
	}
	.cutout.leaving {
		opacity: 0.35;
	}
	.cutout.ghost {
		opacity: 0.85;
		pointer-events: none;
	}
	.cutout.ghost.bad {
		opacity: 0.5;
	}
	.bin.invalid .body {
		fill: var(--danger-soft);
		stroke: var(--danger);
	}
	.divider {
		fill: var(--divider);
		pointer-events: none;
	}
	.bin-icon {
		/* Its strokes reach the edges of its box: drawn whole, not trimmed there. */
		overflow: visible;
		fill: none;
		stroke: color-mix(in srgb, var(--screen-text) 55%, var(--face));
		stroke-linecap: round;
		stroke-linejoin: round;
		pointer-events: none;
	}
	/* Where a blank label's tape goes: a faint dashed outline. */
	.bin-tape {
		fill: color-mix(in srgb, var(--screen-text) 6%, transparent);
		stroke: color-mix(in srgb, var(--screen-text) 35%, transparent);
		stroke-width: 0.4;
		stroke-dasharray: 1.2 1;
		pointer-events: none;
	}
	/* The engraved name: darker than the bin, in the label font (Geist, as engraved). */
	/* A selected bin's label: grab it to move it; outlined in the accent on hover and while it moves. */
	/* A copy with nowhere to land yet: faint, as it won't be made if let go. */
	.bin.homeless {
		opacity: 0.55;
	}
	.label-hit {
		fill: transparent;
		stroke: transparent;
		stroke-width: 1.5px;
		vector-effect: non-scaling-stroke;
		cursor: move;
	}
	.label-hit:hover,
	.label-hit.moving,
	.label-hit.picked {
		stroke: var(--accent);
	}
	.label-hit.clash {
		fill: var(--danger-soft);
		stroke: var(--danger);
	}
	/* Solid, in the face's tone: dividers under it don't show through the letters. */
	.cutout-name {
		font-family: var(--font-sans);
		font-weight: 600;
		fill: color-mix(in srgb, var(--screen-text) 55%, var(--face));
		pointer-events: none;
	}
	.bin-name {
		font-family: var(--font-sans);
		font-weight: 600;
		fill: color-mix(in srgb, var(--screen-text) 55%, var(--face));
		pointer-events: none;
	}
	.imported {
		fill: none;
		stroke: var(--divider);
		stroke-width: 0.6;
		stroke-linejoin: round;
		pointer-events: none;
	}
	.lip {
		fill: none;
		stroke: var(--divider);
		stroke-width: 0.5;
		stroke-opacity: 0.7;
		pointer-events: none;
	}
	/* Pockets: hatched where the tool goes (as on a pegboard), with a crisp edge. */
	.cutout :is(rect, circle, path) {
		fill: url(#pocket-hatch);
		stroke: var(--cutout-rim);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
		cursor: move;
	}
	.cutout :is(.traced, .rim) {
		stroke-linejoin: round;
		vector-effect: none;
	}
	/* The traced pocket's stroke is its clearance, so it's hatched too (over the rim, which
	   shows as the edge just outside it). */
	.cutout .traced {
		stroke: url(#pocket-hatch);
	}
	.cutout .rim {
		fill: var(--cutout-rim);
		stroke: var(--cutout-rim);
		pointer-events: none;
	}
	/* Editing a traced outline: everything but that tool steps back. */
	.outline-editing .drawer-group:not(.active),
	.outline-editing .bin:not(.editing),
	.outline-editing .bin.editing .cutout:not(.editing) {
		opacity: 0.35;
	}
	.cutout .select-box {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.25;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.label {
		font-family: var(--font-mono);
		font-weight: 500;
		fill: var(--screen-text);
		pointer-events: none;
	}
	.bin.selected .label {
		fill: var(--accent);
	}
	/* The grid size stands out; the mm under it is quieter. */
	.label tspan:not(.sub) {
		font-weight: 600;
	}
	.label .sub {
		fill: var(--screen-muted);
	}
	/* A selected bin's dividers: the one under the pointer lights up; the picked piece is the
	   accent, the rest of its divider a tint of it. */
	.divider.hovered {
		fill: color-mix(in srgb, var(--accent) 55%, var(--divider));
	}
	.divider.chosen {
		fill: color-mix(in srgb, var(--accent) 40%, var(--divider));
	}
	.divider.picked {
		fill: var(--accent);
	}
	/* A divider takes the panel-resize cursor, the way it moves: a column sideways, a row up and down. */
	.divider-hit {
		fill: transparent;
		cursor: col-resize;
	}
	.divider-hit.y {
		cursor: row-resize;
	}
	/* While one's dragged it keeps that cursor, over whatever the pointer passes. */
	.editor.moving-divider,
	.editor.moving-divider * {
		cursor: col-resize !important;
	}
	.editor.moving-divider.y,
	.editor.moving-divider.y * {
		cursor: row-resize !important;
	}
	/* The round + keys: draw a divider from a line, or carry one on where a dashed line shows. */
	.plus-key {
		cursor: pointer;
	}
	.divider-add {
		cursor: default;
	}
	.plus-dot {
		fill: var(--accent);
	}
	.plus-key:hover .plus-dot,
	.divider-add.held .plus-dot {
		fill: color-mix(in srgb, var(--accent) 85%, black);
	}
	/* Set on a dashed line: a ring of the bin's own colour breaks the line round it. */
	.plus-ring {
		fill: var(--bin);
	}
	/* Which way the new divider goes, on the draw key: dark on the accent. */
	.plus-key .chevron.soft {
		stroke: rgb(17 18 19 / 0.5);
	}
	.plus-key .chevron {
		fill: none;
		stroke: rgb(17 18 19 / 0.7);
		stroke-linecap: round;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
	.plus-key .plus {
		fill: none;
		stroke: #fff;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}
	/* Where a new divider would go: a dashed line. */
	.divider-ghost {
		stroke: var(--accent);
		stroke-width: 1.5px;
		stroke-dasharray: 4 3;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.divider-ghost.bad {
		stroke: var(--danger);
	}
	/* A divider's sizes: a fine dimension line, its figure on a small dark display (like the
	   zoom's). The picked divider's take a click to type; they ring in the accent on hover. */
	.sizes {
		pointer-events: none;
	}
	.sizes line {
		stroke: var(--guide);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
	}
	.size rect {
		fill: var(--display);
		stroke: transparent;
		stroke-width: 1.5px;
		vector-effect: non-scaling-stroke;
	}
	.size text {
		font-family: var(--font-mono);
		font-weight: 500;
		fill: var(--display-text);
	}
	.size.editable {
		pointer-events: auto;
		cursor: text;
	}
	.size.editable:hover rect {
		stroke: var(--accent);
	}
	/* On a dark screen the display would sink into the bin: a fine ring keeps it up. */
	@media (prefers-color-scheme: dark) {
		.size rect {
			stroke: color-mix(in srgb, var(--screen-text) 22%, transparent);
		}
	}
	/* The room in each compartment of the selected bin. */
	/* A pegboard bin's picked divider: its line in the accent. */
	.peg-divider.picked {
		stroke: var(--accent);
		stroke-width: 1.5px;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.room {
		font-family: var(--font-mono);
		font-weight: 500;
		fill: var(--screen-muted);
		pointer-events: none;
	}
	/* Select every divider: a small square key a shade off the bin, like its tag; the accent once on. */
	.divider-all {
		cursor: pointer;
	}
	.divider-all > rect {
		fill: color-mix(in srgb, var(--screen-text) 11%, var(--bin));
		transition: fill 0.12s;
	}
	.divider-all .glyph {
		fill: none;
		stroke: var(--screen-text);
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.divider-all:hover > rect {
		fill: color-mix(in srgb, var(--accent) 24%, var(--bin));
	}
	.divider-all.on > rect {
		fill: var(--accent);
	}
	.divider-all.on .glyph {
		stroke: #fff;
	}
	/* Zoomed out too far to read: the size tags fade away. */
	.label-tag,
	.label {
		transition: opacity 0.15s;
	}
	:is(.label-tag, .label).off {
		opacity: 0;
	}
	/* A chip a shade off the bin's own colour, no outline. */
	.label-tag {
		fill: color-mix(in srgb, var(--screen-text) 11%, var(--bin));
		pointer-events: none;
	}
	.bin.solid .label-tag {
		fill: color-mix(in srgb, var(--screen-text) 11%, var(--bin-solid));
	}
	.bin.selected .label-tag {
		fill: color-mix(in srgb, var(--accent) 14%, var(--bin));
	}
	.bin.solid.selected .label-tag {
		fill: color-mix(in srgb, var(--accent) 14%, var(--bin-solid));
	}
	/* Smart guides: a lighter signal orange, so they stand out from the white layout lines. */
	.guides {
		pointer-events: none;
	}
	.guides line {
		stroke: var(--guide);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
	}
	.guides line:not(.gap):not(.tick) {
		stroke-dasharray: 3 2;
	}
	.guides text {
		font-family: var(--font-mono);
		font-weight: 500;
		fill: var(--guide);
	}
	.handle {
		fill: var(--accent);
		stroke: var(--screen);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
	}
	/* A selected bin's crop-frame handles: an accent stroke on a ring of the screen's colour,
	   the same width at any zoom. */
	.frame-handle path {
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
	.frame-under {
		stroke: var(--screen);
		stroke-width: 6.5px;
	}
	.frame-line {
		stroke: var(--accent);
		stroke-width: 4.5px;
	}
	.frame-handle:hover .frame-line {
		stroke: color-mix(in srgb, var(--accent) 85%, black);
	}
	.frame-handle:is(.nw, .se) {
		cursor: nwse-resize;
	}
	.frame-handle:is(.ne, .sw) {
		cursor: nesw-resize;
	}
	.frame-handle:is(.n, .s) {
		cursor: ns-resize;
	}
	.frame-handle:is(.e, .w) {
		cursor: ew-resize;
	}
	.handle:is(.nw, .se) {
		cursor: nwse-resize;
	}
	.handle:is(.ne, .sw) {
		cursor: nesw-resize;
	}
	.handle:is(.n, .s) {
		cursor: ns-resize;
	}
	.handle:is(.e, .w) {
		cursor: ew-resize;
	}
	.preview {
		fill: var(--accent-soft);
		stroke: var(--accent);
		stroke-width: 1;
		stroke-dasharray: 3 2;
		pointer-events: none;
	}
	.preview.blocked {
		fill: var(--danger-soft);
		stroke: var(--danger);
	}

	/* Typing a size or name right where it's shown on the canvas. */
	.inline-edit {
		position: absolute;
		width: 90px;
		padding: 3px 6px;
		border: 1px solid var(--accent);
		border-radius: 6px;
		background: var(--screen);
		color: var(--screen-text);
		font-size: 12px;
		transform: translateY(-80%);
		outline: none;
	}
	.inline-edit.centre {
		transform: translate(-50%, -80%);
		text-align: center;
	}
	.inline-edit.mid {
		transform: translate(-100%, -50%);
	}
	/* Typing a divider's size: its display, opened up where it was. */
	.size-edit {
		position: absolute;
		z-index: 2;
		height: 20px;
		min-width: 0;
		padding: 0 8px;
		border: 1.5px solid var(--accent);
		border-radius: 5px;
		background: var(--display);
		color: var(--display-text);
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 500;
		text-align: center;
		transform: translate(-50%, -50%);
		outline: none;
		box-sizing: content-box;
	}
	/* A name hugs what's typed (see hugText), like the label it replaces. */
	.inline-edit.name {
		box-sizing: border-box;
		max-width: 360px;
		font-family: var(--font-sans);
	}

	/* Scrolls when the canvas is too short for the card. */
	/* A selected cutout's corners: a small ring on each, with an invisible grab area just
	   past it; each corner sets its own turning cursor. The ring fills on hover. */
	.rotate-zone {
		fill: transparent;
	}
	/* A selected circle or rectangle's sides and handles: grab areas a little wider than they look. */
	.resize-edge {
		stroke: transparent;
		pointer-events: stroke;
	}
	.handle-zone {
		fill: transparent;
	}
	.rotate-dot {
		fill: var(--screen);
		stroke: var(--accent);
		stroke-width: 1.5px;
		vector-effect: non-scaling-stroke;
	}
	.rotate-corner:hover .rotate-dot,
	.rotate-corner.on .rotate-dot {
		fill: var(--accent);
	}
	/* The angle while turning a cutout (or its size while resizing one), next to the pointer. */
	.angle {
		position: absolute;
		z-index: 2;
		padding: 3px 7px;
		border-radius: 6px;
		background: var(--display);
		color: var(--display-text);
		font-size: 12px;
		pointer-events: none;
	}
	/* The selection box over an outline's points, or over drawers and boards on the canvas. */
	.marquee {
		fill: color-mix(in srgb, var(--accent) 10%, transparent);
		stroke: var(--accent);
		stroke-width: 1;
		stroke-dasharray: 4 3;
		vector-effect: non-scaling-stroke;
		pointer-events: none;
	}
	.card-slot.hidden {
		visibility: hidden;
	}
	.card-slot {
		position: fixed;
		/* Above the seam between the screens (3) when dragged across it; below toasts (10). */
		z-index: 5;
		overflow-y: auto;
		border-radius: 18px;
		/* On the slot, not the card: the slot scrolls, which would clip the card's own shadow. */
		box-shadow: var(--shadow-float);
	}

	/* Matches the 3D screen's nameplate: a big light title, a small printed line under it. */
	.title {
		position: absolute;
		top: 18px;
		left: 24px;
		display: grid;
		gap: 4px;
		pointer-events: none;
		user-select: none;
		color: var(--screen-text);
	}
	.title .specs {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--screen-muted);
	}
	.title .led {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
	}
	.title .name {
		font-size: 40px;
		font-weight: 300;
		letter-spacing: -0.03em;
		line-height: 1.05;
	}
	/* The strip: moulded plastic, a little lighter at the top where the light catches it. */
	.toolbar {
		position: absolute;
		left: 50%;
		bottom: 16px;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 14px;
		/* Its own width, not the half of the canvas left of centre that it would shrink to. */
		width: max-content;
		max-width: calc(100% - 32px);
		padding: 8px 10px;
		border: 1px solid var(--strip-edge);
		border-radius: 18px;
		background: linear-gradient(var(--strip-top), var(--strip-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			var(--shadow-float);
		white-space: nowrap;
	}
	/* With a panel open from it, the strip stands over the card (5); toasts (10) still go over it. */
	.toolbar:has(:global([role='dialog'])) {
		z-index: 6;
	}
	.cluster {
		display: flex;
	}
	/* Joined keys, split by dark seams. */
	.keys {
		display: flex;
		align-items: stretch;
		gap: 1px;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: var(--key-seam);
		overflow: hidden;
		box-shadow: 0 1px 0 rgb(255 255 255 / 0.05);
	}
	.keys button {
		width: 36px;
		min-height: 32px;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		color: var(--screen-text);
	}
	/* Narrow: tighter spacing, and the zoom figure goes (the key keeps its name for screen readers). */
	.toolbar.compact {
		gap: 8px;
		padding: 6px 8px;
	}
	.toolbar.compact .display {
		display: none;
	}
	.toolbar.compact .keys button.zoom {
		width: 36px;
		padding: 0;
		justify-content: center;
	}
	.toolbar.compact .out {
		margin-left: 0;
		padding-left: 8px;
	}
	/* Narrower still: the fit key goes too (pinch still zooms), and the wordmark keeps only its b. */
	.toolbar.tight {
		gap: 6px;
		padding: 6px;
	}
	.toolbar.tight .fit {
		display: none;
	}
	.toolbar.tight .out {
		padding-left: 6px;
	}
	/* The mark and its download key, read as one: this file. */
	.file {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.keys button.download {
		position: relative;
	}
	/* Changed since the last download: the signal-orange dot, like the one on the i. */
	.unsaved {
		position: absolute;
		top: 6px;
		right: 7px;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 0 1.5px var(--key-top);
	}
	.keys button:hover:not(:disabled) {
		background: linear-gradient(var(--key-hover-top), var(--key-hover-bottom));
	}
	/* Pressed: the key sinks into the strip. */
	.keys button:active:not(:disabled) {
		transform: none;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.3);
	}
	/* A key whose menu is open stays pressed into the strip. */
	.keys button.open {
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.3);
	}
	.keys button:disabled {
		opacity: 1;
		color: var(--key-off);
	}
	/* The panel opens from here, clear of the strip's top edge. */
	.out {
		position: relative;
		margin-left: 6px;
		padding-left: 16px;
		border-left: 1px solid var(--key-seam);
		box-shadow: inset 1px 0 0 var(--strip-light);
		align-self: stretch;
		display: flex;
		align-items: center;
	}
	.keys button.zoom {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		width: auto;
		padding: 0 5px 0 10px;
	}
	/* The zoom figure, in a little recessed display window set into the key. */
	.display {
		display: grid;
		place-items: center;
		min-width: 46px;
		height: 22px;
		padding: 0 6px;
		border-radius: 6px;
		background: var(--display);
		box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.7);
		color: var(--display-text);
		font-size: 12px;
	}
</style>

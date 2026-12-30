import {
	BIN_CLEARANCE,
	BIN_LABEL,
	BIN_RADIUS,
	DRAWER_CLEARANCE,
	GRID,
	HEIGHT_UNIT,
	MAGNET,
	ROUNDED_BASE,
	ROUNDED_CORNER,
	STACKING_LIP,
	TOP_CHAMFER,
	WALL
} from './spec';
import type { Bin, CornerStyle, Cutout, Drawer, DrawerLayout, Rect } from './types';

export interface Grid {
	cols: number;
	rows: number;
	/** Distance from the drawer's left/top wall to the first grid cell (mm). */
	offsetX: number;
	offsetY: number;
	/** Tallest bin that fits under the drawer above it. */
	maxHeightUnits: number;
}

/** How many grid cells fit in the drawer, inside its padding, centred so the leftover is split evenly. */
export function computeGrid(drawer: Drawer): Grid {
	const keep = DRAWER_CLEARANCE + (drawer.padding ?? 0);
	const usableW = Math.max(0, drawer.width - 2 * keep);
	const usableD = Math.max(0, drawer.depth - 2 * keep);
	const cols = Math.floor(usableW / GRID);
	const rows = Math.floor(usableD / GRID);
	return {
		cols,
		rows,
		offsetX: (drawer.width - cols * GRID) / 2,
		offsetY: (drawer.depth - rows * GRID) / 2,
		maxHeightUnits: maxHeightUnits(drawer, false)
	};
}

/** How far up the bins on the floor stand: on the drawer's own floor, or on a magnet baseplate's. */
export const plateFloor = (drawer: Pick<Drawer, 'magnets'>): number => (drawer.magnets ? MAGNET.floor : 0);

/** The height bins have in a drawer, from where they stand to its top. */
export const drawerRoom = (drawer: Pick<Drawer, 'height' | 'magnets'>): number => drawer.height - plateFloor(drawer);

/** Tallest bin, in height units, that fits under the drawer's height, with or without a stacking lip on top. */
export function maxHeightUnits(drawer: Drawer, lip: boolean): number {
	return Math.max(0, Math.floor((drawerRoom(drawer) - (lip ? STACKING_LIP.height : 0)) / HEIGHT_UNIT + 1e-9));
}

/**
 * The largest corner radius a bin's body can have: half its shorter side. With magnets, less:
 * the corner feet are trimmed to the body, and the trim must leave a wall round the magnet
 * hole nearest the corner (about 16.5 mm).
 */
export function maxCornerRadius(bin: Pick<Bin, 'w' | 'd' | 'magnets'>): number {
	const half = (Math.min(bin.w, bin.d) * GRID - BIN_CLEARANCE) / 2;
	if (!bin.magnets) return half;
	// The hole's centre sits `a` in from both outer edges; the corner's arc must clear it by a wall.
	const a = GRID / 2 - MAGNET.offset - BIN_CLEARANCE / 2;
	const limit = (Math.SQRT2 * a - MAGNET.diameter / 2 - MAGNET_WALL) / (Math.SQRT2 - 1);
	return Math.min(half, Math.floor(limit * 2) / 2);
}

/** Material left round a magnet hole where a rounded corner trims the foot. */
const MAGNET_WALL = 0.8;

/**
 * The corner radius of a bin's body in a drawer with the given corner style. A bin with a
 * stacking lip keeps the standard one: the lip follows the corner and stacked feet need it.
 * Hollow bins round more gently than solids, so their corner compartments stay usable.
 */
export function bodyCornerRadius(bin: Pick<Bin, 'style' | 'lip' | 'w' | 'd' | 'magnets' | 'model'>, corners: CornerStyle | undefined): number {
	// (An imported bin's feet are its own: the baseplate under it stays standard.)
	if (corners !== 'rounded' || bin.lip || bin.model) return BIN_RADIUS;
	const side = Math.min(bin.w, bin.d) * GRID - BIN_CLEARANCE;
	const scale = bin.style === 'hollow' ? ROUNDED_CORNER.hollow : 1;
	const r = Math.min(side * ROUNDED_CORNER.ratio, ROUNDED_CORNER.max) * scale;
	return Math.max(BIN_RADIUS, Math.min(r, maxCornerRadius(bin) - 0.01));
}

/** A bin rounder than standard, where the baseplate under it is shaped to its corners. */
export interface RoundedSpot {
	x: number;
	y: number;
	w: number;
	d: number;
	r: number;
}

/**
 * The bins in a drawer whose corners are rounder than Gridfinity's, for the baseplate to
 * follow. Only when rounded bins trim their feet; otherwise the baseplate stays standard.
 */
export function roundedSpots(bins: Bin[], corners: CornerStyle | undefined): RoundedSpot[] {
	if (ROUNDED_BASE !== 'trim') return [];
	// Only the floor stands on the baseplate; stacked bins stand on lips.
	return bins.filter((b) => layerOf(b) === 1).flatMap((b) => {
		const r = bodyCornerRadius(b, corners);
		return r > BIN_RADIUS ? [{ x: b.x, y: b.y, w: b.w, d: b.d, r }] : [];
	});
}

/**
 * Where a bin's label goes, along its back: the width it has (mm), and how far in from the
 * back of the bin its top edge sits. A solid bin's flat top starts inside its lip or top
 * chamfer; a hollow bin's label sits on a nameplate on the inside of its back wall.
 */
export function labelArea(bin: Pick<Bin, 'w' | 'style' | 'lip'>): { room: number; back: number } {
	const { margin, plate } = BIN_LABEL;
	const W = bin.w * GRID - BIN_CLEARANCE;
	const hollow = bin.style === 'hollow';
	const rim = bin.lip ? STACKING_LIP.depth : hollow ? 0 : TOP_CHAMFER;
	const room = (hollow ? W - 2 * WALL - 2 * plate.side - 4 : W - 2 * (rim + margin)) - (bin.lip && hollow ? 2 * STACKING_LIP.depth : 0);
	return { room, back: hollow ? WALL + plate.edge : rim + margin };
}

/**
 * A label's row (mm): its letters' height, the icon's size, the name's width and the whole
 * row's, shrunk to fit the bin if it's too long (down to a size that still prints). `textWidth`
 * measures a name at a letter height; `icon` is whether it has one.
 */
export function labelRow(bin: Pick<Bin, 'w' | 'style' | 'lip' | 'label'>, icon: boolean, textWidth: (name: string, cap: number) => number) {
	const { capHeight, minCap, iconScale, iconGap, iconAlone } = BIN_LABEL;
	const name = bin.label?.trim() ?? '';
	const measure = (cap: number) => {
		const nameWidth = name ? textWidth(name, cap) : 0;
		const iconSize = icon ? (name ? cap * iconScale : (iconAlone * cap) / capHeight) : 0;
		const width = nameWidth + iconSize + (name && icon ? iconGap : 0);
		return { cap, iconSize, nameWidth, width, height: Math.max(name ? cap : 0, iconSize) };
	};
	const row = measure(capHeight);
	const { room } = labelArea(bin);
	return row.width > room ? measure(Math.max(minCap, (capHeight * room) / row.width)) : row;
}

/**
 * Where a label can go, in the bin's own mm (as its cutouts are, y from the back): on a solid
 * bin, its flat top, inside the chamfer or lip; on a hollow one, along its shelf.
 */
export function labelBounds(bin: Pick<Bin, 'w' | 'd' | 'style' | 'lip'>): { x0: number; x1: number; y0: number; y1: number } {
	const [w, d] = [bin.w * GRID, bin.d * GRID];
	if (bin.style === 'hollow') {
		const { room, back } = labelArea(bin);
		const y = BIN_CLEARANCE / 2 + back;
		return { x0: w / 2 - room / 2, x1: w / 2 + room / 2, y0: y, y1: y + tapeArea(bin).height };
	}
	const inset = BIN_CLEARANCE / 2 + (bin.lip ? STACKING_LIP.depth : TOP_CHAMFER) + 1;
	return { x0: inset, x1: w - inset, y0: inset, y1: d - inset };
}

/**
 * Where a label of this size has its middle (bin mm, y from the back): where it was put, kept
 * inside its bounds, or centred along the back. A hollow bin's is on its shelf, centred on it.
 */
export function labelCentre(bin: Pick<Bin, 'w' | 'd' | 'style' | 'lip' | 'labelAt'>, size: { width: number; height: number }): { x: number; y: number } {
	const b = labelBounds(bin);
	const hollow = bin.style === 'hollow';
	const fit = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
	const start = { x: bin.w * GRID / 2, y: hollow ? (b.y0 + b.y1) / 2 : BIN_CLEARANCE / 2 + labelArea(bin).back + size.height / 2 };
	const at = bin.labelAt ?? start;
	return {
		x: fit(at.x, b.x0 + size.width / 2, b.x1 - size.width / 2),
		y: hollow ? start.y : fit(at.y, b.y0 + size.height / 2, b.y1 - size.height / 2)
	};
}

/** Where a blank label's tape goes: its size (mm), in the label area. */
export function tapeArea(bin: Pick<Bin, 'w' | 'style' | 'lip'>): { width: number; height: number } {
	const { tape } = BIN_LABEL;
	return { width: Math.min(tape.maxWidth, labelArea(bin).room), height: tape.height + tape.clearance };
}

/** A bin's height in mm without its lip, rounded so custom heights read cleanly (30, not 30.000000004). */
export function bodyHeight(bin: Pick<Bin, 'heightUnits'>): number {
	return Math.round(bin.heightUnits * HEIGHT_UNIT * 100) / 100;
}

/** Whether a bin is a whole number of height units, rather than a custom height. */
export function isWholeUnits(bin: Pick<Bin, 'heightUnits'>): boolean {
	return Math.abs(bin.heightUnits - Math.round(bin.heightUnits)) < 1e-6;
}

/** A bin's overall height (mm): its height units plus the stacking lip, if it has one. */
export function binHeight(bin: Pick<Bin, 'heightUnits' | 'lip'>): number {
	return bodyHeight(bin) + (bin.lip ? STACKING_LIP.height : 0);
}

export function overlaps(a: Rect, b: Rect): boolean {
	return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
}

export function inBounds(r: Rect, grid: Grid): boolean {
	return r.x >= 0 && r.y >= 0 && r.w >= 1 && r.d >= 1 && r.x + r.w <= grid.cols && r.y + r.d <= grid.rows;
}

// --- Stacking. A bin with a stacking lip has a top like a small baseplate, so another bin's feet
// lock into it. Bins are in layers: the floor (layer 1) stands on the baseplate, and a bin on
// layer n stands on the lipped tops of layer n − 1, which must all be at one height under it.
// The lip is only a rim, so it holds what's on it at the sides: a stacked bin spans the whole
// width of what it stands on, and only its length, front to back, is free.

/** The layer a bin is on: 1 for the floor. */
export const layerOf = (bin: Pick<Bin, 'layer'>): number => bin.layer ?? 1;

/** The bins on one layer. */
export const onLayer = (bins: Bin[], layer: number): Bin[] => bins.filter((b) => layerOf(b) === layer);

/** The highest layer with bins on it (1 when there are none). */
export const topLayer = (bins: Bin[]): number => Math.max(1, ...bins.map(layerOf));

/**
 * Where each bin stands: its height above the baseplate (mm), or null when it has nothing to
 * stand on (a cell under it without a lipped bin, tops at different heights, or a bin under it
 * that itself has nothing to stand on).
 */
export function binBases(bins: Bin[]): Map<string, number | null> {
	const bases = new Map<string, number | null>();
	for (let layer = 1; layer <= topLayer(bins); layer++) {
		const below = onLayer(bins, layer - 1);
		for (const bin of onLayer(bins, layer)) bases.set(bin.id, layer === 1 ? 0 : standsAt(below, bin, bases));
	}
	return bases;
}

/** The height a rect on top of `below` would stand at, or null if it can't stand there. */
function standsAt(below: Bin[], rect: Rect, bases: Map<string, number | null>): number | null {
	let top: number | null = null;
	for (let y = rect.y; y < rect.y + rect.d; y++) {
		for (let x = rect.x; x < rect.x + rect.w; x++) {
			const under = below.find((b) => overlaps(b, { x, y, w: 1, d: 1 }));
			const base = under ? bases.get(under.id) : null;
			if (!under?.lip || base == null) return null;
			const t = base + bodyHeight(under);
			if (top !== null && Math.abs(t - top) > 1e-6) return null;
			top = t;
		}
	}
	return top;
}

/** Whether `rect` spans the whole width of every bin it overlaps in `below`. */
function spansWidths(below: Bin[], rect: Rect): boolean {
	return below.every((b) => !overlaps(b, rect) || (rect.x <= b.x && b.x + b.w <= rect.x + rect.w));
}

/**
 * A rect drawn on `layer`, widened to the whole width of the bins under it (and of any more it
 * then reaches), as a stacked bin must be. The floor's rects are left as they are.
 */
export function widenToSeats(bins: Bin[], rect: Rect, layer: number): Rect {
	if (layer === 1) return rect;
	const below = onLayer(bins, layer - 1);
	let r = rect;
	for (let grown = true; grown; ) {
		const under = below.filter((b) => overlaps(b, r));
		const x0 = Math.min(r.x, ...under.map((b) => b.x));
		const x1 = Math.max(r.x + r.w, ...under.map((b) => b.x + b.w));
		grown = x0 !== r.x || x1 !== r.x + r.w;
		r = { ...r, x: x0, w: x1 - x0 };
	}
	return r;
}

/**
 * Bins to fill the empty part of each lipped top on `layer` (or just of `under`'s top): each run
 * of free rows becomes one bin as wide as the top, from the back.
 */
export function topFills(bins: Bin[], grid: Grid, layer: number, under?: Bin): Rect[] {
	const placed: Rect[] = [];
	const tops = under ? [under] : onLayer(bins, layer - 1);
	for (const s of tops) {
		/** Where the current run of free rows started, if in one. */
		let from = -1;
		for (let y = s.y; y <= s.y + s.d; y++) {
			const free = y < s.y + s.d && canPlace(bins, { x: s.x, y, w: s.w, d: 1 }, grid, undefined, layer);
			if (free && from < 0) from = y;
			else if (!free && from >= 0) {
				placed.push({ x: s.x, y: from, w: s.w, d: y - from });
				from = -1;
			}
		}
	}
	return placed;
}

/** The height a bin of `rect` on `layer` would stand at, or null if it couldn't stand there. */
export function baseFor(bins: Bin[], rect: Rect, layer: number): number | null {
	return layer === 1 ? 0 : standsAt(onLayer(bins, layer - 1), rect, binBases(bins));
}

/**
 * Where bins can stand on `layer`: each grid cell on a lipped, standing bin of the layer below,
 * with the height its top is at (mm), keyed "x,y". The floor isn't listed: it's everywhere.
 */
export function seats(bins: Bin[], layer: number): Map<string, number> {
	const out = new Map<string, number>();
	const bases = binBases(bins);
	for (const b of onLayer(bins, layer - 1)) {
		const base = bases.get(b.id);
		if (!b.lip || base == null) continue;
		for (let y = b.y; y < b.y + b.d; y++) for (let x = b.x; x < b.x + b.w; x++) out.set(`${x},${y}`, base + bodyHeight(b));
	}
	return out;
}

/** Everything stacked on `bin`, however high: what stands on it, what stands on those, and so on. */
export function stackOn(bins: Bin[], bin: Bin): Bin[] {
	const out: Bin[] = [];
	for (let level = [bin]; level.length; ) {
		level = onLayer(bins, layerOf(level[0]) + 1).filter((b) => !out.includes(b) && level.some((l) => overlaps(b, l)));
		out.push(...level);
	}
	return out;
}

/**
 * Whether the bins in `ids` can all move by (dx, dy) cells together (a bin and its stack): each
 * stays on the grid, clear of the bins left behind on its layer, with something to stand on.
 */
export function canShift(bins: Bin[], ids: Set<string>, dx: number, dy: number, grid: Grid): boolean {
	const moved = bins.map((b) => (ids.has(b.id) ? { ...b, x: b.x + dx, y: b.y + dy } : b));
	const bases = binBases(moved);
	return moved.every(
		(b) =>
			!ids.has(b.id) ||
			(inBounds(b, grid) && bases.get(b.id) != null && !moved.some((o) => o.id !== b.id && layerOf(o) === layerOf(b) && overlaps(o, b)))
	);
}

/**
 * How far a bin's stack rises above its top (mm), lips included: what changing its height
 * carries up or down. 0 when nothing stands on it.
 */
export function stackRise(bins: Bin[], bin: Bin): number {
	const bases = binBases(bins);
	const top = (bases.get(bin.id) ?? 0) + bodyHeight(bin);
	return Math.max(0, ...stackOn(bins, bin).map((b) => (bases.get(b.id) ?? 0) + binHeight(b) - top));
}

/**
 * Whether a bin's height is fixed by its stack: something on it also stands on a neighbour, so
 * changing this one's height alone would leave the tops under it uneven.
 */
export function heightHeld(bins: Bin[], bin: Bin): boolean {
	const neighbours = onLayer(bins, layerOf(bin)).filter((b) => b.id !== bin.id);
	return onLayer(bins, layerOf(bin) + 1).some((t) => overlaps(t, bin) && neighbours.some((n) => overlaps(t, n)));
}

/** Tallest bin, in height units, that fits standing `base` mm up in the drawer. */
export function maxUnitsAt(drawer: Drawer, base: number, lip: boolean): number {
	return maxHeightUnits({ ...drawer, height: drawer.height - base }, lip);
}

/**
 * Whether `rect` can be placed on `layer` without leaving the grid or overlapping another bin
 * on that layer, with something to stand on, as wide as what it stands on.
 */
export function canPlace(bins: Bin[], rect: Rect, grid: Grid, ignoreId?: string, layer = 1): boolean {
	return (
		inBounds(rect, grid) &&
		!onLayer(bins, layer).some((b) => b.id !== ignoreId && overlaps(b, rect)) &&
		baseFor(bins, rect, layer) !== null &&
		(layer === 1 || spansWidths(onLayer(bins, layer - 1), rect))
	);
}

/** Normalise two corner cells (in any order) into a rect. */
export function rectFromCells(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return { x, y, w: Math.abs(a.x - b.x) + 1, d: Math.abs(a.y - b.y) + 1 };
}

/** First free top-left position on `layer` (row by row) that fits a w×d bin, or null. */
export function findFreeSpot(bins: Bin[], w: number, d: number, grid: Grid, layer = 1): Rect | null {
	for (let y = 0; y + d <= grid.rows; y++) {
		for (let x = 0; x + w <= grid.cols; x++) {
			const r = { x, y, w, d };
			if (canPlace(bins, r, grid, undefined, layer)) return r;
		}
	}
	return null;
}

/**
 * Fill every empty cell of the floor, scanning row by row and placing the largest of `sizes`
 * that fits at each. Always falls back to 1×1, so the grid ends up full. (Above the floor, see topFills.)
 */
export function autoFillRects(bins: Bin[], grid: Grid, sizes: [number, number][]): Rect[] {
	const ordered = [...sizes, [1, 1] as [number, number]].sort((a, b) => b[0] * b[1] - a[0] * a[1]);
	const placed: Rect[] = [];
	const taken = (r: Rect) => placed.some((p) => overlaps(p, r)) || !canPlace(bins, r, grid);

	for (let y = 0; y < grid.rows; y++) {
		for (let x = 0; x < grid.cols; x++) {
			if (taken({ x, y, w: 1, d: 1 })) continue;
			for (const [w, d] of ordered) {
				const r = { x, y, w, d };
				if (!taken(r)) {
					placed.push(r);
					break;
				}
			}
		}
	}
	return placed;
}

/**
 * Bins that don't fit: outside the grid (after the drawer was resized), taller than the drawer
 * leaves room for, or stacked with nothing to stand on.
 */
export function outOfBoundsBins(layout: DrawerLayout, grid: Grid): Bin[] {
	const bases = binBases(layout.bins);
	return layout.bins.filter((b) => {
		const base = bases.get(b.id);
		return !inBounds(b, grid) || base == null || base + binHeight(b) > drawerRoom(layout.drawer) + 1e-6;
	});
}

/**
 * Lower the bins that reach past the drawer's top until they fit under it (down to one unit):
 * from the top layer down, so what a stack is over by comes off its top bin. One with a lip, or
 * in whole units, stays in whole units.
 */
export function lowerToFit(layout: Pick<DrawerLayout, 'drawer' | 'bins'>) {
	for (const bin of [...layout.bins].sort((a, b) => layerOf(b) - layerOf(a))) {
		const base = binBases(layout.bins).get(bin.id);
		// (An imported one is as tall as its model is.)
		if (base == null || bin.model) continue;
		const over = base + binHeight(bin) - drawerRoom(layout.drawer);
		if (over <= 1e-6) continue;
		const mm = bodyHeight(bin) - over;
		bin.heightUnits = Math.max(1, bin.lip || isWholeUnits(bin) ? Math.floor(mm / HEIGHT_UNIT + 1e-9) : mm / HEIGHT_UNIT);
	}
}

/** Width/depth (mm) a cutout occupies once rotated and grown by its clearance. */
export function cutoutFootprint(
	c: Pick<Cutout, 'shape' | 'width' | 'height' | 'rotation' | 'clearance'>
): { w: number; d: number } {
	const pad = c.shape === 'outline' ? 2 * (c.clearance ?? 0) : 0;
	const w = c.width + pad;
	const d = (c.shape === 'circle' ? c.width : c.height) + pad;
	const t = (c.rotation * Math.PI) / 180;
	const cos = Math.abs(Math.cos(t));
	const sin = Math.abs(Math.sin(t));
	return { w: w * cos + d * sin, d: w * sin + d * cos };
}

/** Smallest bin, in cells, that holds a footprint with `margin` mm of solid material around it. */
export function cellsToFit(footprint: { w: number; d: number }, margin = 3): { w: number; d: number } {
	const cells = (mm: number) => Math.max(1, Math.ceil((mm + 2 * (margin + WALL) + BIN_CLEARANCE) / GRID));
	return { w: cells(footprint.w), d: cells(footprint.d) };
}

/** The cells an imported model covers, seen from above (mm): a standard bin is half a mm short of its cells. */
export function cellsCovered(width: number, depth: number): { w: number; d: number } {
	const cells = (mm: number) => Math.max(1, Math.ceil((mm - BIN_CLEARANCE) / GRID));
	return { w: cells(width), d: cells(depth) };
}

/** Whether a bin prints in two filaments: its own label coloured, or a pocket's name. */
export function labelInlaid(bin: Pick<Bin, 'twoColourLabel' | 'blankLabel' | 'label' | 'icon' | 'style' | 'cutouts'>): boolean {
	const own = !!bin.twoColourLabel && !bin.blankLabel && !!(bin.label?.trim() || bin.icon);
	return own || (bin.style === 'solid' && bin.cutouts.some((c) => c.twoColourLabel && !!c.label?.trim()));
}

/** Space kept between a cutout's label and its pocket's wall (mm). */
export const CUTOUT_LABEL_MARGIN = 2;

/**
 * A cutout's label on its pocket's floor, so what's missing from the pocket can be told when
 * it's taken out: centred, reading along the pocket's longer side (up it, from the front, when
 * that's front to back), as big as a bin's label or shrunk to fit, down to its smallest. In the
 * cutout's own frame (unrotated, centred on it). Null with no name, or none that fits.
 */
export function cutoutLabelRow(c: Pick<Cutout, 'shape' | 'width' | 'height' | 'cornerRadius' | 'outline' | 'clearance' | 'label'>, textWidth: (name: string, cap: number) => number): { name: string; cap: number; width: number; upright: boolean } | null {
	const name = c.label?.trim() ?? '';
	if (!name) return null;
	let [w, h, r] = [c.width, c.shape === 'circle' ? c.width : c.height, c.shape === 'circle' ? c.width / 2 : c.cornerRadius];
	if (c.shape === 'outline') {
		const pts = (c.outline ?? []).flat();
		const grow = 2 * (c.clearance ?? 0);
		w = pts.length ? Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])) + grow : 0;
		h = pts.length ? Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])) + grow : 0;
		r = 0;
	}
	const upright = h > w;
	const [long, short] = upright ? [h, w] : [w, h];
	r = Math.max(0, Math.min(r, long / 2, short / 2));
	const m = CUTOUT_LABEL_MARGIN;
	/** How long a line of letters `cap` high fits along the middle, clear of the rounded ends. */
	const room = (cap: number) => {
		const half = cap / 2 + m;
		if (half > short / 2) return 0;
		const into = Math.max(0, half - (short / 2 - r));
		return 2 * (long / 2 - r + Math.sqrt(Math.max(0, r * r - into * into))) - 2 * m;
	};
	for (let cap = BIN_LABEL.capHeight; cap >= BIN_LABEL.minCap - 1e-9; cap -= 0.25) {
		const width = textWidth(name, cap);
		if (width <= room(cap)) return { name, cap, width, upright };
	}
	return null;
}

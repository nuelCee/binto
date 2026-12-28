import { BIN_CLEARANCE, GRID, WALL } from './spec';
import type { Bin, Cutout } from './types';

/**
 * Smart guides for dragging a box among others, like Figma's: cutouts inside a bin, or
 * drawers on the canvas.
 *
 * Coordinates are mm (y down), working on each box's bounds: bin-local for cutouts, the
 * canvas for drawers. Each axis snaps independently to the nearest of:
 *   - the container's centre line (a bin's; the canvas has none),
 *   - another box's edges or centre (alignment),
 *   - equal spacing: centred between neighbours (a bin's walls count), or repeating a
 *     gap that already exists between neighbours.
 */

export interface Box {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

type Axis = 'x' | 'y';

export type Guide =
	/** A straight guide at `at` on `axis` (axis 'x' = vertical line), spanning from..to on the other axis. */
	| { type: 'line'; axis: Axis; at: number; from: number; to: number }
	/** Equal gaps along `axis`; each segment spans from..to and sits at `at` on the other axis. */
	| { type: 'gap'; axis: Axis; size: number; segments: { from: number; to: number; at: number }[] };

export interface SnapResult {
	dx: number;
	dy: number;
	guides: Guide[];
}

/** Bounding box of a cutout at its current position, including rotation and clearance. */
export function cutoutBox(c: Cutout): Box {
	let pts: [number, number][];
	let pad = 0;
	if (c.shape === 'circle') {
		const r = c.width / 2;
		return { x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r };
	} else if (c.shape === 'outline') {
		pts = (c.outline ?? []).flat();
		pad = c.clearance ?? 0;
	} else {
		const [hw, hh] = [c.width / 2, c.height / 2];
		pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
	}
	// Clockwise as seen from above (y down), matching the SVG rotate().
	const t = (c.rotation * Math.PI) / 180;
	const [cos, sin] = [Math.cos(t), Math.sin(t)];
	let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const [px, py] of pts) {
		const x = px * cos - py * sin;
		const y = px * sin + py * cos;
		x0 = Math.min(x0, x);
		x1 = Math.max(x1, x);
		y0 = Math.min(y0, y);
		y1 = Math.max(y1, y);
	}
	if (!pts.length) [x0, y0, x1, y1] = [0, 0, 0, 0];
	return { x0: c.x + x0 - pad, y0: c.y + y0 - pad, x1: c.x + x1 + pad, y1: c.y + y1 + pad };
}

const span = (b: Box, axis: Axis): [number, number] => (axis === 'x' ? [b.x0, b.x1] : [b.y0, b.y1]);
const cross = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
const shift = (b: Box, axis: Axis, d: number): Box =>
	axis === 'x' ? { ...b, x0: b.x0 + d, x1: b.x1 + d } : { ...b, y0: b.y0 + d, y1: b.y1 + d };
const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1];

interface Candidate {
	delta: number;
	/** Lower wins when deltas are equal, so e.g. the bin centre beats an alignment. */
	priority: number;
	/** Guides to draw, given the final (snapped) box. */
	guides: (box: Box) => Guide[];
}

const EPS = 0.01;

/** Guide lines for every alignment the box has exactly, once snapped. */
function alignmentGuides(box: Box, others: Box[], axis: Axis): Guide[] {
	const [lo, hi] = span(box, axis);
	const mine = [lo, (lo + hi) / 2, hi];
	const guides: Guide[] = [];
	for (const o of others) {
		const [olo, ohi] = span(o, axis);
		for (const at of [olo, (olo + ohi) / 2, ohi]) {
			if (mine.some((m) => Math.abs(m - at) < EPS)) {
				const c = cross(axis);
				const from = Math.min(span(box, c)[0], span(o, c)[0]);
				const to = Math.max(span(box, c)[1], span(o, c)[1]);
				guides.push({ type: 'line', axis, at, from, to });
			}
		}
	}
	return guides;
}

/** A box's container (a bin), or null for an open canvas. */
type Container = { w: number; d: number } | null;

function candidates(box: Box, others: Box[], size: Container, axis: Axis): Candidate[] {
	const [lo, hi] = span(box, axis);
	const len = hi - lo;
	const mid = (lo + hi) / 2;
	const out: Candidate[] = [];

	// 1. The container's centre line.
	if (size) {
		const extent = axis === 'x' ? size.w : size.d;
		const crossExtent = axis === 'x' ? size.d : size.w;
		out.push({
			delta: extent / 2 - mid,
			priority: 0,
			guides: () => [{ type: 'line', axis, at: extent / 2, from: 0, to: crossExtent }]
		});
	}

	// 2. Align edges and centres with other cutouts.
	for (const o of others) {
		const [olo, ohi] = span(o, axis);
		const pairs: [number, number][] = [
			[lo, olo], [lo, ohi], [hi, olo], [hi, ohi], [mid, (olo + ohi) / 2]
		];
		for (const [mine, theirs] of pairs) out.push({ delta: theirs - mine, priority: 2, guides: () => [] });
	}

	// 3. Equal spacing with neighbours in the same row (overlapping on the other axis).
	//    A bin's walls act as zero-width neighbours.
	const c = cross(axis);
	const walls: [number, number][] = size ? [[0, 0], axis === 'x' ? [size.w, size.w] : [size.d, size.d]] : [];
	const row = others
		.filter((o) => overlaps(span(o, c), span(box, c)))
		.map((o) => span(o, axis))
		.concat(walls)
		.sort((a, b) => a[0] - b[0]);
	const before = row.filter(([, ohi]) => ohi <= mid).at(-1);
	const after = row.find(([olo]) => olo >= mid);
	const crossMid = (span(box, c)[0] + span(box, c)[1]) / 2;
	const seg = (from: number, to: number) => ({ from, to, at: crossMid });

	if (before && after && after[0] - before[1] > len) {
		// Centred between the neighbours on each side.
		const target = (before[1] + after[0] - len) / 2;
		out.push({
			delta: target - lo,
			priority: 1,
			guides: (b) => {
				const [blo, bhi] = span(b, axis);
				return [{ type: 'gap', axis, size: blo - before[1], segments: [seg(before[1], blo), seg(bhi, after[0])] }];
			}
		});
	}
	// Repeat a gap that already exists between two neighbours.
	for (let i = 0; i + 1 < row.length; i++) {
		const [p, q] = [row[i], row[i + 1]];
		const gap = q[0] - p[1];
		if (gap <= EPS) continue;
		const existing = { from: p[1], to: q[0] };
		// The pair must not be the space the dragged box sits in.
		if (overlaps([existing.from, existing.to], [lo, hi])) continue;
		if (before) {
			out.push({
				delta: before[1] + gap - lo,
				priority: 1,
				guides: (b) => [
					{ type: 'gap', axis, size: gap, segments: [seg(existing.from, existing.to), seg(before[1], span(b, axis)[0])] }
				]
			});
		}
		if (after) {
			out.push({
				delta: after[0] - gap - hi,
				priority: 1,
				guides: (b) => [
					{ type: 'gap', axis, size: gap, segments: [seg(existing.from, existing.to), seg(span(b, axis)[1], after[0])] }
				]
			});
		}
	}
	return out;
}

/**
 * Snap a dragged box. `size` is its container (null on the open canvas); `threshold` is how
 * close (mm) a target must be to pull the box. Returns the offset to apply and the guides to draw.
 */
export function snapBox(box: Box, others: Box[], size: Container, threshold: number): SnapResult {
	const pick = (axis: Axis) =>
		candidates(box, others, size, axis)
			.filter((c) => Math.abs(c.delta) <= threshold)
			.sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta) || a.priority - b.priority)[0];

	const px = pick('x');
	const py = pick('y');
	const dx = px?.delta ?? 0;
	const dy = py?.delta ?? 0;
	const final = shift(shift(box, 'x', dx), 'y', dy);

	const guides: Guide[] = [];
	for (const [axis, chosen] of [['x', px], ['y', py]] as const) {
		if (!chosen) continue;
		guides.push(...chosen.guides(final), ...alignmentGuides(final, others, axis));
	}
	return { dx, dy, guides };
}

/**
 * The space between a box and its nearest neighbour on each side (one that faces it,
 * overlapping on the other axis), measured across the middle of where they face.
 */
export function spacingGuides(box: Box, others: Box[]): Guide[] {
	const guides: Guide[] = [];
	for (const axis of ['x', 'y'] as const) {
		const c = cross(axis);
		const [lo, hi] = span(box, axis);
		const facing = others.filter((o) => overlaps(span(o, c), span(box, c)));
		const at = (o: Box) => (Math.max(span(o, c)[0], span(box, c)[0]) + Math.min(span(o, c)[1], span(box, c)[1])) / 2;
		const before = facing.filter((o) => span(o, axis)[1] <= lo + EPS).sort((a, b) => span(b, axis)[1] - span(a, axis)[1])[0];
		const after = facing.filter((o) => span(o, axis)[0] >= hi - EPS).sort((a, b) => span(a, axis)[0] - span(b, axis)[0])[0];
		if (before && lo - span(before, axis)[1] > EPS)
			guides.push({ type: 'gap', axis, size: lo - span(before, axis)[1], segments: [{ from: span(before, axis)[1], to: lo, at: at(before) }] });
		if (after && span(after, axis)[0] - hi > EPS)
			guides.push({ type: 'gap', axis, size: span(after, axis)[0] - hi, segments: [{ from: hi, to: span(after, axis)[0], at: at(after) }] });
	}
	return guides;
}

/** Solid material kept between a cutout and the bin wall or another cutout (mm). */
export const CUTOUT_MARGIN = 3;
/** The smallest a new cutout is shrunk to when looking for a free spot (mm). */
export const MIN_CUTOUT = 10;

/**
 * Where a cutout with a `w` × `d` mm bounding box fits in a solid bin without
 * touching the walls or the other cutouts: the free centre nearest the bin's
 * middle, or null if there's no room.
 */
export function findCutoutSpot(bin: Bin, w: number, d: number, ignore?: string): { x: number; y: number } | null {
	const W = bin.w * GRID;
	const D = bin.d * GRID;
	const edge = BIN_CLEARANCE / 2 + WALL + CUTOUT_MARGIN;
	const [minX, maxX] = [edge + w / 2, W - edge - w / 2];
	const [minY, maxY] = [edge + d / 2, D - edge - d / 2];
	if (minX > maxX || minY > maxY) return null;
	const free = (x: number, y: number) => cutoutSpotFree(bin, { x0: x - w / 2, y0: y - d / 2, x1: x + w / 2, y1: y + d / 2 }, ignore);
	// Candidates: a 1 mm grid, plus each range's ends, tried nearest the middle first.
	const steps = (lo: number, hi: number) => {
		const out = [lo, hi];
		for (let v = Math.ceil(lo); v <= hi; v++) out.push(v);
		return out;
	};
	let best: { x: number; y: number } | null = null;
	let bestDist = Infinity;
	for (const x of steps(minX, maxX)) {
		for (const y of steps(minY, maxY)) {
			const dist = (x - W / 2) ** 2 + (y - D / 2) ** 2;
			if (dist < bestDist && free(x, y)) [best, bestDist] = [{ x, y }, dist];
		}
	}
	return best;
}

/** Whether a cutout's box sits inside the bin's walls without touching its other cutouts. */
export function cutoutSpotFree(bin: Bin, box: Box, ignore?: string): boolean {
	const edge = BIN_CLEARANCE / 2 + WALL + CUTOUT_MARGIN - 0.001;
	if (box.x0 < edge || box.y0 < edge || box.x1 > bin.w * GRID - edge || box.y1 > bin.d * GRID - edge) return false;
	return bin.cutouts
		.filter((c) => c.id !== ignore)
		.map(cutoutBox)
		.every(
			(o) =>
				box.x1 + CUTOUT_MARGIN <= o.x0 || box.x0 - CUTOUT_MARGIN >= o.x1 || box.y1 + CUTOUT_MARGIN <= o.y0 || box.y0 - CUTOUT_MARGIN >= o.y1
		);
}

/** Boxes read as a grid: each one's column and row, how wide and tall each is, and the gaps between them on average. */
export interface TidyGrid {
	col: number[];
	row: number[];
	widths: number[];
	heights: number[];
	gaps: { x: number; y: number };
}

/**
 * Boxes laid out roughly in rows and columns, read as a grid: boxes whose middles fall within
 * each other's span share a row (or column). When the columns can't be read from where they are
 * (two in one cell, or a row set off half a step), they're counted along each row instead. Each
 * column is as wide as its widest, each row as tall as its tallest.
 */
export function readGrid(boxes: Box[]): TidyGrid {
	/** Bands along an axis: each box in the band its middle falls in, the bands in order. */
	const bands = (lo: (b: Box) => number, hi: (b: Box) => number) => {
		const order = boxes.map((_, i) => i).sort((a, b) => (lo(boxes[a]) + hi(boxes[a])) / 2 - (lo(boxes[b]) + hi(boxes[b])) / 2);
		const of: number[] = [];
		const spans: { lo: number; hi: number }[] = [];
		for (const i of order) {
			const b = boxes[i];
			const mid = (lo(b) + hi(b)) / 2;
			const last = spans[spans.length - 1];
			if (last && mid <= last.hi) {
				last.hi = Math.max(last.hi, hi(b));
				last.lo = Math.min(last.lo, lo(b));
			} else spans.push({ lo: lo(b), hi: hi(b) });
			of[i] = spans.length - 1;
		}
		return { of, spans };
	};
	const rows = bands((b) => b.y0, (b) => b.y1);
	let cols = bands((b) => b.x0, (b) => b.x1);
	const cells = new Set(boxes.map((_, i) => `${rows.of[i]}:${cols.of[i]}`));
	const longest = Math.max(...rows.spans.map((_, r) => rows.of.filter((o) => o === r).length));
	if (cells.size < boxes.length || cols.spans.length > longest) {
		const of: number[] = [];
		for (let r = 0; r < rows.spans.length; r++) {
			const inRow = boxes.map((_, i) => i).filter((i) => rows.of[i] === r);
			inRow.sort((a, b) => boxes[a].x0 + boxes[a].x1 - boxes[b].x0 - boxes[b].x1).forEach((i, k) => (of[i] = k));
		}
		const n = Math.max(...of) + 1;
		const inCol = (k: number) => boxes.filter((_, i) => of[i] === k);
		cols = { of, spans: Array.from({ length: n }, (_, k) => ({ lo: Math.min(...inCol(k).map((b) => b.x0)), hi: Math.max(...inCol(k).map((b) => b.x1)) })) };
	}
	const size = (of: number[], n: number, extent: (b: Box) => number) => Array.from({ length: n }, (_, k) => Math.max(...boxes.filter((_, i) => of[i] === k).map(extent)));
	const gap = (spans: { lo: number; hi: number }[]) => {
		const gaps = spans.slice(1).map((sp, k) => sp.lo - spans[k].hi);
		return gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
	};
	return {
		col: cols.of,
		row: rows.of,
		widths: size(cols.of, cols.spans.length, (b) => b.x1 - b.x0),
		heights: size(rows.of, rows.spans.length, (b) => b.y1 - b.y0),
		gaps: { x: gap(cols.spans), y: gap(rows.spans) }
	};
}

/** Boxes put in their grid's cells, from `x0`, `y0`, `gx` and `gy` apart, each centred in its cell. How far to move each. */
function placeGrid(boxes: Box[], g: TidyGrid, at: { x0: number; y0: number; gx: number; gy: number }): { dx: number; dy: number }[] {
	const starts = (sizes: number[], from: number, gap: number) => sizes.reduce<number[]>((s, w, k) => [...s, k ? s[k - 1] + sizes[k - 1] + gap : from], []);
	const xs = starts(g.widths, at.x0, at.gx);
	const ys = starts(g.heights, at.y0, at.gy);
	return boxes.map((b, i) => ({
		dx: xs[g.col[i]] + (g.widths[g.col[i]] - (b.x1 - b.x0)) / 2 - b.x0,
		dy: ys[g.row[i]] + (g.heights[g.row[i]] - (b.y1 - b.y0)) / 2 - b.y0
	}));
}

/**
 * Tidy up, as in Figma: boxes in a neat grid (see readGrid), from where their top-left was, with
 * the spacing they had on average (at least `minGap`). How far to move each box.
 */
export function tidyBoxes(boxes: Box[], minGap = 2): { dx: number; dy: number }[] {
	if (boxes.length < 2) return boxes.map(() => ({ dx: 0, dy: 0 }));
	const g = readGrid(boxes);
	return placeGrid(boxes, g, {
		x0: Math.min(...boxes.map((b) => b.x0)),
		y0: Math.min(...boxes.map((b) => b.y0)),
		gx: Math.max(minGap, g.gaps.x),
		gy: Math.max(minGap, g.gaps.y)
	});
}

/**
 * Tidy up in a bin (`area`): boxes in a neat grid, spaced evenly across it, the gaps between
 * them the same as to its sides (at least `minGap`); or `gaps` apart where they're given, the
 * grid in the middle of the bin. How far to move each box.
 */
export function tidyInArea(boxes: Box[], area: Box, gaps: { x?: number; y?: number } = {}, minGap = 2): { dx: number; dy: number }[] {
	if (!boxes.length) return [];
	const g = readGrid(boxes);
	const fit = (sizes: number[], lo: number, hi: number, given?: number) => {
		const sum = sizes.reduce((a, b) => a + b, 0);
		const gap = given ?? Math.max(minGap, (hi - lo - sum) / (sizes.length + 1));
		return { gap, from: lo + (hi - lo - sum - (sizes.length - 1) * gap) / 2 };
	};
	const x = fit(g.widths, area.x0, area.x1, gaps.x);
	const y = fit(g.heights, area.y0, area.y1, gaps.y);
	return placeGrid(boxes, g, { x0: x.from, y0: y.from, gx: x.gap, gy: y.gap });
}

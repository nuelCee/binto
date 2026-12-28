import { computeGrid } from './layout';
import { DRAWER_CLEARANCE, GRID } from './spec';
import type { Drawer } from './types';

/** A piece of a split baseplate, in drawer mm (x to the right, y toward the front). */
export interface PlatePiece {
	x0: number;
	x1: number;
	y0: number;
	y1: number;
}

/**
 * Where to cut one side of the baseplate so every piece is at most `max` mm long.
 * Cuts fall on grid lines (between pockets), the outer pieces carry the drawer
 * margin, and the cells are shared out as evenly as possible.
 * Returns the piece edges from one end of the plate to the other.
 */
function cuts(length: number, cells: number, offset: number, max: number): number[] {
	const start = DRAWER_CLEARANCE;
	const end = length - DRAWER_CLEARANCE;
	if (end - start <= max || cells <= 1) return [start, end];
	for (let pieces = 2; pieces <= cells; pieces++) {
		const edges = [start];
		for (let k = 1; k < pieces; k++) edges.push(offset + Math.round((cells * k) / pieces) * GRID);
		edges.push(end);
		if (edges.every((e, i) => i === 0 || e - edges[i - 1] <= max)) return edges;
	}
	// Even one cell per piece is too long (a tiny printer): cut at every grid line anyway.
	return [start, ...Array.from({ length: cells - 1 }, (_, k) => offset + (k + 1) * GRID), end];
}

/**
 * The baseplate test: a strip up the plate's left side and one along its front edge, `band`
 * wide, each cut where the plate is. Laid in the drawer as an L (the front one starting where
 * the side one ends), they show the plate's width and depth, and where its pieces meet, on one
 * quick plate.
 */
export function testStrips(pieces: PlatePiece[], band: number): { across: PlatePiece[]; along: PlatePiece[] } {
	const xs = [...new Set(pieces.flatMap((p) => [p.x0, p.x1]))].sort((a, b) => a - b);
	const ys = [...new Set(pieces.flatMap((p) => [p.y0, p.y1]))].sort((a, b) => a - b);
	const [x0, y1] = [xs[0], ys.at(-1)!];
	return {
		across: xs.slice(1).map((x, i) => ({ x0: i === 0 ? x0 + band : xs[i], x1: x, y0: y1 - band, y1 })),
		along: ys.slice(1).map((y, j) => ({ x0, x1: x0 + band, y0: ys[j], y1: y }))
	};
}

/** Split a drawer's baseplate into pieces that fit a `maxW` × `maxD` mm print area. */
export function splitBaseplate(drawer: Drawer, maxW: number, maxD: number): PlatePiece[] {
	const grid = computeGrid(drawer);
	const xs = cuts(drawer.width, grid.cols, grid.offsetX, maxW);
	const ys = cuts(drawer.depth, grid.rows, grid.offsetY, maxD);
	const pieces: PlatePiece[] = [];
	for (let j = 0; j + 1 < ys.length; j++) {
		for (let i = 0; i + 1 < xs.length; i++) pieces.push({ x0: xs[i], x1: xs[i + 1], y0: ys[j], y1: ys[j + 1] });
	}
	return pieces;
}

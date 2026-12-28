import type { Vec2 } from '../gridfinity/types';
import { boardSlots, holderRect, SKADIS, slotCentre, type BoardRect, type Slot } from './skadis';

/**
 * The space things take on a pegboard, by their real shapes rather than boxes round them: each
 * holder's blocks and the zone its tool takes (see zones.svelte.ts), and the wall screws' caps.
 * Two things clash when their shapes come closer than SPACE_GAP; the zones already stand a few
 * mm off their tools, so that's a hair. Board mm, y down.
 */
export const SPACE_GAP = 1;

export interface Shape {
	polys: Vec2[][];
	box: BoardRect;
}

const boxOf = (polys: Vec2[][]): BoardRect => {
	const pts = polys.flat();
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** Shapes drawn in a holder's own frame (wall mm, z up), hung with its hook's arm on `slot`'s bottom edge. */
export function placeShape(polys: Vec2[][], hook: Vec2, slot: Slot): Shape {
	const [sx, sy] = slotCentre(slot);
	const [ox, oy] = [sx - hook[0], sy + hook[1] + SKADIS.slotHeight / 2];
	const placed = polys.filter((p) => p.length >= 3).map((p) => p.map(([x, z]): Vec2 => [ox + x, oy - z]));
	return { polys: placed, box: boxOf(placed) };
}

/** A rectangle as a shape (a screw's cap, say). */
export const rectShape = (r: BoardRect): Shape => ({
	polys: [
		[
			[r.x0, r.y0],
			[r.x1, r.y0],
			[r.x1, r.y1],
			[r.x0, r.y1]
		]
	],
	box: r
});

/** The shortest distance between two segments. */
function segmentDistance(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
	const cross = (o: Vec2, p: Vec2, q: Vec2) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
	const [d1, d2, d3, d4] = [cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)];
	if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
	const toSegment = (p: Vec2, s: Vec2, e: Vec2) => {
		const [dx, dy] = [e[0] - s[0], e[1] - s[1]];
		const l2 = dx * dx + dy * dy;
		const t = l2 ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l2)) : 0;
		return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dy);
	};
	return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

/** Whether a point is inside a set of outlines (even-odd, so holes count as outside). */
function inside([x, y]: Vec2, polys: Vec2[][]): boolean {
	let odd = false;
	for (const p of polys) {
		for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
			const [xi, yi] = p[i];
			const [xj, yj] = p[j];
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
		}
	}
	return odd;
}

/** Whether two shapes overlap, or come closer than `gap`. */
export function shapesClash(a: Shape, b: Shape, gap = SPACE_GAP): boolean {
	const [p, q] = [a.box, b.box];
	if (p.x1 + gap <= q.x0 || q.x1 + gap <= p.x0 || p.y1 + gap <= q.y0 || q.y1 + gap <= p.y0) return false;
	// One inside the other, with no edges crossing.
	if (a.polys.some((poly) => inside(poly[0], b.polys)) || b.polys.some((poly) => inside(poly[0], a.polys))) return true;
	for (const pa of a.polys) {
		for (let i = 0; i < pa.length; i++) {
			const [s, e] = [pa[i], pa[(i + 1) % pa.length]];
			// Edges far from the other shape can't be near any of its edges.
			if (Math.max(s[0], e[0]) + gap < q.x0 || Math.min(s[0], e[0]) - gap > q.x1 || Math.max(s[1], e[1]) + gap < q.y0 || Math.min(s[1], e[1]) - gap > q.y1) continue;
			for (const pb of b.polys) {
				for (let j = 0; j < pb.length; j++) if (segmentDistance(s, e, pb[j], pb[(j + 1) % pb.length]) < gap) return true;
			}
		}
	}
	return false;
}

/**
 * The first slot, reading the board from the top left, where something with this `footprint`
 * (its own frame, as holderRect takes it) hangs on the board, its `shape` clear of everything
 * `taken`. Null when there's no room.
 */
export function freeSlotFor(board: { width: number; height: number }, footprint: Vec2[][], shape: Vec2[][], hook: Vec2, taken: Shape[]): Slot | null {
	for (const slot of boardSlots(board.width, board.height)) {
		const r = holderRect(footprint, hook, slot);
		if (r.x0 < 0 || r.y0 < 0 || r.x1 > board.width || r.y1 > board.height) continue;
		const placed = placeShape(shape, hook, slot);
		if (!taken.some((t) => shapesClash(placed, t))) return slot;
	}
	return null;
}

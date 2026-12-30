import { GRIP } from './spec';
import type { Cutout, Vec2 } from './types';

/**
 * Finger grips. A grip widens a tool's pocket across the tool, both sides, so a thumb and a
 * finger go down beside it and pinch it out. It's part of the pocket (one outline, one floor,
 * one chamfer), not a hole cut over it.
 *
 * It's placed by a point (`Cutout.grip`): the tool's middle to start with, moved on the pad on
 * the tool's card. Along the tool, the point slides the grip; across it, it makes the grip
 * one-sided. The grip crosses the tool one way wherever it is (`gripAxis`: across the tool's
 * narrow side), so it never tilts as it's moved.
 *
 * Everything here is in the cutout's own frame: mm from its centre, y down, before its rotation.
 */

type Shape = Pick<Cutout, 'shape' | 'width' | 'height' | 'outline' | 'clearance'>;

/** The tool's edge as polygons: a traced outline as drawn (its clearance is added by `gripOutline`). */
export function toolPolys(c: Shape): Vec2[][] {
	if (c.shape === 'outline') return c.outline ?? [];
	if (c.shape === 'circle') {
		const r = c.width / 2;
		return [Array.from({ length: 72 }, (_, k) => [r * Math.cos((k / 72) * 2 * Math.PI), r * Math.sin((k / 72) * 2 * Math.PI)] as Vec2)];
	}
	const [w, h] = [c.width / 2, c.height / 2];
	return [[[-w, -h], [w, -h], [w, h], [-w, h]]];
}

/** Whether a point is on the tool (even-odd, so not in a hole through it). */
export function onTool(polys: Vec2[][], [x, y]: Vec2): boolean {
	let inside = false;
	for (const poly of polys) {
		for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
			const [xi, yi] = poly[i];
			const [xj, yj] = poly[j];
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
		}
	}
	return inside;
}

const unit = (angle: number): Vec2 => [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];

/** How near (degrees) a traced tool lies to square on its sheet for its grip to be set square too. */
const SQUARE = 4;

/**
 * The way a tool's grip crosses it (degrees clockwise from +x, 0 ≤ angle < 180): across its
 * narrow side. One way for the whole tool, so the grip keeps it wherever it's moved. A traced
 * tool's narrow side is that of the smallest box that holds it, whichever way it lay in the
 * photo; one lying all but square on the sheet is taken as square.
 */
export function gripAxis(c: Shape): number {
	if (c.shape !== 'outline') return c.shape === 'rect' && c.width < c.height ? 0 : 90;
	const pts = toolPolys(c).flat();
	if (!pts.length) return 90;
	/** The box round the tool turned to `angle`: its size along that way, and across it. */
	const box = (angle: number) => {
		const [dx, dy] = unit(angle);
		let [lo, hi, lo2, hi2] = [Infinity, -Infinity, Infinity, -Infinity];
		for (const [x, y] of pts) {
			const [u, v] = [x * dx + y * dy, -x * dy + y * dx];
			if (u < lo) lo = u;
			if (u > hi) hi = u;
			if (v < lo2) lo2 = v;
			if (v > hi2) hi2 = v;
		}
		return { along: hi - lo, across: hi2 - lo2 };
	};
	let best = { angle: 0, area: Infinity };
	const tryAngle = (angle: number) => {
		const b = box(angle);
		if (b.along * b.across < best.area - 1e-9) best = { angle, area: b.along * b.across };
	};
	// Every 2°, then to a tenth of a degree round the best of those.
	for (let a = 0; a < 90; a += 2) tryAngle(a);
	const coarse = best.angle;
	for (let a = coarse - 2; a <= coarse + 2; a += 0.1) tryAngle(a);
	const b = box(best.angle);
	const angle = (((b.along <= b.across ? best.angle : best.angle + 90) % 180) + 180) % 180;
	for (const square of [0, 90, 180]) if (Math.abs(angle - square) <= SQUARE) return square % 180;
	return Math.round(angle * 10) / 10;
}

/**
 * Where along a tool (mm along it, the way across it being `angle`) the middle of its grip can
 * be: the whole grip stays within the tool's length, so at the tool's end its side is level with
 * the end. (`inset` is how far in from each end that is.) Null for a tool with no length.
 */
function runAlong(polys: Vec2[][], angle: number): { from: number; to: number; inset: number } | null {
	const [dx, dy] = unit(angle);
	const along = polys.flat().map(([x, y]) => -x * dy + y * dx);
	if (!along.length) return null;
	const [from, to] = [Math.min(...along), Math.max(...along)];
	if (to - from < 1e-6) return null;
	const inset = Math.min(GRIP.width, to - from) / 2;
	return { from: from + inset, to: to - inset, inset };
}

/** A tool's grip: the way it crosses the tool (`gripAxis`), and how far along the tool its middle can be put, each way. */
export function gripRun(c: Shape): { angle: number; from: number; to: number } | null {
	const angle = gripAxis(c);
	const run = runAlong(toolPolys(c), angle);
	return run && { angle, from: run.from, to: run.to };
}

/** Where the line across the tool at `station` (mm along it) runs through the tool: stretches of it, as mm across. */
function stretches(polys: Vec2[][], [dx, dy]: Vec2, station: number): [number, number][] {
	const hits: number[] = [];
	for (const poly of polys) {
		for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
			// Along the tool is the way across it, turned a quarter.
			const sa = -poly[j][0] * dy + poly[j][1] * dx - station;
			const sb = -poly[i][0] * dy + poly[i][1] * dx - station;
			if (sa > 0 === sb > 0) continue;
			const t = sa / (sa - sb);
			const [ta, tb] = [poly[j][0] * dx + poly[j][1] * dy, poly[i][0] * dx + poly[i][1] * dy];
			hits.push(ta + (tb - ta) * t);
		}
	}
	hits.sort((a, b) => a - b);
	const out: [number, number][] = [];
	for (let k = 0; k + 1 < hits.length; k += 2) if (hits[k + 1] - hits[k] > 1e-6) out.push([hits[k], hits[k + 1]]);
	return out;
}

/**
 * The tool under a grip whose point is `p`: where along the tool it is (kept within the tool's
 * length, for a point by its end or past it), and the tool's two edges there, as mm across it. The edges are the
 * outermost under the grip's whole width, not on one line: so the grip clears the tool's widest
 * part there, and a notch or a cut corner under it doesn't count. Where the tool is in more than
 * one piece across (a pair of handles), it's the piece under the point, or nearest it.
 */
function under(polys: Vec2[][], angle: number, p: Vec2): { station: number; lo: number; hi: number } | null {
	const d = unit(angle);
	const run = runAlong(polys, angle);
	if (!run) return null;
	const [from, to] = [run.from - run.inset, run.to + run.inset];
	const station = Math.max(run.from, Math.min(run.to, -p[0] * d[1] + p[1] * d[0]));
	const t = p[0] * d[0] + p[1] * d[1];
	const away = ([lo, hi]: [number, number]) => (t < lo ? lo - t : t > hi ? t - hi : 0);
	const here = stretches(polys, d, station).sort((a, b) => away(a) - away(b))[0];
	if (!here) return null;
	let [lo, hi] = here;
	const STEPS = 4;
	for (let k = -STEPS; k <= STEPS; k++) {
		const beside = station + ((k / STEPS) * GRIP.width) / 2;
		if (!k || beside <= from || beside >= to) continue;
		for (const [a, b] of stretches(polys, d, beside)) {
			// The same piece of the tool: it overlaps the stretch under the point.
			if (b <= here[0] || a >= here[1]) continue;
			lo = Math.min(lo, a);
			hi = Math.max(hi, b);
		}
	}
	return { station, lo, hi };
}

/**
 * A bar with squircle corners, `length` along x and `width` along y, about the origin: each
 * corner a quarter superellipse (GRIP.squircle; 2 would be a circle's arc, more is squarer), so
 * it's neither a rounded square nor a round end.
 */
function squircleBar(length: number, width: number, r: number): Vec2[] {
	const radius = Math.max(0, Math.min(r, length / 2, width / 2));
	const e = 2 / GRIP.squircle;
	const pts: Vec2[] = [];
	const corners: [number, number, number][] = [
		[length / 2 - radius, width / 2 - radius, 0],
		[-length / 2 + radius, width / 2 - radius, 90],
		[-length / 2 + radius, -width / 2 + radius, 180],
		[length / 2 - radius, -width / 2 + radius, 270]
	];
	const STEPS = 14;
	for (const [cx, cy, from] of corners) {
		for (let k = 0; k <= STEPS; k++) {
			const t = ((from + (k / STEPS) * 90) * Math.PI) / 180;
			const [cos, sin] = [Math.cos(t), Math.sin(t)];
			pts.push([cx + radius * Math.sign(cos) * Math.abs(cos) ** e, cy + radius * Math.sign(sin) * Math.abs(sin) ** e]);
		}
	}
	return pts;
}

type Gripped = Shape & Pick<Cutout, 'grip'>;

/** How far a grip's point can be put from the tool's edge and still move the grip: the pad on its card reaches this far round the tool. */
export const GRIP_ROOM = GRIP.most;

/**
 * The widening a cutout's grip makes: a bar across the tool (`gripAxis`), reaching GRIP.reach
 * past its edge (and its clearance) each side when its point is in the middle of the tool's
 * width. Moved to one side of the middle, the other side draws back, and on back inside the
 * tool, so nothing of it shows there by the time the point is at the tool's edge: a grip on one
 * side only. Moved on past the edge, that side reaches further out with it, up to GRIP.most (with
 * the point GRIP_ROOM past the edge) and no further. Null without a grip, or for a tool with no
 * width to cross.
 */
export function gripOutline(c: Gripped): Vec2[] | null {
	if (!c.grip) return null;
	const p: Vec2 = [c.grip.x, c.grip.y];
	const angle = gripAxis(c);
	const at = under(toolPolys(c), angle, p);
	if (!at) return null;
	const [dx, dy] = unit(angle);
	// Half the tool's width there (to the pocket's edge), its middle, and how far to one side of the middle the point is.
	const half = (at.hi - at.lo) / 2 + (c.shape === 'outline' ? (c.clearance ?? 0) : 0);
	const mid = (at.lo + at.hi) / 2;
	const aside = p[0] * dx + p[1] * dy - mid;
	// Drawn back, a side ends this far inside the tool's edge: clear of a notch or a cut corner there.
	const inside = Math.min(half, GRIP.corner + GRIP.blend);
	/** How far past the pocket's edge the grip reaches on the side the point is `toward` (mm from the middle, that way): less than nothing is inside the tool. */
	const reach = (toward: number) =>
		toward >= 0 ? GRIP.reach + (GRIP.most - GRIP.reach) * Math.min(1, Math.max(0, toward - half) / GRIP_ROOM) : GRIP.reach - Math.min(1, -toward / half) * (GRIP.reach + inside);
	const [ahead, behind] = [reach(aside), reach(-aside)];
	const centre = mid + (ahead - behind) / 2;
	const [cx, cy] = [centre * dx - at.station * dy, centre * dy + at.station * dx];
	return squircleBar(2 * half + ahead + behind, GRIP.width, GRIP.corner).map(([x, y]) => [cx + x * dx - y * dy, cy + x * dy + y * dx] as Vec2);
}

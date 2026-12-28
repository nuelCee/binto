import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../gridfinity/types';
import { joined, smoothOutline, smoothStretches } from './smooth';

/** How far `p` is from the nearest edge of a closed outline. */
function fromEdge(poly: Vec2[], [px, py]: Vec2): number {
	let best = Infinity;
	poly.forEach(([ax, ay], i) => {
		const [bx, by] = poly[(i + 1) % poly.length];
		const [ex, ey] = [bx - ax, by - ay];
		const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)));
		best = Math.min(best, Math.hypot(px - ax - t * ex, py - ay - t * ey));
	});
	return best;
}

function inside(poly: Vec2[], [px, py]: Vec2): boolean {
	let odd = false;
	poly.forEach(([ax, ay], i) => {
		const [bx, by] = poly[(i + 1) % poly.length];
		if (ay > py !== by > py && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) odd = !odd;
	});
	return odd;
}

/** The furthest the smoothed line goes in over the tool, and the furthest it stands off it. */
function strays(poly: Vec2[], line: Vec2[]) {
	let [into, away] = [0, 0];
	for (const p of line) {
		const d = fromEdge(poly, p);
		if (inside(poly, p)) into = Math.max(into, d);
		else away = Math.max(away, d);
	}
	return { into, away };
}

const SQUARE: Vec2[] = [[10, 10], [50, 10], [50, 50], [10, 50]];
/** A square with a square notch taken out of its top right: one inward corner, at (30, 30). */
const ELL: Vec2[] = [[0, 0], [30, 0], [30, 30], [60, 30], [60, 60], [0, 60]];
/** A tool the trace made facets of: round, 20 mm across its radius, a point every 15°. */
const ROUND: Vec2[] = Array.from({ length: 24 }, (_, i): Vec2 => [100 + 20 * Math.cos((i * Math.PI) / 12), 80 + 20 * Math.sin((i * Math.PI) / 12)]);
/** A knobbly outline: its points round a centre, in and out by turns. */
const KNOBBLY: Vec2[] = Array.from({ length: 40 }, (_, i): Vec2 => {
	const r = 40 + 9 * Math.sin(i * 1.7) + 6 * Math.cos(i * 2.9);
	return [r * Math.cos((i * Math.PI) / 20), r * Math.sin((i * Math.PI) / 20)];
});

describe('smoothing an outline', () => {
	it('leaves it as it is at none: the same points, joined by straight edges', () => {
		expect(smoothOutline(SQUARE, 0)).toEqual(SQUARE);
		expect(smoothStretches(SQUARE, 0)).toEqual(SQUARE.map((a, i) => [a, SQUARE[(i + 1) % 4]]));
	});

	it('makes a faceted round tool round, without shrinking it', () => {
		const line = smoothOutline(ROUND, 0.5);
		const radii = line.map(([x, y]) => Math.hypot(x - 100, y - 80));
		// The facets' own radius runs from 19.83 (the middle of an edge) to 20 (a point).
		expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.02);
		expect(Math.min(...radii)).toBeGreaterThan(19.83);
		expect(Math.max(...radii)).toBeLessThan(20);
	});

	it('rounds an outward corner closely: never far in over the tool, and more with more smoothing', () => {
		const corner = (amount: number) => Math.min(...smoothOutline(SQUARE, amount).map(([x, y]) => Math.hypot(x - 50, y - 50)));
		const [half, full] = [corner(0.5), corner(1)];
		expect(half).toBeGreaterThan(0.15);
		expect(half).toBeLessThanOrEqual(0.31);
		expect(full).toBeGreaterThan(half);
		expect(full).toBeLessThanOrEqual(0.61);
		for (const amount of [0.25, 0.5, 1]) {
			const { into, away } = strays(SQUARE, smoothOutline(SQUARE, amount));
			expect(into).toBeLessThanOrEqual(0.6 * amount + 0.01);
			// Beside the corner the line swells out a touch, far less than any clearance.
			expect(away).toBeLessThan(0.3);
		}
	});

	it('keeps a straight edge straight', () => {
		// A ruler: its long edges run on, out of reach of its corners.
		const ruler: Vec2[] = [[0, 0], [150, 0], [150, 25], [0, 25]];
		const stretches = smoothStretches(ruler, 1);
		// Past the rounding at each end, the top edge is one straight run along y = 0: no point in its middle.
		const top = stretches[0];
		const past = top.findIndex(([x]) => x > 75);
		const [from, to] = [top[past - 1], top[past]];
		expect(to[0] - from[0]).toBeGreaterThan(90);
		expect(Math.abs(from[1])).toBeLessThan(0.03);
		expect(Math.abs(to[1])).toBeLessThan(0.03);
		expect(Math.max(...top.map(([, y]) => Math.abs(y)))).toBeLessThanOrEqual(0.61);
	});

	it('fills an inward corner, away from the tool', () => {
		const line = smoothOutline(ELL, 1);
		// Where the line passes the corner at (30, 30): out in the notch, not in over the tool.
		const nearest = line.reduce((a, b) => (Math.hypot(a[0] - 30, a[1] - 30) < Math.hypot(b[0] - 30, b[1] - 30) ? a : b));
		expect(inside(ELL, nearest)).toBe(false);
		const off = Math.hypot(nearest[0] - 30, nearest[1] - 30);
		expect(off).toBeGreaterThan(1);
		expect(off).toBeLessThanOrEqual(3.01);
	});

	it('keeps a pointed tip pointed', () => {
		// A blade 60 long, 10 wide at its heel.
		const blade: Vec2[] = [[0, 0], [60, 5], [0, 10]];
		const reach = Math.max(...smoothOutline(blade, 1).map(([x]) => x));
		expect(reach).toBeGreaterThan(59.4);
	});

	it('stays close to a knobbly outline all the way round', () => {
		for (const amount of [0.3, 0.6, 1]) {
			const line = smoothOutline(KNOBBLY, amount);
			const { into, away } = strays(KNOBBLY, line);
			expect(into).toBeLessThanOrEqual(0.6 * amount + 0.05);
			expect(away).toBeLessThanOrEqual(3 * amount + 0.05);
			expect(line.flat().every(Number.isFinite)).toBe(true);
		}
	});

	it('gives the stretch of line after each point, end to end', () => {
		const stretches = smoothStretches(KNOBBLY, 0.5);
		expect(stretches).toHaveLength(KNOBBLY.length);
		stretches.forEach((stretch, i) => {
			expect(stretch.length).toBeGreaterThan(1);
			expect(stretch.at(-1)).toEqual(stretches[(i + 1) % stretches.length][0]);
			// It starts by its own point.
			expect(Math.hypot(stretch[0][0] - KNOBBLY[i][0], stretch[0][1] - KNOBBLY[i][1])).toBeLessThanOrEqual(1.5);
		});
		expect(joined(stretches)).toHaveLength(stretches.reduce((sum, s) => sum + s.length - 1, 0));
	});

	it('takes points on top of each other as one', () => {
		const doubled: Vec2[] = [[10, 10], [50, 10], [50, 10], [50, 50], [10, 50], [10, 50], [10, 50]];
		const stretches = smoothStretches(doubled, 1);
		expect(stretches).toHaveLength(doubled.length);
		expect(stretches.flat(2).every(Number.isFinite)).toBe(true);
		// The same line as without the spare points.
		expect(joined(stretches)).toEqual(smoothOutline(SQUARE, 1));
		// Too few points left to round: as it is.
		const flat: Vec2[] = [[0, 0], [10, 0], [10, 0], [0, 0]];
		expect(smoothOutline(flat, 1)).toEqual(flat);
		// Points a hair apart that lead back onto the first: nothing to go by, so as it is.
		const knot: Vec2[] = [[0, 0], [2e-4, 0], [1e-4, 0], [0, 0], [10, 0], [10, 10], [0, 10]];
		expect(smoothOutline(knot, 1)).toEqual(knot);
	});

	it("leaves the line's spare points out, however finely it was worked out", () => {
		const round = KNOBBLY.reduce((sum, [x, y], i) => sum + Math.hypot(KNOBBLY[(i + 1) % KNOBBLY.length][0] - x, KNOBBLY[(i + 1) % KNOBBLY.length][1] - y), 0);
		// Worked out every half millimetre; kept, a point every millimetre and a half at most.
		for (const amount of [0.25, 0.5, 1]) expect(smoothOutline(KNOBBLY, amount).length).toBeLessThan(round / 1.5);
	});
});

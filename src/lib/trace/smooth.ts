import type { Vec2 } from '../gridfinity/types';

/**
 * Smoothing a traced outline.
 *
 * A trace is a polygon: its points lie on the tool's edge and straight lines join them, so a
 * curved tool comes out faceted, with a corner at every point. Smoothing blurs the line along
 * itself (a Gaussian, worked out exactly for straight edges, so nothing is lost to sampling):
 * the facets melt into curves and the corners round. The points themselves stay where they are,
 * as the handles the line is pulled by.
 *
 * The line is kept close to the tool, so the tool still drops in its pocket:
 * - An outward corner would be cut across, over the tool. It keeps only part of its pull, so the
 *   line rounds it closely, and the blur is held back wherever the line would move in over the
 *   tool by more than a little (CUT_IN_MM at full smoothing, inside any clearance worth printing).
 * - An inward corner fills in, away from the tool, which only adds room: it may go further.
 * - A straight edge stays straight, and a pointed tip stays pointed.
 */

/** At full smoothing: how far along the line the blur reaches (mm, the Gaussian's sigma). */
const BLUR_MM = 6;
/** At full smoothing: the most the line may move in over the tool (mm), no more than a trace is off by itself. */
const CUT_IN_MM = 0.6;
/** At full smoothing: the most the line may move away from the tool, filling an inward corner (mm). */
const FILL_MM = 3;
/**
 * How much of its pull an outward corner keeps (an inward one keeps it all). At 1 the blur cuts
 * the corner off; at 0 the line passes through the point and swells out either side of it.
 */
const OUTWARD_PULL = 0.5;
/** How fast the blur comes back away from a corner that holds it back: gently, so the line has no kink. */
const EASE = 0.1;
/** Samples along the line near a point are this far apart at most (mm). */
const STEP_MM = 0.5;
/**
 * Dropping the samples the line doesn't need moves it by no more than this (mm): too little to
 * see or to print, and every point left costs the pocket's chamfer a piece to build.
 */
const THIN_MM = 0.03;
/** Points closer than this are one point: the edge between them has no direction (mm). */
const SAME_MM = 1e-4;

const pdf = (z: number) => Math.exp(-0.5 * z * z) * 0.3989422804014327;
/** The normal distribution up to `z` (Abramowitz and Stegun 26.2.17, good to 1e-7). */
function cdf(z: number): number {
	const t = 1 / (1 + 0.2316419 * Math.abs(z));
	const d = pdf(z) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
	return z >= 0 ? 1 - d : d;
}

/**
 * A closed outline smoothed by `amount` (0 to 1), as the stretch of line after each point: from
 * where that point's place on the smoothed line is, to the next point's. At 0 each is the
 * straight edge. Joined end to end (see `joined`) they are the whole outline.
 */
export function smoothStretches(points: readonly Vec2[], amount: number): Vec2[][] {
	const count = points.length;
	const straight = (): Vec2[][] =>
		points.map((a, i) => {
			const b = points[(i + 1) % count];
			return [
				[a[0], a[1]],
				[b[0], b[1]]
			];
		});
	if (!(amount > 0) || count < 3) return straight();
	amount = Math.min(1, amount);

	// The edges with some length, each from its point to the next: the outline with points that
	// sit on top of each other counted once.
	const edges: number[] = [];
	for (let i = 0; i < count; i++) {
		const [a, b] = [points[i], points[(i + 1) % count]];
		if (Math.hypot(b[0] - a[0], b[1] - a[1]) > SAME_MM) edges.push(i);
	}
	const n = edges.length;
	if (n < 3) return straight();

	// Edge e runs from point e to point e + 1: where it starts along the line, and its direction.
	const X = new Float64Array(n);
	const Y = new Float64Array(n);
	for (let e = 0; e < n; e++) [X[e], Y[e]] = points[edges[e]];
	const pos = new Float64Array(n + 1);
	const dx = new Float64Array(n);
	const dy = new Float64Array(n);
	let area = 0;
	for (let e = 0; e < n; e++) {
		const f = (e + 1) % n;
		const l = Math.hypot(X[f] - X[e], Y[f] - Y[e]);
		// Points a hair apart, strung back onto one another: no direction to go by, so it's left as it is.
		if (!(l > 0)) return straight();
		dx[e] = (X[f] - X[e]) / l;
		dy[e] = (Y[f] - Y[e]) / l;
		pos[e + 1] = pos[e] + l;
		area += X[e] * Y[f] - X[f] * Y[e];
	}
	const length = pos[n];
	/** Which way the outline goes round: an edge's outside is to one side going one way, the other going the other. */
	const turn = Math.sign(area) || 1;
	// A small outline takes less: the blur never reaches halfway round it.
	const most = Math.min(BLUR_MM * amount, length / 10);
	const cutIn = CUT_IN_MM * amount;
	const fill = FILL_MM * amount;

	// How each point's corner pulls the line: by its change of direction, an outward one by less.
	const pullX = new Float64Array(n);
	const pullY = new Float64Array(n);
	for (let v = 0; v < n; v++) {
		const i = (v + n - 1) % n;
		const outward = Math.sign(dx[i] * dy[v] - dy[i] * dx[v]) === turn;
		const keep = outward ? OUTWARD_PULL : 1;
		pullX[v] = keep * (dx[v] - dx[i]);
		pullY[v] = keep * (dy[v] - dy[i]);
	}

	/** Where point `k` is along the line, counting on round it (and back) past its start. */
	const posOf = (k: number) => pos[((k % n) + n) % n] + length * Math.floor(k / n);
	let [bx, by] = [0, 0];
	/**
	 * The line at `s` along it (on edge `e`), blurred by `sigma`, into `bx`, `by`. Each straight
	 * edge's share of a Gaussian is exact: its own line, weighted by how much of the bell lies
	 * over it, and at each point between two edges the bell's height there times the corner's pull.
	 */
	function blur(s: number, e: number, sigma: number) {
		const reach = 4 * sigma;
		// The points within reach: from the furthest one back along the line, to the furthest one on.
		let k0 = e + 1;
		while (k0 - 1 > e + 1 - n && posOf(k0 - 1) > s - reach) k0--;
		let k1 = e;
		while (k1 + 1 < e + n && posOf(k1 + 1) < s + reach) k1++;
		if (k1 < k0) {
			// None: this far from its ends, a straight edge stays as it is.
			bx = X[e] + dx[e] * (s - pos[e]);
			by = Y[e] + dy[e] * (s - pos[e]);
			return;
		}
		let [x, y, before] = [0, 0, 0];
		for (let k = k0; k <= k1; k++) {
			const v = ((k % n) + n) % n;
			const i = (v + n - 1) % n;
			const at = posOf(k);
			const z = (at - s) / sigma;
			const upTo = cdf(z);
			// The edge that ends at this point, carried on to `s`.
			x += (upTo - before) * (X[v] + dx[i] * (s - at));
			y += (upTo - before) * (Y[v] + dy[i] * (s - at));
			const height = sigma * pdf(z);
			x += height * pullX[v];
			y += height * pullY[v];
			before = upTo;
		}
		// And the edge that starts at the last of them.
		const v = ((k1 % n) + n) % n;
		const at = posOf(k1);
		bx = x + (1 - before) * (X[v] + dx[v] * (s - at));
		by = y + (1 - before) * (Y[v] + dy[v] * (s - at));
	}

	// Samples: every point, and along each edge near its ends. (Its middle, out of the blur's
	// reach, stays straight.) `first[e]` is the sample at point e.
	const step = Math.min(STEP_MM, Math.max(0.2, most / 8));
	const near = 4 * most + step;
	const at: number[] = [];
	const on: number[] = [];
	const first = new Int32Array(n + 1);
	for (let e = 0; e < n; e++) {
		first[e] = at.length;
		const l = pos[e + 1] - pos[e];
		const pieces = Math.max(1, Math.ceil(l / step));
		for (let k = 0; k < pieces; k++) {
			const d = (l * k) / pieces;
			if (k > 0 && d > near && l - d > near) continue;
			at.push(pos[e] + d);
			on.push(e);
		}
	}
	const m = at.length;
	first[n] = m;

	/** How far the blur moves sample `i`, as a share of how far it may go that way. */
	const moved = (i: number, sigma: number) => {
		const e = on[i];
		const s = at[i];
		blur(s, e, sigma);
		const mx = bx - (X[e] + dx[e] * (s - pos[e]));
		const my = by - (Y[e] + dy[e] * (s - pos[e]));
		// In over the tool: against the outside of its edge (at a point, of either of its edges).
		let into = (mx * dy[e] - my * dx[e]) * turn < 0;
		if (s === pos[e]) {
			const p = (e + n - 1) % n;
			into ||= (mx * dy[p] - my * dx[p]) * turn < 0;
		}
		return Math.hypot(mx, my) / (into ? cutIn : fill);
	};
	// The most blur each sample can take before it has moved too far.
	const allowed = new Float64Array(m).fill(most);
	for (let i = 0; i < m; i++) {
		if (moved(i, most) <= 1) continue;
		let [lo, hi] = [0, most];
		for (let k = 0; k < 8; k++) {
			const mid = (lo + hi) / 2;
			if (moved(i, mid) <= 1) lo = mid;
			else hi = mid;
		}
		allowed[i] = lo;
	}
	// Round a sample that's held back, the blur comes back gently, so the line stays smooth there.
	const sigma = new Float64Array(m).fill(most);
	const ease = EASE / most;
	for (let j = 0; j < m; j++) {
		if (allowed[j] >= most) continue;
		sigma[j] = Math.min(sigma[j], allowed[j]);
		for (const way of [1, -1]) {
			for (let k = 1; k < m; k++) {
				const i = (((j + way * k) % m) + m) % m;
				let d = Math.abs(at[i] - at[j]);
				d = Math.min(d, length - d);
				const v = allowed[j] + ease * d * d;
				if (v >= most) break;
				if (v < sigma[i]) sigma[i] = v;
			}
		}
	}

	const cx = new Float64Array(m);
	const cy = new Float64Array(m);
	for (let i = 0; i < m; i++) {
		// With next to no blur it's the edge itself.
		if (sigma[i] < 1e-3) blur(at[i], on[i], 0);
		else blur(at[i], on[i], sigma[i]);
		cx[i] = bx;
		cy[i] = by;
	}

	// Each edge's stretch: from its point's sample to the next point's, without the samples it
	// doesn't need.
	const stretches: Vec2[][] = [];
	for (let e = 0; e < n; e++) {
		const stretch: Vec2[] = [];
		for (let i = first[e]; i <= first[e + 1]; i++) stretch.push([cx[i % m], cy[i % m]]);
		stretches.push(thinned(stretch, THIN_MM));
	}
	// Back to the outline's own points: between two on top of each other there's no line, just the place.
	const out = new Array<Vec2[]>(count);
	for (let e = 0; e < n; e++) {
		out[edges[e]] = stretches[e];
		const start = stretches[e][0];
		const before = edges[(e + n - 1) % n];
		for (let i = (edges[e] + count - 1) % count; i !== before; i = (i + count - 1) % count) out[i] = [[start[0], start[1]]];
	}
	return out;
}

/** A whole outline from its stretches: each ends where the next one starts, so its last point is left to that one. */
export const joined = (stretches: Vec2[][]): Vec2[] => stretches.flatMap((stretch) => (stretch.length > 1 ? stretch.slice(0, -1) : []));

/** A closed outline smoothed by `amount` (0 to 1): at 0, the outline itself. */
export const smoothOutline = (points: readonly Vec2[], amount: number): Vec2[] => joined(smoothStretches(points, amount));

/** An open line without the points it doesn't need: both ends stay, and none of it moves more than `tolerance`. */
function thinned(line: Vec2[], tolerance: number): Vec2[] {
	if (line.length < 3) return line;
	const keep = new Uint8Array(line.length);
	keep[0] = keep[line.length - 1] = 1;
	const spans: [number, number][] = [[0, line.length - 1]];
	while (spans.length) {
		const [a, b] = spans.pop()!;
		const [ax, ay] = line[a];
		const [ex, ey] = [line[b][0] - ax, line[b][1] - ay];
		const l2 = ex * ex + ey * ey;
		let [worst, split] = [-1, a];
		for (let i = a + 1; i < b; i++) {
			const [qx, qy] = [line[i][0] - ax, line[i][1] - ay];
			const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, (qx * ex + qy * ey) / l2));
			const d = (qx - ex * t) ** 2 + (qy - ey * t) ** 2;
			if (d > worst) [worst, split] = [d, i];
		}
		if (worst > tolerance * tolerance) {
			keep[split] = 1;
			spans.push([a, split], [split, b]);
		}
	}
	return line.filter((_, i) => keep[i]);
}

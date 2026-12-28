import type { Vec2 } from '#lib/gridfinity/types.ts';
import { HOOK, HOOK_MARGIN, layoutHooks, MIN_PLATE_HEIGHT, MIN_PLATE_WIDTH, SKADIS } from './skadis';

/**
 * A fork holder for a tool hung on the pegboard side-on, like a drill: its handle drops
 * between two prongs and the body rests on top of them.
 *
 * Everything here is in the wall's plane, in mm: x to the right, z up. The traced outline
 * is the tool lying on its side, which is exactly how it looks hanging side-on, so the
 * prongs are a slice of the wall plane (a box drawn over the tool, minus the tool) pushed
 * straight out from the wall. The tool slides in along the prongs and out towards you, or
 * lifts straight out (see LiftOut).
 */

export interface Orientation {
	/** Quarter turns, clockwise. */
	turns: number;
	/** Fine rotation on top, degrees clockwise. */
	tilt: number;
	/** Mirror left to right (which way the tool faces on the wall). */
	flip: boolean;
}

export interface ForkSettings {
	/** Gap around the tool (mm). */
	clearance: number;
	/**
	 * How thick the tool is (mm). A fitted holder stands this far out from the board in all, its
	 * back plate included (see armDepth); pegs run a little past the tool.
	 */
	thickness: number;
	/** Back plate height, from the bottom of the prongs (mm). */
	plateHeight: number;
	/** How the tool comes out: pulled towards you (the default), or lifted straight up. */
	liftOut?: LiftOut;
	/** Shaped round the tool (the default), or two plain pegs it rests on. */
	style?: HolderStyle;
	/** How it looks. */
	look: HolderLook;
}

/**
 * Pulled towards you, the tool slides out along the prongs, so they can fit its exact shape.
 * Lifted straight up, everything above the tool in the box is cleared too, so a part of the
 * tool wider lower down can pass: the fit is looser where the tool narrows going up.
 */
export type LiftOut = 'forward' | 'up';

/**
 * Fitted: prongs shaped round the tool in boxes drawn over it. Pegs: two plain round pegs, one
 * each side of the handle under the body, the tool resting on them. They rise a little as they
 * come out, so the tool settles back against the board and stays, with nothing at their ends in
 * the way of hanging it up or taking it down.
 */
export type HolderStyle = 'fitted' | 'pegs';

/**
 * Pegs (mm, and degrees): how thick, how far past the tool they run, how steeply they rise, how
 * far into the plate they start, and the plate round them.
 */
export const PEG = { diameter: 16, past: 8, angle: 8, root: 2.5, margin: 8, edge: 3 };

/**
 * How much lower a peg starts at the plate than where it ends past the tool (mm): a peg's place
 * is its end, just under the tool, and it rises to there.
 */
export const pegRise = (thickness: number) => Math.tan((PEG.angle * Math.PI) / 180) * (thickness + PEG.past + PEG.root);

/** How a holder looks (mm). */
export interface HolderLook {
	/** Outside corners, seen from the front: the back plate's, and the holder's own outline. */
	outside: number;
	/** Inside corners: where the holder meets the cut round the tool. */
	inside: number;
	/** Smooths the cut round the tool: dips and nicks in its outline are bridged, never fitting tighter. */
	smooth: number;
	/** The back plate's thickness. */
	plateThickness: number;
	/**
	 * How thick the holder is round the tool, seen from the front: it hugs the tool in a band this
	 * wide, inside the box drawn, rather than filling the box (0 fills it).
	 */
	hug: number;
	/** The 45° chamfer round the back plate's front edges, and round the front of pegs' caps. */
	chamfer: number;
	/**
	 * A fitted holder drawn as crisp as the board's bins and hooks, rather than one soft block: its
	 * outside corners `corner` (a bin's), not `outside`; its tips, and any sliver of it thinner than
	 * twice `tips`, rounded off; every front edge chamfered by `edge` (a hook's); the cut round the
	 * tool drawn in straight runs, no bend of the trace smaller than `straight` kept (never closer
	 * to the tool, and up to that much looser); and it hangs on drop hooks, as a bin does (see DROP).
	 * `land`: its arms stand in from the plate's sides and top by this (and from its bottom too,
	 * with `under`), so the plate shows round them; 0, and they run to its edge.
	 */
	defined?: { corner?: number; tips: number; land: number; edge: number; under?: boolean; straight?: number };
}

/** The shortest a fitted holder's arms come out from its plate (mm), however thin the tool. */
export const MIN_ARM_DEPTH = 5;

/**
 * How far a fitted holder's arms come out from its back plate: the tool's thickness less the
 * plate's, so the whole holder stands as far out from the board as the thickness typed.
 */
export const armDepth = (s: Pick<ForkSettings, 'thickness'> & { look: Pick<HolderLook, 'plateThickness'> }) => Math.max(s.thickness - s.look.plateThickness, MIN_ARM_DEPTH);

/**
 * Binto's look. A fitted holder is a crisp block (see `defined`): a bin's corners, a hook's
 * edges, the tool's faces drawn straight. A pegs holder's plate keeps its big soft corners.
 */
export const HOUSE_LOOK: HolderLook = {
	outside: 14.5,
	inside: 5.25,
	smooth: 1,
	plateThickness: 5.5,
	hug: 8,
	chamfer: 1.5,
	defined: { corner: 3.75, tips: 2, land: 0, edge: 0.5, straight: 1.5 }
};

export const DEFAULT_FORK: ForkSettings = {
	clearance: 1.5,
	thickness: 65,
	plateHeight: 70,
	liftOut: 'forward',
	look: { ...HOUSE_LOOK }
};

export interface Box {
	x0: number;
	x1: number;
	z0: number;
	z1: number;
}

export interface ForkRequest {
	/** The tool's outline in wall coordinates. */
	outline: Vec2[][];
	/**
	 * The holders' blocks, drawn over the tool, one printed piece each: each is filled, less
	 * the tool (and everything above the tool inside it, so the tool lifts straight out).
	 */
	boxes: Box[];
	settings: ForkSettings;
	/**
	 * A name and an icon engraved on the back plate of the first piece with room, behind the tool;
	 * or where it was put (`at`, its middle, wall mm), on whichever face it fits nearest that.
	 */
	label?: { name?: string; icon?: string; at?: Vec2 };
	/** With the pegs style, where the pegs are (their ends' middles, wall mm); the one box is round them. */
	pegs?: Vec2[];
}

/** Where a piece's back plate and hooks go, in wall mm. The plate's bottom is its box's. */
export interface Mount {
	x0: number;
	x1: number;
	height: number;
	/** Hook centres across, and where their arms rest. */
	columns: number[];
	hookZ: number;
	/** The locating pegs a row lower, if the plate reaches. */
	pegZ: number | null;
}

/** An affine map [a, b, c, d, e, f], as SVG writes it: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Affine = [number, number, number, number, number, number];

const apply = ([a, b, c, d, e, f]: Affine, [x, y]: Vec2): Vec2 => [a * x + c * y + e, b * x + d * y + f];

/**
 * Page mm (y down, as traced) → wall mm (z up): turned clockwise and flipped, then moved so
 * the outline starts at 0, 0. Also places the photo under the outline.
 */
export function orientation(polys: Vec2[][], { turns, tilt, flip }: Orientation): Affine {
	const a = ((turns * 90 + tilt) * Math.PI) / 180;
	const [c, s, m] = [Math.cos(a), Math.sin(a), flip ? -1 : 1];
	// z = −y, then clockwise by a: x' = x·c + z·s, z' = −x·s + z·c; then mirrored by m.
	const turned: Affine = [m * c, -s, -m * s, -c, 0, 0];
	const points = polys.flat().map((p) => apply(turned, p));
	const mx = Math.min(...points.map((p) => p[0]));
	const mz = Math.min(...points.map((p) => p[1]));
	return [turned[0], turned[1], turned[2], turned[3], -mx, -mz];
}

/** Outlines through an orientation worked out before (from the first trace, so tracing again never shifts them). */
export function place(polys: Vec2[][], t: Affine, flip: boolean): Vec2[][] {
	// Mirroring turns each loop inside out; put it back.
	return polys.map((poly) => {
		const moved = poly.map((p) => apply(t, p));
		return flip ? moved.reverse() : moved;
	});
}

/** Where a horizontal line at `z` is inside the outline: [start, end] pairs, left to right. */
export function spansAt(polys: Vec2[][], z: number): [number, number][] {
	const xs: number[] = [];
	for (const poly of polys) {
		for (let i = 0; i < poly.length; i++) {
			const [ax, az] = poly[i];
			const [bx, bz] = poly[(i + 1) % poly.length];
			// Half-open, so a line through a vertex counts it once.
			if (az <= z !== bz <= z) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
		}
	}
	xs.sort((a, b) => a - b);
	const spans: [number, number][] = [];
	for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i], xs[i + 1]]);
	return spans;
}

/**
 * Where a row `width` by `height` fits inside a shape (a plate's face, say) nearest a point, its
 * middle there if it can be: the row's centre. Null when it fits nowhere.
 */
export function labelSpot(polys: Vec2[][], width: number, height: number, [px, pz]: Vec2): Vec2 | null {
	const zs = polys.flat().map(([, z]) => z);
	const [lo, hi] = [Math.min(...zs), Math.max(...zs)];
	const SAMPLES = 6;
	let best: { at: Vec2; d: number } | null = null;
	for (let z0 = lo + 0.25; z0 + height <= hi - 0.25; z0 += 0.5) {
		// What's inside all the way up the row: the spans common to lines across it.
		let common = spansAt(polys, z0);
		for (let k = 1; k <= SAMPLES && common.length; k++) {
			const next = spansAt(polys, z0 + (height * k) / SAMPLES);
			common = common.flatMap(([a, b]) => next.flatMap(([c, d]): [number, number][] => (Math.max(a, c) < Math.min(b, d) ? [[Math.max(a, c), Math.min(b, d)]] : [])));
		}
		const mid = z0 + height / 2;
		for (const [a, b] of common) {
			if (b - a < width) continue;
			const x = Math.min(Math.max(px, a + width / 2), b - width / 2);
			const d = Math.hypot(x - px, mid - pz);
			if (!best || d < best.d) best = { at: [x, mid], d };
		}
	}
	return best?.at ?? null;
}

/** How far below the top of the handle the seat may go looking for its narrowest point (mm). */
const SEAT_SEARCH_MM = 60;

/**
 * A first guess at where the tool should sit, stood the right way up: coming down from the
 * widest part (the body), the first height where the tool narrows to under 55% of that is
 * the top of the handle (a trigger can still widen it there). The seat goes at the grip's
 * narrowest point below, the highest one within 10% of it; the prongs rise from there
 * until they meet the tool.
 */
export function guessSeat(polys: Vec2[][]): Vec2 | null {
	const zs = polys.flat().map((p) => p[1]);
	if (!zs.length) return null;
	const [lo, hi] = [Math.min(...zs), Math.max(...zs)];
	const width = (z: number) => spansAt(polys, z).reduce((sum, [a, b]) => sum + b - a, 0);
	let widest = hi;
	let most = 0;
	for (let z = hi; z >= lo; z -= 1) {
		const w = width(z);
		if (w > most) [most, widest] = [w, z];
	}
	let top = widest;
	while (top >= lo && width(top) >= 0.55 * most) top -= 1;
	if (top < lo) return null;
	const bottom = Math.max(lo + 1, top - SEAT_SEARCH_MM);
	let least = Infinity;
	for (let z = top; z >= bottom; z -= 1) least = Math.min(least, width(z) || Infinity);
	let seatZ = top;
	while (seatZ > bottom && width(seatZ) > 1.1 * least) seatZ -= 1;
	const spans = spansAt(polys, seatZ);
	if (!spans.length) return null;
	const [a, b] = spans.reduce((big, s) => (s[1] - s[0] > big[1] - big[0] ? s : big));
	return [(a + b) / 2, seatZ];
}

/**
 * The first box: prongs this wide either side of where the tool rests, from this far below
 * there to this far above, but no further than this past the tool's top (mm).
 */
const GUESS = { prong: 20, below: 22, above: 70, over: 5 };

/**
 * A first box for a tool stood the right way up: round the two best places it rests (the
 * places its pegs would go, see guessPegs), a prong's width out from the tool either side,
 * from a little below them up past the tool round them. Else round the handle at the guessed seat.
 */
export function guessBox(polys: Vec2[][], clearance: number): Box | null {
	const spots = restSpots(polys, clearance);
	const pair = spots && bestPair(spots, centreOf(polys)[0]);
	if (pair) {
		const [[ax, az], [bx, bz]] = pair;
		// A peg's middle is its radius and the clearance out from the tool; a prong starts at the clearance.
		const r = PEG.diameter / 2;
		const top = Math.max(...polys.flat().map(([, z]) => z));
		return {
			x0: Math.round(ax + r - GUESS.prong),
			x1: Math.round(bx - r + GUESS.prong),
			z0: Math.round(Math.min(az, bz) + r + clearance - GUESS.below),
			z1: Math.round(Math.min(Math.max(az, bz) + r + clearance + GUESS.above, top + GUESS.over))
		};
	}
	const seat = guessSeat(polys);
	if (!seat) return null;
	const spans = spansAt(polys, seat[1]);
	const [a, b] = spans.reduce((best, s) => (Math.abs((s[0] + s[1]) / 2 - seat[0]) < Math.abs((best[0] + best[1]) / 2 - seat[0]) ? s : best));
	return {
		x0: Math.round(a - clearance - GUESS.prong),
		x1: Math.round(b + clearance + GUESS.prong),
		z0: Math.round(seat[1] - GUESS.below),
		z1: Math.round(seat[1] + GUESS.above)
	};
}

/**
 * Where a tool's two pegs go, stood the right way up: the best two places it can rest on (see
 * restSpots), its weight between them; else one each side of the handle at the guessed seat.
 */
export function guessPegs(polys: Vec2[][], clearance: number): Vec2[] | null {
	const spots = restSpots(polys, clearance);
	const best = spots && bestPair(spots, centreOf(polys)[0]);
	if (best) return best;
	const seat = guessSeat(polys);
	return seat && pegsBeside(polys, seat, clearance);
}

/**
 * Where the two pegs go for a box drawn over the tool: the best two places in it the tool can
 * rest on, either side of the box's middle; else either side of the tool where it's narrowest in
 * the box, as high as they go in it. Null when the box misses the tool.
 */
export function pegsIn(polys: Vec2[][], box: Box, clearance: number): Vec2[] | null {
	const r = PEG.diameter / 2;
	const spots = restSpots(polys, clearance, { x0: box.x0 + r, x1: box.x1 - r, z0: box.z0 + r, z1: box.z1 - r });
	const best = spots && bestPair(spots, (box.x0 + box.x1) / 2);
	if (best) return best;
	const inBox = (z: number) =>
		spansAt(polys, z).flatMap(([a, b]): [number, number][] => (Math.max(a, box.x0) < Math.min(b, box.x1) ? [[Math.max(a, box.x0), Math.min(b, box.x1)]] : []));
	const width = (z: number) => inBox(z).reduce((sum, [a, b]) => sum + b - a, 0);
	let least = Infinity;
	for (let z = box.z1; z >= box.z0; z -= 1) least = Math.min(least, width(z) || Infinity);
	if (least === Infinity) return null;
	let z = box.z1;
	while (z > box.z0 && !(width(z) && width(z) <= 1.1 * least)) z -= 1;
	const mid = (box.x0 + box.x1) / 2;
	const [a, b] = inBox(z).reduce((best, s) => (Math.abs((s[0] + s[1]) / 2 - mid) < Math.abs((best[0] + best[1]) / 2 - mid) ? s : best));
	return pegsBeside(polys, [(a + b) / 2, z], clearance, box.z1 - r);
}

/** Where a shape's area is centred (mm). */
export function centreOf(polys: Vec2[][]): Vec2 {
	const zs = polys.flat().map(([, z]) => z);
	let [area, mx, mz] = [0, 0, 0];
	for (let z = Math.min(...zs) + 0.25; z < Math.max(...zs); z += 0.5) {
		for (const [a, b] of spansAt(polys, z)) {
			const w = (b - a) * 0.5;
			area += w;
			mx += w * (a + b) / 2;
			mz += w * z;
		}
	}
	return area ? [mx / area, mz / area] : [0, 0];
}

/** A place a peg can go with the tool resting on it: its end's middle (wall mm). */
type RestSpot = Vec2;

/**
 * Every place a peg can go, clear of the tool by the clearance, with the tool resting on it: just
 * under a part of the tool that faces down onto it (within 60° of straight down), so hung there
 * the tool sits on the peg. Within `within` (pegs' middles), if given. Null if there's no tool.
 */
function restSpots(polys: Vec2[][], clearance: number, within?: Box): RestSpot[] | null {
	const pts = polys.flat();
	if (!pts.length) return null;
	const R = PEG.diameter / 2 + clearance;
	const edges: [number, number, number, number][] = polys.flatMap((poly) => poly.map((p, i): [number, number, number, number] => [...p, ...poly[(i + 1) % poly.length]]));
	const inside = (x: number, z: number) => {
		let odd = false;
		for (const [ax, az, bx, bz] of edges) if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd;
		return odd;
	};
	/** The nearest point of the tool's outline, and how far. */
	const nearest = (x: number, z: number) => {
		let best = { d: Infinity, x: 0, z: 0 };
		for (const [ax, az, bx, bz] of edges) {
			const [ex, ez] = [bx - ax, bz - az];
			const len = ex * ex + ez * ez;
			const t = len ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len)) : 0;
			const [px, pz] = [ax + t * ex, az + t * ez];
			const d = Math.hypot(px - x, pz - z);
			if (d < best.d) best = { d, x: px, z: pz };
		}
		return best;
	};
	const clear = (x: number, z: number) => !inside(x, z) && nearest(x, z).d >= R;
	const xs = pts.map(([x]) => x);
	const zs = pts.map(([, z]) => z);
	const [x0, x1] = [Math.max(Math.min(...xs), within?.x0 ?? -Infinity), Math.min(Math.max(...xs), within?.x1 ?? Infinity)];
	const [z0, z1] = [Math.max(Math.min(...zs) - R, within?.z0 ?? -Infinity), Math.min(Math.max(...zs), within?.z1 ?? Infinity)];
	const spots: RestSpot[] = [];
	for (let x = Math.ceil(x0 * 2) / 2; x <= x1; x += 0.5) {
		// Down the column: where it comes clear of the tool above, the peg meets the tool from under it.
		let above = !clear(x, z1);
		for (let z = z1 - 1; z >= z0; z -= 1) {
			const free = clear(x, z);
			if (free && above) {
				let [lo, hi] = [z, z + 1];
				while (hi - lo > 0.05) {
					const mid = (lo + hi) / 2;
					if (clear(x, mid)) lo = mid;
					else hi = mid;
				}
				const n = nearest(x, hi);
				if ((n.z - hi) / Math.max(n.d, 1e-6) >= 0.5) spots.push([x, Math.floor(lo * 2) / 2]);
			}
			above = !free;
		}
	}
	return spots;
}

/**
 * The best two places to rest the tool on, one each side of its weight (at `middle` across):
 * as high up it as they go, so it hangs from them rather than balancing on them; at much the
 * same height and close together, so the plate behind them is small. Null if no two will do.
 */
function bestPair(spots: RestSpot[], middle: number): Vec2[] | null {
	const SIDE = 5;
	const left = spots.filter(([x]) => x <= middle - SIDE);
	const right = spots.filter(([x]) => x >= middle + SIDE);
	let best: { score: number; pair: Vec2[] } | null = null;
	for (const a of left)
		for (const b of right) {
			if (b[0] - a[0] < PEG.diameter + 2) continue;
			const score = Math.min(a[1], b[1]) - 0.5 * Math.abs(a[1] - b[1]) - 0.15 * (b[0] - a[0]);
			if (!best || score > best.score) best = { score, pair: [a, b] };
		}
	return best?.pair ?? null;
}

/**
 * Two pegs, one each side of the tool where it crosses a seat, clear of it, and as high as they
 * go (up to `ceiling`, a peg's middle) before they'd meet the tool, where it rests on them.
 */
function pegsBeside(polys: Vec2[][], seat: Vec2, clearance: number, ceiling = Infinity): Vec2[] {
	const spans = spansAt(polys, seat[1]);
	const [a, b] = spans.reduce((best, s) => (Math.abs((s[0] + s[1]) / 2 - seat[0]) < Math.abs((best[0] + best[1]) / 2 - seat[0]) ? s : best));
	const r = PEG.diameter / 2;
	const top = Math.max(...polys.flat().map(([, z]) => z));
	return [a - clearance - r, b + clearance + r].map((x): Vec2 => {
		// As high as it goes before the peg, with the clearance round it, would touch the tool: from
		// the seat, down while it would, or up while it wouldn't.
		const touches = (z: number) => [x - r - clearance, x, x + r + clearance].some((px) => spansAt(polys, z + r + clearance).some(([s0, s1]) => px > s0 && px < s1));
		let z = Math.min(seat[1], ceiling);
		if (touches(z)) while (z > seat[1] - 2 * SEAT_SEARCH_MM && touches(z)) z -= 0.5;
		else while (z + r + clearance < top && z + 0.5 <= ceiling && !touches(z + 0.5)) z += 0.5;
		return [Math.round(x * 2) / 2, Math.floor(z * 2) / 2];
	});
}

/**
 * The box round a holder's pegs (placed by their ends), down to where they start at the plate,
 * for a tool this thick, with this much round them: the piece is built round it, its plate at least this big.
 */
export function pegsBox(pegs: Vec2[], thickness: number, margin = PEG.margin): Box {
	const r = PEG.diameter / 2;
	const xs = pegs.map(([x]) => x);
	const zs = pegs.map(([, z]) => z);
	return {
		x0: Math.floor(Math.min(...xs) - r - margin),
		x1: Math.ceil(Math.max(...xs) + r + margin),
		z0: Math.floor(Math.min(...zs) - pegRise(thickness) - r - margin),
		z1: Math.ceil(Math.max(...zs) + r)
	};
}

/**
 * The plate behind a holder's pegs: as it was sized (`plate`), grown where it must be to hold
 * them (an edge's width round each); else just round them.
 */
export function pegsPlate(pegs: Vec2[], thickness: number, plate?: Box | null): Box {
	if (!plate) return pegsBox(pegs, thickness);
	const least = pegsBox(pegs, thickness, PEG.edge);
	return { x0: Math.min(plate.x0, least.x0), x1: Math.max(plate.x1, least.x1), z0: Math.min(plate.z0, least.z0), z1: Math.max(plate.z1, least.z1) };
}

/** A box from any two corners, its edges on whole mm. */
export function boxFrom([ax, az]: Vec2, [bx, bz]: Vec2): Box {
	return { x0: Math.round(Math.min(ax, bx)), x1: Math.round(Math.max(ax, bx)), z0: Math.round(Math.min(az, bz)), z1: Math.round(Math.max(az, bz)) };
}


/**
 * The back plate for a fork (mm): as wide as the box, or two hooks; as tall as asked, or
 * the prongs, which stop where they meet the tool. `prongTop` is their highest point.
 */
export function forkPlate(band: Box, prongTop: number, s: Pick<ForkSettings, 'plateHeight'>): { width: number; height: number } {
	return { width: Math.max(band.x1 - band.x0, MIN_PLATE_WIDTH), height: Math.max(s.plateHeight, prongTop - band.z0) };
}

/**
 * A piece's plate and hooks. The first piece's hooks sit where they fall (centred, at the
 * top of its plate) and fix the board's slots for the rest: `anchor` is that first piece's
 * first hook. Every other piece's hooks move onto those slots, so all the pieces hang
 * together with the tool resting on each: up to the next row (the plate grows upward to
 * reach it), and across to the nearest slots in that row.
 */
export function mountFor(box: Box, prongTop: number, s: Pick<ForkSettings, 'plateHeight'>, anchor?: Vec2): Mount {
	const { width, height } = forkPlate(box, prongTop, s);
	const cx = (box.x0 + box.x1) / 2;
	const [x0, x1] = [cx - width / 2, cx + width / 2];
	const natural = layoutHooks(x0, x1, box.z0, box.z0 + height)!;
	if (!anchor) return { x0, x1, height, columns: natural.columns, hookZ: natural.hookZ, pegZ: natural.pegZ };
	const step = SKADIS.pitch / 2;
	const rows = Math.ceil((natural.hookZ - anchor[1]) / step - 1e-9);
	const hookZ = anchor[1] + rows * step;
	// Slots in a row are a pitch apart, and alternate rows are offset by half of one.
	const offset = ((rows % 2) + 2) % 2 ? step : 0;
	const inset = HOOK_MARGIN + HOOK.width / 2;
	const columns: number[] = [];
	for (let k = Math.ceil((x0 + inset - anchor[0] - offset) / SKADIS.pitch); anchor[0] + offset + k * SKADIS.pitch <= x1 - inset; k++) {
		columns.push(anchor[0] + offset + k * SKADIS.pitch);
	}
	// Moving onto the slots mustn't cost a hook (one alone lets the piece swing): if it would,
	// take as many slots as it had, centred on the box, and widen the plate to reach them.
	let [left, right] = [x0, x1];
	if (columns.length < natural.columns.length) {
		const n = natural.columns.length;
		const k = Math.round((cx - anchor[0] - offset) / SKADIS.pitch - (n - 1) / 2);
		columns.splice(0, columns.length, ...Array.from({ length: n }, (_, i) => anchor[0] + offset + (k + i) * SKADIS.pitch));
		left = Math.min(x0, columns[0] - inset);
		right = Math.max(x1, columns[n - 1] + inset);
	}
	const pegZ = hookZ - SKADIS.pitch >= box.z0 + 2 ? hookZ - SKADIS.pitch : null;
	return { x0: left, x1: right, height: hookZ + HOOK.arm + HOOK_MARGIN - box.z0, columns, hookZ, pegZ };
}

/** A fitted piece's plate and hooks: the box drawn, grown only as far as its hooks need. */
export const forkMount = (box: Box, anchor?: Vec2): Mount => mountFor(box, box.z1, { plateHeight: MIN_PLATE_HEIGHT }, anchor);

/** The plate and hooks behind a holder's pegs (see pegsPlate): as sized, grown only as its hooks need. */
export function pegsMount(pegs: Vec2[], thickness: number, plate?: Box | null): { band: Box; mount: Mount } {
	const band = pegsPlate(pegs, thickness, plate);
	return { band, mount: mountFor(band, band.z1, { plateHeight: MIN_PLATE_HEIGHT }) };
}

/** Whether two pieces' plates would sit on top of each other on the board. */
export const mountsOverlap = (a: Mount, az0: number, b: Mount, bz0: number) =>
	a.x0 < b.x1 && b.x0 < a.x1 && az0 < bz0 + b.height && bz0 < az0 + a.height;

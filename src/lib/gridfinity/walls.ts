import { BIN_CLEARANCE, DIVIDER, GRID, STACKING_LIP, WALL } from './spec';
import type { Bin, DividerWall } from './types';

/**
 * A hollow bin's dividers, as walls seen from above. A wall runs front to back (`x`: it stands
 * `at` mm from the inside of the left wall) or across (`y`: `at` mm from the inside of the back
 * wall), from `from` to `to` along its length (mm from the inside of the back or left wall).
 *
 * Each wall moves on its own. Where two cross right through each other, both are cut there, so
 * the four arms move apart; where one only meets another (a T), it stays whole and the one
 * meeting it follows it. A wall always ends at a bin wall or on another divider, so every
 * compartment is closed.
 *
 * Until one is moved, a bin's dividers are its counts, evenly spaced (`dividersX`, `dividersY`);
 * after, they're its `walls`.
 */

export type Axis = 'x' | 'y';
export type Wall = DividerWall;

/** The least clear space a moved divider leaves beside it (mm), so every compartment prints and holds something. */
export const MIN_COMPARTMENT = 1;
/** Positions this close are the same place (mm). */
const E = 0.01;
const H = DIVIDER / 2;

type Divided = Pick<Bin, 'w' | 'd' | 'dividersX' | 'dividersY' | 'walls'>;

/** Which divider is picked, by where it stands and the point on it that was picked. */
export interface WallPick {
	axis: Axis;
	at: number;
	along: number;
	/** All of it, not just the piece at `along` (as when every divider is picked). */
	whole?: boolean;
}

const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x');
const round = (v: number) => Math.round(v * 100) / 100;

/** The room between a bin's inside walls across (x) or front to back (y), in mm. */
export function insideSpan(bin: Pick<Bin, 'w' | 'd'>, axis: Axis): number {
	return (axis === 'x' ? bin.w : bin.d) * GRID - BIN_CLEARANCE - 2 * WALL;
}

/** How far the stacking lip reaches in past the inside of the walls (mm): the room is measured inside it. */
export const lipIn = (bin: Pick<Bin, 'lip'>) => (bin.lip ? STACKING_LIP.depth - WALL : 0);

function evenAts(span: number, n: number): number[] {
	return Array.from({ length: n }, (_, k) => (span * (k + 1)) / (n + 1));
}

/** Whether a bin's dividers are still just its counts, evenly spaced (none moved). */
export const evenGrid = (bin: Pick<Bin, 'walls'>) => !bin.walls;

/** A bin's divider walls (copies: change them, then `setWalls`). */
export function wallsOf(bin: Divided): Wall[] {
	const sx = insideSpan(bin, 'x');
	const sy = insideSpan(bin, 'y');
	if (!bin.walls) {
		return normalize([
			...evenAts(sx, bin.dividersX).map((at): Wall => ({ axis: 'x', at, from: 0, to: sy })),
			...evenAts(sy, bin.dividersY).map((at): Wall => ({ axis: 'y', at, from: 0, to: sx }))
		]);
	}
	// Made smaller since: walls that no longer fit go, the rest are trimmed to the inside.
	const span = (w: Wall) => (w.axis === 'x' ? sx : sy);
	const run = (w: Wall) => (w.axis === 'x' ? sy : sx);
	const kept = bin.walls
		.filter((w) => w.at > H && w.at < span(w) - H)
		.map((w) => ({ ...w, from: Math.max(0, Math.min(w.from, run(w))), to: Math.max(0, Math.min(w.to, run(w))) }));
	return normalize(fix(normalize(kept), sx, sy));
}

/** Keep a bin's walls (or go back to plain counts, when there are none). */
export function setWalls(bin: Bin, walls: Wall[]) {
	const sx = insideSpan(bin, 'x');
	const sy = insideSpan(bin, 'y');
	const done = normalize(fix(normalize(walls), sx, sy)).map((w) => ({ ...w, at: round(w.at), from: round(w.from), to: round(w.to) }));
	if (!done.length) {
		delete bin.walls;
		bin.dividersX = 0;
		bin.dividersY = 0;
		return;
	}
	bin.walls = done;
	// The counts follow, for the card: how many places dividers stand at, each way.
	bin.dividersX = places(done, 'x').length;
	bin.dividersY = places(done, 'y').length;
}

/** Where dividers stand along an axis, each place once. */
function places(walls: Wall[], axis: Axis): number[] {
	const ats = walls.filter((w) => w.axis === axis).map((w) => w.at);
	return [...new Set(ats.map((a) => a.toFixed(2)))].map(Number).sort((a, b) => a - b);
}

/**
 * Tidy walls: walls in line that touch become one, then any crossed right through by another
 * is cut there (both are), so each arm moves on its own.
 */
export function normalize(walls: Wall[]): Wall[] {
	const lines = new Map<string, Wall[]>();
	for (const w of walls) {
		if (w.to - w.from < E) continue;
		const key = `${w.axis}:${w.at.toFixed(2)}`;
		lines.set(key, [...(lines.get(key) ?? []), w]);
	}
	const merged: Wall[] = [];
	for (const line of lines.values()) {
		line.sort((a, b) => a.from - b.from);
		let cur = { ...line[0] };
		for (const w of line.slice(1)) {
			if (w.from <= cur.to + E) cur.to = Math.max(cur.to, w.to);
			else {
				merged.push(cur);
				cur = { ...w };
			}
		}
		merged.push(cur);
	}
	const out: Wall[] = [];
	for (const w of merged) {
		const cuts = merged
			.filter((p) => p.axis !== w.axis && p.at > w.from + E && p.at < w.to - E && p.from < w.at - E && p.to > w.at + E)
			.map((p) => p.at)
			.sort((a, b) => a - b);
		let start = w.from;
		for (const c of cuts) {
			out.push({ ...w, from: start, to: c });
			start = c;
		}
		out.push({ ...w, from: start });
	}
	return out.sort((a, b) => (a.axis === b.axis ? a.at - b.at || a.from - b.from : a.axis === 'x' ? -1 : 1));
}

/** Whether a wall's end at `end` (along it) stands on something: a bin wall, or a divider across it. */
function standsOn(walls: Wall[], w: Wall, end: number, run: number): boolean {
	if (end <= E || end >= run - E) return true;
	return walls.some((p) => p !== w && p.axis !== w.axis && Math.abs(p.at - end) < E && p.from - E <= w.at && p.to + E >= w.at);
}

/** Carry on any wall left standing on nothing, to the next divider across its way (or the bin wall). */
function fix(walls: Wall[], sx: number, sy: number): Wall[] {
	for (let pass = 0; pass < 20; pass++) {
		let changed = false;
		for (const w of walls) {
			const run = w.axis === 'x' ? sy : sx;
			for (const which of ['from', 'to'] as const) {
				if (standsOn(walls, w, w[which], run)) continue;
				const dir = which === 'to' ? 1 : -1;
				const beyond = walls
					.filter((p) => p.axis !== w.axis && (p.at - w[which]) * dir > E && p.from - E <= w.at && p.to + E >= w.at)
					.map((p) => p.at);
				w[which] = dir === 1 ? Math.min(run, ...beyond) : Math.max(0, ...beyond);
				changed = true;
			}
		}
		if (!changed) break;
		walls = normalize(walls);
	}
	return walls;
}

/** The wall picked, by where it stands and the point on it. −1 if it's gone. */
export function wallAt(walls: Wall[], pick: Pick<WallPick, 'axis' | 'at' | 'along'>): number {
	let best = -1;
	walls.forEach((w, i) => {
		if (w.axis !== pick.axis || Math.abs(w.at - pick.at) > 0.05 || pick.along < w.from - E || pick.along > w.to + E) return;
		if (best < 0 || Math.abs(w.at - pick.at) < Math.abs(walls[best].at - pick.at)) best = i;
	});
	return best;
}

/** Where dividers across it meet a wall, along it, with its two ends: where it can be cut. */
export function junctions(walls: Wall[], w: Wall): number[] {
	const meet = walls.filter((p) => p.axis !== w.axis && p.at > w.from + E && p.at < w.to - E && p.from - E <= w.at && p.to + E >= w.at).map((p) => p.at);
	return [...new Set([w.from, ...meet, w.to])].sort((a, b) => a - b);
}

/** The stretch of a wall between the dividers meeting it on either side of `along`. */
export function pieceOf(walls: Wall[], w: Wall, along: number): [number, number] {
	const j = junctions(walls, w);
	for (let k = 0; k < j.length - 1; k++) if (along <= j[k + 1] + E) return [j[k], j[k + 1]];
	return [j[j.length - 2], j[j.length - 1]];
}

/** Dividers that end on this one, and only on it: they follow it when it moves. */
function hangingOn(walls: Wall[], w: Wall): { wall: Wall; end: 'from' | 'to' }[] {
	const out: { wall: Wall; end: 'from' | 'to' }[] = [];
	for (const p of walls) {
		if (p.axis === w.axis || p.at < w.from - E || p.at > w.to + E) continue;
		for (const end of ['from', 'to'] as const) {
			if (Math.abs(p[end] - w.at) > E) continue;
			// Also on a wall in line with this one (where a crossing was cut): it stays.
			const alsoOn = walls.some((q) => q !== w && q.axis === w.axis && Math.abs(q.at - w.at) < E && q.from - E <= p.at && q.to + E >= p.at);
			if (!alsoOn) out.push({ wall: p, end });
		}
	}
	return out;
}

/**
 * How far a wall can move: leaving `MIN_COMPARTMENT` to the dividers alongside it and the bin
 * walls, its ends still on what they stand on, and what hangs on it no shorter than that either.
 */
export function wallRange(bin: Divided, walls: Wall[], i: number): [number, number] {
	const w = walls[i];
	const span = insideSpan(bin, w.axis);
	const run = insideSpan(bin, other(w.axis));
	let lo = H + MIN_COMPARTMENT;
	let hi = span - H - MIN_COMPARTMENT;
	for (const q of walls) {
		if (q === w || q.axis !== w.axis || q.from >= w.to - E || q.to <= w.from + E) continue;
		if (q.at < w.at) lo = Math.max(lo, q.at + DIVIDER + MIN_COMPARTMENT);
		else hi = Math.min(hi, q.at - DIVIDER - MIN_COMPARTMENT);
	}
	// Its ends stay on the dividers they stand on.
	for (const end of [w.from, w.to]) {
		if (end <= E || end >= run - E) continue;
		const under = walls.filter((p) => p.axis !== w.axis && Math.abs(p.at - end) < E && p.from - E <= w.at && p.to + E >= w.at);
		if (!under.length) continue;
		let [c0, c1] = [Math.min(...under.map((p) => p.from)), Math.max(...under.map((p) => p.to))];
		// Those in line join up (the arms of a crossing that was cut).
		for (const p of walls) if (p.axis !== w.axis && Math.abs(p.at - end) < E && p.to >= c0 - E && p.from <= c1 + E) [c0, c1] = [Math.min(c0, p.from), Math.max(c1, p.to)];
		lo = Math.max(lo, c0 + (c0 <= E ? H + MIN_COMPARTMENT : 0));
		hi = Math.min(hi, c1 - (c1 >= span - E ? H + MIN_COMPARTMENT : 0));
	}
	for (const { wall, end } of hangingOn(walls, w)) {
		const fixed = end === 'to' ? wall.from : wall.to;
		if (fixed < w.at) lo = Math.max(lo, fixed + MIN_COMPARTMENT);
		else hi = Math.min(hi, fixed - MIN_COMPARTMENT);
	}
	return [lo, Math.max(lo, hi)];
}

/** Move the picked wall to `want` (its middle), as far as it can go. Returns where it ends up. */
export function moveWall(bin: Bin, pick: WallPick, want: number): number {
	const walls = wallsOf(bin);
	const i = wallAt(walls, pick);
	if (i < 0) return pick.at;
	const w = walls[i];
	const [lo, hi] = wallRange(bin, walls, i);
	const at = round(Math.min(hi, Math.max(lo, want)));
	for (const { wall, end } of hangingOn(walls, w)) wall[end] = at;
	w.at = at;
	setWalls(bin, walls);
	return at;
}

/**
 * Move several picked walls together, the same way and as far, as far as they all can go (the
 * one in front moves first, so they don't stop each other). Their picks follow. Returns how far
 * they went.
 */
export function moveWalls(bin: Bin, picks: WallPick[], delta: number): number {
	const before = { walls: bin.walls?.map((w) => ({ ...w })), dividersX: bin.dividersX, dividersY: bin.dividersY };
	const ats = picks.map((p) => p.at);
	const restore = () => {
		if (before.walls) bin.walls = before.walls.map((w) => ({ ...w }));
		else delete bin.walls;
		bin.dividersX = before.dividersX;
		bin.dividersY = before.dividersY;
	};
	const order = picks.map((p, k) => ({ p, at: ats[k] })).sort((a, b) => (b.at - a.at) * Math.sign(delta));
	const apply = (d: number) => {
		restore();
		let went = d;
		for (const { p, at } of order) {
			const got = moveWall(bin, { ...p, at }, at + d) - at;
			if (Math.abs(got) < Math.abs(went)) went = Math.sign(d) * Math.max(0, got * Math.sign(d));
		}
		return went;
	};
	let d = delta;
	for (let pass = 0; pass < 4; pass++) {
		const went = apply(d);
		if (Math.abs(went - d) < 0.01) break;
		d = went;
		if (pass === 3) apply(d);
	}
	picks.forEach((p, k) => (p.at = round(ats[k] + d)));
	return d;
}

/** Take out the stretch of the picked wall between the dividers either side of the point picked. */
export function removePiece(bin: Bin, pick: WallPick) {
	const walls = wallsOf(bin);
	const i = wallAt(walls, pick);
	if (i < 0) return;
	const w = walls[i];
	const [a, b] = pieceOf(walls, w, pick.along);
	walls.splice(i, 1, { ...w, to: a }, { ...w, from: b });
	setWalls(bin, walls);
}

/**
 * Take out the pieces picked, all at once (each found where it was before any went, so taking
 * one out doesn't move another).
 */
export function removePieces(bin: Bin, picks: WallPick[]) {
	const walls = wallsOf(bin);
	const cuts = new Map<Wall, [number, number][]>();
	for (const pick of picks) {
		const w = walls[wallAt(walls, pick)];
		if (w) cuts.set(w, [...(cuts.get(w) ?? []), pick.whole ? [w.from, w.to] : pieceOf(walls, w, pick.along)]);
	}
	const kept = walls.flatMap((w) => {
		const out = cuts.get(w);
		if (!out) return [w];
		const left: Wall[] = [];
		let start = w.from;
		for (const [a, b] of out.sort((p, q) => p[0] - q[0])) {
			if (a > start + E) left.push({ ...w, from: start, to: a });
			start = Math.max(start, b);
		}
		if (w.to > start + E) left.push({ ...w, from: start });
		return left;
	});
	setWalls(bin, kept);
}

/** Every divider in a bin, picked: one pick for each wall, halfway along it. */
export function pickAll(bin: Divided): WallPick[] {
	return wallsOf(bin).map((w) => ({ axis: w.axis, at: w.at, along: (w.from + w.to) / 2, whole: true }));
}

/** Take out all of the picked wall. Dividers that ended on it carry on to the next. */
export function removeWall(bin: Bin, pick: WallPick) {
	const walls = wallsOf(bin);
	const i = wallAt(walls, pick);
	if (i < 0) return;
	walls.splice(i, 1);
	setWalls(bin, walls);
}

/**
 * The whole divider the picked wall is part of: it and the walls in line with it, end to end
 * (a divider crossed by another is in pieces). Its ends are the ends a person sees.
 */
export function lineOf(walls: Wall[], pick: WallPick): { from: number; to: number; arms: Wall[] } | null {
	const i = wallAt(walls, pick);
	if (i < 0) return null;
	const w = walls[i];
	const inLine = walls.filter((q) => q.axis === w.axis && Math.abs(q.at - w.at) < E).sort((a, b) => a.from - b.from);
	let [from, to] = [w.from, w.to];
	for (let grew = true; grew; ) {
		grew = false;
		for (const q of inLine) {
			if (q.to >= from - E && q.from < from - E) [from, grew] = [q.from, true];
			if (q.from <= to + E && q.to > to + E) [to, grew] = [q.to, true];
		}
	}
	return { from, to, arms: inLine.filter((q) => q.from >= from - E && q.to <= to + E) };
}

/**
 * Where the picked divider's end (`which`) can be taken: on, to each divider across its way and
 * the bin wall; back, to where a divider crosses or meets it, but not past one that ends on it
 * from one side only (it'd be left standing on nothing), and never past its other end. Along
 * it, in order.
 */
export function endStops(bin: Divided, pick: WallPick, which: 'from' | 'to'): number[] {
	const walls = wallsOf(bin);
	const line = lineOf(walls, pick);
	if (!line) return [];
	const w = line.arms[0];
	const run = insideSpan(bin, other(w.axis));
	const dir = which === 'to' ? 1 : -1;
	const end = line[which];
	const fixedEnd = which === 'to' ? line.from : line.to;
	const across = walls.filter((p) => p.axis !== w.axis);
	const on = across.filter((p) => (p.at - end) * dir > E && p.from - E <= w.at && p.to + E >= w.at).map((p) => p.at);
	on.push(dir === 1 ? run : 0);
	// Where dividers meet it between its ends, and those that meet it from one side only.
	const meets = across.filter((p) => (p.at - fixedEnd) * dir > E && (end - p.at) * dir > E && (Math.abs(p.from - w.at) < E || Math.abs(p.to - w.at) < E));
	const back = [...new Set(meets.map((p) => p.at.toFixed(2)))].map(Number);
	const tees = back.filter((j) => meets.filter((p) => Math.abs(p.at - j) < E).length === 1);
	const limit = tees.reduce((m, t) => (dir === 1 ? Math.max(m, t) : Math.min(m, t)), fixedEnd);
	return [...new Set([...back.filter((j) => (j - limit) * dir >= -E), end, ...on])].sort((a, b) => a - b);
}

/** Take the picked divider's end to `to` (one of its stops). */
export function setEnd(bin: Bin, pick: WallPick, which: 'from' | 'to', to: number) {
	const walls = wallsOf(bin);
	const line = lineOf(walls, pick);
	if (!line) return;
	const w = line.arms[0];
	const [from, end] = which === 'to' ? [line.from, to] : [to, line.to];
	setWalls(bin, [...walls.filter((q) => !line.arms.includes(q)), { axis: w.axis, at: w.at, from, to: end }]);
}

/** Carry the picked divider's end on to the next divider across its way, or (`all`) to the bin wall. */
export function extendEnd(bin: Bin, pick: WallPick, which: 'from' | 'to', all: boolean) {
	const line = lineOf(wallsOf(bin), pick);
	if (!line) return;
	const dir = which === 'to' ? 1 : -1;
	const stops = endStops(bin, pick, which).filter((s) => (s - line[which]) * dir > E);
	if (!stops.length) return;
	const next = which === 'to' ? stops[0] : stops[stops.length - 1];
	const last = which === 'to' ? stops[stops.length - 1] : stops[0];
	setEnd(bin, pick, which, all ? last : next);
}

/** Where a divider could be carried on: past an end that stops short of the bin's wall, across the
 *  next compartment to the next divider in its way (or the wall). `extendEnd(bin, pick, which,
 *  false)` puts it in. */
export interface Gap {
	axis: Axis;
	at: number;
	from: number;
	to: number;
	pick: WallPick;
	which: 'from' | 'to';
}

export function continuations(bin: Divided): Gap[] {
	const walls = wallsOf(bin);
	const out: Gap[] = [];
	const seen = new Set<string>();
	for (const w of walls) {
		const pick: WallPick = { axis: w.axis, at: w.at, along: (w.from + w.to) / 2 };
		const line = lineOf(walls, pick);
		if (!line) continue;
		const key = `${w.axis}${w.at.toFixed(2)}:${line.from.toFixed(2)}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const run = insideSpan(bin, other(w.axis));
		for (const which of ['from', 'to'] as const) {
			const end = line[which];
			if (which === 'from' ? end < E : end > run - E) continue;
			const dir = which === 'to' ? 1 : -1;
			const ahead = endStops(bin, pick, which).filter((s) => (s - end) * dir > E);
			if (!ahead.length) continue;
			const next = which === 'to' ? ahead[0] : ahead[ahead.length - 1];
			out.push({ axis: w.axis, at: w.at, from: Math.min(end, next), to: Math.max(end, next), pick, which });
		}
	}
	return out;
}

/** A line a new divider can start from: a divider, or the inside of one of the bin's walls. */
export interface Base {
	axis: Axis;
	at: number;
	from: number;
	to: number;
}

/** The bin's four inside walls, as lines a new divider can start from (each only inward). */
export function binWalls(bin: Divided): Base[] {
	const [sx, sy] = [insideSpan(bin, 'x'), insideSpan(bin, 'y')];
	return [
		{ axis: 'x', at: 0, from: 0, to: sy },
		{ axis: 'x', at: sx, from: 0, to: sy },
		{ axis: 'y', at: 0, from: 0, to: sx },
		{ axis: 'y', at: sy, from: 0, to: sx }
	];
}

/**
 * Where a new divider can be drawn to, starting from `base` at `t` along it and going `dir`
 * (away from it): each divider in its way, and the far wall. Nearest first.
 */
export function drawStops(bin: Divided, base: Base, t: number, dir: 1 | -1): number[] {
	const run = insideSpan(bin, base.axis);
	const hits = wallsOf(bin)
		.filter((w) => w.axis === base.axis && (w.at - base.at) * dir > E && w.from - E <= t && w.to + E >= t)
		.map((w) => w.at);
	return [...hits, dir === 1 ? run : 0].sort((a, b) => (a - b) * dir);
}

/**
 * Where a new divider at `t` (across, running from `s0` to `s1`) fits: as near `t` as leaves
 * `MIN_COMPARTMENT` to the bin walls and any divider alongside it there, with the clear space
 * either side of it (from and to, across). Null if it can't go anywhere there.
 */
export function fitNew(bin: Divided & Pick<Bin, 'lip'>, axis: Axis, t: number, s0: number, s1: number): { at: number; before: [number, number]; after: [number, number] } | null {
	const span = insideSpan(bin, axis);
	const [a, b] = [Math.min(s0, s1), Math.max(s0, s1)];
	const beside = wallsOf(bin)
		.filter((w) => w.axis === axis && w.from < b - E && w.to > a + E)
		.map((w) => w.at);
	const lo = Math.max(H + MIN_COMPARTMENT, ...beside.filter((o) => o <= t).map((o) => o + DIVIDER + MIN_COMPARTMENT));
	const hi = Math.min(span - H - MIN_COMPARTMENT, ...beside.filter((o) => o > t).map((o) => o - DIVIDER - MIN_COMPARTMENT));
	if (lo > hi + E) return null;
	const at = round(Math.min(hi, Math.max(lo, t)));
	const lip = lipIn(bin);
	const prev = beside.filter((o) => o < at);
	const next = beside.filter((o) => o > at);
	return {
		at,
		before: [prev.length ? Math.max(...prev) + H : lip, at - H],
		after: [at + H, next.length ? Math.min(...next) - H : span - lip]
	};
}

/** Add a divider. */
export function addWall(bin: Bin, w: Wall) {
	setWalls(bin, [...wallsOf(bin), w]);
}

/**
 * The room either side of a wall, measured across it at `along`: to the next divider alongside
 * that reaches there, or the bin wall (inside the lip). Each as where the space starts and ends,
 * across, in mm from the inside of the left or back wall.
 */
export function roomBeside(bin: Divided & Pick<Bin, 'lip'>, walls: Wall[], w: Wall, along: number): { before: [number, number]; after: [number, number] } {
	const span = insideSpan(bin, w.axis);
	const lip = lipIn(bin);
	const near = walls.filter((q) => q !== w && q.axis === w.axis && q.from - E <= along && q.to + E >= along);
	const below = near.filter((q) => q.at < w.at).map((q) => q.at + H);
	const above = near.filter((q) => q.at > w.at).map((q) => q.at - H);
	return {
		before: [below.length ? Math.max(...below) : lip, w.at - H],
		after: [w.at + H, above.length ? Math.min(...above) : span - lip]
	};
}

/**
 * The compartments of a hollow bin: what's between its walls, dividers and all. For each, the
 * biggest box that fits in it (the whole of it, unless it's L-shaped or the like), in mm from
 * the inside of the left and back walls, inside the lip if there is one.
 */
export function compartments(bin: Divided & Pick<Bin, 'lip'>): { x0: number; x1: number; y0: number; y1: number }[] {
	const walls = wallsOf(bin);
	const sx = insideSpan(bin, 'x');
	const sy = insideSpan(bin, 'y');
	const cuts = (axis: Axis, span: number) =>
		[...new Set([0, span, ...walls.filter((w) => w.axis === axis).map((w) => w.at), ...walls.filter((w) => w.axis !== axis).flatMap((w) => [w.from, w.to])].map((v) => v.toFixed(2)))]
			.map(Number)
			.sort((a, b) => a - b);
	const X = cuts('x', sx);
	const Y = cuts('y', sy);
	const [nx, ny] = [X.length - 1, Y.length - 1];
	// A wall standing between two neighbouring cells.
	const across = (x: number, y0: number, y1: number) => walls.some((w) => w.axis === 'x' && Math.abs(w.at - x) < E && w.from <= y0 + E && w.to >= y1 - E);
	const along = (y: number, x0: number, x1: number) => walls.some((w) => w.axis === 'y' && Math.abs(w.at - y) < E && w.from <= x0 + E && w.to >= x1 - E);
	const wallRight = (i: number, j: number) => across(X[i + 1], Y[j], Y[j + 1]);
	const wallBelow = (i: number, j: number) => along(Y[j + 1], X[i], X[i + 1]);
	const id = Array.from({ length: nx }, () => new Array<number>(ny).fill(-1));
	let regions = 0;
	for (let i = 0; i < nx; i++)
		for (let j = 0; j < ny; j++) {
			if (id[i][j] >= 0) continue;
			const stack = [[i, j]];
			id[i][j] = regions;
			while (stack.length) {
				const [a, b] = stack.pop()!;
				const next: [number, number, boolean][] = [
					[a + 1, b, a < nx - 1 && !wallRight(a, b)],
					[a - 1, b, a > 0 && !wallRight(a - 1, b)],
					[a, b + 1, b < ny - 1 && !wallBelow(a, b)],
					[a, b - 1, b > 0 && !wallBelow(a, b - 1)]
				];
				for (const [c, d, ok] of next)
					if (ok && id[c][d] < 0) {
						id[c][d] = regions;
						stack.push([c, d]);
					}
			}
			regions++;
		}
	const lip = lipIn(bin);
	// A box's edges: the face of a divider there, or the bin wall (inside the lip), or open space.
	const left = (x: number, y0: number, y1: number) => (x <= E ? lip : walls.some((w) => w.axis === 'x' && Math.abs(w.at - x) < E && w.from < y1 - E && w.to > y0 + E) ? x + H : x);
	const right = (x: number, y0: number, y1: number) => (x >= sx - E ? sx - lip : walls.some((w) => w.axis === 'x' && Math.abs(w.at - x) < E && w.from < y1 - E && w.to > y0 + E) ? x - H : x);
	const top = (y: number, x0: number, x1: number) => (y <= E ? lip : walls.some((w) => w.axis === 'y' && Math.abs(w.at - y) < E && w.from < x1 - E && w.to > x0 + E) ? y + H : y);
	const bottom = (y: number, x0: number, x1: number) => (y >= sy - E ? sy - lip : walls.some((w) => w.axis === 'y' && Math.abs(w.at - y) < E && w.from < x1 - E && w.to > x0 + E) ? y - H : y);
	const best: { x0: number; x1: number; y0: number; y1: number; area: number }[] = [];
	const offer = (i0: number, i1: number, j0: number, j1: number) => {
		const [ax0, ax1, ay0, ay1] = [X[i0], X[i1 + 1], Y[j0], Y[j1 + 1]];
		const box = { x0: left(ax0, ay0, ay1), x1: right(ax1, ay0, ay1), y0: top(ay0, ax0, ax1), y1: bottom(ay1, ax0, ax1) };
		const area = (box.x1 - box.x0) * (box.y1 - box.y0);
		const r = id[i0][j0];
		if (!best[r] || area > best[r].area + E) best[r] = { ...box, area };
	};
	// Rows j0..j1, then the longest runs of columns across them that are one compartment with no wall inside.
	for (let j0 = 0; j0 < ny; j0++) {
		const ok = new Array<boolean>(nx).fill(true);
		for (let j1 = j0; j1 < ny; j1++) {
			for (let i = 0; i < nx; i++) if (j1 > j0) ok[i] &&= id[i][j1] === id[i][j0] && !wallBelow(i, j1 - 1);
			let start = -1;
			for (let i = 0; i <= nx; i++) {
				const joins = i < nx && ok[i] && start >= 0 && id[i][j0] === id[start][j0] && ![...Array(j1 - j0 + 1)].some((_, k) => wallRight(i - 1, j0 + k));
				if (joins) continue;
				if (start >= 0) offer(start, i - 1, j0, j1);
				start = i < nx && ok[i] ? i : -1;
			}
		}
	}
	return best.filter(Boolean).map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1 }));
}

/**
 * Change how many places dividers stand at, each way. Evenly spaced ones stay evenly spaced.
 * Once moved, a new one runs right across, in the middle of the widest space, and the last
 * (furthest right, or nearest the front) goes first.
 */
export function setDividerCount(bin: Bin, axis: Axis, n: number) {
	if (evenGrid(bin)) {
		if (axis === 'x') bin.dividersX = n;
		else bin.dividersY = n;
		return;
	}
	for (let guard = 0; guard < 64; guard++) {
		const walls = wallsOf(bin);
		const at = places(walls, axis);
		if (at.length === n) return;
		if (at.length > n) {
			const last = at[at.length - 1];
			setWalls(bin, walls.filter((w) => !(w.axis === axis && Math.abs(w.at - last) < E)));
		} else {
			const span = insideSpan(bin, axis);
			const edges = [0, ...at, span];
			let k = 0;
			for (let m = 1; m < edges.length - 1; m++) if (edges[m + 1] - edges[m] > edges[k + 1] - edges[k]) k = m;
			walls.push({ axis, at: (edges[k] + edges[k + 1]) / 2, from: 0, to: insideSpan(bin, other(axis)) });
			setWalls(bin, walls);
		}
	}
}

/**
 * The clear space in a hollow bin with evenly spaced dividers, across and front to back (mm,
 * rounded down): inside the walls and the lip, in its smallest compartment.
 */
export function insideSize(bin: Pick<Bin, 'w' | 'd' | 'dividersX' | 'dividersY' | 'lip'>): [number, number] {
	const along = (axis: Axis) => {
		const span = insideSpan(bin, axis);
		const n = axis === 'x' ? bin.dividersX : bin.dividersY;
		const share = span / (n + 1);
		const gaps = !n ? [span - 2 * lipIn(bin)] : n > 1 ? [share - H - lipIn(bin), share - DIVIDER] : [share - H - lipIn(bin)];
		return Math.floor(Math.min(...gaps) + 1e-6);
	};
	return [along('x'), along('y')];
}

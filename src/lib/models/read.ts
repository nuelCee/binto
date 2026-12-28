import type { ManifoldToplevel } from 'manifold-3d';
import type { MeshData } from '../geometry/build';
import type { Vec2 } from '../gridfinity/types';
import { HOUSE_LOOK } from '../pegboard/fork';
import { SKADIS } from '../pegboard/skadis';
import { after, AS_IT_IS, EVERY_WAY, isTurned, QUARTER, turnMesh } from './turn';
import type { Turn } from './types';

/** What a model is brought in as. */
export type ModelUse = 'bin' | 'holder';

/** What's worked out from a model as it stands (a bin) or hangs (a holder): see ImportedModel. */
export interface ModelRead {
	size: [number, number, number];
	turned?: Turn;
	plan?: Vec2[][];
	/** A holder seen from the front, less what's behind the board (wall mm). */
	front?: Vec2[][];
	hooks?: Vec2[];
}

const BOARD_FACE = HOUSE_LOOK.plateThickness;
const STEP = SKADIS.pitch / 2;

/** Points a drawing is kept to: it's saved with the project, and redrawn with it. */
const MAX_POINTS = 900;

function boundsOf({ positions: p }: MeshData) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < p.length; i += 3)
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], p[i + k]);
			max[k] = Math.max(max[k], p[i + k]);
		}
	return { min, max };
}

function moved({ positions, indices }: MeshData, by: number[]): MeshData {
	const p = new Float32Array(positions.length);
	for (let i = 0; i < p.length; i++) p[i] = positions[i] + by[i % 3];
	return { positions: p, indices };
}

/**
 * The lines where a flat plane cuts a mesh: `axis` is the way it faces (1: front to back, 2: up),
 * and the points come out in the other two. Lines are chained end to end, a closed one coming
 * back to its first point. Models with gaps in them just give open lines.
 */
export function cutLines({ positions: p, indices }: MeshData, axis: 1 | 2, at: number): Vec2[][] {
	const [u, v] = axis === 1 ? [0, 2] : [0, 1];
	const key = ([x, y]: Vec2) => `${Math.round(x * 200)},${Math.round(y * 200)}`;
	const segments: [Vec2, Vec2][] = [];
	const ends = new Map<string, number[]>();
	for (let t = 0; t < indices.length; t += 3) {
		const pts: Vec2[] = [];
		for (let e = 0; e < 3; e++) {
			const [a, b] = [indices[t + e] * 3, indices[t + ((e + 1) % 3)] * 3];
			const [da, db] = [p[a + axis] - at, p[b + axis] - at];
			if (da >= 0 === db >= 0) continue;
			const k = da / (da - db);
			pts.push([p[a + u] + (p[b + u] - p[a + u]) * k, p[a + v] + (p[b + v] - p[a + v]) * k]);
		}
		if (pts.length !== 2 || key(pts[0]) === key(pts[1])) continue;
		const i = segments.push([pts[0], pts[1]]) - 1;
		for (const pt of pts) ends.set(key(pt), [...(ends.get(key(pt)) ?? []), i]);
	}
	const done = new Uint8Array(segments.length);
	/** The far end of a line not yet followed that starts at `pt`. */
	const next = (pt: Vec2): Vec2 | null => {
		const i = ends.get(key(pt))?.find((s) => !done[s]);
		if (i === undefined) return null;
		done[i] = 1;
		const [a, b] = segments[i];
		return key(a) === key(pt) ? b : a;
	};
	return segments.flatMap(([a, b], i) => {
		if (done[i]) return [];
		done[i] = 1;
		const line = [a, b];
		for (let pt = next(b); pt; pt = next(pt)) line.push(pt);
		for (let pt = next(a); pt; pt = next(pt)) line.unshift(pt);
		return [line];
	});
}

/** A line with the points it can do without taken out, none further than `e` from where it was (mm). */
function simplified(line: Vec2[], e: number): Vec2[] {
	if (line.length < 3) return line;
	const keep = new Uint8Array(line.length);
	keep[0] = keep[line.length - 1] = 1;
	const spans: [number, number][] = [[0, line.length - 1]];
	for (let span = spans.pop(); span; span = spans.pop()) {
		const [i, j] = span;
		const [a, b] = [line[i], line[j]];
		const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
		let [far, k] = [e, -1];
		for (let m = i + 1; m < j; m++) {
			const [x, y] = [line[m][0] - a[0], line[m][1] - a[1]];
			// A closed line's ends are one point: then it's how far from that.
			const d = len < 1e-6 ? Math.hypot(x, y) : Math.abs(x * (b[1] - a[1]) - y * (b[0] - a[0])) / len;
			if (d > far) [far, k] = [d, m];
		}
		if (k < 0) continue;
		keep[k] = 1;
		spans.push([i, k], [k, j]);
	}
	return line.filter((_, i) => keep[i]);
}

/** Lines light enough to keep: as true as they can be within MAX_POINTS. */
function light(lines: Vec2[][]): Vec2[][] {
	let out = lines;
	for (let e = 0.05; e < 4; e *= 1.7) {
		out = lines.map((l) => simplified(l, e)).filter((l) => l.length > 2 || (l.length === 2 && Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]) > 0.5));
		if (out.reduce((n, l) => n + l.length, 0) <= MAX_POINTS) break;
	}
	return out.map((l) => l.map(([x, y]): Vec2 => [Math.round(x * 100) / 100 || 0, Math.round(y * 100) / 100 || 0]));
}

const boxOf = (line: Vec2[]) => {
	const [xs, ys] = [line.map((q) => q[0]), line.map((q) => q[1])];
	return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

/**
 * Where a model's back lies against the board (y, before it's moved there): the furthest back of
 * its big flats facing the wall (a bin's front wall has one too, inside). Hooks stand out behind
 * it. With no such flat, whatever's furthest back.
 */
function backOf({ positions: p, indices }: MeshData): number {
	const flats = new Map<number, number>();
	let furthest = -Infinity;
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
		furthest = Math.max(furthest, p[a + 1], p[b + 1], p[c + 1]);
		if (Math.max(p[a + 1], p[b + 1], p[c + 1]) - Math.min(p[a + 1], p[b + 1], p[c + 1]) > 0.02) continue;
		// Facing the wall (+y): twice its area across.
		const area = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
		if (area <= 0) continue;
		const y = Math.round(p[a + 1] * 20) / 20;
		flats.set(y, (flats.get(y) ?? 0) + area);
	}
	const most = Math.max(0, ...flats.values());
	const big = [...flats].filter(([, area]) => area >= most * 0.35).map(([y]) => y);
	return big.length ? Math.max(...big) : furthest;
}

/** Things on a holder's back (x, and the z they'd rest at) that keep step with the first, top left, as a board's slots do. */
function inStepWithFirst<T extends { x: number; z: number }>(at: T[]): T[] {
	at.sort((a, b) => (Math.abs(a.z - b.z) > 2 ? b.z - a.z : a.x - b.x));
	return at.filter((h) => {
		const [c, r] = [(h.x - at[0].x) / STEP, (at[0].z - h.z) / STEP];
		const [col, row] = [Math.round(c), Math.round(r)];
		return Math.abs(c - col) < 0.12 && Math.abs(r - row) < 0.15 && (col + row) % 2 === 0;
	});
}

/** How far below the top of a recess the hook clipped into it rests: about as thick as a hook's arm (mm). */
const CLIP_ARM = 5;

/** How deep a hole in the back has to go to take a peg (mm): a mark or lettering cut into it doesn't. */
const PEG_DEEP = 3;

/**
 * Where a holder hangs whose hooks are pieces of their own (often another STL), put into its
 * back: clipped into narrow upright recesses, or pushed through small holes as pegs are. Two or
 * more of them, as far apart as the board's slots.
 */
function recessesOf(mesh: MeshData, back: number): Vec2[] {
	const cut = cutLines(mesh, 1, back - 0.5).map(boxOf);
	// Sunk into the back, not standing on its own.
	const sunk = cut.filter((b) => b.x1 - b.x0 > 2.5 && b.x1 - b.x0 < 8 && cut.some((o) => o.x0 < b.x0 && o.x1 > b.x1 && o.y0 < b.y0 && o.y1 > b.y1));
	const deeper = sunk.length > 1 ? cutLines(mesh, 1, back - PEG_DEEP).map(boxOf) : [];
	const at = sunk.flatMap((b) => {
		const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
		// A clip's recess: the hook rests an arm's thickness below its top.
		if (h > 8 && h > 1.5 * w) return [{ x: (b.x0 + b.x1) / 2, z: b.y1 - CLIP_ARM }];
		// A peg's hole, about as big as a slot is wide and still there further in: the peg fills
		// it, and rests on the slot's bottom edge.
		const open = deeper.some((d) => Math.abs(d.x0 - b.x0) < 1 && Math.abs(d.x1 - b.x1) < 1 && Math.abs(d.y0 - b.y0) < 1 && Math.abs(d.y1 - b.y1) < 1);
		return h > 2.5 && h <= 8 && open ? [{ x: (b.x0 + b.x1) / 2, z: b.y0 }] : [];
	});
	if (at.length < 2) return [];
	const inStep = inStepWithFirst(at);
	return inStep.length < 2 ? [] : inStep.map((h): Vec2 => [h.x, h.z]);
}

/** How much of a model lies flat on its furthest back, facing the wall (mm²). */
function flatBack({ positions: p, indices }: MeshData): number {
	let back = -Infinity;
	for (let i = 1; i < p.length; i += 3) back = Math.max(back, p[i]);
	let area = 0;
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
		if (Math.min(p[a + 1], p[b + 1], p[c + 1]) < back - 0.05) continue;
		area += Math.max(0, (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])) / 2;
	}
	return area;
}

/** How much bigger a model's underside has to be than its sides, to be its back lying on the bed. */
const LYING = 2;

/**
 * The way round a holder goes on a board, as well as it can be told: with its hooks in the
 * slots; or, its hooks being separate, with the recesses for them at the back; or with its
 * biggest flat side to the board, kept the way up it is (or stood up, if it lies on its back).
 */
function wayRound(file: MeshData): Turn {
	const ways = EVERY_WAY.map((way) => {
		const mesh = turnMesh(file, way);
		const back = backOf(mesh);
		return { way, hooks: hooksOf(mesh, back).score, recesses: recessesOf(mesh, back).length, upright: way[8] === 1 };
	});
	const best = (score: (w: (typeof ways)[number]) => number) => {
		let [found, most]: [Turn | null, number] = [null, 0];
		for (const w of ways) {
			const s = score(w);
			// Between ways as good as each other, the one that keeps it the way up it is.
			if (s && s + (w.upright ? 0.25 : 0) > most) [found, most] = [w.way, s + (w.upright ? 0.25 : 0)];
		}
		return found;
	};
	const byParts = best((w) => w.hooks) ?? best((w) => w.recesses);
	if (byParts) return byParts;

	const spun = [AS_IT_IS];
	for (let i = 0; i < 3; i++) spun.push(after(QUARTER.floor, spun[i]));
	// Lying on its back: stood up, its underside to the board.
	const stood = after(QUARTER.tip, after(QUARTER.tip, QUARTER.tip));
	let [found, most] = [AS_IT_IS, 0];
	for (const way of [...spun, stood]) {
		const area = flatBack(turnMesh(file, way)) / (way === stood ? LYING : 1);
		if (area > most * 1.02) [found, most] = [way, area];
	}
	return found;
}

/**
 * A holder's hooks, hung as it's turned: where each one goes through the board (its middle
 * across, and its underside, where it rests on the slot), cut just behind the back. Only what
 * could go in a slot, and in step with the first (top left) as the slots are. `score` is how
 * well this way round suits a board.
 */
function hooksOf(mesh: MeshData, back: number): { hooks: Vec2[]; score: number } {
	const inside = cutLines(mesh, 1, back + SKADIS.boardThickness / 2).map(boxOf);
	// Something too big for a slot behind the back: it isn't the back.
	const fits = inside.filter((b) => b.x1 - b.x0 > 1 && b.y1 - b.y0 > 1.5);
	if (!fits.length || fits.some((b) => b.x1 - b.x0 > SKADIS.slotWidth + 0.4 || b.y1 - b.y0 > SKADIS.slotHeight + 0.4)) return { hooks: [], score: 0 };
	// Its underside right at the back, where it rests; one rising from there is higher further in.
	const root = cutLines(mesh, 1, back + 0.4).map(boxOf);
	const at = fits.map((b) => {
		const r = root.find((q) => q.x0 < b.x1 && q.x1 > b.x0 && q.y0 < b.y1 && q.y1 > b.y0 && q.y1 - q.y0 < SKADIS.slotHeight + 1.5);
		return { x: (b.x0 + b.x1) / 2, z: Math.min(b.y0, r?.y0 ?? b.y0), tall: b.y1 - b.y0, top: b.y1 };
	});
	const inStep = inStepWithFirst(at);
	const first = inStep[0];
	// Which way its tabs go behind the board: down, or up on a hook that fills its slot; or to
	// both sides, on one that twists to lock.
	let [above, below, left, right] = [0, 0, 0, 0];
	for (let i = 0; i < mesh.positions.length; i += 3) {
		if (mesh.positions[i + 1] < back + SKADIS.boardThickness) continue;
		const [x, z] = [mesh.positions[i], mesh.positions[i + 2]];
		const h = inStep.find((q) => Math.abs(q.x - x) < 9 && z > q.z - 12 && z < q.top + 12);
		if (h) [above, below, left, right] = [Math.max(above, z - h.top), Math.max(below, h.z - z), Math.max(left, h.x - x), Math.max(right, x - h.x)];
	}
	const down = below > above + 0.5;
	const up = above > below + 0.5;
	const holds = up || down ? (first.tall > SKADIS.slotHeight - 4 ? up : down) : Math.min(left, right) > SKADIS.slotWidth / 2 + 1;
	return { hooks: inStep.map((h): Vec2 => [h.x, h.z]), score: inStep.length + (holds ? 0.5 : 0) };
}

/**
 * Reads models brought in as STLs: how big they are, how they look on the canvas, and where a
 * holder hangs. Nothing is rebuilt, so a model with holes in it (many have) works all the same.
 */
export function createModelReader(wasm: ManifoldToplevel) {
	const { CrossSection } = wasm;

	/** The shape a mesh casts seen from the front, from what's no further back than `back`. */
	function seenFromFront({ positions: p, indices }: MeshData, back: number): Vec2[][] {
		const faces: Vec2[][] = [];
		for (let t = 0; t < indices.length; t += 3) {
			const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
			if (Math.min(p[a + 1], p[b + 1], p[c + 1]) > back - 0.05) continue;
			const face: Vec2[] = [[p[a], p[a + 2]], [p[b], p[b + 2]], [p[c], p[c + 2]]];
			const area = (face[1][0] - face[0][0]) * (face[2][1] - face[0][1]) - (face[2][0] - face[0][0]) * (face[1][1] - face[0][1]);
			// Only what faces the viewer, all wound one way: the far side casts the same shape.
			if (area > 1e-6) faces.push(face);
		}
		if (!faces.length) return [];
		const shape = CrossSection.ofPolygons(faces, 'NonZero');
		// Hairline gaps between faces close; specks go.
		const closed = shape.offset(0.05, 'Miter');
		const polys = closed.toPolygons() as Vec2[][];
		shape.delete();
		closed.delete();
		return polys.filter((poly) => {
			const b = boxOf(poly);
			return (b.x1 - b.x0) * (b.y1 - b.y0) > 2;
		});
	}

	/** A model turned, then stood where a bin is built (its middle at 0, 0, on z = 0), or hung where a holder's piece is. */
	function place(file: MeshData, use: ModelUse, turned: Turn = AS_IT_IS) {
		const mesh = isTurned(turned) ? turnMesh(file, turned) : file;
		const { min, max } = boundsOf(mesh);
		const y = use === 'bin' ? -(min[1] + max[1]) / 2 : BOARD_FACE - backOf(mesh);
		return { mesh: moved(mesh, [-(min[0] + max[0]) / 2, y, -min[2]]), size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as [number, number, number] };
	}

	function readBin(file: MeshData, turned?: Turn): ModelRead {
		const { mesh, size } = place(file, 'bin', turned);
		const [w, d, h] = size;
		// Cut below its rim (and a stacking lip), above its feet and floor: its walls and pockets.
		const lines = cutLines(mesh, 2, Math.max(h - 6.63, h * 0.55)).map((l) => l.map(([x, y]): Vec2 => [x, -y]));
		// Its outside is drawn already, as every bin's is.
		const inner = lines.filter((l) => {
			const b = boxOf(l);
			return b.x1 - b.x0 < w - 1 || b.y1 - b.y0 < d - 1;
		});
		return { size, plan: light(inner), ...(turned && isTurned(turned) && { turned }) };
	}

	/** `turned` not given: whichever way round it looks to go (see wayRound). */
	function readHolder(file: MeshData, turned = wayRound(file)): ModelRead {
		const { mesh, size } = place(file, 'holder', turned);
		const own = hooksOf(mesh, BOARD_FACE).hooks;
		const hooks = own.length ? own : recessesOf(mesh, BOARD_FACE);
		const front = light(seenFromFront(mesh, BOARD_FACE).map((l) => [...l, l[0]])).map((l) => l.slice(0, -1));
		const [w, , h] = size;
		return {
			size,
			// (An inside-out model shows no front: a box its size stands in.)
			front: front.length ? front : [[[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]],
			// None found: it hangs by the middle of its top, to be put where it goes by eye.
			hooks: hooks.length ? hooks : [[0, Math.max(0, h - SKADIS.slotHeight)]],
			...(isTurned(turned) && { turned })
		};
	}

	return {
		read: (file: MeshData, use: ModelUse, turned?: Turn) => (use === 'bin' ? readBin(file, turned) : readHolder(file, turned)),
		mesh: (file: MeshData, use: ModelUse, turned?: Turn): MeshData => place(file, use, turned).mesh
	};
}

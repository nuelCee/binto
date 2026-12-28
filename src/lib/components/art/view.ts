import { GRID } from '#lib/gridfinity/spec.ts';

export type P = readonly [number, number];

/*
 * The view every bench drawing shares: the bench seen from the front left, looking down, with
 * nothing getting smaller as it gets further away. Along the bench x runs right and a little
 * towards you, y left and towards you; height goes straight up the drawing.
 */
const TURN = (24 * Math.PI) / 180;
/** The sine of the angle looked down at. */
const DOWN = 0.62;
const EX: P = [Math.cos(TURN), Math.sin(TURN) * DOWN];
const EY: P = [-Math.sin(TURN), Math.cos(TURN) * DOWN];
/** How far up the drawing a mm of height goes, next to a mm along the bench's x. */
export const UP = Math.sqrt(1 - DOWN * DOWN);
/** How far down the drawing a line along the bench's x comes, for each unit it runs to the right. */
export const ALONG = EX[1] / EX[0];

export const n = (v: number) => +v.toFixed(2);
export const xy = (p: P) => `${n(p[0])} ${n(p[1])}`;

/** A scene: how big a mm is drawn, and where the scene's middle sits in the drawing. */
export interface Scene {
	k: number;
	o: P;
}

/** A level of a scene as an SVG transform: mm on it, from the scene's middle, to the drawing. */
export const level = ({ k, o }: Scene, z = 0) =>
	`matrix(${[k * EX[0], k * EX[1], k * EY[0], k * EY[1]].map((v) => v.toFixed(4)).join(' ')} ${n(o[0])} ${n(o[1] - k * UP * z)})`;
/** A point of a scene in the drawing. */
export const at = ({ k, o }: Scene, x: number, y: number, z = 0): P => [o[0] + k * (EX[0] * x + EY[0] * y), o[1] + k * (EX[1] * x + EY[1] * y - UP * z)];

/** A rounded rectangle lying level: its middle (mm from the scene's), half its size, and its corner radius. */
export interface Plot {
	x?: number;
	y?: number;
	hw: number;
	hh: number;
	r: number;
}

/** A plot that much smaller all round. */
export const inset = (s: Plot, by: number): Plot => ({ ...s, hw: s.hw - by, hh: s.hh - by, r: Math.max(0, s.r - by) });

/** A plot's outline as a path on its own level (mm). */
export function outline(s: Plot): string {
	const [x, y, w, h, r] = [(s.x ?? 0) - s.hw, (s.y ?? 0) - s.hh, 2 * s.hw, 2 * s.hh, s.r];
	if (!r) return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
	const turn = (dx: number, dy: number) => `a${n(r)} ${n(r)} 0 0 1 ${n(dx)} ${n(dy)}`;
	return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}${turn(r, r)}v${n(h - 2 * r)}${turn(-r, r)}h${n(2 * r - w)}${turn(-r, -r)}v${n(2 * r - h)}${turn(r, -r)}Z`;
}

/*
 * Where a plot's outline turns out of sight: the directions on the bench (angles from x towards
 * y) its outline faces at its furthest right in the drawing, nearest you, furthest left, and
 * furthest away. Its sides in view run from LEFT round by NEAR to RIGHT; inside a hollow, the
 * walls in view run from LEFT round by FAR to RIGHT.
 */
const [RIGHT, NEAR, LEFT, FAR] = [-TURN, Math.PI / 2 - TURN, Math.PI - TURN, (3 * Math.PI) / 2 - TURN];
const QUARTER = Math.PI / 2;

/** The point of a plot's outline that faces a direction (mm). */
function facing(s: Plot, a: number): P {
	const [c, sn] = [Math.cos(a), Math.sin(a)];
	return [(s.x ?? 0) + (s.hw - s.r) * Math.sign(c) + s.r * c, (s.y ?? 0) + (s.hh - s.r) * Math.sign(sn) + s.r * sn];
}

/**
 * A plot's outline at a height, on from its point facing `a` round to its point facing `b`, as
 * path commands in the drawing. A corner's quarter circle is a quarter of an upright ellipse
 * there, as the view only turns the bench and then squashes it.
 */
function round(v: Scene, s: Plot, z: number, a: number, b: number): string {
	const dir = b > a ? 1 : -1;
	const to = (t: number) => xy(at(v, ...facing(s, t), z));
	const arc = (t: number) => (s.r ? `A${n(v.k * s.r)} ${n(v.k * s.r * DOWN)} 0 0 ${dir > 0 ? 1 : 0} ${to(t)}` : `L${to(t)}`);
	let d = '';
	// Each corner it leaves on the way: round to the corner's end, then straight along the side to the next.
	for (let t = dir > 0 ? Math.floor(a / QUARTER + 1e-9) + 1 : Math.ceil(a / QUARTER - 1e-9) - 1; dir > 0 ? t * QUARTER < b - 1e-9 : t * QUARTER > b + 1e-9; t += dir)
		d += `${arc(t * QUARTER - dir * 1e-6)}L${to(t * QUARTER + dir * 1e-6)}`;
	return d + arc(b);
}

/**
 * What shows of a slab's sides between two heights: its long side and its end, each a closed
 * shape (drawn before its top, which covers their upper edge), and the edges to line them with.
 */
export function sides(v: Scene, s: Plot, z0: number, z1: number) {
	const p = (a: number, z: number) => xy(at(v, ...facing(s, a), z));
	return {
		front: `M${p(LEFT, z1)}L${p(LEFT, z0)}${round(v, s, z0, LEFT, NEAR)}L${p(NEAR, z1)}Z`,
		end: `M${p(NEAR, z1)}L${p(NEAR, z0)}${round(v, s, z0, NEAR, RIGHT)}L${p(RIGHT, z1)}Z`,
		edges: `M${p(LEFT, z1)}L${p(LEFT, z0)}${round(v, s, z0, LEFT, RIGHT)}L${p(RIGHT, z1)}M${p(NEAR, z1)}L${p(NEAR, z0)}`
	};
}

/**
 * What shows inside a hollow from here: its back and its left side, from its rim down to its
 * floor (which may be smaller, the sides sloping in), each a closed shape, and the corner
 * between them. Its floor, drawn after, is covered where it runs under the near sides by
 * whatever is drawn round the hollow next.
 */
export function inside(v: Scene, rim: Plot, z1: number, floor: Plot, z0: number) {
	const p = (s: Plot, a: number, z: number) => xy(at(v, ...facing(s, a), z));
	const band = (a: number, b: number) => `M${p(rim, a, z1)}${round(v, rim, z1, a, b)}L${p(floor, b, z0)}${round(v, floor, z0, b, a)}Z`;
	return { back: band(FAR, RIGHT + 2 * Math.PI), left: band(LEFT, FAR), corner: `M${p(rim, FAR, z1)}L${p(floor, FAR, z0)}` };
}

/** The bench's 42 mm grid on its level, as lines either way through x0, y0, `reach` cells out. */
export function grid(x0: number, y0: number, reach = 9) {
	let d = '';
	const far = reach * GRID;
	for (let i = -reach; i <= reach; i++) d += `M${x0 + i * GRID} ${-far}V${far}M${-far} ${y0 + i * GRID}H${far}`;
	return d;
}

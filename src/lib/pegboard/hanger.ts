import type { Project, Vec2 } from '../gridfinity/types';
import { SKADIS, type HookLayout, type Slot } from './skadis';
import type { Holder } from './types';

/**
 * A single hook for the pegboard, for headphones, rolls and coils: a square peg drawn with a
 * drawer bin's corners, standing straight off the board and flaring out on one radius into a
 * flat tile at its end (see TILE). No back plate: it locks into one slot itself.
 *
 * Insert and twist: behind the stem, a neck through the slot and a tongue behind the board. The
 * tongue goes in upright, through the slot; a quarter turn lays it across, caught behind the
 * board either side. The neck is a rounded square, narrow enough across its flats to turn in the
 * slot but wider across its corners, so halfway round it squeezes the slot's edges and clicks
 * past: it can't turn loose on its own, and it hangs with a flat face on the slot's bottom edge.
 *
 * Tight once turned: on the back of its foot, either side of the neck, two thin raised lines,
 * running the way the tongue does. They go in the slot
 * with the tongue, so it pushes home easily; turning it, they ride up sideways onto the board's
 * face and take up the room behind the board, so the board is held between them and the tongue.
 *
 * Only how far it reaches out from the board is set.
 */
export interface Hanger {
	/** How far it sticks out from the board, to its tile's face (mm). */
	reach: number;
}

export const HANGER = {
	start: { reach: 35 } satisfies Hanger,
	/** No shorter than its foot, flare and tile need (see TILE_REACH). */
	reach: { min: 15, max: 80 },
	/** A round peg's sizes, as the hook once was (the trial parts in the lab still use them). */
	stem: 22,
	end: 34,
	disc: 5,
	flare: 5,
	rim: 1,
	edge: 1,
	/** The neck through the slot: across its flats, and its corners' radius (so across them: neckCorners). */
	neck: 4.8,
	neckRound: 1.8,
	/** Between the tongue and the back of the board, with the foot flat on its face, as it goes in (mm: two layers, as it prints). */
	play: 0.4,
	/**
	 * The lines on the foot's back: how far they stand out (all of the play, so the board is held
	 * with none once they're on its face; two layers), how long and wide their tops are (thin, to
	 * bed into the board rather than stop the turn), how far their sides slope out to the foot (to
	 * ride up out of the slot on), and how far out from the axis their middles are (mm).
	 */
	grip: { high: 0.4, length: 2.4, width: 0.6, slope: 0.6, out: 4.5 },
	/** The tongue behind the board: long (across the slot, once turned), tall, and thick (mm). */
	tongue: { length: 13, height: 4.8, thickness: 4, round: 1 }
};

/**
 * The hook's peg. Its sections are rounded squares (a drawer bin's corners, at its size): a low
 * foot on the board stepping in at 45°
 * to the stem, the stem flaring out on one radius to a flat tile at its end. Across its stem, its
 * tile and its foot, the tile's thickness, the flare's radius, the foot's flat edge, the corners,
 * and the chamfer on the tile's front edge (mm). The tile's face is plain: it prints flat on the
 * bed, and the click says when it's locked.
 */
export const TILE = { stem: 12, end: 20, disc: 3.5, flare: 3.5, foot: 17, land: 1, corner: 3, edge: 0.5 };

/** Across a hook's end (mm). */
export const hangerEnd = () => TILE.end;

/** The shortest a hook can be, board to end: its foot, its flare and its tile, and a little stem. */
export const TILE_REACH = TILE.land + (TILE.foot - TILE.stem) / 2 + TILE.flare + TILE.disc + 4;

/** Across the neck's corners: past the slot's width, so it clicks as it turns. */
export const neckCorners = () => {
	const { neck, neckRound: r } = HANGER;
	return 2 * (Math.SQRT2 * (neck / 2 - r) + r);
};

/** Its axis above its bottom (wall mm): its end's middle, the end standing on z = 0. */
export const hangerAxis = () => hangerEnd() / 2;

/**
 * A polygon with its corners filleted, each to its own radius (0 leaves it sharp): an arc that
 * meets both sides at a tangent, at any angle, bulging out at an outside corner and curving in at
 * an inside one. `step`: the largest angle between points along an arc (radians).
 */
export function filleted(points: Vec2[], radii: number[], step = Math.PI / 24): Vec2[] {
	const n = points.length;
	return points.flatMap((p, i) => {
		const r = radii[i];
		if (!r) return [p];
		const [a, b] = [points[(i + n - 1) % n], points[(i + 1) % n]];
		const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
		const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
		const u: Vec2 = [(a[0] - p[0]) / la, (a[1] - p[1]) / la];
		const v: Vec2 = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
		const turn = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
		if (turn > Math.PI - 1e-6) return [p];
		const t = r / Math.tan(turn / 2);
		// The arc's centre, along the corner's bisector; it runs from where it meets one side to the other.
		const bis = Math.hypot(u[0] + v[0], u[1] + v[1]);
		const d = r / Math.sin(turn / 2);
		const c: Vec2 = [p[0] + ((u[0] + v[0]) / bis) * d, p[1] + ((u[1] + v[1]) / bis) * d];
		const [s, e]: Vec2[] = [
			[p[0] + u[0] * t, p[1] + u[1] * t],
			[p[0] + v[0] * t, p[1] + v[1] * t]
		];
		const a0 = Math.atan2(s[1] - c[1], s[0] - c[0]);
		let sweep = Math.atan2(e[1] - c[1], e[0] - c[0]) - a0;
		while (sweep > Math.PI) sweep -= 2 * Math.PI;
		while (sweep < -Math.PI) sweep += 2 * Math.PI;
		const k = Math.max(2, Math.ceil(Math.abs(sweep) / step));
		return Array.from({ length: k + 1 }, (_, j): Vec2 => [c[0] + r * Math.cos(a0 + (sweep * j) / k), c[1] + r * Math.sin(a0 + (sweep * j) / k)]);
	});
}

/** A w × h rectangle centred on the origin, its corners rounded to r. */
export const roundedRect = (w: number, h: number, r: number): Vec2[] =>
	filleted(
		[
			[-w / 2, -h / 2],
			[w / 2, -h / 2],
			[w / 2, h / 2],
			[-w / 2, h / 2]
		],
		[r, r, r, r]
	);

/** Where it hangs from: its neck's flat bottom face, which rests on the slot's bottom edge. */
export function hangerHooks(): HookLayout {
	return { columns: [0], hookZ: hangerAxis() - HANGER.neck / 2, pegZ: null };
}

/** It seen from the front (wall mm): its tile, middle at x = 0, bottom at z = 0. */
export function hangerFront(): Vec2[][] {
	return [roundedRect(TILE.end, TILE.end, TILE.corner).map(([x, z]): Vec2 => [x, z + TILE.end / 2])];
}

/** Where its neck and tongue go behind the board's face (Y, as the builder has it, the board's face at `face`). */
export function lockDepths(face: number) {
	const { play, tongue } = HANGER;
	const back = face + SKADIS.boardThickness + play;
	return { neck: [face - 0.5, back + 0.5] as const, tongue: [back, back + tongue.thickness] as const };
}

/** A hook as a holder on a board, hung from `slot` by its neck. */
export function hangerHolder(hanger: Hanger, id: string, slot: Slot): Holder {
	const r = hangerEnd() / 2;
	const { hookZ } = hangerHooks();
	return {
		id,
		slot,
		hook: [0, hookZ],
		outline: [],
		boxes: [{ x0: -r, x1: r, z0: 0, z1: 2 * r }],
		clearance: 0,
		thickness: hanger.reach,
		plateHeight: 2 * r,
		front: hangerFront(),
		hanger: { reach: Math.max(hanger.reach, HANGER.reach.min) }
	};
}

/** Hooks as they're built now, each in the slot it was in, for boards saved before (a hook was round then). */
export function relayHooks(project: Project) {
	for (const board of project.pegboards ?? []) {
		for (const [i, h] of board.holders.entries()) {
			if (h.hanger) board.holders[i] = { ...hangerHolder(h.hanger, h.id, h.slot), ...(h.name && { name: h.name }) };
		}
	}
}

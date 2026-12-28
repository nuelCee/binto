import type { Vec2 } from '../gridfinity/types';
import { binHooks, binProngs } from './bin';
import { forkMount, pegsMount } from './fork';
import { hangerHooks } from './hanger';
import { rackHooks } from './rack';
import { BOARD, boardSlots, holderRect, SKADIS, slotCentre, type BoardRect, type Slot } from './skadis';
import { holderFootprint, type Holder, type PlacedPegboard } from './types';

/**
 * Boards hung flush against each other, side by side or one above another, act as one: their
 * slots carry on across the join, 40 mm apart as everywhere else (each board's outer slots are
 * 20 mm in from its edge), so a holder can hang across two, its hooks in both. Only where the
 * slots line up, though: the boards' corners a whole number of slots apart. Board mm, y down.
 */

/** Positions this close are the same place (mm). */
const E = 0.01;
const STEP = SKADIS.pitch / 2;

/** A board joined to another (or itself): where its top-left corner is, in that one's board mm. */
export interface Joined {
	board: PlacedPegboard;
	dx: number;
	dy: number;
}

/** Whether two boards on the canvas touch along an edge, with their slots in line across it. */
export function boardsJoin(a: PlacedPegboard, b: PlacedPegboard): boolean {
	const along = (p0: number, p1: number, q0: number, q1: number) => Math.min(p1, q1) - Math.max(p0, q0) > E;
	const side = (Math.abs(a.x + a.width - b.x) < E || Math.abs(b.x + b.width - a.x) < E) && along(a.y, a.y + a.height, b.y, b.y + b.height);
	const stacked = (Math.abs(a.y + a.height - b.y) < E || Math.abs(b.y + b.height - a.y) < E) && along(a.x, a.x + a.width, b.x, b.x + b.width);
	if (!side && !stacked) return false;
	// Slots sit every step, on alternate places: the offset has to be whole steps, an even number in all.
	const [sx, sy] = [(b.x - a.x) / STEP, (b.y - a.y) / STEP];
	const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-3;
	return whole(sx) && whole(sy) && (Math.round(sx) + Math.round(sy)) % 2 === 0;
}

/** `board` and every board joined to it, directly or through others: itself first, where each is from it. */
export function joinedBoards(boards: readonly PlacedPegboard[], board: PlacedPegboard): Joined[] {
	const group: Joined[] = [{ board, dx: 0, dy: 0 }];
	for (let i = 0; i < group.length; i++) {
		for (const other of boards) {
			if (group.some((g) => g.board.id === other.id) || !boardsJoin(group[i].board, other)) continue;
			group.push({ board: other, dx: other.x - board.x, dy: other.y - board.y });
		}
	}
	return group;
}

/** A slot on a joined board, counted from `board`'s top-left slot (the same lattice, carried on). */
const shifted = ({ col, row }: Slot, { dx, dy }: Joined): Slot => ({ col: col + Math.round(dx / STEP), row: row + Math.round(dy / STEP) });

/** Every slot on a group of joined boards, counted from the first's. */
export const groupSlots = (group: Joined[]): Slot[] => group.flatMap((g) => boardSlots(g.board.width, g.board.height).map((s) => shifted(s, g)));

/** Whether a rectangle (first board's mm) lies wholly on the joined boards. */
export function onBoards(group: Joined[], r: BoardRect): boolean {
	// What's left of it once each board's taken away: nothing, if they cover it.
	let left: BoardRect[] = [r];
	for (const { board, dx, dy } of group) {
		const b = { x0: dx, y0: dy, x1: dx + board.width, y1: dy + board.height };
		left = left.flatMap((p) => {
			if (p.x1 <= b.x0 + E || b.x1 <= p.x0 + E || p.y1 <= b.y0 + E || b.y1 <= p.y0 + E) return [p];
			const out: BoardRect[] = [];
			if (p.y0 < b.y0 - E) out.push({ ...p, y1: b.y0 });
			if (p.y1 > b.y1 + E) out.push({ ...p, y0: b.y1 });
			const [y0, y1] = [Math.max(p.y0, b.y0), Math.min(p.y1, b.y1)];
			if (p.x0 < b.x0 - E) out.push({ x0: p.x0, x1: b.x0, y0, y1 });
			if (p.x1 > b.x1 + E) out.push({ x0: b.x1, x1: p.x1, y0, y1 });
			return out;
		});
	}
	return !left.length;
}

/**
 * Where a holder's hooks and their locating pegs are, in its own frame (wall mm, z up): each
 * hook's arm, and each peg's foot, which rest on the bottom edge of a slot as the first hook's
 * arm does (`hook`). As its pieces are built.
 */
export function holderHooks(h: Holder): Vec2[] {
	if (h.model) return h.model.hooks?.length ? h.model.hooks : [h.hook];
	const layouts: { columns: number[]; hookZ: number; pegs: number[]; pegZ: number | null }[] = [];
	if (h.bin) {
		const l = binHooks(h.bin);
		if (l) layouts.push({ ...l, pegs: binProngs(h.bin) });
	} else if (h.rack) {
		const l = rackHooks(h.rack);
		if (l) layouts.push({ ...l, pegs: [] });
	} else if (h.hanger) {
		layouts.push({ ...hangerHooks(), pegs: [] });
	} else if (h.style === 'pegs') {
		if (h.pegs?.length) {
			const { mount } = pegsMount(h.pegs, h.thickness, h.boxes[0]);
			layouts.push({ ...mount, pegs: mount.columns });
		}
	} else {
		let anchor: Vec2 | undefined;
		for (const box of h.boxes) {
			const m = forkMount(box, anchor);
			anchor ??= [m.columns[0], m.hookZ];
			layouts.push({ ...m, pegs: m.columns });
		}
	}
	if (!layouts.length) return [h.hook];
	const points = layouts.flatMap(({ columns, hookZ, pegs, pegZ }) => [
		...columns.map((x): Vec2 => [x, hookZ]),
		...(pegZ === null ? [] : pegs.map((x): Vec2 => [x, pegZ]))
	]);
	// From the hook it was last built to hang by: one saved before the plates were sized as they
	// are now still hangs as it was.
	const [dx, dz] = [h.hook[0] - points[0][0], h.hook[1] - points[0][1]];
	return points.map(([x, z]): Vec2 => [x + dx, z + dz]);
}

/** The slots a holder's hooks and pegs go into, hung from `slot`. */
export function hookSlots(h: Holder, slot: Slot, hooks = holderHooks(h)): Slot[] {
	const [sx, sy] = slotCentre(slot);
	return hooks.map(([x, z]) => ({
		col: Math.round((sx - h.hook[0] + x - BOARD.margin) / STEP) - 1,
		row: Math.round((sy + h.hook[1] - z - BOARD.margin) / STEP)
	}));
}

const key = ({ col, row }: Slot) => `${col},${row}`;

/**
 * Whether a holder can hang from `slot` on the joined boards: all of it on them, and every hook
 * and peg in a slot (not, say, in the join between two boards, where there's none).
 */
export function hangsOn(group: Joined[], h: Holder, slot: Slot, slots = new Set(groupSlots(group).map(key)), hooks = holderHooks(h)): boolean {
	return onBoards(group, holderRect(holderFootprint(h), h.hook, slot)) && hookSlots(h, slot, hooks).every((s) => slots.has(key(s)));
}

/**
 * The slot for a holder dragged so its hook is near (x, y) (first board's mm): the nearest one
 * it can hang from on the joined boards, or simply the nearest if there's none.
 */
export function snapJoined(group: Joined[], h: Holder, x: number, y: number): Slot {
	const all = groupSlots(group);
	const slots = new Set(all.map(key));
	const hooks = holderHooks(h);
	// Its outline once, moved slot to slot.
	const base = holderRect(holderFootprint(h), h.hook, { col: -1, row: 0 });
	let best: Slot | null = null;
	let bestD = Infinity;
	let nearest: Slot | null = null;
	let nearestD = Infinity;
	for (const slot of all) {
		const [sx, sy] = slotCentre(slot);
		const d = (sx - x) ** 2 + (sy - y) ** 2;
		if (d < nearestD) [nearest, nearestD] = [slot, d];
		if (d >= bestD) continue;
		const [ox, oy] = [sx - BOARD.margin, sy - BOARD.margin];
		const r = { x0: base.x0 + ox, x1: base.x1 + ox, y0: base.y0 + oy, y1: base.y1 + oy };
		if (onBoards(group, r) && hookSlots(h, slot, hooks).every((s) => slots.has(key(s)))) [best, bestD] = [slot, d];
	}
	return best ?? nearest ?? h.slot;
}

/**
 * Hand each holder to the board it hangs on: one carried onto a board joined to its own (its first
 * hook in a slot there) becomes that board's, its slot counted from there. So each board lists,
 * and prints, what's on it. Returns the ones handed over, and between which boards.
 */
export function rehomeHolders(boards: readonly PlacedPegboard[]): { holderId: string; from: string; to: string }[] {
	const moved: { holderId: string; from: string; to: string }[] = [];
	for (const board of boards) {
		const group = joinedBoards(boards, board);
		if (group.length < 2 || !board.holders.length) continue;
		const own = new Set(boardSlots(board.width, board.height).map(key));
		for (const holder of [...board.holders]) {
			if (own.has(key(holder.slot))) continue;
			const home = group.slice(1).find((g) => boardSlots(g.board.width, g.board.height).some((s) => key(shifted(s, g)) === key(holder.slot)));
			if (!home) continue;
			board.holders = board.holders.filter((h) => h.id !== holder.id);
			holder.slot = { col: holder.slot.col - Math.round(home.dx / STEP), row: holder.slot.row - Math.round(home.dy / STEP) };
			home.board.holders.push(holder);
			moved.push({ holderId: holder.id, from: board.id, to: home.board.id });
		}
	}
	return moved;
}

/** Whether a holder on a board reaches past it, onto a board joined to it. */
export function reachesOff(board: PlacedPegboard, h: Holder): boolean {
	const r = holderRect(holderFootprint(h), h.hook, h.slot);
	return r.x0 < -E || r.y0 < -E || r.x1 > board.width + E || r.y1 > board.height + E;
}

/**
 * Holders that hang across `board` and a board joined to it, holding the two together: on it and
 * reaching onto another, or on another and reaching onto it. With the board each is on.
 */
export function holdersAcross(boards: readonly PlacedPegboard[], board: PlacedPegboard): { holder: Holder; on: PlacedPegboard; other: PlacedPegboard }[] {
	const out: { holder: Holder; on: PlacedPegboard; other: PlacedPegboard }[] = [];
	for (const { board: on } of joinedBoards(boards, board)) {
		for (const holder of on.holders) {
			if (!reachesOff(on, holder)) continue;
			const r = holderRect(holderFootprint(holder), holder.hook, holder.slot);
			// Onto which boards, on the canvas.
			const onto = boards.filter((b) => b.id !== on.id && boardsJoin(on, b) && r.x0 + on.x < b.x + b.width - E && b.x < r.x1 + on.x - E && r.y0 + on.y < b.y + b.height - E && b.y < r.y1 + on.y - E);
			if (on.id === board.id) for (const other of onto) out.push({ holder, on, other });
			else if (onto.some((b) => b.id === board.id)) out.push({ holder, on, other: board });
		}
	}
	return out;
}

import { BIN_LABEL } from '../gridfinity/spec';
import type { Project, Vec2 } from '../gridfinity/types';
import { BIN_CLIP, DROP, layoutSwing, SKADIS, slotCentre, type BoardRect, type HookLayout, type Slot } from './skadis';
import type { Holder, PlacedPegboard } from './types';

/**
 * A bin for the pegboard: an open box drawn like a drawer's bins (thin walls, tight corners, a
 * 45° step down to its front), hung on hooks off the top of its back: swing hooks and a clip
 * down each side, or with no clip, drop hooks and two prongs a row lower (see DROP). Sized by
 * hand (no photo): how wide it is, how far it sticks out from the board, and how tall. It prints
 * standing, as it hangs, its floor on the bed; its clip's teeth or its hooks' tabs need supports.
 */
export interface PegBin {
	width: number;
	/** Out from the board, back plate included (mm). */
	depth: number;
	height: number;
	/** A name and an icon engraved across its front, as on a drawer's bins. */
	label?: string;
	icon?: string;
	/**
	 * Where its label was put on its front: the label's middle (wall mm, seen from the front, x from
	 * its middle, y up from its bottom). Absent, it's in the middle of the front.
	 */
	labelAt?: { x: number; y: number };
	/** Its name and icon printed in a second filament, set flush into their engraving; absent, just engraved. */
	twoColourLabel?: boolean;
	/** A clip down each side (see BIN_CLIP), so it can't come off its hooks: pinch its sides to take it down. Without, it hangs on drop hooks (see DROP): lift it to take it down. */
	clip?: boolean;
	/**
	 * Dividers from front to back, splitting it into compartments side by side: where each is, as a
	 * share of the inside's width from its left (0–1), so they keep their places as it's resized.
	 */
	dividers?: number[];
}

export const PEG_BIN = {
	/** A new bin: three hooks wide, about a hand deep. */
	/** A new bin: clipped to the board (its width then follows the slots, see fitClip). */
	start: { width: 120, depth: 60, height: 60, clip: true } satisfies PegBin,
	/** Two hooks wide at least, so it can't swing; tall enough for a hook row. */
	min: { width: 60, depth: 30, height: 30 } satisfies PegBin,
	max: { width: 360, depth: 150, height: 200 } satisfies PegBin,
	/**
	 * Walls and floor (thicker than a drawer bin's: it hangs by its back), its front corners seen from above (a drawer bin's), and
	 * how round its bottom edge is and the two corners of its top's step, seen from the side (mm).
	 */
	wall: 1.6,
	floor: 2,
	radius: 3.75,
	foot: 3,
	step: 3,
	/** Its front wall where a label's engraved in it: thick enough to leave a wall behind the letters. */
	labelWall: 1.8,
	/** The band that thickens the top of its back, inside, where the hooks come off: how thick, how far down. */
	band: { thickness: 1.2, height: 17 },
	/** A divider's thickness, and how far below the rim its top stays, so it doesn't catch a hand (mm). */
	divider: 1.2,
	dividerDrop: 3,
	/**
	 * Its top runs level this far from the board, then steps down at 45° to its front: by this
	 * share of its height or its depth, whichever is less, or as far as its depth leaves room.
	 */
	level: 10,
	drop: 0.4,
	/**
	 * Its label's letters: bigger than a drawer bin's, since a board is read from further off,
	 * shrinking to fit a small front; space kept clear of the front's rounded edges (mm).
	 */
	label: { capHeight: 7, margin: 3 }
};

/** How tall a bin's front is (mm): its sides come down to it from the full-height back. */
export const binFrontHeight = ({ height, depth }: Pick<PegBin, 'height' | 'depth'>) =>
	Math.max(PEG_BIN.min.height - 10, height - PEG_BIN.drop * Math.min(height, depth), height - (depth - PEG_BIN.level - PEG_BIN.radius - 2));

/** The inside of a bin, side to side (wall mm, middle at x = 0). */
export const binInside = ({ width }: Pick<PegBin, 'width'>) => ({ x0: -width / 2 + PEG_BIN.wall, x1: width / 2 - PEG_BIN.wall });

/** Where a bin's dividers are (wall mm, middle at x = 0), left to right. */
export function binDividers(bin: Pick<PegBin, 'width' | 'dividers'>): number[] {
	const { x0, x1 } = binInside(bin);
	return [...(bin.dividers ?? [])].sort((a, b) => a - b).map((f) => x0 + f * (x1 - x0));
}

/** A bin's compartments, left to right: the room in each, side to side (wall mm). */
export function binCompartments(bin: Pick<PegBin, 'width' | 'dividers'>): [number, number][] {
	const { x0, x1 } = binInside(bin);
	const half = PEG_BIN.divider / 2;
	const xs = binDividers(bin);
	return [x0, ...xs].map((a, i) => [i ? a + half : a, i < xs.length ? xs[i] - half : x1]);
}

/** The smallest compartment a divider may leave (mm), as in a drawer's bins. */
export const PEG_COMPARTMENT = 1;

/**
 * Dividers set where asked (wall mm), each moved to the nearest whole mm of room on its left, and
 * along, if need be, to leave a compartment's room; ones there's no room left for are dropped.
 * Back as shares of the inside.
 */
export function placeDividers(bin: Pick<PegBin, 'width'>, xs: number[]): number[] {
	const { x0, x1 } = binInside(bin);
	const half = PEG_BIN.divider / 2;
	const out: number[] = [];
	let left = x0;
	for (const want of [...xs].sort((a, b) => a - b)) {
		const x = Math.max(left + PEG_COMPARTMENT + half, left + half + Math.round(want - half - left));
		if (x > x1 - PEG_COMPARTMENT - half + 1e-6) continue;
		out.push(x);
		left = x + half;
	}
	return out.map((x) => (x - x0) / (x1 - x0));
}

/**
 * Where a divider goes, asked for at `x` (wall mm), between the `others` either side of it: the
 * nearest whole mm of room on its left, leaving a compartment's room both sides. Null if there's
 * no room there. The others stay where they are.
 */
export function fitDivider(bin: Pick<PegBin, 'width'>, others: number[], x: number): number | null {
	const { x0, x1 } = binInside(bin);
	const half = PEG_BIN.divider / 2;
	const left = Math.max(x0, ...others.filter((o) => o <= x).map((o) => o + half));
	const right = Math.min(x1, ...others.filter((o) => o > x).map((o) => o - half));
	const [lo, hi] = [left + PEG_COMPARTMENT + half, right - PEG_COMPARTMENT - half];
	if (lo > hi + 1e-9) return null;
	const at = left + half + Math.round(x - half - left);
	return at > hi ? left + half + Math.floor(hi - half - left + 1e-9) : Math.max(lo, at);
}

/** Dividers (wall mm) as a bin keeps them: shares of its inside, left to right. */
export function dividerShares(bin: Pick<PegBin, 'width'>, xs: number[]): number[] {
	const { x0, x1 } = binInside(bin);
	return [...xs].sort((a, b) => a - b).map((x) => (x - x0) / (x1 - x0));
}

/** So many compartments, evenly: the dividers between them (as shares of the inside), as many as fit. */
export function evenDividers(bin: Pick<PegBin, 'width'>, compartments: number): number[] {
	const { x0, x1 } = binInside(bin);
	const n = Math.max(1, Math.floor(compartments));
	const t = PEG_BIN.divider;
	const room = (x1 - x0 - (n - 1) * t) / n;
	return placeDividers(bin, Array.from({ length: n - 1 }, (_, i) => x0 + (i + 1) * room + i * t + t / 2));
}

/**
 * Where a bin's label goes on its front (wall mm, seen from the front, middle at x = 0): the
 * flat between its rounded bottom edge and its top, as wide as its rounded corners leave.
 */
export function binLabelSpot(bin: PegBin): { mid: number; width: number; height: number } {
	const { margin } = PEG_BIN.label;
	const bottom = PEG_BIN.foot + margin / 2;
	const top = binFrontHeight(bin) - margin / 2;
	return { mid: (bottom + top) / 2, width: bin.width - 2 * (PEG_BIN.radius + margin), height: Math.max(0, top - bottom) };
}

/** Where a bin's label can go on its front (wall mm, seen from the front, y up): the flat of its spot. */
export function binLabelBounds(bin: PegBin) {
	const { mid, width, height } = binLabelSpot(bin);
	return { x0: -width / 2, x1: width / 2, y0: mid - height / 2, y1: mid + height / 2 };
}

/**
 * A bin's label row at the size it's cut: the icon, then the name (`nameWidth` measures it at a
 * letter height), as big as it's set, shrunk to fit a small front down to the smallest that prints.
 */
export function binLabelRow(bin: PegBin, icon: boolean, nameWidth: (name: string, cap: number) => number) {
	const name = bin.label?.trim() ?? '';
	const spot = binLabelSpot(bin);
	const row = (cap: number) => {
		const iconSize = icon ? (name ? cap * BIN_LABEL.iconScale : (BIN_LABEL.iconAlone * cap) / BIN_LABEL.capHeight) : 0;
		const textW = name ? nameWidth(name, cap) : 0;
		return { cap, iconSize, nameWidth: textW, width: textW + iconSize + (name && icon ? BIN_LABEL.iconGap : 0), height: Math.max(name ? cap : 0, iconSize) };
	};
	let r = row(PEG_BIN.label.capHeight);
	const fit = Math.min(spot.width / r.width, spot.height / r.height, 1);
	if (fit < 1) r = row(Math.max(BIN_LABEL.minCap, r.cap * fit));
	return r;
}

/**
 * Where a bin's label's middle is (wall mm, seen from the front, y up): where it was put, kept on
 * its front's flat at its `size`; else the flat's middle.
 */
export function binLabelCentre(bin: PegBin, size: { width: number; height: number }): { x: number; y: number } {
	const b = binLabelBounds(bin);
	const keep = (v: number, lo: number, hi: number, half: number) => {
		const [a, z] = [lo + half, hi - half];
		return a > z ? (lo + hi) / 2 : Math.min(z, Math.max(a, v));
	};
	const at = bin.labelAt ?? { x: 0, y: (b.y0 + b.y1) / 2 };
	return { x: keep(at.x, b.x0, b.x1, size.width / 2), y: keep(at.y, b.y0, b.y1, size.height / 2) };
}

/**
 * A bin's hooks along the top of its back: as many as fit, a pitch apart and centred, so the bin
 * hangs balanced, the same margin at either end. Their slots' top edge is just under its top. One
 * with no clip has prongs a row of slots lower too (see binProngs), if it's tall enough for them
 * to clear its rounded bottom edge.
 */
export function binHooks({ width: w, height: h, clip }: Pick<PegBin, 'width' | 'height' | 'clip'>): HookLayout | null {
	const hooks = layoutSwing(-w / 2, w / 2, h);
	if (!hooks || clip) return hooks;
	const pegZ = hooks.hookZ - SKADIS.pitch;
	return { ...hooks, pegZ: pegZ >= PEG_BIN.foot + 1 ? pegZ : null };
}

/** Where an unclipped bin's prongs are, across it: under its outermost hooks. None on a clipped bin, or one too short for them. */
export function binProngs(bin: Pick<PegBin, 'width' | 'height' | 'clip'>): number[] {
	const hooks = binHooks(bin);
	if (!hooks || hooks.pegZ === null) return [];
	return [...new Set([hooks.columns[0], hooks.columns.at(-1)!])];
}

/** How far an unclipped bin is lifted to take it down (mm). */
export const BIN_LIFT = DROP.drop;

/** How far a bin's top is above the bottom edge of its hooks' slots (mm). */
const HOOK_DROP = SKADIS.slotHeight + 1;

/**
 * Where a clipped bin's teeth are, up from its bottom (mm): in the slots a row below its hooks',
 * from a little above their bottom edge to a little under their top edge. Its tabs
 * are as tall.
 */
export function clipTooth(height: number) {
	const slot = height - HOOK_DROP - SKADIS.pitch / 2;
	return { z: slot + BIN_CLIP.tooth.under, top: slot + SKADIS.slotHeight - BIN_CLIP.tooth.over };
}

/**
 * How tall a clipped bin has to be (mm): its tabs are a row below its hooks, and the slit under
 * each stays clear of its floor. In steps of 5, as its size field goes.
 */
export const BIN_CLIP_HEIGHT = (() => {
	const least = PEG_BIN.floor + BIN_CLIP.below + BIN_CLIP.tab.slit - clipTooth(0).z;
	return Math.ceil(least / 5) * 5;
})();

/**
 * A bin as it has to be for its clip, if it has one: its sides' outside faces just in from the
 * slots' outer edges either side of its hooks a row lower, which puts its width a whole number of
 * pitches (two at least) and a little; and tall enough for its tabs.
 */
export function fitClip(bin: PegBin): PegBin {
	if (!bin.clip) return bin;
	const extra = SKADIS.slotWidth - 2 * BIN_CLIP.tooth.side;
	const width = extra + SKADIS.pitch * Math.max(2, Math.round((bin.width - extra) / SKADIS.pitch));
	return { ...bin, width, height: Math.max(bin.height, BIN_CLIP_HEIGHT) };
}

/** A w × h rectangle from (x0, z0), as a polygon: its bottom corners rounded to r, its top ones to `top`. */
export function roundedRect(x0: number, z0: number, w: number, h: number, r: number, top = r): Vec2[] {
	const corners: [number, number, number, number][] = [
		[x0 + w, z0, -Math.PI / 2, r],
		[x0 + w, z0 + h, 0, top],
		[x0, z0 + h, Math.PI / 2, top],
		[x0, z0, Math.PI, r]
	];
	return corners.flatMap(([x, z, a0, radius]) => {
		const rr = Math.min(radius, w / 2, h / 2);
		if (rr < 0.01) return [[x, z] as Vec2];
		// The corner's arc, its centre rr in from both sides.
		const [cx, cz] = [x + (x > x0 ? -rr : rr), z + (z > z0 ? -rr : rr)];
		return Array.from({ length: 7 }, (_, i): Vec2 => {
			const a = a0 + (i / 6) * (Math.PI / 2);
			return [cx + rr * Math.cos(a), cz + rr * Math.sin(a)];
		});
	});
}

/**
 * A bin as seen from the front (wall mm): its back, middle at x = 0, bottom at z = 0. Its bottom
 * edge just eased, as the bin's is; square at the top, where its back wall stands to full height.
 */
export const binFront = ({ width, height }: PegBin): Vec2[][] => [roundedRect(-width / 2, 0, width, height, PEG_BIN.foot, 0)];

/**
 * A bin as a holder on a board, hung from `slot`: what the canvas, 3D and print all read. Its one
 * piece is the whole bin; its hooks run along the top of its back, the first one pinned to the slot.
 */
export function binHolder(bin: PegBin, id: string, slot: Slot): Holder {
	bin = fitClip(bin);
	// Its dividers kept where they are, as shares of its width, but a compartment's room apart.
	if (bin.dividers) {
		const { dividers, ...rest } = bin;
		const kept = placeDividers(bin, binDividers(bin));
		bin = kept.length ? { ...rest, dividers: kept } : rest;
	}
	const { width: w, height: h } = bin;
	const hooks = binHooks(bin);
	if (!hooks) throw new Error('A bin this small has no room for a hook.');
	return {
		id,
		slot,
		hook: [hooks.columns[0], hooks.hookZ],
		outline: [],
		boxes: [{ x0: -w / 2, x1: w / 2, z0: 0, z1: h }],
		clearance: 0,
		thickness: bin.depth,
		plateHeight: h,
		front: binFront(bin),
		bin: { ...bin }
	};
}

/** What kind of thing a holder is: a bin, a tool rack, a hook, or a holder (shaped round a tool, or an imported model). */
export const holderKind = (h: Holder) => (h.bin ? 'Bin' : h.rack ? 'Rack' : h.hanger ? 'Hook' : 'Holder');

/** What a holder's called on its board: its own name, or "Bin 2", "Rack 1", "Holder 1", counting each kind on its own. */
export function holderName(holders: Holder[], holder: Holder): string {
	if (holder.name?.trim()) return holder.name.trim();
	const kind = holderKind(holder);
	const same = holders.filter((h) => holderKind(h) === kind);
	return `${kind} ${same.indexOf(holder) + 1}`;
}

/** Where a bin hanging in `slot` sits on its board (board mm, y down). */
export function binRect(bin: PegBin, slot: Slot): BoardRect {
	const [sx, sy] = slotCentre(slot);
	// Its first hook is in the slot, resting on its bottom edge; the bin's middle is that far along,
	// and its top that far above.
	const first = binHooks(bin)?.columns[0] ?? 0;
	const x0 = sx - first - bin.width / 2;
	const y0 = sy + SKADIS.slotHeight / 2 - HOOK_DROP;
	return { x0, y0, x1: x0 + bin.width, y1: y0 + bin.height };
}

/**
 * A bin changed (its size, say) where it hangs: kept on the same row, its middle as near where it
 * was as the slots allow (they're a pitch apart along a row; its hooks are centred on it).
 */
export function rehungBin(holder: Holder, change: Partial<PegBin> = {}): Holder {
	const bin = fitClip({ ...holder.bin!, ...change });
	const middle = slotCentre(holder.slot)[0] - holder.hook[0];
	const first = middle + (binHooks(bin)?.columns[0] ?? 0);
	// Slots sit 20 mm apart across (col + row even), 40 mm in from the left at col 0.
	const row = holder.slot.row;
	let col = Math.round((first - slotCentre({ col: 0, row: 0 })[0]) / (SKADIS.pitch / 2));
	if ((col + row) % 2) col += first > slotCentre({ col, row })[0] ? 1 : -1;
	return { ...binHolder(bin, holder.id, { col, row }), ...(holder.name && { name: holder.name }) };
}

/** Bins as they're laid out now, for boards saved before (their hooks were elsewhere, and their sides were scooped or sloped). */
export function relayBins(project: Project) {
	for (const board of project.pegboards ?? []) {
		for (const [i, h] of board.holders.entries()) {
			if (!h.bin) continue;
			delete (h.bin as PegBin & { sides?: string }).sides;
			board.holders[i] = rehungBin(h);
		}
	}
}

/** How far the bottom handle moves at a time (mm). */
export const BIN_STEP = 10;

/**
 * A bin dragged by a handle (`edge`: n, se, w…) to (x, y) on its board. The sides the handle
 * moves follow the pointer; the others stay put. Its left and right sides move a slot (40 mm)
 * at a time, so its hooks stay centred on it and in slots; its top carries the hooks, so it goes
 * row by row too; its bottom moves 10 mm at a time. It stays on its board, or on what `fits` says
 * (boards joined to it, say).
 */
export function resizeBinTo(
	board: Pick<PlacedPegboard, 'width' | 'height'>,
	start: { bin: PegBin; slot: Slot },
	edge: string,
	x: number,
	y: number,
	fits: (r: BoardRect) => boolean = (r) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= board.width && r.y1 <= board.height
): { bin: PegBin; slot: Slot } {
	const was = binRect(start.bin, start.slot);
	const [n, s, e, w] = ['n', 's', 'e', 'w'].map((side) => edge.includes(side));
	const { min, max } = PEG_BIN;
	const P = SKADIS.pitch;
	let { width, height } = start.bin;
	let { col, row } = start.slot;
	// So many pitches, backed off towards none until it's allowed.
	const steps = (want: number, ok: (k: number) => boolean) => {
		let k = Math.round(want / P);
		while (k !== 0 && !ok(k)) k -= Math.sign(k);
		return k;
	};
	if (e || w) {
		// Wider by a pitch adds a hook and moves the middle half a pitch: the first hook stays put
		// (dragging right), or moves a whole pitch (dragging left, two slots across).
		const k = steps(e ? x - was.x1 : was.x0 - x, (k) => {
			const wide = start.bin.width + k * P;
			return wide >= min.width && wide <= max.width && fits(e ? { ...was, x1: was.x0 + wide } : { ...was, x0: was.x1 - wide });
		});
		width = start.bin.width + k * P;
		if (w) col -= 2 * k;
	}
	if (s) {
		height = Math.min(Math.max(Math.round((y - was.y0) / BIN_STEP) * BIN_STEP, min.height), max.height);
		// Shorter, a step at a time, until it's on.
		while (height > min.height && !fits({ ...was, y1: was.y0 + height })) height -= BIN_STEP;
	}
	if (n) {
		// Taller by a pitch moves its hooks up two rows, the bottom staying put.
		const k = steps(was.y0 - y, (k) => {
			const tall = start.bin.height + k * P;
			return tall >= min.height && tall <= max.height && fits({ ...was, y0: was.y0 - k * P });
		});
		height = start.bin.height + k * P;
		row -= 2 * k;
	}
	// A clipped bin stays tall enough for its clip (its top, and so its slot, staying put).
	return { bin: fitClip({ ...start.bin, width, height }), slot: { col, row } };
}

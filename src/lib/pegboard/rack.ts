import type { Project, Vec2 } from '../gridfinity/types';
import { roundedRect } from './bin';
import { layoutSwing, MIN_PLATE_WIDTH, SKADIS, SWING, type HookLayout, type Slot } from './skadis';
import type { Holder } from './types';

/**
 * A tool rack for the pegboard: a straight bar with a slot for each tool (screwdrivers and the
 * like), open to the front, and a cup round each slot's end for the tool to sit in: it lifts a
 * little and comes out towards you. The bar is the rack's top, level with its hooks' catch, so
 * pulling a tool out can't swing it off; a low back hangs down from it on hinge hooks (see
 * SWING), and the tools' weight holds that against the board. Slots are sized by hand: measure
 * each shaft. It prints turned over, the bar's top on the bed, with no supports.
 */
export interface ToolRack {
	/** Each slot's size, left to right: the shaft it takes, measured across (mm). */
	holes: number[];
	/** From one slot's middle to the next (mm): room for the handles side by side. */
	spacing: number;
}

export const TOOL_RACK = {
	/** A new rack: five screwdrivers. */
	start: { holes: [7, 7, 7, 7, 7], spacing: 32 } satisfies ToolRack,
	/** Added round each shaft so it goes in (mm, across). */
	clearance: 1.5,
	/** The bar left in front of a seat, the cup a tool sits in, and the bar's thickness (mm). */
	wall: 4,
	cup: 2,
	bar: 6,
	/** Its back's thickness; it hangs down from the bar, as tall as the hooks. */
	back: 4,
	/** Its height, top to bottom: a slot, and the hooks' tabs above it, whose tops are level with the bar's. */
	plateHeight: SKADIS.slotHeight + SWING.up,
	/** Room kept between a handle and the board, between a shaft and the back, and between two handles (mm). */
	handleRoom: 1.5,
	shaftRoom: 1.5,
	between: 4,
	/** The bar left past the end seats, its corners, and the lead-in at each slot's mouth (mm). */
	end: 8,
	corner: 3.75,
	mouth: 1.5,
	hole: { min: 2, max: 40 },
	spacing: { min: 10, max: 80 },
	maxHoles: 16
};

/**
 * Where a rack's seats go: their middles across (x, centred on 0) and out from the board (y, −),
 * each slot's width, and the rack's width and depth. The spacing leaves room for handles that
 * much less the gap between them; the widest stands clear of the board, over the bar, and the
 * shafts hang clear of the back under it, all in a line.
 */
export function rackLayout({ holes, spacing }: ToolRack) {
	const { clearance, wall, back, handleRoom, shaftRoom, between, end } = TOOL_RACK;
	const slots = holes.map((d) => d + clearance);
	// Each the spacing from the last, or further if their slots would leave too little bar between.
	const xs: number[] = [];
	for (const [i, w] of slots.entries()) xs.push(i ? xs[i - 1] + Math.max(spacing, (slots[i - 1] + w) / 2 + 2 * wall) : 0);
	const left = xs[0] - slots[0] / 2 - end;
	const right = xs[xs.length - 1] + slots[slots.length - 1] / 2 + end;
	const mid = (left + right) / 2;
	const width = Math.max(right - left, MIN_PLATE_WIDTH);
	const handle = Math.max(spacing - between, 0);
	const out = Math.max(handleRoom + handle / 2, back + shaftRoom + Math.max(...slots) / 2);
	return {
		holes: slots.map((d, i) => ({ x: xs[i] - mid, y: -out, d })),
		width,
		/** How far the bar reaches out from the board. */
		depth: out + Math.max(...slots) / 2 + wall
	};
}

/** A rack's hinge hooks along its back: its top is level with their tabs'. */
export function rackHooks(rack: ToolRack): HookLayout | null {
	const { width } = rackLayout(rack);
	return layoutSwing(-width / 2, width / 2, TOOL_RACK.plateHeight, TOOL_RACK.plateHeight);
}

/**
 * A rack as seen from the front (wall mm): its low back, square along the top where the bar is,
 * its bottom corners rounded. Middle at x = 0, bottom at z = 0.
 */
export const rackFront = (rack: ToolRack): Vec2[][] => {
	const { width } = rackLayout(rack);
	return [roundedRect(-width / 2, 0, width, TOOL_RACK.plateHeight, TOOL_RACK.corner, 0)];
};

/** A rack as a holder on a board, hung from `slot` by the first of the hooks along its back. */
export function rackHolder(rack: ToolRack, id: string, slot: Slot): Holder {
	const { width, depth } = rackLayout(rack);
	const h = TOOL_RACK.plateHeight;
	const hooks = rackHooks(rack);
	if (!hooks) throw new Error('A rack this small has no room for a hook.');
	return {
		id,
		slot,
		hook: [hooks.columns[0], hooks.hookZ],
		outline: [],
		boxes: [{ x0: -width / 2, x1: width / 2, z0: 0, z1: h }],
		clearance: 0,
		thickness: depth,
		plateHeight: h,
		front: rackFront(rack),
		rack: { holes: [...rack.holes], spacing: rack.spacing }
	};
}

/** Racks as they're built now, each in the slot it was in, for boards saved before (a rack had a tall back then). */
export function relayRacks(project: Project) {
	for (const board of project.pegboards ?? []) {
		for (const [i, h] of board.holders.entries()) {
			if (h.rack) board.holders[i] = { ...rackHolder(h.rack, h.id, h.slot), ...(h.name && { name: h.name }) };
		}
	}
}

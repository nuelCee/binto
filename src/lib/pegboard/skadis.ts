/**
 * IKEA Skådis pegboard. IKEA doesn't publish these; they're the community-measured
 * values (boards measure 5.2 × 15.2 mm slots in practice, so the hooks leave room).
 *
 * Slots are 5 × 15 mm, upright, 40 mm apart along a row. Rows are 20 mm apart and
 * alternate rows shift sideways by 20 mm, so the same column repeats every 40 mm.
 */
export const SKADIS = {
	slotWidth: 5,
	slotHeight: 15,
	/** Between slots in a row, and between rows of the same column. */
	pitch: 40,
	boardThickness: 5
};

/**
 * A hook: an arm through the slot, then a tab that drops behind the board.
 * Pushed in at the top of the slot, it drops until the arm sits on the slot's
 * bottom edge, leaving the tab hooked behind the board below the slot.
 */
export const HOOK = {
	/** Across the slot (mm); 0.6 under the slot. */
	width: 4.4,
	/** Arm height (mm). Arm plus tab must pass through the slot: 6 + 7 < 15. */
	arm: 6,
	/** How far the tab reaches below the arm (mm). */
	drop: 7,
	/** Gap between the plate's back and the tab, past the board (mm). */
	reach: SKADIS.boardThickness + 0.5,
	/** Tab thickness, front to back (mm). */
	tab: 3.5,
	/** Plain pegs lower down only locate the holder: they go partway into a slot. */
	peg: 4
};

/** Space kept between a hook and the plate's edges (mm). */
export const HOOK_MARGIN = 6;

/**
 * A swing hook: it fills its slot and turns up behind the board, so what hangs on it can't lift
 * off. It goes in with the holder's bottom held out, and the holder swings down flat. Clipped
 * bins and racks hang on these. Across and up it where it leaves the holder's back (a little under the
 * slot each way), the room it keeps behind the board (as HOOK's, which is known to fit), and the
 * tab that turns up there: how thick, how far up past the slot's top edge, and its top: its
 * corners' radius, or on a hinge hook the flat left across it between two 45° chamfers (a slot's
 * ends are round, so square corners would need the holder swung out 38° to go through; the flat
 * stands on the bed as it prints). `swing`: how far a holder's back is cut away above the slot's
 * top edge so it can turn there (degrees from upright), starting this far below that edge.
 *
 * Two kinds. One whose underside rises at 45° (a clipped bin's): it prints as it hangs with no
 * supports, but a holder whose bottom is about 8° out can slip down and off it, so the bin's clip
 * is what holds it firm (a bin with no clip hangs on drop hooks instead, see DROP). And a hinge hook (a rack's), its underside an arc about the slot's top front
 * edge: the holder can only hinge there, and comes off only once its bottom is swung out about
 * 30°. That underside can't print as it hangs, so a rack prints the other way up.
 */
export const SWING = { width: HOOK.width, height: 14.6, room: HOOK.reach - SKADIS.boardThickness, tab: 3.5, up: 3, crown: 1, flat: 2.6, swing: { angle: 36, more: 0.3 } };

/**
 * Swing hooks along the top of a holder spanning x0..x1, its top at `top`: as many columns as
 * fit, centred, their slots' bottom edge `below` the top (a slot and a little, on a bin; a slot
 * and the tab's rise, on a rack, whose top is level with its tabs'). Null when not one fits.
 */
export function layoutSwing(x0: number, x1: number, top: number, below = SKADIS.slotHeight + 1): HookLayout | null {
	const room = x1 - x0 - 2 * HOOK_MARGIN - SWING.width;
	if (room < 0 || top - below < 0) return null;
	const count = Math.floor(room / SKADIS.pitch) + 1;
	const mid = (x0 + x1) / 2;
	return { columns: Array.from({ length: count }, (_, i) => mid + (i - (count - 1) / 2) * SKADIS.pitch), hookZ: top - below, pegZ: null };
}

/**
 * A drop hook: what a bin with no clip hangs on. Its tab turns down behind the board, so what's
 * in the bin, pulling its top out from the board, pulls the tab against the board's back and
 * can't tip it off: it comes down only lifted straight up, then out. Pushed in at the top of its
 * slot, it drops until its arm sits on the slot's bottom edge.
 *
 * Seen from the front its arm and its tab are round-ended, as a slot is, so the arm sits right
 * down on the slot's bottom edge and the two together go through the slot with room to spare
 * (arm + drop < the slot's height). The room it keeps behind the board, its tab's thickness, and
 * the chamfer on the tab's bottom edge that finds the board's back as it drops.
 *
 * A row of slots below, two prongs (under the outermost hooks) go a little way into their
 * slots: they keep the bin's bottom from being knocked sideways. Each is `deep` into the board,
 * as tall as an arm where it leaves the bin's back, its underside rising at 45°, so it prints as
 * the bin stands. The tabs hang in the air as the bin prints: they need supports (build plate).
 */
export const DROP = { width: HOOK.width, arm: 6, drop: 8, room: HOOK.reach - SKADIS.boardThickness, tab: HOOK.tab, lead: 1.2, prong: { deep: 4 } };

/**
 * A bin's clip, so it stays firm on the board when something's pulled out of it (an option on a
 * pegboard bin). Its side walls line up with the slots either side of its hooks, a row lower. At
 * the back of each side, level with that slot, a tab is cut free of the wall by a slit above it
 * and one below, both running in from the bin's back edge: a stout bar lying along the wall,
 * joined to it at its front end, its back end free. A tooth runs straight back off that end,
 * through the slot, nearly as tall as the slot, a square barb on it springing out behind the board.
 * Swing the bin on as usual: the barbs' sloped ends push the tabs in going through, and they snap
 * out behind the board, so it can't be pulled or swung off. To take it down, pinch the tabs' back
 * ends (the grooves show where) and swing it out.
 *
 * Prints standing, as it hangs. The tab lies along the layers, so it bends without splitting. Its
 * free end is held while it prints by two pins, one under it and one over it, each a hair thick:
 * the first pinch snaps them. The teeth are square underneath, so they need supports (from the
 * build plate). Sizes in mm.
 */
export const BIN_CLIP = {
	/**
	 * Each tab: how long, how thick (thicker than the wall, inwards: stiff enough to hold, and the
	 * pinch still bends it under 2%), the slits above and below it, the pins that hold its free
	 * end as it prints (across), and its grip: grooves across its back end, this deep, wide and far apart.
	 */
	tab: { length: 18, thickness: 2, slit: 1, pin: 0.5, grip: { count: 5, depth: 0.4, width: 0.8, pitch: 2.4 } },
	/**
	 * Each tooth, in its slot: how wide, the room left under it (its end swings in a little lower than it sits) and over it, the
	 * room kept to the slot's outer edge, the room its tab has to be pinched in past its barb, how
	 * far past the board's back the barb starts, how far out it stands, and how far back it slopes.
	 */
	tooth: { width: 2.2, under: 1.6, over: 0.8, side: 0.2, room: 0.2, reach: 0.15, barb: 2.2, hook: 0.6, lead: 3.6 },
	/** Kept under each tab's lower slit, above the bin's floor. */
	below: 3
};

/** Wide enough for two hooks a pitch apart, so the holder can't swing (mm). */
export const MIN_PLATE_WIDTH = 60;

/** The lowest plate its hooks fit on (mm): a margin either side of the arm. */
export const MIN_PLATE_HEIGHT = 2 * HOOK_MARGIN + HOOK.arm;

export interface HookLayout {
	/** Hook centres across the plate (mm). */
	columns: number[];
	/** Bottom of each hook's arm (mm). */
	hookZ: number;
	/** Bottom of each peg (mm), one row a pitch below the hooks, if the plate is tall enough. */
	pegZ: number | null;
}

/**
 * Hooks along the top of a plate spanning x0..x1 and z0..z1: as many Skådis columns as fit,
 * centred, plus a row of pegs one pitch lower. Null when not even one hook fits.
 */
export function layoutHooks(x0: number, x1: number, z0: number, z1: number): HookLayout | null {
	const room = x1 - x0 - 2 * HOOK_MARGIN - HOOK.width;
	const hookZ = z1 - HOOK_MARGIN - HOOK.arm;
	if (room < 0 || hookZ < z0 + HOOK_MARGIN) return null;
	const count = Math.floor(room / SKADIS.pitch) + 1;
	const mid = (x0 + x1) / 2;
	const columns = Array.from({ length: count }, (_, i) => mid + (i - (count - 1) / 2) * SKADIS.pitch);
	const pegZ = hookZ - SKADIS.pitch;
	return { columns, hookZ, pegZ: pegZ >= z0 + 2 ? pegZ : null };
}

/**
 * IKEA's boards, wide by high (mm), and their shape: a 5 mm panel with rounded corners and
 * softened edges. The slots sit every 20 mm across and up from 20 mm in, on alternate places,
 * so each row repeats 40 mm apart, offset 20 from the rows either side. The top and bottom rows
 * start a step in (as measured off IKEA's own: a 56 cm board has 27 rows, 13 then 14 slots,
 * ending on 13), and the screws that hold it to the wall go through the ends of those two rows.
 */
export const BOARD_SIZES = [
	{ width: 360, height: 560 },
	{ width: 560, height: 560 },
	{ width: 760, height: 560 }
] as const;

export const BOARD = {
	/** From the board's edge to the nearest slot's centre (mm). */
	margin: 20,
	cornerRadius: 12,
	/** How far the edges, and the slots' edges, are rounded (mm). */
	edge: 0.8,
	/** The hook's row sits this far up the board (share of its height), so holders hang below. */
	hookRow: 0.7
};

export interface BoardPlan {
	/** The board's bottom-left corner, in the holder's frame (mm). */
	x0: number;
	z0: number;
	width: number;
	height: number;
	/** Every slot's centre, in the same frame. */
	slots: [number, number][];
}

/**
 * A board to show behind holders: the smallest IKEA size that fits `span` (across, mm) with
 * room either side, placed so one of its slots holds a hook resting at (hookX, hookZ): the
 * hook's arm sits on the slot's bottom edge.
 */
export function planBoard(hookX: number, hookZ: number, span: [number, number]): BoardPlan {
	const room = span[1] - span[0] + 160;
	const { width, height } = BOARD_SIZES.find((s) => s.width >= room) ?? BOARD_SIZES[BOARD_SIZES.length - 1];
	const step = SKADIS.pitch / 2;
	const { margin } = BOARD;
	// The slot nearest to where the board would be centred on the span, the hook's row up high.
	const left = (span[0] + span[1]) / 2 - width / 2;
	const bottom = hookZ - BOARD.hookRow * height;
	const centreZ = hookZ + SKADIS.slotHeight / 2;
	const a = Math.round((hookX - left - margin) / step);
	let b = Math.round((centreZ - bottom - margin) / step);
	// Slots only on alternate places: one of across and up odd, the other even (the bottom row
	// starts a step in).
	if ((a + b) % 2 === 0) b += 1;
	const x0 = hookX - margin - step * a;
	const z0 = centreZ - margin - step * b;
	const slots: [number, number][] = [];
	const across = Math.floor((width - 2 * margin) / step);
	const up = Math.floor((height - 2 * margin) / step);
	for (let i = 0; i <= across; i++) for (let j = 0; j <= up; j++) if ((i + j) % 2) slots.push([x0 + margin + step * i, z0 + margin + step * j]);
	return { x0, z0, width, height, slots };
}

/**
 * A slot on a board: across and down from its top-left slot (the first of the top row), in
 * half-pitch steps, so col + row is even. The rows between start a step further left, at col −1.
 */
export interface Slot {
	col: number;
	row: number;
}

/** A slot's centre on its board: mm from the board's top-left corner, y down. */
export const slotCentre = ({ col, row }: Slot): [number, number] => [BOARD.margin + ((col + 1) * SKADIS.pitch) / 2, BOARD.margin + (row * SKADIS.pitch) / 2];

/** The last column and row on a board this size (columns start at −1). */
function slotRange(width: number, height: number) {
	const step = SKADIS.pitch / 2;
	return { cols: Math.floor((width - 2 * BOARD.margin) / step) - 1, rows: Math.floor((height - 2 * BOARD.margin) / step) };
}

/** Every slot on a board this size, top-left first. */
export function boardSlots(width: number, height: number): Slot[] {
	const { cols, rows } = slotRange(width, height);
	const slots: Slot[] = [];
	for (let row = 0; row <= rows; row++) for (let col = -1; col <= cols; col++) if ((col + row) % 2 === 0) slots.push({ col, row });
	return slots;
}

/** The cap over each wall screw: a round puck this wide, its middle this far above its slot's (mm). */
export const SCREW_CAP = { radius: 8, rise: 5 };

/** The four slots the wall screws go through: the ends of the top and bottom rows. */
export function mountSlots(width: number, height: number): Slot[] {
	const { cols, rows } = slotRange(width, height);
	// A row's first and last slots (col + row even).
	const first = (row: number) => (row % 2 === 0 ? 0 : -1);
	const last = (row: number) => ((cols + row) % 2 === 0 ? cols : cols - 1);
	return [0, rows].flatMap((row) => [
		{ col: first(row), row },
		{ col: last(row), row }
	]);
}

/** The slot on a board whose centre is nearest a point (board mm, y down). */
export function nearestSlot(x: number, y: number, width: number, height: number): Slot {
	const step = SKADIS.pitch / 2;
	const { cols, rows } = slotRange(width, height);
	const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
	const col = clamp(Math.round((x - BOARD.margin) / step) - 1, -1, cols);
	let row = clamp(Math.round((y - BOARD.margin) / step), 0, rows);
	// Slots only on alternate places: step to the nearer row that has one here.
	if ((col + row) % 2) row = row + 1 <= rows && (y - BOARD.margin) / step > row ? row + 1 : row > 0 ? row - 1 : row + 1;
	return { col, row };
}

/** A rectangle on a board: mm from its top-left corner, y down. */
export interface BoardRect {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

/** Where the screws' caps sit on a board, as rectangles to keep holders off. */
export function screwRects(width: number, height: number): BoardRect[] {
	const { radius: r, rise } = SCREW_CAP;
	return mountSlots(width, height).map((slot) => {
		const [x, y] = slotCentre(slot);
		return { x0: x - r, y0: y - rise - r, x1: x + r, y1: y - rise + r };
	});
}

/**
 * Where a holder covers its board when its hook hangs in `slot`: the extent of `front`
 * (wall mm, z up), placed so the hook's arm (`hook`) rests on the slot's bottom edge.
 */
export function holderRect(front: [number, number][][], hook: [number, number], slot: Slot): BoardRect {
	const [sx, sy] = slotCentre(slot);
	// The hook's arm rests on the slot's bottom edge, half a slot below its centre.
	const rest = hook[1] + SKADIS.slotHeight / 2;
	const pts = front.flat();
	const xs = pts.map(([x]) => x - hook[0] + sx);
	const ys = pts.map(([, z]) => sy + rest - z);
	return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * The slot for a holder dragged so its hook is near (x, y) (board mm): the nearest one that
 * keeps the whole holder on the board, or simply the nearest if it's too big for that.
 */
export function snapSlot(board: { width: number; height: number }, front: [number, number][][], hook: [number, number], x: number, y: number): Slot {
	let best: Slot | null = null;
	let bestD = Infinity;
	for (const slot of boardSlots(board.width, board.height)) {
		const r = holderRect(front, hook, slot);
		if (r.x0 < 0 || r.y0 < 0 || r.x1 > board.width || r.y1 > board.height) continue;
		const [sx, sy] = slotCentre(slot);
		const d = (sx - x) ** 2 + (sy - y) ** 2;
		if (d < bestD) [best, bestD] = [slot, d];
	}
	return best ?? nearestSlot(x, y, board.width, board.height);
}

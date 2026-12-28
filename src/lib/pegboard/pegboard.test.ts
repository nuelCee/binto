import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
import { parse } from 'opentype.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { MeshData } from '#lib/geometry/build.ts';
import { meshMeasure } from '#lib/export/filament.ts';
import { BIN_LABEL } from '#lib/gridfinity/spec.ts';
import { BIN_ICONS } from '#lib/icons/binIcons.ts';
import type { Vec2 } from '#lib/gridfinity/types.ts';
import { createPegboardBuilder } from './build';
import { BIN_CLIP_HEIGHT, binCompartments, binDividers, binFrontHeight, binHolder, binInside, clipTooth, evenDividers, placeDividers, fitClip, binHooks, binProngs, binLabelBounds, binLabelSpot, binRect, holderName, PEG_BIN, PEG_COMPARTMENT, rehungBin, resizeBinTo, type PegBin } from './bin';
import { rackFront, rackHolder, rackHooks, rackLayout, relayRacks, TOOL_RACK } from './rack';
import { HANGER, hangerAxis, hangerHolder, lockDepths, neckCorners, relayHooks, TILE, TILE_REACH } from './hanger';
import { HOUSE_LOOK as LOOK } from './fork';
import { armDepth, boxFrom, DEFAULT_FORK, guessBox, guessPegs, guessSeat, HOUSE_LOOK, labelSpot, PEG, pegRise, pegsBox, pegsIn, pegsPlate, mountFor, orientation, place, spansAt, type Box, type ForkSettings, type HolderLook } from './fork';
import { BOARD, boardSlots, holderRect, HOOK, HOOK_MARGIN, layoutHooks, mountSlots, nearestSlot, planBoard, SKADIS, slotCentre, snapSlot, BIN_CLIP, DROP, SWING } from './skadis';
import { freeSlotFor } from './space';
import { holderHooks } from './joined';
import type { Holder } from './types';

/** A caliper standing up: its jaws a beam across the top, the slider under them, the bar on down. */
const CALIPER: Vec2[][] = [[[10, 0], [20, 0], [20, 140], [30, 140], [30, 200], [60, 200], [60, 215], [-40, 215], [-40, 200], [0, 200], [0, 140], [10, 140]]];

/** A drill standing up, side-on: body on top, handle, battery at the bottom. */
const DRILL: Vec2[][] = [
	[
		[0, 150], [60, 150], [60, 40], [40, 40], [40, 0], [130, 0],
		[130, 40], [105, 40], [105, 150], [180, 150], [180, 210], [0, 210]
	]
];

function bounds({ positions }: MeshData) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < positions.length; i += 3) {
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], positions[i + k]);
			max[k] = Math.max(max[k], positions[i + k]);
		}
	}
	return { min, max };
}

describe('fork geometry in the wall plane', () => {
	it('finds the spans a line crosses', () => {
		expect(spansAt(DRILL, 100)).toEqual([[60, 105]]);
		expect(spansAt(DRILL, 20)).toEqual([[40, 130]]);
		expect(spansAt(DRILL, 300)).toEqual([]);
	});

	it('guesses the seat just below where the body meets the handle', () => {
		const [x, z] = guessSeat(DRILL)!;
		expect(x).toBeCloseTo(82.5);
		expect(z).toBeGreaterThan(130);
		expect(z).toBeLessThan(150);
	});

	it('turns a traced outline (y down) upright and starts it at 0, 0', () => {
		// The same drill as traced on paper: y down, lying with the chuck pointing up the page.
		const traced = DRILL.map((poly) => poly.map(([x, z]): Vec2 => [z, x]));
		const o = { turns: 1, tilt: 0, flip: true };
		const upright = place(traced, orientation(traced, o), o.flip);
		const xs = upright.flat().map((p) => p[0]);
		const zs = upright.flat().map((p) => p[1]);
		expect(Math.min(...xs)).toBeCloseTo(0);
		expect(Math.min(...zs)).toBeCloseTo(0);
		expect(Math.max(...xs)).toBeCloseTo(180);
		expect(Math.max(...zs)).toBeCloseTo(210);
		expect(spansAt(upright, 100).length).toBe(1);
	});

	it('starts with a box round the handle under the body', () => {
		const box = guessBox(DRILL, DEFAULT_FORK.clearance)!;
		// The handle is 60..105: a prong's width either side, past the clearance.
		expect(box.x0).toBeCloseTo(60 - 1.5 - 20, -0.5);
		expect(box.x1).toBeCloseTo(105 + 1.5 + 20, -0.5);
		expect(box.z0).toBeLessThan(guessSeat(DRILL)![1]);
		expect(box.z1).toBeGreaterThan(150);
	});

	it('guesses a first box where the tool rests, up to its top', () => {
		// The caliper rests by its jaws either side of the slider (0..30): not round the bar below.
		const box = guessBox(CALIPER, DEFAULT_FORK.clearance)!;
		expect(box.x0).toBeCloseTo(0 - 1.5 - 20, -0.5);
		expect(box.x1).toBeCloseTo(30 + 1.5 + 20, -0.5);
		expect(box.z0).toBeCloseTo(200 - 22, -0.5);
		expect(box.z1).toBe(215 + 5);
	});

	it('makes a box from two corners dragged either way, on whole mm', () => {
		expect(boxFrom([50.4, 120.6], [10.2, 80])).toEqual({ x0: 10, x1: 50, z0: 80, z1: 121 });
	});
});

describe('Skådis hooks', () => {
	it('fit through a slot', () => {
		expect(HOOK.arm + HOOK.drop).toBeLessThan(SKADIS.slotHeight - 1);
		expect(HOOK.width).toBeLessThan(SKADIS.slotWidth);
	});

	it('take as many columns as fit, a pitch apart, with pegs a pitch lower', () => {
		const layout = layoutHooks(-44, 44, 0, 70)!;
		expect(layout.columns).toEqual([-20, 20]);
		expect(layout.hookZ - layout.pegZ!).toBe(SKADIS.pitch);
		expect(layoutHooks(-5, 5, 0, 70)).toBeNull();
	});
});

describe('Skådis board', () => {
	it('puts a slot exactly where the hook rests, its arm on the slot’s bottom edge', () => {
		for (const [x, z] of [[0, 0], [17, 42.5], [-20, 64]] as const) {
			const plan = planBoard(x, z, [x - 30, x + 30]);
			expect(plan.slots).toContainEqual([x, z + SKADIS.slotHeight / 2]);
		}
	});

	it('lays the slots in staggered rows, 40 mm apart along a row', () => {
		const { slots } = planBoard(0, 0, [-30, 30]);
		const row = slots.filter(([, z]) => z === SKADIS.slotHeight / 2).map(([x]) => x).sort((a, b) => a - b);
		expect(row[1] - row[0]).toBe(SKADIS.pitch);
		const next = slots.filter(([, z]) => z === SKADIS.slotHeight / 2 + SKADIS.pitch / 2).map(([x]) => x);
		expect(next).toContain(SKADIS.pitch / 2);
	});

	it('picks the smallest IKEA board that fits, and keeps every slot on it', () => {
		expect(planBoard(0, 0, [-30, 30]).width).toBe(360);
		expect(planBoard(0, 0, [0, 300]).width).toBe(560);
		expect(planBoard(0, 0, [0, 2000]).width).toBe(760);
		const plan = planBoard(0, 0, [0, 300]);
		for (const [x, z] of plan.slots) {
			expect(x - plan.x0).toBeGreaterThanOrEqual(BOARD.margin - 1e-9);
			expect(plan.x0 + plan.width - x).toBeGreaterThanOrEqual(BOARD.margin - 1e-9);
			expect(z - plan.z0).toBeGreaterThanOrEqual(BOARD.margin - 1e-9);
			expect(plan.z0 + plan.height - z).toBeGreaterThanOrEqual(BOARD.margin - 1e-9);
		}
	});
});

describe('a board’s own slots', () => {
	it('lays IKEA’s staggered pattern from the top-left, every slot inside the margin', () => {
		const slots = boardSlots(560, 560);
		for (const s of slots) {
			expect((s.col + s.row) % 2).toBe(0);
			const [x, y] = slotCentre(s);
			expect(x).toBeGreaterThanOrEqual(BOARD.margin);
			expect(x).toBeLessThanOrEqual(560 - BOARD.margin);
			expect(y).toBeLessThanOrEqual(560 - BOARD.margin);
		}
		// Along a row they're a pitch apart; the next row is offset by half of one.
		expect(slotCentre({ col: 2, row: 0 })[0] - slotCentre({ col: 0, row: 0 })[0]).toBe(SKADIS.pitch);
		expect(slots).toContainEqual({ col: 1, row: 1 });
		expect(slots).not.toContainEqual({ col: 1, row: 0 });
	});

	it('matches IKEA’s boards: 27 rows, the top and bottom ones a slot short', () => {
		for (const [width, short] of [
			[360, 8],
			[560, 13],
			[760, 18]
		]) {
			const slots = boardSlots(width, 560);
			const perRow = Array.from({ length: 27 }, (_, row) => slots.filter((s) => s.row === row).length);
			expect(perRow).toEqual(perRow.map((_, row) => (row % 2 === 0 ? short : short + 1)));
			expect(slots.every((s) => s.row < 27)).toBe(true);
			// 20 mm in from every edge.
			const xs = slots.map((s) => slotCentre(s)[0]);
			expect(Math.min(...xs)).toBe(20);
			expect(Math.max(...xs)).toBe(width - 20);
		}
	});

	it('puts the wall screws through the ends of the top and bottom rows', () => {
		expect(mountSlots(560, 560).map(slotCentre)).toEqual([
			[40, 20],
			[520, 20],
			[40, 540],
			[520, 540]
		]);
		const slots = boardSlots(760, 560);
		for (const m of mountSlots(760, 560)) expect(slots).toContainEqual(m);
	});

	it('finds the nearest real slot to a point, staying on the board', () => {
		const at = (col: number, row: number) => slotCentre({ col, row });
		expect(nearestSlot(...at(4, 6), 560, 560)).toEqual({ col: 4, row: 6 });
		const s = nearestSlot(at(3, 6)[0] + 1, at(3, 6)[1] + 4, 560, 560);
		expect((s.col + s.row) % 2).toBe(0);
		expect(s.col).toBe(3);
		const far = nearestSlot(-500, 5000, 560, 560);
		expect(far.col).toBe(-1);
		expect((far.col + far.row) % 2).toBe(0);
		expect(slotCentre(far)[1]).toBeLessThanOrEqual(560 - BOARD.margin);
	});
});

describe('hanging a holder on a board', () => {
	// A plate 100 wide and 80 tall, its hook 20 in from the left and 10 below the top.
	const front: Vec2[][] = [[[0, 0], [100, 0], [100, 80], [0, 80]]];
	const hook: Vec2 = [20, 70 - HOOK.arm];

	it('pins the hook’s arm to the bottom edge of its slot', () => {
		const slot = { col: 2, row: 4 };
		const [sx, sy] = slotCentre(slot);
		const r = holderRect(front, hook, slot);
		expect(r.x0).toBeCloseTo(sx - 20);
		expect(r.x1).toBeCloseTo(sx + 80);
		// The arm's bottom (z = hook) sits half a slot below the slot's centre; y runs down.
		const armY = sy + SKADIS.slotHeight / 2;
		expect(r.y1).toBeCloseTo(armY + hook[1]);
		expect(r.y0).toBeCloseTo(armY - (80 - hook[1]));
	});

	it('snaps a dragged holder to the nearest slot that keeps it on the board', () => {
		const board = { width: 560, height: 560 };
		const target = slotCentre({ col: 10, row: 8 });
		expect(snapSlot(board, front, hook, target[0] + 6, target[1] - 5)).toEqual({ col: 10, row: 8 });
		// Dragged off the top-left corner, it stops where it still fits.
		const corner = snapSlot(board, front, hook, -200, -200);
		const r = holderRect(front, hook, corner);
		expect(r.x0).toBeGreaterThanOrEqual(0);
		expect(r.y0).toBeGreaterThanOrEqual(0);
		expect(corner).toEqual(freeSlotFor(board, front, front, hook, []));
	});
});

describe('holder look', () => {
	it('builds every holder in the house look, as chosen', () => {
		expect(HOUSE_LOOK).toEqual({ outside: 14.5, inside: 5.25, smooth: 1, plateThickness: 5.5, hug: 8, chamfer: 1.5, defined: { corner: 3.75, tips: 2, land: 0, edge: 0.5, straight: 1.5 } });
		expect(DEFAULT_FORK.liftOut).toBe('forward');
		expect(DEFAULT_FORK.look).toEqual(HOUSE_LOOK);
	});
});

describe('fork holder solid', () => {
	/** A box round the drill's handle: 20 mm prongs, from 22 below the seat at 140 up past the body. */
	const BOX = { x0: 38.5, x1: 126.5, z0: 118, z1: 210 };
	let builder: ReturnType<typeof createPegboardBuilder>;
	let wasm: Awaited<ReturnType<typeof Module>>;
	beforeAll(async () => {
		wasm = await Module();
		wasm.setup();
		builder = createPegboardBuilder(wasm);
	});

	/** The one piece a single box makes, or its error. */
	const one = (box: typeof BOX) => {
		const [piece] = builder.fork({ outline: DRILL, boxes: [box], settings: DEFAULT_FORK });
		if (!piece.ok) throw new Error(piece.error);
		return piece;
	};

	/** A front view's area, holes taken off (mm²). */
	const area = (polys: Vec2[][]) =>
		polys.reduce((sum, poly) => sum + poly.reduce((a, [x0, z0], i) => a + (x0 * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * z0) / 2, 0), 0);

	it('builds one block with the tool cut into it, and its hooks, in one printable piece', () => {
		const { mesh, profile, plate, mount } = one(BOX);
		// The block is the plate, its hooks' room above the box; the tool is cut out of it.
		expect(area(profile)).toBeLessThan(area(plate) - 1000);
		const { min, max } = bounds(mesh);
		expect(min[2]).toBeCloseTo(0);
		expect(max[2]).toBeCloseTo(mount.height);
		expect(max[0] - min[0]).toBeCloseTo(88, 0);
		// Out from the board as far as the tool is thick, the plate counted in.
		expect(min[1]).toBeCloseTo(-(DEFAULT_FORK.thickness - DEFAULT_FORK.look.plateThickness));
		expect(max[1]).toBeCloseTo(DEFAULT_FORK.look.plateThickness + HOOK.reach + HOOK.tab);
	});

	it('cuts the prongs to the body above, but not to the battery below', () => {
		const zs = one(BOX).profile.flat().map((p) => p[1]);
		expect(Math.max(...zs)).toBeCloseTo(150 - DEFAULT_FORK.clearance, 0);
		expect(Math.min(...zs)).toBeCloseTo(BOX.z0);
	});

	it('fills a box on one side of the tool as a ledge', () => {
		expect(one({ x0: 20, x1: 59, z0: 110, z1: 160 }).profile.length).toBe(1);
	});

	it('says so when the box misses the tool', () => {
		expect(() => one({ x0: 300, x1: 340, z0: 0, z1: 40 })).toThrow(/doesn’t touch/);
	});

	it('is the box drawn, grown only as far as its hooks need', () => {
		// Across the handle, 30 high and 70 wide: the block is just that.
		const box = { x0: 47.5, x1: 117.5, z0: 80, z1: 110 };
		const { mount, plate } = one(box);
		expect(mount.height).toBe(30);
		const zs = plate.flat().map((p) => p[1]);
		expect(Math.min(...zs)).toBeCloseTo(80);
		expect(Math.max(...zs)).toBeCloseTo(110);
		// Too low for its hooks: just tall enough for them.
		expect(one({ ...box, z1: 90 }).mount.height).toBe(2 * HOOK_MARGIN + HOOK.arm);
	});

	it('builds a piece per box, every piece’s hooks on the first piece’s slots', () => {
		// The drill on its side: one box under the body's left end, one under its right.
		const boxes = [
			{ x0: -10, x1: 50, z0: 120, z1: 175 },
			{ x0: 127, x1: 193, z0: 133, z1: 175 }
		];
		const pieces = builder.fork({ outline: DRILL, boxes, settings: DEFAULT_FORK });
		expect(pieces.every((p) => p.ok)).toBe(true);
		const [a, b] = pieces.map((p) => (p.ok ? p.mount : null)!);
		const [ax, az] = [a.columns[0], a.hookZ];
		for (const x of b.columns) {
			// Slots are every 20 mm across and up, on alternate places.
			const across = (x - ax) / 20;
			const up = (b.hookZ - az) / 20;
			expect(Number.isInteger(Math.round(across * 1e6) / 1e6)).toBe(true);
			expect(Number.isInteger(Math.round(up * 1e6) / 1e6)).toBe(true);
			expect(Math.abs(Math.round(across + up)) % 2).toBe(0);
		}
		// Snapping keeps the hooks it had, so the piece can't swing.
		expect(b.columns.length).toBeGreaterThanOrEqual(2);
		// The second plate still covers its box and its hooks, and reaches up to them.
		expect(b.x0).toBeLessThanOrEqual(b.columns[0] - HOOK.width / 2);
		expect(b.x1).toBeGreaterThanOrEqual(b.columns[b.columns.length - 1] + HOOK.width / 2);
		expect(b.x0).toBeLessThanOrEqual(boxes[1].x0);
		expect(b.x1).toBeGreaterThanOrEqual(boxes[1].x1);
		expect(boxes[1].z0 + b.height).toBeCloseTo(b.hookZ + HOOK.arm + 6);
	});

	describe('corners', () => {
		const look = (corner?: number): HolderLook => ({ ...HOUSE_LOOK, defined: { ...HOUSE_LOOK.defined!, ...(corner !== undefined && { corner }) } });
		const build = (look: HolderLook) => {
			const [piece] = builder.fork({ outline: DRILL, boxes: [BOX], settings: { ...DEFAULT_FORK, look } });
			if (!piece.ok) throw new Error(piece.error);
			return piece;
		};
		/** How close the outline's edges come to a point. */
		const reach = (polys: Vec2[][], [x, z]: Vec2) =>
			Math.min(
				...polys.flatMap((poly) =>
					poly.map(([ax, az], i) => {
						const [bx, bz] = poly[(i + 1) % poly.length];
						const len = (bx - ax) ** 2 + (bz - az) ** 2;
						const t = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len)) : 0;
						return Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z);
					})
				)
			);
		const corner: Vec2 = [BOX.x0, BOX.z0];

		it('rounds the holder’s outside corners and the plate’s the same: a bin’s corners', () => {
			// A corner rounded to r stands r(√2 − 1) off where the square corner was.
			const house = build(look());
			expect(HOUSE_LOOK.defined!.corner).toBe(PEG_BIN.radius);
			expect(reach(house.profile, corner)).toBeCloseTo(PEG_BIN.radius * (Math.SQRT2 - 1), 1);
			expect(reach(house.plate, [house.mount.x0, BOX.z0])).toBeCloseTo(PEG_BIN.radius * (Math.SQRT2 - 1), 1);
			const round = build(look(8));
			expect(reach(round.profile, corner)).toBeCloseTo(8 * (Math.SQRT2 - 1), 0);
			const plateCorner: Vec2 = [round.mount.x0, BOX.z0];
			expect(reach(round.plate, plateCorner)).toBeCloseTo(8 * (Math.SQRT2 - 1), 0);
		});

		it('rounds off a prong’s tips, and takes away what’s too thin to round', () => {
			const { tips } = HOUSE_LOOK.defined!;
			const sharp = build({ ...HOUSE_LOOK, defined: { ...HOUSE_LOOK.defined!, tips: 0 } });
			const house = build(look());
			// Right of the handle the prong stops under the drill's body: its top corner out in the open is rounded.
			const top = 150 - DEFAULT_FORK.clearance;
			const tip: Vec2 = [spansAt(sharp.profile, top - 0.5).find(([a]) => a > 100)![0], top];
			expect(reach(sharp.profile, tip)).toBeLessThan(0.6);
			expect(reach(house.profile, tip)).toBeCloseTo(tips * (Math.SQRT2 - 1), 0);
			// Nothing is added: the rounded holder is inside the sharp one.
			const cs = (polys: Vec2[][]) => new wasm.CrossSection(polys, 'NonZero');
			expect(cs(house.profile).subtract(cs(sharp.profile)).area()).toBeLessThan(0.5);
		});
	});


	it('runs a prong flush up the plate’s side, its tip rounded where it stops below the plate’s top', () => {
		// Right of the handle, the drill's body stops the prong at 150 (less clearance), below the plate's top.
		const [piece] = builder.fork({ outline: DRILL, boxes: [BOX], settings: DEFAULT_FORK });
		if (!piece.ok) throw new Error(piece.error);
		const edge = (polys: Vec2[][], [x, z]: Vec2) =>
			Math.min(
				...polys.flatMap((poly) =>
					poly.map(([ax, az], i) => {
						const [bx, bz] = poly[(i + 1) % poly.length];
						const len = (bx - ax) ** 2 + (bz - az) ** 2;
						const t = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len)) : 0;
						return Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z);
					})
				)
			);
		const top = 150 - DEFAULT_FORK.clearance;
		expect(BOX.z0 + piece.mount.height).toBeGreaterThan(top + 5);
		// The prong's side is the plate's, right up to its tip, which is rounded like its other one.
		const { tips, corner } = HOUSE_LOOK.defined!;
		expect(edge(piece.profile, [BOX.x1, top - tips - 1])).toBeLessThan(0.05);
		expect(edge(piece.profile, [BOX.x1, top])).toBeCloseTo(tips * (Math.SQRT2 - 1), 1);
		// And the plate's own top corner is a bin's.
		const plateTop: Vec2 = [piece.mount.x1, BOX.z0 + piece.mount.height];
		expect(edge(piece.plate, plateTop)).toBeCloseTo(corner! * (Math.SQRT2 - 1), 1);
	});

	it('fits a label row as near a point as it can in a shape', () => {
		// An L: a tall 20 mm stem, and a 100 mm foot 15 mm tall.
		const L: Vec2[][] = [[[0, 0], [100, 0], [100, 15], [20, 15], [20, 80], [0, 80]]];
		// Right on the point, when the row fits there.
		const [ax, az] = labelSpot(L, 30, 10, [50, 7])!;
		expect(ax).toBe(50);
		expect(Math.abs(az - 7)).toBeLessThanOrEqual(0.25);
		// Wanted in the middle of the stem but too wide for it: down in the foot, as near as it goes.
		const [x, z] = labelSpot(L, 30, 10, [10, 60])!;
		expect(x).toBeCloseTo(15, 0);
		expect(z - 5).toBeGreaterThanOrEqual(0);
		expect(z + 5).toBeLessThanOrEqual(15);
		// Narrow enough for the stem: up there.
		expect(labelSpot(L, 15, 10, [10, 60])![1]).toBeCloseTo(60, 0);
		expect(labelSpot(L, 120, 10, [50, 7])).toBeNull();
	});

	it('engraves a holder’s label on the back plate of the first piece with room for it', async () => {
		const wasm = await Module();
		wasm.setup();
		const load = (file: string) => parse(readFileSync(new URL(`../geometry/fonts/${file}`, import.meta.url)).buffer);
		const labelled = createPegboardBuilder(wasm, { fonts: [load('Geist-SemiBold.ttf')] });
		const req = { outline: DRILL, boxes: [BOX], settings: DEFAULT_FORK };
		const [plain] = labelled.fork(req);
		const [named] = labelled.fork({ ...req, label: { name: 'Drill', icon: BIN_ICONS[0].name } });
		if (!plain.ok || !named.ok) throw new Error('pieces failed');
		expect(plain.label).toBeUndefined();
		// In the back plate's face (behind the tool), no deeper than the engraving, and clear of the prongs.
		const letters = bounds(named.label!);
		expect(letters.min[1]).toBeCloseTo(0, 1);
		expect(letters.max[1]).toBeCloseTo(BIN_LABEL.depth, 1);
		const [ox, oz] = [(BOX.x0 + BOX.x1) / 2, BOX.z0];
		const { positions } = named.label!;
		for (let i = 0; i < positions.length; i += 3) {
			const [x, z] = [positions[i] + ox, positions[i + 2] + oz];
			expect(spansAt(named.profile, z).some(([a, b]) => x > a + 0.5 && x < b - 0.5)).toBe(false);
		}
		expect(meshMeasure(named.mesh).volume).toBeLessThan(meshMeasure(plain.mesh).volume);
		// Only once, however many pieces.
		const two = labelled.fork({ ...req, boxes: [BOX, { x0: 0, x1: 60, z0: 160, z1: 200 }], label: { name: 'Drill' } });
		expect(two.filter((p) => p.ok && p.label)).toHaveLength(1);
		// Where it is, seen from the front, comes back with it.
		expect(named.labelOutline?.length).toBeGreaterThan(0);
		expect(named.labelAt).toBeDefined();
	});

	it('engraves a holder’s label where it was put, on whichever face or piece it fits nearest', async () => {
		const wasm = await Module();
		wasm.setup();
		const load = (file: string) => parse(readFileSync(new URL(`../geometry/fonts/${file}`, import.meta.url)).buffer);
		const labelled = createPegboardBuilder(wasm, { fonts: [load('Geist-SemiBold.ttf')] });
		const upper: Box = { x0: 0, x1: 60, z0: 160, z1: 230 };
		const req = { outline: DRILL, boxes: [BOX, upper], settings: DEFAULT_FORK, label: { name: 'Drill' } };
		const auto = labelled.fork(req);
		const first = auto.findIndex((p) => p.ok && p.label);
		const firstAt = (auto[first] as { labelAt: Vec2 }).labelAt;
		// Put in the other piece's middle: it goes there.
		const other = first === 0 ? upper : BOX;
		const want: Vec2 = [(other.x0 + other.x1) / 2, (other.z0 + other.z1) / 2];
		const moved = labelled.fork({ ...req, label: { ...req.label, at: want } });
		const now = moved.findIndex((p) => p.ok && p.label);
		expect(now).toBe(1 - first);
		const at = (moved[now] as { labelAt: Vec2 }).labelAt;
		expect(Math.hypot(at[0] - want[0], at[1] - want[1])).toBeLessThan(Math.hypot(firstAt[0] - want[0], firstAt[1] - want[1]));
		// Put where it already was: it stays.
		const kept = labelled.fork({ ...req, label: { ...req.label, at: firstAt } });
		const k = kept.find((p) => p.ok && p.label) as { labelAt: Vec2 };
		expect(k.labelAt[0]).toBeCloseTo(firstAt[0], 3);
		expect(k.labelAt[1]).toBeCloseTo(firstAt[1], 3);
	});

	it('knows where a holder’s hooks are as its pieces are built, fitted or on pegs', () => {
		const points = (m: { columns: number[]; hookZ: number; pegZ: number | null }) => [...m.columns.map((x) => [x, m.hookZ]), ...(m.pegZ === null ? [] : m.columns.map((x) => [x, m.pegZ!]))];
		const holderOf = (req: { boxes: Box[]; pegs?: Vec2[] }, style?: 'pegs'): Holder => {
			const pieces = builder.fork({ outline: DRILL, settings: { ...DEFAULT_FORK, ...(style && { style }) }, ...req });
			const mounts = pieces.flatMap((p) => (p.ok ? [p.mount] : []));
			expect(mounts.length).toBeGreaterThan(0);
			const h: Holder = { id: 'h', slot: { col: 0, row: 0 }, hook: [mounts[0].columns[0], mounts[0].hookZ], outline: DRILL, front: [], ...DEFAULT_FORK, ...req, ...(style && { style }) };
			expect(holderHooks(h)).toEqual(mounts.flatMap(points));
			return h;
		};
		holderOf({ boxes: [BOX, { x0: 30, x1: 70, z0: 60, z1: 110 }] });
		const pegs = guessPegs(DRILL, DEFAULT_FORK.clearance)!;
		holderOf({ boxes: [], pegs }, 'pegs');
		// A plate sized wider than the pegs need takes more hooks.
		holderOf({ boxes: [{ x0: -40, x1: 220, z0: 120, z1: 180 }], pegs }, 'pegs');
	});

	describe('the pegs style', () => {
		const r = PEG.diameter / 2;
		const c = DEFAULT_FORK.clearance;

		it('puts a peg each side of the handle, up under the body', () => {
			// The drill's handle runs 60–105 across, under its body at 150.
			const [left, right] = guessPegs(DRILL, c)!;
			expect(left[0]).toBeCloseTo(60 - c - r, 0);
			expect(right[0]).toBeCloseTo(105 + c + r, 0);
			for (const [, z] of [left, right]) {
				expect(z + r + c).toBeLessThanOrEqual(150 + 0.01);
				expect(z + r + c).toBeGreaterThan(148);
			}
		});

		it('hangs a tool from the highest places it can rest, its weight between them', () => {
			const [left, right] = guessPegs(CALIPER, c)!;
			// Under the jaws, either side of the slider: not down by the bar.
			expect(left[0]).toBeCloseTo(0 - c - r, 0);
			expect(right[0]).toBeCloseTo(30 + c + r, 0);
			for (const [, z] of [left, right]) {
				expect(z + r + c).toBeLessThanOrEqual(200 + 0.01);
				expect(z + r + c).toBeGreaterThan(199);
			}
		});

		it('puts them either side of the tool in a box drawn over it, as high as they go in it', () => {
			// Over the handle, below the body: either side of it, up to the box's top.
			const box = { x0: 20, x1: 150, z0: 60, z1: 120 };
			const [left, right] = pegsIn(DRILL, box, c)!;
			expect(left[0]).toBeCloseTo(60 - c - r, 0);
			expect(right[0]).toBeCloseTo(105 + c + r, 0);
			for (const [, z] of [left, right]) expect(z + r).toBeLessThanOrEqual(box.z1);
			// Lower in the box, lower pegs.
			const [lower] = pegsIn(DRILL, { ...box, z1: 100 }, c)!;
			expect(lower[1]).toBeLessThan(left[1]);
			// Missing the tool: none.
			expect(pegsIn(DRILL, { x0: 300, x1: 340, z0: 0, z1: 40 }, c)).toBeNull();
		});

		it('backs them with a plate no bigger than the pegs and its hooks need', () => {
			const pegs = guessPegs(DRILL, c)!;
			const box = pegsBox(pegs, DEFAULT_FORK.thickness);
			const [piece] = builder.fork({ outline: DRILL, boxes: [box], pegs, settings: { ...DEFAULT_FORK, style: 'pegs' } });
			if (!piece.ok) throw new Error(piece.error);
			// Up to the pegs' tops (the box rounds out to whole mm).
			expect(piece.mount.height).toBeGreaterThan(Math.max(box.z1 - box.z0, 2 * HOOK_MARGIN + HOOK.arm) - 1);
			expect(piece.mount.height).toBeLessThanOrEqual(Math.max(box.z1 - box.z0, 2 * HOOK_MARGIN + HOOK.arm));
			expect(piece.mount.x1 - piece.mount.x0).toBe(Math.max(box.x1 - box.x0, 60));
		});

		it('builds the plate behind them at the size it was given, never too small to hold them', () => {
			const pegs = guessPegs(DRILL, c)!;
			const thick = DEFAULT_FORK.thickness;
			const fit = pegsBox(pegs, thick);
			const build = (plate: Box) => {
				const [piece] = builder.fork({ outline: DRILL, boxes: [plate], pegs, settings: { ...DEFAULT_FORK, style: 'pegs' } });
				if (!piece.ok) throw new Error(piece.error);
				return piece.mount;
			};
			// Bigger: built that big.
			const big = build({ ...fit, x0: fit.x0 - 20, z0: fit.z0 - 30 });
			expect(big.x1 - big.x0).toBe(fit.x1 - fit.x0 + 20);
			expect(big.height).toBe(fit.z1 - fit.z0 + 30);
			// Smaller than the pegs: grown back round them, an edge's width out.
			const least = pegsBox(pegs, thick, PEG.edge);
			expect(pegsPlate(pegs, thick, { x0: 70, x1: 80, z0: 140, z1: 141 })).toEqual(least);
			expect(build(least).height).toBe(least.z1 - least.z0);
		});

		it('builds two pegs rising to their ends past the tool, clear of it, their ends just rounded off', () => {
			const pegs = guessPegs(DRILL, c)!;
			const thick = DEFAULT_FORK.thickness;
			const box = pegsBox(pegs, thick);
			const [piece] = builder.fork({ outline: DRILL, boxes: [box], pegs, settings: { ...DEFAULT_FORK, style: 'pegs' } });
			if (!piece.ok) throw new Error(piece.error);
			const { min, max } = bounds(piece.mesh);
			const [ox, oz] = [(box.x0 + box.x1) / 2, box.z0];
			const { positions } = piece.mesh;
			// Out past the tool, to their ends (whose faces tilt with the slope, so their lower edges reach a little further).
			const tilt = (PEG.angle * Math.PI) / 180;
			expect(min[1]).toBeCloseTo(-(thick + PEG.past) - (r - HOUSE_LOOK.chamfer) * Math.sin(tilt), 1);
			// Where the tool hangs (out to its thickness), nothing comes into it.
			for (let i = 0; i < positions.length; i += 3) {
				const y = positions[i + 1];
				if (y > -thick + 0.1 && y < -0.1) {
					const [x, z] = [positions[i] + ox, positions[i + 2] + oz];
					expect(spansAt(DRILL, z).some(([a, b]) => x > a + 0.1 && x < b - 0.1)).toBe(false);
				}
			}
			// A peg's end is where it was placed, no wider than the peg (nothing to catch on), rounded
			// off by the chamfer; it rises to there from lower down at the plate.
			const [px, pz] = [pegs[0][0] - ox, pegs[0][1] - oz];
			let [endR, endTop, rootTop] = [0, -Infinity, -Infinity];
			for (let i = 0; i < positions.length; i += 3) {
				const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]];
				if (Math.abs(x - px) > r + 1) continue;
				if (y < -(thick + PEG.past) + 1) [endR, endTop] = [Math.max(endR, Math.hypot(x - px, z - pz)), Math.max(endTop, z)];
				if (Math.abs(y + 1) < 1.5 && Math.abs(z - (pz - pegRise(thick))) < r + 1) rootTop = Math.max(rootTop, z);
			}
			// No wider than the peg itself: no cap to catch the tool on.
			expect(endR).toBeLessThanOrEqual(r + 1);
			expect(endTop).toBeLessThanOrEqual(pz + r);
			expect(endTop - rootTop).toBeGreaterThan(pegRise(thick) - 3);
			// Hooks behind, and lighter than the fitted holder.
			expect(max[1]).toBeGreaterThan(HOUSE_LOOK.plateThickness + HOOK.reach);
			const [fitted] = builder.fork({ outline: DRILL, boxes: [BOX], settings: DEFAULT_FORK });
			if (fitted.ok) expect(meshMeasure(piece.mesh).volume).toBeLessThan(meshMeasure(fitted.mesh).volume);
		});
	});

	describe('the back plate', () => {
		it('chamfers the block\'s front edges as a hook\'s tile, its back against the board left square', () => {
			const [piece] = builder.fork({ outline: DRILL, boxes: [BOX], settings: DEFAULT_FORK });
			if (!piece.ok) throw new Error(piece.error);
			// Across the block at its back face, and at its front face.
			const across = (y: number) => {
				let [lo, hi] = [Infinity, -Infinity];
				const { positions } = piece.mesh;
				for (let i = 0; i < positions.length; i += 3)
					if (Math.abs(positions[i + 1] - y) < 1e-3) [lo, hi] = [Math.min(lo, positions[i]), Math.max(hi, positions[i])];
				return hi - lo;
			};
			const width = piece.mount.x1 - piece.mount.x0;
			expect(across(HOUSE_LOOK.plateThickness)).toBeCloseTo(width, 1);
			expect(HOUSE_LOOK.defined!.edge).toBe(TILE.edge);
			expect(across(-armDepth(DEFAULT_FORK))).toBeCloseTo(width - 2 * TILE.edge, 1);
		});

		it('hangs on drop hooks, as a bin with no clip does: round-ended, their tabs down behind the board', () => {
			const [piece] = builder.fork({ outline: DRILL, boxes: [BOX], settings: DEFAULT_FORK });
			if (!piece.ok) throw new Error(piece.error);
			const t = HOUSE_LOOK.plateThickness;
			const z = piece.mount.hookZ - BOX.z0;
			// Behind the board, what's there of the holder: the tabs, from the drop below the slot's bottom edge up to the arm's top.
			let [lo, hi, wide] = [Infinity, -Infinity, 0];
			const { positions } = piece.mesh;
			const x0 = piece.mount.columns[0] - (BOX.x0 + BOX.x1) / 2;
			for (let i = 0; i < positions.length; i += 3) {
				if (positions[i + 1] < t + SKADIS.boardThickness + DROP.room - 0.01) continue;
				[lo, hi] = [Math.min(lo, positions[i + 2]), Math.max(hi, positions[i + 2])];
				// Right at the tab's bottom it's narrower than the hook: its end is round.
				if (Math.abs(positions[i] - x0) < 5 && positions[i + 2] < z - DROP.drop + 0.3) wide = Math.max(wide, Math.abs(positions[i] - x0));
			}
			expect(lo).toBeCloseTo(z - DROP.drop, 1);
			expect(hi).toBeCloseTo(z + DROP.arm, 1);
			expect(wide).toBeLessThan(DROP.width / 2 - 0.5);
		});

		const TAPER: Vec2[][] = [[[0, 200], [160, 200], [160, 140], [100, 140], [110, 50], [60, 50], [60, 140], [0, 140]]];
		let wasm: Awaited<ReturnType<typeof Module>>;
		beforeAll(async () => {
			wasm = await Module();
			wasm.setup();
		});
		/** How much of `a` lies outside `b` (mm²). */
		const outside = (a: Vec2[][], b: Vec2[][]) => {
			const cs = (p: Vec2[][]) => new wasm.CrossSection(p, 'NonZero');
			return cs(a).subtract(cs(b)).area();
		};
		const build = (box: Box) => {
			const [piece] = builder.fork({ outline: TAPER, boxes: [box], settings: DEFAULT_FORK });
			if (!piece.ok) throw new Error(piece.error);
			return piece;
		};

		it('never lets a prong run past it, even where the box cuts one off square by a rounded corner', () => {
			// Boxes ending above the handle's foot and below the body: their corners land on the prongs.
			for (const box of [{ x0: 40, x1: 150, z0: 60, z1: 135 }, { x0: 50, x1: 125, z0: 70, z1: 120 }]) {
				const piece = build(box);
				expect(outside(piece.profile, piece.plate)).toBeLessThan(0.5);
			}
		});

		it('carries every hook and peg', () => {
			const piece = build({ x0: 40, x1: 150, z0: 60, z1: 135 });
			const { columns, hookZ, pegZ } = piece.mount;
			const arm = (x: number, z: number): Vec2[][] => [[[x - HOOK.width / 2, z], [x + HOOK.width / 2, z], [x + HOOK.width / 2, z + HOOK.arm], [x - HOOK.width / 2, z + HOOK.arm]]];
			for (const x of columns) for (const z of [hookZ, pegZ].filter((z) => z !== null)) expect(outside(arm(x, z), piece.plate)).toBeLessThan(0.01);
		});

	});

	describe('fitting the tool', () => {
		/** A body on a handle that widens towards its foot, its right side slanting out going down. */
		const TAPER: Vec2[][] = [[[0, 200], [160, 200], [160, 140], [100, 140], [110, 50], [60, 50], [60, 140], [0, 140]]];
		const BOX_T = { x0: 40, x1: 150, z0: 60, z1: 135 };
		const build = (change: Partial<ForkSettings> = {}, look: Partial<HolderLook> = {}) => {
			const [piece] = builder.fork({ outline: TAPER, boxes: [BOX_T], settings: { ...DEFAULT_FORK, ...change, look: { ...HOUSE_LOOK, ...look } } });
			if (!piece.ok) throw new Error(piece.error);
			return piece;
		};
		/** Where the prong right of the handle starts, at a height. */
		const rightProng = (polys: Vec2[][], z: number) => spansAt(polys, z).find(([a]) => a > 80)![0];

		it('draws a wobbly trace in straight runs, never closer to the tool, and leaves a straight side where it is', () => {
			// The same tool, the right side of its handle traced with a wobble: half a millimetre in and out every 10.
			const wobble: Vec2[] = Array.from({ length: 8 }, (_, i): Vec2 => [100 + (10 * (i + 1)) / 9 + (i % 2 ? 0.5 : -0.5), 140 - 10 * (i + 1)]);
			const WOBBLY: Vec2[][] = [[[0, 200], [160, 200], [160, 140], [100, 140], ...wobble, [110, 50], [60, 50], [60, 140], [0, 140]]];
			const of = (outline: Vec2[][], straight: number) => {
				const [piece] = builder.fork({ outline, boxes: [BOX_T], settings: { ...DEFAULT_FORK, look: { ...HOUSE_LOOK, defined: { ...HOUSE_LOOK.defined!, straight } } } });
				if (!piece.ok) throw new Error(piece.error);
				return piece.profile;
			};
			const cs = (polys: Vec2[][]) => new wasm.CrossSection(polys, 'NonZero');
			const [traced, drawn] = [of(WOBBLY, 0), of(WOBBLY, HOUSE_LOOK.defined!.straight!)];
			// Never closer: nothing of the straightened holder is outside the traced one.
			expect(cs(drawn).subtract(cs(traced)).area()).toBeLessThan(0.5);
			// The prong's face is one straight run: evenly spaced up it, it moves across in even steps.
			const face = (polys: Vec2[][]) => [80, 90, 100, 110, 120].map((z) => rightProng(polys, z));
			const steps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);
			const spread = (xs: number[]) => Math.max(...steps(xs)) - Math.min(...steps(xs));
			expect(spread(face(traced))).toBeGreaterThan(1);
			expect(spread(face(drawn))).toBeLessThan(0.1);
			// And no looser than the wobble was deep.
			for (const [i, x] of face(drawn).entries()) expect(x - face(traced)[i]).toBeLessThanOrEqual(1 + 0.2);
			// A tool with straight sides is fitted just as it was.
			const [plain, same] = [of(TAPER, 0), of(TAPER, HOUSE_LOOK.defined!.straight!)];
			expect(cs(plain).subtract(cs(same)).area()).toBeLessThan(0.5);
		});

		it('fits the tool’s own shape when it’s pulled out towards you', () => {
			// 130 up, the handle's right side is at 101.1: the prong starts just past it, by the clearance.
			const edge = 110 - (10 * 80) / 90;
			expect(rightProng(build().profile, 130)).toBeCloseTo(edge + DEFAULT_FORK.clearance, 0);
		});

		it('leaves nothing over the pocket where the tool runs out of the block, not even a skin', async () => {
			const wasm = await Module();
			wasm.setup();
			const piece = build({ liftOut: 'up' });
			const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: piece.mesh.positions, triVerts: piece.mesh.indices }));
			// The handle's middle, just under the block's top, halfway out: open (built with the box's middle at x = 0).
			const x = 85 - (BOX_T.x0 + BOX_T.x1) / 2;
			const y = -armDepth(DEFAULT_FORK) / 2;
			for (const dz of [0.01, 0.2, 1]) {
				const cut = m.slice(piece.mount.height - dz).intersect(wasm.CrossSection.square([0.5, 0.5], true).translate([x, y]));
				expect(cut.area()).toBeLessThan(0.01);
			}
		});

		it('clears the way up when the tool lifts straight out, where the handle is wider lower down', () => {
			// The handle's widest inside the box, at its bottom (60 up), has to pass up through the prong.
			const widest = 110 - (10 * (BOX_T.z0 - 50)) / 90;
			expect(rightProng(build({ liftOut: 'up' }).profile, 130)).toBeCloseTo(widest + DEFAULT_FORK.clearance, 0);
		});

		/** How far a point is from the tool's outline. */
		const near = (p: Vec2) => {
			const poly = TAPER[0];
			return Math.min(
				...poly.map((a, i) => {
					const b = poly[(i + 1) % poly.length];
					const len = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
					const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len));
					return Math.hypot(a[0] + t * (b[0] - a[0]) - p[0], a[1] + t * (b[1] - a[1]) - p[1]);
				})
			);
		};

		it('fills its whole block, the tool cut out of it, never coming closer to the tool than the clearance', () => {
			const piece = build();
			const extent = (polys: Vec2[][]) => {
				const pts = polys.flat();
				return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
			};
			extent(piece.profile).forEach((v, i) => expect(v).toBeCloseTo(extent(piece.plate)[i], 0));
			// Where it meets the tool, it's the clearance off it (the outline is smoothed a touch first).
			for (const p of piece.profile.flat().filter((p) => near(p) < 5)) expect(near(p)).toBeGreaterThanOrEqual(DEFAULT_FORK.clearance - 0.05);
		});
	});

	it('smooths the cut round the tool without coming any closer to it', () => {
		const prongs = (smooth: number) => {
			const [piece] = builder.fork({ outline: DRILL, boxes: [BOX], settings: { ...DEFAULT_FORK, look: { ...HOUSE_LOOK, smooth } } });
			return piece.ok ? piece.profile : [];
		};
		const size = (polys: Vec2[][]) => Math.max(...polys.flat().map(([, z]) => z));
		// The prongs stop under the body either way: smoothing only ever bridges, never fills in.
		expect(size(prongs(6))).toBeLessThanOrEqual(size(prongs(0)) + 1e-6);
	});

	it('keeps both hooks on a narrow piece when its slots fall awkwardly', () => {
		// A 60 mm plate, 10 mm off the first piece's slots, has room for only one there.
		const first = mountFor({ x0: 0, x1: 60, z0: 0, z1: 40 }, 30, DEFAULT_FORK);
		const anchor: Vec2 = [first.columns[0], first.hookZ];
		for (let shift = 0; shift < 40; shift += 5) {
			const m = mountFor({ x0: 200 + shift, x1: 260 + shift, z0: 0, z1: 40 }, 30, DEFAULT_FORK, anchor);
			expect(m.columns.length).toBe(2);
			expect(m.columns[1] - m.columns[0]).toBe(SKADIS.pitch);
			expect(m.x0).toBeLessThanOrEqual(m.columns[0] - HOOK.width / 2 - 6);
			expect(m.x1).toBeGreaterThanOrEqual(m.columns[1] + HOOK.width / 2 + 6);
		}
	});

	it('builds the boxes that work, and says which one doesn’t', () => {
		const pieces = builder.fork({ outline: DRILL, boxes: [BOX, { x0: 300, x1: 340, z0: 0, z1: 40 }], settings: DEFAULT_FORK });
		expect(pieces[0].ok).toBe(true);
		expect(pieces[1]).toEqual({ ok: false, error: expect.stringMatching(/doesn’t touch/) });
	});

	it('builds a bin: the plate and its hooks behind, an open box out front', () => {
		const [piece] = builder.pegBin({ width: 120, depth: 60, height: 60 });
		expect(piece.ok).toBe(true);
		if (!piece.ok) return;
		const { min, max } = bounds(piece.mesh);
		expect(max[0] - min[0]).toBeCloseTo(120);
		// With no clip, nothing stands above its top: its hooks' tabs turn down behind the board.
		expect(max[2]).toBeCloseTo(60);
		// It reaches 60 mm out from the board (the plate's back), and its hooks reach in behind it.
		expect(min[1]).toBeCloseTo(LOOK.plateThickness - 60);
		expect(max[1]).toBeGreaterThan(LOOK.plateThickness + HOOK.reach);
		expect(piece.mount.columns).toEqual([-40, 0, 40]);
	});

	it('builds a bin stepping down at 45° to a lower front, its back full height', () => {
		const [piece] = builder.pegBin({ width: 120, depth: 60, height: 60 });
		expect(piece.ok).toBe(true);
		if (!piece.ok) return;
		const { positions } = piece.mesh;
		// The top of whatever's at the very front, and of its sides by the board.
		let [frontTop, backTop] = [0, 0];
		for (let i = 0; i < positions.length; i += 3) {
			if (positions[i + 1] < LOOK.plateThickness - 59) frontTop = Math.max(frontTop, positions[i + 2]);
			if (positions[i + 1] < LOOK.plateThickness - 2 && positions[i + 1] > LOOK.plateThickness - PEG_BIN.level) backTop = Math.max(backTop, positions[i + 2]);
		}
		expect(frontTop).toBeCloseTo(60 * (1 - PEG_BIN.drop), 0);
		expect(backTop).toBeCloseTo(60);
		// A shallow one steps down only as far as its depth leaves room.
		expect(binFrontHeight({ height: 100, depth: 30 })).toBeGreaterThan(100 - 30 + PEG_BIN.level);
	});

	it('splits a bin into compartments with dividers front to back, one piece with it, below its rim', () => {
		{
			const bin = { width: 120, depth: 60, height: 60 };
			const [plain] = builder.pegBin(bin);
			const [split] = builder.pegBin({ ...bin, dividers: [1 / 3, 2 / 3] });
			expect(plain.ok && split.ok).toBe(true);
			if (!plain.ok || !split.ok) return;
			// Two walls, each about the inside's depth by its height.
			const added = meshMeasure(split.mesh).volume - meshMeasure(plain.mesh).volume;
			expect(added).toBeGreaterThan(2 * PEG_BIN.divider * 40 * 30);
			expect(added).toBeLessThan(2 * PEG_BIN.divider * 60 * 60);
			// Still one solid piece: no more holes through it than without (the hooks'), nothing loose.
			const solid = (mesh: MeshData) => {
				const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
				const out = { status: m.status(), genus: m.genus(), parts: m.decompose().length };
				m.delete();
				return out;
			};
			expect(solid(split.mesh)).toEqual({ ...solid(plain.mesh), status: 'NoError' });
			expect(solid(split.mesh).parts).toBe(1);
			// Along a divider, inside the bin (not its back wall), nothing comes within the drop of the rim.
			const x = binDividers({ ...bin, dividers: [1 / 3] })[0];
			const { positions: p } = split.mesh;
			let top = 0;
			for (let i = 0; i < p.length; i += 3)
				if (Math.abs(p[i] - x) <= PEG_BIN.divider / 2 + 0.01 && p[i + 1] < -PEG_BIN.wall && p[i + 1] > LOOK.plateThickness - 60) top = Math.max(top, p[i + 2]);
			expect(top).toBeGreaterThan(30);
			expect(top).toBeLessThanOrEqual(60 - PEG_BIN.dividerDrop + 0.01);
		}
	});

	it('places dividers a whole mm and a compartment apart, and keeps them in proportion as a bin grows', () => {
		const bin = { width: 120, depth: 60, height: 60 };
		// Three about equal, the first two in whole mm: what's left of its inside between its dividers.
		const rooms = binCompartments({ ...bin, dividers: evenDividers(bin, 3) }).map(([a, b]) => Math.round((b - a) * 10) / 10);
		const room = 120 - 2 * PEG_BIN.wall - 2 * PEG_BIN.divider;
		expect(rooms.slice(0, 2).every((r) => Number.isInteger(r))).toBe(true);
		expect(rooms.every((r) => Math.abs(r - room / 3) <= 1)).toBe(true);
		expect(rooms.reduce((a, b) => a + b)).toBeCloseTo(room);
		// Too close together: the second moves along to leave a compartment, not squeezed in.
		const close = placeDividers(bin, [0, 3]);
		expect(close).toHaveLength(2);
		expect(binCompartments({ ...bin, dividers: close }).every(([a, b]) => b - a >= PEG_COMPARTMENT - 1e-6)).toBe(true);
		// Twice as wide, a divider a third of the way across stays a third of the way across.
		const third = { ...bin, dividers: [1 / 3] };
		const wide = { ...third, width: 240 };
		const [ia, ib] = [binInside(wide), binDividers(wide)[0]];
		expect((ib - ia.x0) / (ia.x1 - ia.x0)).toBeCloseTo(1 / 3);
		// Narrowed to 40 mm, twenty compartments can't fit: it keeps what does, each one wide enough.
		const narrow = binHolder({ ...bin, width: 40, dividers: evenDividers(bin, 20) }, 'b', { col: 2, row: 0 });
		expect(narrow.bin!.dividers!.length).toBeLessThan(19);
		expect(binCompartments(narrow.bin!).every(([a, b]) => b - a >= PEG_COMPARTMENT - 1e-6)).toBe(true);
	});

	it('keeps a tall, shallow bin’s sides the shape of a square one’s, rising to the back without curling over', () => {
		const [piece] = builder.pegBin({ width: 120, depth: 60, height: 200 });
		expect(piece.ok).toBe(true);
		if (!piece.ok) return;
		const { positions } = piece.mesh;
		// Seen from the side, the rim's top at each step back from the front: it only ever rises.
		const tops = new Map<number, number>();
		for (let i = 0; i < positions.length; i += 3) {
			const step = Math.round((LOOK.plateThickness - positions[i + 1]) / 5);
			tops.set(step, Math.max(tops.get(step) ?? 0, positions[i + 2]));
		}
		const fromFront = [...tops].filter(([step]) => step > 0).sort((a, b) => b[0] - a[0]).map(([, z]) => z);
		expect(fromFront[0]).toBeCloseTo(200 - 60 * PEG_BIN.drop, 0);
		for (let i = 1; i < fromFront.length; i++) expect(fromFront[i]).toBeGreaterThanOrEqual(fromFront[i - 1] - 0.5);
	});

	it('engraves a bin’s label across its front, its letters a part of their own', async () => {
		const wasm = await Module();
		wasm.setup();
		const load = (file: string) => parse(readFileSync(new URL(`../geometry/fonts/${file}`, import.meta.url)).buffer);
		const labelled = createPegboardBuilder(wasm, { fonts: [load('Geist-SemiBold.ttf')] });
		const bin = { width: 120, depth: 60, height: 60 };
		const [plain] = labelled.pegBin(bin);
		const [named] = labelled.pegBin({ ...bin, label: 'Screws', icon: BIN_ICONS[0].name });
		if (!plain.ok || !named.ok) throw new Error('bins failed');
		expect(plain.label).toBeUndefined();
		expect(named.label).toBeDefined();
		// The letters sit in the front face, no deeper than the engraving, inside the flat between the
		// rounded bottom edge and the rim.
		const letters = bounds(named.label!);
		const front = LOOK.plateThickness - 60;
		expect(letters.min[1]).toBeCloseTo(front, 1);
		expect(letters.max[1]).toBeCloseTo(front + BIN_LABEL.depth, 1);
		const spot = binLabelSpot(bin);
		expect(letters.min[2]).toBeGreaterThanOrEqual(spot.mid - spot.height / 2 - 0.01);
		expect(letters.max[2]).toBeLessThanOrEqual(spot.mid + spot.height / 2 + 0.01);
		expect(letters.max[0] - letters.min[0]).toBeLessThanOrEqual(spot.width + 0.01);
		// Its front wall is thicker behind them, so a wall is left there.
		expect(PEG_BIN.labelWall - BIN_LABEL.depth).toBeGreaterThanOrEqual(1.2 - 1e-9);
		expect(meshMeasure(named.mesh).volume).toBeGreaterThan(meshMeasure(plain.mesh).volume);
		// Without a font, just the icon.
		const [iconOnly] = builder.pegBin({ ...bin, label: 'Screws', icon: BIN_ICONS[0].name });
		const [nameOnly] = builder.pegBin({ ...bin, label: 'Screws' });
		expect(iconOnly.ok && iconOnly.label).toBeTruthy();
		expect(nameOnly.ok && nameOnly.label).toBeFalsy();
	});

	it('engraves a bin’s label where it was put on its front, kept on its flat', async () => {
		const wasm = await Module();
		wasm.setup();
		const load = (file: string) => parse(readFileSync(new URL(`../geometry/fonts/${file}`, import.meta.url)).buffer);
		const labelled = createPegboardBuilder(wasm, { fonts: [load('Geist-SemiBold.ttf')] });
		const bin = { width: 120, depth: 60, height: 60, label: 'Screws' };
		const box = (b: PegBin) => {
			const [piece] = labelled.pegBin(b);
			if (!piece.ok || !piece.label) throw new Error('no label');
			return bounds(piece.label);
		};
		const middle = box(bin);
		const spot = binLabelSpot(bin);
		// Moved 25 mm left and 5 mm up, as put.
		const moved = box({ ...bin, labelAt: { x: -25, y: spot.mid + 5 } });
		expect(moved.min[0] - middle.min[0]).toBeCloseTo(-25, 1);
		expect(moved.min[2] - middle.min[2]).toBeCloseTo(5, 1);
		// Put past its flat, it's kept on it.
		const far = box({ ...bin, labelAt: { x: 500, y: -500 } });
		const b = binLabelBounds(bin);
		expect(far.max[0]).toBeLessThanOrEqual(b.x1 + 0.6);
		expect(far.max[0]).toBeGreaterThan(b.x1 - 1);
		expect(far.min[2]).toBeGreaterThanOrEqual(b.y0 - 0.6);
		expect(far.min[2]).toBeLessThan(b.y0 + 1.5);
	});

	it('builds a tool rack: a bar of slots open to the front, its top level with its hooks’ tabs', () => {
		const rack = { holes: [6, 6, 12], spacing: 30 };
		const [piece] = builder.toolRack(rack);
		expect(piece.ok).toBe(true);
		if (!piece.ok) return;
		const { min, max } = bounds(piece.mesh);
		const { width, depth, holes } = rackLayout(rack);
		expect(max[0] - min[0]).toBeCloseTo(width, 0);
		expect([min[2], max[2]]).toEqual([0, TOOL_RACK.plateHeight]);
		expect(min[1]).toBeCloseTo(LOOK.plateThickness - depth);
		// Its hooks' slots have their bottom edge at its own.
		expect(piece.mount.hookZ).toBe(0);
		const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: piece.mesh.positions, triVerts: piece.mesh.indices }));
		expect([m.status(), m.decompose().length]).toEqual(['NoError', 1]);
		// Through the bar, each slot runs from its seat out to the front; between slots it's solid.
		const bar = m.slice(TOOL_RACK.plateHeight - TOOL_RACK.bar / 2);
		const solidAt = (x: number, y: number) => bar.intersect(wasm.CrossSection.square([0.2, 0.2], true).translate([x, y])).area() > 0.01;
		for (const h of holes) {
			expect(solidAt(h.x, LOOK.plateThickness + h.y)).toBe(false);
			expect(solidAt(h.x, LOOK.plateThickness - depth + 0.5)).toBe(false);
			// Behind the seat, the bar runs back to the board.
			expect(solidAt(h.x, LOOK.plateThickness + h.y + h.d / 2 + 1)).toBe(true);
		}
		expect(solidAt((holes[0].x + holes[1].x) / 2, LOOK.plateThickness - depth + 0.5)).toBe(true);
		// Under the bar, only its low back is left: everything else is the tools' room.
		const under = m.slice((TOOL_RACK.plateHeight - TOOL_RACK.bar) / 2).bounds();
		expect(under.min[1]).toBeGreaterThan(LOOK.plateThickness - TOOL_RACK.back - 0.01);
	});

	describe('a bin with no clip', () => {
		const bin = { width: 120, depth: 60, height: 60 };
		const t = LOOK.plateThickness;
		const asSolid = (mesh: MeshData) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
		/** The board behind a bin, a slot (round-ended, as they are) cut for each hook and prong. */
		const boardFor = (points: number[][]) => {
			const slot = wasm.CrossSection.square([0.01, SKADIS.slotHeight - SKADIS.slotWidth]).offset(SKADIS.slotWidth / 2 - 0.005, 'Round', 2, 64);
			const holes = wasm.CrossSection.union(points.map(([x, z]) => slot.translate([x, z + SKADIS.slotWidth / 2])));
			const slab = wasm.CrossSection.square([400, 400], true).subtract(holes);
			return slab.extrude(SKADIS.boardThickness).rotate([90, 0, 0]).translate([0, t + SKADIS.boardThickness, 0]);
		};

		it('hangs on hooks turned down behind the board, with two prongs a row of slots lower', () => {
			const hooks = binHooks(bin)!;
			expect(hooks.columns).toEqual([-40, 0, 40]);
			expect(hooks.pegZ).toBe(hooks.hookZ - SKADIS.pitch);
			expect(binProngs(bin)).toEqual([-40, 40]);
			// An arm and its tab go through a slot together, with room; a prong leaves the bin room to drop on.
			expect(DROP.arm + DROP.drop).toBeLessThanOrEqual(SKADIS.slotHeight - 1);
			expect(DROP.width).toBeLessThan(SKADIS.slotWidth);
			expect(DROP.drop).toBeGreaterThanOrEqual(HOOK.drop);
			// Too short for prongs to clear its rounded bottom edge, it has none; clipped, it has none.
			expect(binProngs({ ...bin, height: 45 })).toEqual([]);
			expect(binProngs(fitClip({ ...bin, clip: true }))).toEqual([]);
			const [piece] = builder.pegBin(bin);
			if (!piece.ok) throw new Error(piece.error);
			expect(piece.mount.pegZ).toBe(hooks.pegZ);
			const solid = asSolid(piece.mesh);
			expect([solid.status(), solid.decompose().length]).toEqual(['NoError', 1]);
			// Behind the board: only the tabs, from the arms' tops down past the slots' bottom edges.
			const behind = solid.trimByPlane([0, 1, 0], t + SKADIS.boardThickness + 0.1).boundingBox();
			expect(behind.max[2]).toBeCloseTo(hooks.hookZ + DROP.arm, 1);
			expect(behind.min[2]).toBeCloseTo(hooks.hookZ - DROP.drop, 1);
			expect(behind.max[1]).toBeCloseTo(t + SKADIS.boardThickness + DROP.room + DROP.tab, 2);
			// In the board, a row lower: the prongs, their undersides rising from the bin's back.
			const low = solid.trimByPlane([0, 1, 0], t + 0.05).trimByPlane([0, 0, -1], -(hooks.hookZ - DROP.drop - 1)).boundingBox();
			expect([low.min[0], low.max[0]]).toEqual([-40 - DROP.width / 2, 40 + DROP.width / 2].map((v) => expect.closeTo(v, 1)));
			expect(low.max[1]).toBeCloseTo(t + DROP.prong.deep, 1);
			expect(low.max[2]).toBeCloseTo(hooks.pegZ! + DROP.arm, 1);
			expect(low.min[2]).toBeGreaterThanOrEqual(hooks.pegZ! - 0.01);
		});

		it('drops onto the board, and can only come off lifted', () => {
			const hooks = binHooks(bin)!;
			const [piece] = builder.pegBin(bin);
			if (!piece.ok) throw new Error(piece.error);
			const solid = asSolid(piece.mesh);
			const board = boardFor([...hooks.columns.map((x) => [x, hooks.hookZ]), ...binProngs(bin).map((x) => [x, hooks.pegZ!])]);
			const hit = (dy: number, dz: number) => solid.translate([0, dy, dz]).intersect(board).volume();
			// As it hangs it's clear of the board (but for the facets of round ends that touch), its arms down on their slots' bottom edges.
			expect(hit(0, 0)).toBeLessThan(0.05);
			expect(hit(0, -0.3)).toBeGreaterThan(0.2);
			// Lifted by its tabs' drop, it goes straight on and off.
			const through = t + SKADIS.boardThickness + DROP.room + DROP.tab;
			for (let out = 0; out <= through; out += 0.5) expect(hit(-out, DROP.drop + 0.3)).toBeLessThan(0.05);
			// Pulled straight out, or tipped out from its top, its tabs are behind the board.
			expect(hit(-(DROP.room + 0.5), 0)).toBeGreaterThan(1);
			expect(hit(-(DROP.room + 0.5), DROP.drop / 2)).toBeGreaterThan(1);
		});

		it('builds with no prongs where it’s too short for them, and keeps its swing hooks where it’s clipped', () => {
			const [short] = builder.pegBin({ ...bin, height: 45 });
			expect(short.ok && short.mount.pegZ).toBe(null);
			const [clipped] = builder.pegBin(fitClip({ ...bin, clip: true }));
			if (!clipped.ok) throw new Error(clipped.error);
			expect(bounds(clipped.mesh).max[2]).toBeCloseTo(60 - 1 + SWING.up);
		});
	});

	describe('a clipped bin', () => {
		type Wasm = Awaited<ReturnType<typeof Module>>;
		/** A clipped bin as it hangs, built: its first hook's arm resting at (0, 0), its back on the board at y = 0. */
		function hungBin(wasm: Wasm, bin: PegBin) {
			const [piece] = builder.pegBin(bin);
			if (!piece.ok) throw new Error(piece.error);
			const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: piece.mesh.positions, triVerts: piece.mesh.indices }));
			return { m, hung: m.translate([-piece.mount.columns[0], -LOOK.plateThickness, -piece.mount.hookZ]), first: piece.mount.columns[0] };
		}
		/** The board as a bin hangs on it (the hung frame): its first hook's slot from (0, 0) up, the others on the lattice round it. */
		function board({ Manifold }: Wasm) {
			const slots: InstanceType<typeof Manifold>[] = [];
			for (let i = -6; i <= 10; i++) {
				for (let j = -5; j <= 2; j++) {
					if ((i + j) % 2) continue;
					slots.push(Manifold.cube([SKADIS.slotWidth, SKADIS.boardThickness + 2, SKADIS.slotHeight]).translate([20 * i - SKADIS.slotWidth / 2, -1, 20 * j]));
				}
			}
			return Manifold.cube([300, SKADIS.boardThickness, 200]).translate([-120, 0, -120]).subtract(Manifold.union(slots));
		}

		it('lines its sides up with the slots and grows tall enough for its tabs', () => {
			const extra = SKADIS.slotWidth - 2 * BIN_CLIP.tooth.side;
			expect(fitClip({ width: 120, depth: 60, height: 30, clip: true })).toMatchObject({ width: 120 + extra, height: BIN_CLIP_HEIGHT });
			expect(fitClip({ width: 60, depth: 60, height: 100, clip: true })).toMatchObject({ width: 80 + extra, height: 100 });
			// Already fitted, it stays put; unclipped, it's left alone.
			const fitted = fitClip({ width: 160, depth: 60, height: 80, clip: true });
			expect(fitClip(fitted)).toEqual(fitted);
			expect(fitClip({ width: 120, depth: 60, height: 60 })).toEqual({ width: 120, depth: 60, height: 60 });
			// Its outside faces are just in from the outer edges of the slots half a pitch past its end hooks.
			const hooks = binHooks(fitted)!;
			expect(fitted.width / 2).toBeCloseTo(hooks.columns[hooks.columns.length - 1] + SKADIS.pitch / 2 + SKADIS.slotWidth / 2 - BIN_CLIP.tooth.side);
		});

		it('stays fitted when it hangs, is resized, or is clipped where it hangs', () => {
			const h = binHolder({ width: 120, depth: 60, height: 60, clip: true }, 'b', { col: 2, row: 2 });
			expect(h.bin!.width).toBeCloseTo(124.6);
			expect(rehungBin(h, { width: 170 }).bin!.width).toBeCloseTo(164.6);
			expect(rehungBin(h, { height: 30 }).bin!.height).toBe(BIN_CLIP_HEIGHT);
			const wider = resizeBinTo({ width: 560, height: 560 }, { bin: h.bin!, slot: h.slot }, 'e', binRect(h.bin!, h.slot).x1 + 40, 0);
			expect(wider.bin.width).toBeCloseTo(164.6);
			const plain = binHolder({ width: 120, depth: 60, height: 30 }, 'b', { col: 2, row: 2 });
			expect(rehungBin(plain, { clip: true }).bin).toMatchObject({ clip: true, height: BIN_CLIP_HEIGHT });
		});

		it('pinches far enough to let go, its barbs catching well behind the board', () => {
			// Pinched in until the tooth meets the slot's inner edge, each barb is clear of the outer one.
			const { tooth, tab } = BIN_CLIP;
			const travel = SKADIS.slotWidth - tooth.side - tooth.width;
			expect(tooth.barb - tooth.side).toBeLessThan(travel - 0.2);
			expect(tooth.barb - tooth.side).toBeGreaterThanOrEqual(2);
			// Hooked: a pull on the bin draws the barbs out, not off.
			expect(tooth.hook).toBeGreaterThan(0.4);
			// A tooth is nearly as tall as its slot, and its tab as tall: a real catch, on a stout bar.
			const { z, top } = clipTooth(60);
			expect(top - z).toBeGreaterThan(SKADIS.slotHeight - 3);
			// Square underneath, its far corner still clears its slot's bottom edge as the bin swings on:
			// it turns about the top edge of the hooks' slot, a row up.
			const reach = SKADIS.boardThickness + tooth.reach + 0.4 + tooth.lead;
			const down = SKADIS.pitch / 2 + SKADIS.slotHeight - tooth.under;
			expect(Math.hypot(reach, down)).toBeLessThan(SKADIS.pitch / 2 + SKADIS.slotHeight - 0.2);
			expect(tab.thickness).toBeGreaterThan(PEG_BIN.wall);
			// The pinch bends the tab under 2% (a bar held at one end, pushed that far at the other).
			expect((3 * tab.thickness * (tooth.barb - tooth.side)) / (2 * tab.length ** 2)).toBeLessThan(0.02);
		});

		it('builds in one piece, hanging clear of the board with its barbs behind it, its tabs flush and free', async () => {
			const wasm = await Module();
			wasm.setup();
			const b = board(wasm);
			for (const width of [0, 120]) {
				const bin = fitClip({ width, depth: 55, height: 0, clip: true });
				const { m, hung, first } = hungBin(wasm, bin);
				expect(m.decompose().length).toBe(1);
				expect(hung.intersect(b).volume()).toBeLessThan(0.01);
				// It can't be lifted off: its hooks fill their slots and turn up behind the board.
				expect(hung.translate([0, 0, 1]).intersect(b).volume()).toBeGreaterThan(1);
				// Nor pulled off: the hooks' tabs and the barbs catch the board's back.
				expect(hung.translate([0, -1, 0]).intersect(b).volume()).toBeGreaterThan(1);
				// Flush: in front of the board, nothing stands out past its sides.
				const mid = -first;
				const onFront = hung.trimByPlane([0, -1, 0], 0).boundingBox();
				expect(onFront.min[0]).toBeGreaterThan(mid - bin.width / 2 - 0.01);
				expect(onFront.max[0]).toBeLessThan(mid + bin.width / 2 + 0.01);
				// Each tab is a bar along its wall: cut free above and below right to the bin's back, joined at its front.
				const { tab } = BIN_CLIP;
				const hookZ = binHooks(bin)!.hookZ;
				const tooth = clipTooth(bin.height);
				const [z0, z1] = [tooth.z - hookZ, tooth.top - hookZ];
				const solidAt = (x: number, y: number, z: number) => hung.slice(z).intersect(wasm.CrossSection.square([0.2, 0.2], true).translate([x, y])).area() > 0.01;
				for (const x of [mid - bin.width / 2 + 0.3, mid + bin.width / 2 - 0.3]) {
					expect(solidAt(x, -tab.length / 2, (z0 + z1) / 2)).toBe(true); // the tab
					expect(solidAt(x, -tab.length / 2, z1 + tab.slit / 2)).toBe(false); // the slit above
					expect(solidAt(x, -tab.length / 2, z0 - tab.slit / 2)).toBe(false); // the slit below
					expect(solidAt(x, -1.5, z1 + tab.slit / 2)).toBe(false); // open to the bin's back, but for a pin
					expect(solidAt(x, -tab.length - 2, (z0 + z1) / 2)).toBe(true); // the wall it's joined to
					expect(solidAt(x, -tab.length - 2, z1 + tab.slit / 2)).toBe(true);
				}
				// Behind the board, each barb's catch is most of the slot's height.
				const behind = hung.trimByPlane([0, 1, 0], SKADIS.boardThickness + 0.3).trimByPlane([1, 0, 0], mid + bin.width / 2 + 0.5).boundingBox();
				expect(behind.max[2] - behind.min[2]).toBeGreaterThan(8);
			}
		});
	});
});

describe('a bin for the pegboard', () => {
	/** A bin without its clip: any width goes. */
	const PLAIN_BIN: PegBin = { width: 120, depth: 60, height: 60 };

	it('starts clipped to the board, as wide as its slots make it', () => {
		const h = binHolder(PEG_BIN.start, 'b', { col: 2, row: 0 });
		expect(h.bin).toMatchObject({ clip: true, height: 60 });
		expect(h.bin!.width).toBeCloseTo(124.6);
	});

	it('hangs from its first hook, its hooks a pitch apart along its top and centred on it', () => {
		const h = binHolder(PLAIN_BIN, 'b', { col: 2, row: 0 });
		expect(h.boxes).toEqual([{ x0: -60, x1: 60, z0: 0, z1: 60 }]);
		// Its hooks' slots are just under its top.
		expect(h.hook).toEqual([-40, 60 - 1 - SKADIS.slotHeight]);
		// Where it is on the board matches where it's drawn.
		expect(binRect(h.bin!, h.slot)).toEqual(holderRect(h.front, h.hook, h.slot));
		const xs = h.front.flat().map(([x]) => x);
		const zs = h.front.flat().map(([, z]) => z);
		expect([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]).toEqual([-60, 60, 0, 60]);
	});

	it('resizes from its right a slot at a time, and its bottom 10 mm at a time, its left and top staying put', () => {
		const start = { bin: PLAIN_BIN, slot: { col: 2, row: 0 } };
		const was = binRect(start.bin, start.slot);
		const r = resizeBinTo({ width: 560, height: 560 }, start, 'se', was.x0 + 203, was.y0 + 118);
		expect(r.bin).toEqual({ ...start.bin, width: 200, height: 120 });
		const now = binRect(r.bin, r.slot);
		expect([now.x0, now.y0]).toEqual([was.x0, was.y0]);
		// Never narrower than its least: down a pitch to 80, not two to 40.
		expect(resizeBinTo({ width: 560, height: 560 }, start, 'e', was.x0, 0).bin.width).toBe(80);
	});

	it('keeps its hooks centred whatever its width, and its middle where it was', () => {
		const h = binHolder(PLAIN_BIN, 'b', { col: 8, row: 4 });
		const middle = (x: typeof h) => {
			const r = binRect(x.bin!, x.slot);
			return (r.x0 + r.x1) / 2;
		};
		for (const width of [60, 90, 120, 170, 250]) {
			const wider = rehungBin(h, { width });
			const hooks = binHooks(wider.bin!)!.columns;
			// Equal margins either side.
			expect(hooks[0] + width / 2).toBeCloseTo(width / 2 - hooks[hooks.length - 1]);
			expect(Math.abs(middle(wider) - middle(h))).toBeLessThanOrEqual(SKADIS.pitch / 2);
			expect((wider.slot.col + wider.slot.row) % 2).toBe(0);
			expect(binRect(wider.bin!, wider.slot)).toEqual(holderRect(wider.front, wider.hook, wider.slot));
		}
	});

	it('resizes from its left and top slot by slot, its other sides staying put', () => {
		const start = { bin: PLAIN_BIN, slot: { col: 6, row: 6 } };
		const was = binRect(start.bin, start.slot);
		const left = resizeBinTo({ width: 560, height: 560 }, start, 'w', was.x0 - 41, was.y0);
		const l = binRect(left.bin, left.slot);
		expect([l.x0, l.x1, l.y0, l.y1]).toEqual([was.x0 - 40, was.x1, was.y0, was.y1]);
		const up = resizeBinTo({ width: 560, height: 560 }, start, 'n', was.x0, was.y0 - 38);
		const u = binRect(up.bin, up.slot);
		expect([u.x0, u.x1, u.y0, u.y1]).toEqual([was.x0, was.x1, was.y0 - 40, was.y1]);
	});

	it('lays out a rack’s slots a spacing apart, wider apart if too little bar would be left between', () => {
		const { holes, width, depth } = rackLayout({ holes: [6, 6, 40], spacing: 30 });
		expect(holes[1].x - holes[0].x).toBe(30);
		expect(holes[2].x - holes[1].x).toBeCloseTo((holes[1].d + holes[2].d) / 2 + 2 * TOOL_RACK.wall);
		// Each slot takes its shaft and a little; the seats are in a line, clear of the back.
		expect(holes.map((h) => h.d)).toEqual([6, 6, 40].map((d) => d + TOOL_RACK.clearance));
		expect(new Set(holes.map((h) => h.y)).size).toBe(1);
		expect(-holes[2].y - holes[2].d / 2).toBeGreaterThanOrEqual(TOOL_RACK.back + TOOL_RACK.shaftRoom - 1e-9);
		expect(depth).toBeCloseTo(-holes[2].y + holes[2].d / 2 + TOOL_RACK.wall);
		expect(width).toBeCloseTo(holes[2].x + holes[2].d / 2 - (holes[0].x - holes[0].d / 2) + 2 * TOOL_RACK.end);
		// Wider spacing is for wider handles: they stand clear of the board.
		const wide = rackLayout({ holes: [6, 6], spacing: 60 });
		expect(-wide.holes[0].y).toBeCloseTo(TOOL_RACK.handleRoom + (60 - TOOL_RACK.between) / 2);
		const r = rackHolder({ holes: [6], spacing: 30 }, 'r', { col: 0, row: 0 });
		// A lone slot still gets a back wide enough for two hooks.
		expect(r.boxes[0].x1 - r.boxes[0].x0).toBeGreaterThanOrEqual(60);
		expect(rackHooks(r.rack!)!.columns).toHaveLength(2);
	});

	it('gives a rack a low back, as tall as its hooks, and hangs it by the first of them', () => {
		const [outline] = rackFront(TOOL_RACK.start);
		const { width } = rackLayout(TOOL_RACK.start);
		const xs = outline.map(([x]) => x);
		const zs = outline.map(([, z]) => z);
		expect([Math.min(...xs), Math.max(...xs)]).toEqual([-width / 2, width / 2]);
		expect([Math.min(...zs), Math.max(...zs)]).toEqual([0, SKADIS.slotHeight + SWING.up]);
		const r = rackHolder(TOOL_RACK.start, 'r', { col: 2, row: 2 });
		const hooks = rackHooks(TOOL_RACK.start)!;
		expect(r.hook).toEqual([hooks.columns[0], 0]);
		// One saved with the old tall back is laid out again as it's built now, in its slot.
		const old = { ...r, name: 'Drivers', hook: [-60, 38] as Vec2, plateHeight: 56, front: [] };
		const project = { pegboards: [{ holders: [old] }] } as unknown as Parameters<typeof relayRacks>[0];
		relayRacks(project);
		expect(project.pegboards![0].holders[0]).toEqual({ ...r, name: 'Drivers' });
	});

	it('names bins and traced holders apart', () => {
		const bin = binHolder(PEG_BIN.start, 'b', { col: 0, row: 0 });
		const traced = { ...bin, id: 't', bin: undefined };
		const second = { ...bin, id: 'c' };
		const all = [bin, traced, second];
		expect(all.map((h) => holderName(all, h))).toEqual(['Bin 1', 'Holder 1', 'Bin 2']);
		const rack = rackHolder(TOOL_RACK.start, 'r', { col: 0, row: 0 });
		expect(holderName([...all, rack], rack)).toBe('Rack 1');
	});
});

describe('a holder hung on a board, in 3D', () => {
	it('puts its hook’s arm on the bottom edge of its slot', async () => {
		const { hungAt } = await import('./holder-meshes');
		const holder = { slot: { col: 4, row: 2 }, hook: [12, 50] as Vec2 } as Parameters<typeof hungAt>[0];
		const at = hungAt(holder, 560);
		const [sx, sy] = slotCentre(holder.slot);
		// The hook, in the board's frame (z up from its bottom edge).
		expect(at.x + holder.hook[0]).toBeCloseTo(sx);
		expect(at.z + holder.hook[1]).toBeCloseTo(560 - sy - SKADIS.slotHeight / 2);
	});
});

describe('a single hook', () => {
	let builder: ReturnType<typeof createPegboardBuilder>;
	let wasm: Awaited<ReturnType<typeof Module>>;
	beforeAll(async () => {
		wasm = await Module();
		wasm.setup();
		builder = createPegboardBuilder(wasm);
	});
	const face = LOOK.plateThickness;

	it('turns in a slot across its flats, and clicks past its edges across its corners', () => {
		expect(HANGER.neck).toBeLessThan(SKADIS.slotWidth);
		expect(neckCorners()).toBeGreaterThan(SKADIS.slotWidth);
		expect(neckCorners()).toBeLessThan(SKADIS.slotWidth + 0.4);
		// Its tongue goes in upright through the slot, and once turned spans it either side.
		expect(HANGER.tongue.length).toBeLessThan(SKADIS.slotHeight);
		expect(HANGER.tongue.height).toBeLessThan(SKADIS.slotWidth);
		expect(HANGER.tongue.length).toBeGreaterThan(SKADIS.slotWidth + 6);
	});

	it('builds the peg off the board, square, and its lock behind the board', () => {
		const [piece] = builder.hanger({ reach: 35 });
		expect(piece.ok).toBe(true);
		if (!piece.ok) return;
		const { min, max } = bounds(piece.mesh);
		expect([max[0] - min[0], max[2] - min[2]].map((v) => Math.round(v * 100) / 100)).toEqual([TILE.end, TILE.end]);
		expect(min[2]).toBeCloseTo(0, 2);
		expect(piece.mount.hookZ).toBeCloseTo(TILE.end / 2 - HANGER.neck / 2);
		// Behind the board, only the tongue: as thick as it is, just clear of the board's back.
		const { tongue } = lockDepths(face);
		expect(max[1]).toBeCloseTo(tongue[1], 3);
		const behind = [] as number[][];
		const { positions: q } = piece.mesh;
		for (let i = 0; i < q.length; i += 3) if (q[i + 1] > tongue[0] + 1e-3) behind.push([q[i], q[i + 2]]);
		expect(Math.max(...behind.map(([x]) => Math.abs(x)))).toBeCloseTo(HANGER.tongue.length / 2, 1);
		expect(Math.max(...behind.map(([, z]) => Math.abs(z - hangerAxis())))).toBeCloseTo(HANGER.tongue.height / 2, 1);
		const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: piece.mesh.positions, triVerts: piece.mesh.indices }));
		expect([m.status(), m.decompose().length]).toEqual(['NoError', 1]);
	});

	it('is tight once turned: thin lines on its foot’s back go in the slot with the tongue, then ride up onto the board', () => {
		const { grip, play, tongue } = HANGER;
		const [far, near, wide] = [grip.out + grip.length / 2 + grip.slope, grip.out - grip.length / 2 - grip.slope, grip.width + 2 * grip.slope];
		// In line with the tongue and no further out than it, so they're in the slot as it goes in; narrower than the slot.
		expect(far).toBeLessThan(tongue.length / 2);
		expect(wide).toBeLessThan(SKADIS.slotWidth);
		// Once turned they're on the board's face, clear of the slot, under the foot.
		expect(near).toBeGreaterThan(SKADIS.slotWidth / 2);
		expect(far).toBeLessThan(TILE.foot / 2);
		// Lines: longer than wide, and thin.
		expect(grip.length).toBeGreaterThan(3 * grip.width);
		expect(grip.width).toBeLessThan(1);
		// It goes in with room; what's left between them and the tongue, once turned, is the board alone.
		expect(play).toBeGreaterThanOrEqual(0.4);
		expect(play - grip.high).toBeCloseTo(0);
		const [piece] = builder.hanger({ reach: 35 });
		if (!piece.ok) throw new Error(piece.error);
		// Standing out of the foot's back, beside the neck: their tops, and nothing else.
		const { positions: q } = piece.mesh;
		const tops = [] as number[][];
		for (let i = 0; i < q.length; i += 3) if (q[i + 1] > face + 0.05 && q[i + 1] < face + grip.high + 0.05 && Math.abs(q[i]) > HANGER.neck / 2 + 0.1) tops.push([q[i], q[i + 1], q[i + 2]]);
		expect(Math.max(...tops.map(([x]) => Math.abs(x)))).toBeCloseTo(grip.out + grip.length / 2, 1);
		expect(Math.min(...tops.map(([x]) => Math.abs(x)))).toBeCloseTo(grip.out - grip.length / 2, 1);
		expect(Math.max(...tops.map(([, y]) => y))).toBeCloseTo(face + grip.high, 2);
		expect(Math.max(...tops.map(([, , z]) => Math.abs(z - hangerAxis())))).toBeCloseTo(grip.width / 2, 1);
	});

	it('has a plain face, flat to print on, and is no shorter than its flare and tile need', () => {
		const [piece] = builder.hanger({ reach: 35 });
		if (!piece.ok) throw new Error(piece.error);
		// Its tile's face is its reach out from the board, and nothing stands past it.
		const out = face - 35;
		expect(bounds(piece.mesh).min[1]).toBeCloseTo(out, 3);
		const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: piece.mesh.positions, triVerts: piece.mesh.indices }));
		const flat = m.trimByPlane([0, -1, 0], -(out + 0.01)).boundingBox();
		expect(flat.max[0] - flat.min[0]).toBeCloseTo(TILE.end - 2 * TILE.edge, 1);
		expect(flat.max[2] - flat.min[2]).toBeCloseTo(TILE.end - 2 * TILE.edge, 1);
		expect(HANGER.tongue.length).toBeGreaterThan(HANGER.tongue.height);
		// Too short to hold its flare and tile, it's as long as they need.
		expect(HANGER.reach.min).toBe(Math.ceil(TILE_REACH));
		expect(hangerHolder({ reach: 15 }, 'h', { col: 0, row: 0 }).hanger).toEqual({ reach: HANGER.reach.min });
		// One saved when hooks were round is laid out again as it's built now, in its slot.
		const now = hangerHolder({ reach: 35 }, 'h', { col: 4, row: 2 });
		const old = { ...now, hook: [0, 14.7] as Vec2, plateHeight: 34, front: [], hanger: { reach: 35, shape: 'square' } };
		const project = { pegboards: [{ holders: [old] }] } as unknown as Parameters<typeof relayHooks>[0];
		relayHooks(project);
		expect(project.pegboards![0].holders[0]).toEqual(now);
	});

	it('hangs by its neck, resting on the slot’s bottom edge', () => {
		const h = hangerHolder({ reach: 35 }, 'h', { col: 0, row: 0 });
		const points = holderHooks(h);
		expect(points).toEqual([[0, hangerAxis() - HANGER.neck / 2]]);
		expect(h.hook).toEqual(points[0]);
	});
});

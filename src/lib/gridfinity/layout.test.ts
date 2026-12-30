import { describe, expect, it } from 'vitest';
import { createBin } from './factory';
import { autoFillRects, binBases, binHeight, bodyCornerRadius, bodyHeight, canPlace, maxCornerRadius, maxUnitsAt, computeGrid, findFreeSpot, isWholeUnits, outOfBoundsBins, rectFromCells, seats, stackOn, canShift, stackRise, heightHeld, widenToSeats, topFills, cutoutLabelRow, labelInlaid } from './layout';

describe('computeGrid', () => {
	it('fits whole cells and centres the leftover', () => {
		const g = computeGrid({ width: 400, depth: 300, height: 60 });
		expect(g.cols).toBe(9); // 9 × 42 = 378
		expect(g.rows).toBe(7); // 7 × 42 = 294
		expect(g.offsetX).toBeCloseTo(11);
		expect(g.offsetY).toBeCloseTo(3);
		expect(g.maxHeightUnits).toBe(8);
	});

	it('leaves less room for bins over a magnet baseplate, whose floor they stand on', () => {
		// 63 mm takes nine units on the drawer's own floor, and eight on a plate 3 mm up.
		expect(computeGrid({ width: 400, depth: 300, height: 63 }).maxHeightUnits).toBe(9);
		expect(computeGrid({ width: 400, depth: 300, height: 63, magnets: true }).maxHeightUnits).toBe(8);
		const drawer = { width: 400, depth: 300, height: 63, magnets: true };
		const tall = createBin({ x: 0, y: 0, w: 1, d: 1 }, 9);
		expect(outOfBoundsBins({ drawer, baseplate: true, bins: [tall] }, computeGrid(drawer))).toEqual([tall]);
		expect(outOfBoundsBins({ drawer: { ...drawer, magnets: false }, baseplate: true, bins: [tall] }, computeGrid(drawer))).toEqual([]);
	});

	it('fills the drawer to its walls', () => {
		// 84 mm is exactly 2 cells: the plate is made at the size typed, with no gap
		expect(computeGrid({ width: 84, depth: 83.9, height: 7 }).cols).toBe(2);
		expect(computeGrid({ width: 84, depth: 83.9, height: 7 }).rows).toBe(1);
	});

	it('keeps its padding clear round the grid, still centred', () => {
		// 400 × 300 with 15 mm all round: 370 × 270 left, so 8 × 6 cells, centred.
		const g = computeGrid({ width: 400, depth: 300, height: 60, padding: 15 });
		expect(g.cols).toBe(8);
		expect(g.rows).toBe(6);
		expect(g.offsetX).toBeCloseTo((400 - 8 * 42) / 2);
		expect(g.offsetY).toBeCloseTo((300 - 6 * 42) / 2);
		// Padding smaller than the leftover already there changes nothing.
		expect(computeGrid({ width: 400, depth: 300, height: 60, padding: 2 })).toEqual(computeGrid({ width: 400, depth: 300, height: 60 }));
	});

	it('handles drawers smaller than one cell', () => {
		const g = computeGrid({ width: 30, depth: 30, height: 5 });
		expect(g).toMatchObject({ cols: 0, rows: 0, maxHeightUnits: 0 });
	});
});

describe('placement', () => {
	const grid = computeGrid({ width: 400, depth: 300, height: 60 });
	const bins = [createBin({ x: 0, y: 0, w: 2, d: 2 }, 3)];

	it('rejects overlaps and out-of-bounds rects', () => {
		expect(canPlace(bins, { x: 1, y: 1, w: 1, d: 1 }, grid)).toBe(false);
		expect(canPlace(bins, { x: 2, y: 0, w: 1, d: 1 }, grid)).toBe(true);
		expect(canPlace(bins, { x: 8, y: 0, w: 2, d: 1 }, grid)).toBe(false);
	});

	it('ignores the bin being moved', () => {
		expect(canPlace(bins, { x: 1, y: 1, w: 2, d: 2 }, grid, bins[0].id)).toBe(true);
	});

	it('normalises dragged corners', () => {
		expect(rectFromCells({ x: 3, y: 4 }, { x: 1, y: 2 })).toEqual({ x: 1, y: 2, w: 3, d: 3 });
	});

	it('finds the first free spot', () => {
		expect(findFreeSpot(bins, 2, 2, grid)).toEqual({ x: 2, y: 0, w: 2, d: 2 });
	});
});

describe('autoFillRects', () => {
	it('fills every empty cell exactly once', () => {
		const grid = computeGrid({ width: 220, depth: 180, height: 50 }); // 5 × 4
		const bins = [createBin({ x: 0, y: 0, w: 1, d: 1 }, 3)];
		const rects = autoFillRects(bins, grid, [[2, 2]]);
		const area = rects.reduce((s, r) => s + r.w * r.d, 0);
		expect(area).toBe(grid.cols * grid.rows - 1);
		for (const r of rects) expect(canPlace(bins, r, grid)).toBe(true);
	});
});

describe('bin heights', () => {
	it('reads custom heights cleanly and tells them from whole units', () => {
		const custom = { ...createBin({ x: 0, y: 0, w: 1, d: 1 }, 30 / 7) };
		expect(bodyHeight(custom)).toBe(30);
		expect(isWholeUnits(custom)).toBe(false);
		expect(isWholeUnits(createBin({ x: 0, y: 0, w: 1, d: 1 }, 3))).toBe(true);
	});

	it('counts the lip when checking a bin fits under the drawer', () => {
		const drawer = { width: 400, depth: 300, height: 60 };
		const grid = computeGrid(drawer);
		const flat = createBin({ x: 0, y: 0, w: 1, d: 1 }, 58 / 7);
		const lipped = { ...createBin({ x: 1, y: 0, w: 1, d: 1 }, 8), lip: true };
		expect(binHeight(lipped)).toBeCloseTo(60.4);
		expect(outOfBoundsBins({ drawer, baseplate: true, bins: [flat, lipped] }, grid).map((b) => b.id)).toEqual([lipped.id]);
	});
});

describe('stacking', () => {
	const drawer = { width: 300, depth: 200, height: 90 };
	const grid = computeGrid(drawer);
	const at = (x: number, y: number, w: number, d: number, units: number, more = {}) => ({ ...createBin({ x, y, w, d }, units), ...more });
	// The floor: a lipped 2×2 (42 mm), two lipped 1×1s (21 mm) side by side, and a 1×1 without a lip.
	const floor = [at(0, 0, 2, 2, 6, { lip: true }), at(2, 0, 1, 1, 3, { lip: true }), at(3, 0, 1, 1, 3, { lip: true }), at(4, 0, 1, 1, 3)];

	it('stands a bin on the lipped tops under it', () => {
		const onBig = at(1, 1, 1, 1, 4, { layer: 2 });
		const spanning = at(2, 0, 2, 1, 3, { layer: 2 });
		const bases = binBases([...floor, onBig, spanning]);
		expect(bases.get(floor[0].id)).toBe(0);
		expect(bases.get(onBig.id)).toBe(42);
		// Across two bins the same height.
		expect(bases.get(spanning.id)).toBe(21);
		// And a third layer on a lipped second one.
		const lippedTop = { ...onBig, lip: true };
		const third = at(1, 1, 1, 1, 2, { layer: 3 });
		expect(binBases([...floor, lippedTop, third]).get(third.id)).toBe(42 + 28);
	});

	it('needs a lip under every cell, all at one height', () => {
		const layer = 2;
		expect(canPlace(floor, { x: 0, y: 0, w: 2, d: 2 }, grid, undefined, layer)).toBe(true);
		// Over the edge of the 2×2, onto the floor; onto a bin without a lip; across tops at 42 and 21 mm.
		expect(canPlace(floor, { x: 1, y: 1, w: 1, d: 2 }, grid, undefined, layer)).toBe(false);
		expect(canPlace(floor, { x: 4, y: 0, w: 1, d: 1 }, grid, undefined, layer)).toBe(false);
		expect(canPlace(floor, { x: 1, y: 0, w: 2, d: 1 }, grid, undefined, layer)).toBe(false);
		// Bins on one layer can't overlap; on different layers they do.
		const taken = [...floor, at(0, 0, 2, 1, 3, { layer: 2 })];
		expect(canPlace(taken, { x: 0, y: 0, w: 2, d: 1 }, grid, undefined, layer)).toBe(false);
		expect(canPlace(taken, { x: 0, y: 1, w: 2, d: 1 }, grid, undefined, layer)).toBe(true);
		expect(findFreeSpot(taken, 2, 1, grid, layer)).toEqual({ x: 2, y: 0, w: 2, d: 1 });
		// The lip only holds a bin at its sides: one narrower than what it stands on would slide.
		expect(canPlace(floor, { x: 0, y: 0, w: 1, d: 2 }, grid, undefined, layer)).toBe(false);
		expect(canPlace(floor, { x: 0, y: 0, w: 2, d: 1 }, grid, undefined, layer)).toBe(true);
	});

	it('lists the cells a layer can stand on', () => {
		expect([...seats(floor, 2).keys()].sort()).toEqual(['0,0', '0,1', '1,0', '1,1', '2,0', '3,0']);
		expect(seats(floor, 2).get('2,0')).toBe(21);
	});

	it('fills each top there is to stand on', () => {
		const rects = topFills(floor, grid, 2);
		expect(rects).toEqual([{ x: 0, y: 0, w: 2, d: 2 }, { x: 2, y: 0, w: 1, d: 1 }, { x: 3, y: 0, w: 1, d: 1 }]);
	});

	it('flags stacked bins with nothing to stand on, or too tall for the drawer', () => {
		const floating = at(4, 0, 1, 1, 3, { layer: 2 });
		const tall = at(0, 0, 1, 1, 7, { layer: 2 }); // 42 + 49 mm in a 90 mm drawer
		const fine = at(1, 0, 1, 1, 6, { layer: 2 });
		const bad = outOfBoundsBins({ drawer, baseplate: true, bins: [...floor, floating, tall, fine] }, grid).map((b) => b.id);
		expect(bad).toEqual([floating.id, tall.id]);
		expect(maxUnitsAt(drawer, 42, false)).toBe(6);
	});

	it('widens a drawn bin to what it stands on', () => {
		expect(widenToSeats(floor, { x: 1, y: 1, w: 1, d: 1 }, 2)).toEqual({ x: 0, y: 1, w: 2, d: 1 });
		expect(widenToSeats(floor, { x: 2, y: 0, w: 1, d: 1 }, 2)).toEqual({ x: 2, y: 0, w: 1, d: 1 });
		expect(widenToSeats(floor, { x: 1, y: 1, w: 1, d: 1 }, 1)).toEqual({ x: 1, y: 1, w: 1, d: 1 });
	});

	it('fills the free rows of a top, as wide as it', () => {
		const back = at(0, 0, 2, 1, 3, { layer: 2 });
		expect(topFills([...floor, back], grid, 2, floor[0])).toEqual([{ x: 0, y: 1, w: 2, d: 1 }]);
	});

	it('finds everything stacked on a bin, however high', () => {
		const mid = at(0, 0, 1, 1, 2, { layer: 2, lip: true });
		const top = at(0, 0, 1, 1, 2, { layer: 3 });
		const spanning = at(2, 0, 2, 1, 3, { layer: 2 });
		const bins = [...floor, mid, top, spanning];
		expect(stackOn(bins, floor[0]).map((b) => b.id)).toEqual([mid.id, top.id]);
		expect(stackOn(bins, floor[1]).map((b) => b.id)).toEqual([spanning.id]);
		expect(stackOn(bins, floor[3])).toEqual([]);
	});

	it('moves a bin with its stack only where all of it can stand', () => {
		const onBig = at(0, 0, 1, 1, 2, { layer: 2 });
		const bins = [floor[0], onBig];
		const ids = new Set([floor[0].id, onBig.id]);
		expect(canShift(bins, ids, 2, 1, grid)).toBe(true);
		expect(canShift(bins, ids, 6, 0, grid)).toBe(false); // off the grid
		// A bin spanning two can't go with just one of them.
		const spanning = at(2, 0, 2, 1, 3, { layer: 2 });
		expect(canShift([...floor, spanning], new Set([floor[1].id, spanning.id]), 0, 1, grid)).toBe(false);
	});

	it("measures how far a stack rises, and holds a bin's height when its stack spans a neighbour", () => {
		const onBig = at(0, 0, 1, 1, 2, { layer: 2, lip: true }); // 14 mm and a lip on top
		expect(stackRise([...floor, onBig], floor[0])).toBeCloseTo(14 + 4.4);
		expect(stackRise(floor, floor[0])).toBe(0);
		const spanning = at(2, 0, 2, 1, 3, { layer: 2 });
		expect(heightHeld([...floor, spanning], floor[1])).toBe(true);
		expect(heightHeld([...floor, onBig], floor[0])).toBe(false);
	});
});

describe('corner radius', () => {
	it('goes up to half the shorter side, less with magnets', () => {
		const bin = createBin({ x: 0, y: 0, w: 1, d: 2 }, 3);
		expect(maxCornerRadius(bin)).toBeCloseTo(20.75);
		expect(maxCornerRadius({ ...bin, magnets: true })).toBe(16.5);
	});

	it('rounds solid bins in proportion to their size, up to 24 mm', () => {
		const solid = (w: number, d: number) => ({ ...createBin({ x: 0, y: 0, w, d }, 3), style: 'solid' as const });
		expect(bodyCornerRadius(solid(1, 1), 'rounded')).toBeCloseTo(41.5 / 4);
		expect(bodyCornerRadius(solid(2, 3), 'rounded')).toBeCloseTo(83.5 / 4);
		expect(bodyCornerRadius(solid(4, 4), 'rounded')).toBe(24);
		// Hollow bins round half as much; lipped bins and default drawers keep the standard corner.
		expect(bodyCornerRadius(createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), 'rounded')).toBeCloseTo(83.5 / 8);
		expect(bodyCornerRadius(createBin({ x: 0, y: 0, w: 4, d: 4 }, 3), 'rounded')).toBe(12);
		expect(bodyCornerRadius({ ...solid(2, 2), lip: true }, 'rounded')).toBe(3.75);
		expect(bodyCornerRadius(solid(2, 2), 'default')).toBe(3.75);
	});
});

describe('cutout labels', () => {
	// Letters 0.6 of their height wide.
	const width = (name: string, cap: number) => name.length * cap * 0.6;
	const rect = { shape: 'rect' as const, width: 60, height: 20, cornerRadius: 2 };

	it('reads along the longer side, as big as a bin label when there is room', () => {
		expect(cutoutLabelRow({ ...rect, label: 'M6' }, width)).toMatchObject({ cap: 5, upright: false });
		expect(cutoutLabelRow({ ...rect, width: 20, height: 60, label: 'M6' }, width)).toMatchObject({ upright: true });
		expect(cutoutLabelRow({ ...rect, label: '  ' }, width)).toBeNull();
	});

	it('shrinks to fit, keeps clear of rounded ends, and gives up when it cannot', () => {
		const long = cutoutLabelRow({ ...rect, label: 'ABCDEFGHIJKLMNOPQRS' }, width)!;
		expect(long.cap).toBeLessThan(5);
		expect(long.width).toBeLessThanOrEqual(60 - 4);
		// A stadium's round ends leave less room along the middle than a square-cornered pocket.
		const stadium = cutoutLabelRow({ ...rect, cornerRadius: 10, label: 'ABCDEFGHIJKLMNOPQRS' }, width);
		const square = cutoutLabelRow({ ...rect, label: 'ABCDEFGHIJKLMNOPQRS' }, width)!;
		expect(stadium === null || stadium.cap < square.cap).toBe(true);
		expect(cutoutLabelRow({ shape: 'circle', width: 10, height: 0, cornerRadius: 0, label: 'A LONG NAME' }, width)).toBeNull();
	});

	it('prints in two filaments when a pocket name is coloured, in a solid bin', () => {
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), style: 'solid' as const };
		const c = { id: 'c', ...rect, x: 40, y: 40, depth: 10, rotation: 0, label: 'M6' };
		expect(labelInlaid({ ...bin, cutouts: [c] })).toBe(false);
		expect(labelInlaid({ ...bin, cutouts: [{ ...c, twoColourLabel: true }] })).toBe(true);
		expect(labelInlaid({ ...bin, style: 'hollow', cutouts: [{ ...c, twoColourLabel: true }] })).toBe(false);
	});
});

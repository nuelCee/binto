import { describe, expect, it } from 'vitest';
import { createBin, createCutout } from './factory';
import { CUTOUT_MARGIN, cutoutBox, findCutoutSpot, snapBox, spacingGuides, readGrid, tidyBoxes, tidyInArea, type Box } from './snap';
import type { Cutout } from './types';

const bin = { w: 84, d: 126 }; // a 2×3 bin
const box = (x0: number, y0: number, w: number, h: number): Box => ({ x0, y0, x1: x0 + w, y1: y0 + h });

describe('snapBox', () => {
	it('snaps to the bin centre and shows a centre line', () => {
		// 20 wide, centre at 40.5: 1.5 mm from the 42 mm centre line.
		const r = snapBox(box(30.5, 10, 20, 10), [], bin, 2);
		expect(r.dx).toBeCloseTo(1.5);
		expect(r.guides).toContainEqual({ type: 'line', axis: 'x', at: 42, from: 0, to: 126 });
	});

	it('does nothing beyond the threshold', () => {
		const r = snapBox(box(20, 30, 20, 10), [], bin, 2);
		expect(r).toEqual({ dx: 0, dy: 0, guides: [] });
	});

	it('aligns edges with another cutout', () => {
		const other = box(10, 60, 20, 30);
		const r = snapBox(box(51, 61.2, 20, 10), [other], bin, 2);
		expect(r.dy).toBeCloseTo(-1.2); // top edges line up at y = 60
		expect(r.guides.some((g) => g.type === 'line' && g.axis === 'y' && Math.abs(g.at - 60) < 1e-9)).toBe(true);
	});

	it('centres between a neighbour and the wall, showing two equal gaps', () => {
		// Neighbour spans 4..24; the free space 24..84 is 60 wide; a 20-wide box centres at 44..64.
		const other = box(4, 40, 20, 20);
		const r = snapBox(box(45, 40, 20, 20), [other], { w: 84, d: 200 }, 2);
		expect(r.dx).toBeCloseTo(-1);
		const gap = r.guides.find((g) => g.type === 'gap' && g.axis === 'x');
		expect(gap).toMatchObject({ size: 20 });
	});

	it('repeats an existing gap to space cutouts evenly', () => {
		// A at 10..30, B at 40..60 (gap 10). Dragging C near 70 should snap to 70..90.
		const a = box(10, 20, 20, 20);
		const b = box(40, 20, 20, 20);
		const r = snapBox(box(71.3, 20, 20, 20), [a, b], { w: 200, d: 100 }, 2);
		expect(r.dx).toBeCloseTo(-1.3);
		const gap = r.guides.find((g) => g.type === 'gap');
		expect(gap).toMatchObject({ axis: 'x', size: 10 });
	});
});

describe('drawers on the canvas', () => {
	// Two drawers side by side, 400 × 300 and 300 × 200.
	const left = box(0, 0, 400, 300);

	it("lines up a drawer's top with its neighbour, with no centre line to pull it", () => {
		const r = snapBox(box(450, 4, 300, 200), [left], null, 6);
		expect(r.dy).toBe(-4);
		expect(r.guides).toContainEqual({ type: 'line', axis: 'y', at: 0, from: 0, to: 750 });
		expect(r.guides.every((g) => g.type !== 'line' || g.axis !== 'x')).toBe(true);
	});

	it('repeats the gap between two drawers for a third', () => {
		const mid = box(440, 0, 300, 200); // 40 mm from the first
		const r = snapBox(box(783, 0, 200, 200), [left, mid], null, 6);
		expect(r.dx).toBe(-3); // 740 + 40
		expect(r.guides.find((g) => g.type === 'gap')).toMatchObject({ axis: 'x', size: 40 });
	});

	it('measures the space to the nearest drawer on each side it faces', () => {
		const right = box(800, 50, 200, 100);
		const below = box(450, 400, 300, 100);
		const far = box(2000, 0, 100, 100); // beyond `right`, so not the nearest
		const g = spacingGuides(box(450, 0, 300, 200), [left, right, below, far]);
		expect(g).toHaveLength(3);
		expect(g).toContainEqual({ type: 'gap', axis: 'x', size: 50, segments: [{ from: 400, to: 450, at: 100 }] });
		expect(g).toContainEqual({ type: 'gap', axis: 'x', size: 50, segments: [{ from: 750, to: 800, at: 100 }] });
		expect(g).toContainEqual({ type: 'gap', axis: 'y', size: 200, segments: [{ from: 200, to: 400, at: 600 }] });
	});
});

describe('cutoutBox', () => {
	const base: Cutout = {
		id: 'c', shape: 'rect', x: 50, y: 40, width: 20, height: 10, cornerRadius: 0, depth: 5, rotation: 0
	};

	it('accounts for rotation', () => {
		const b = cutoutBox({ ...base, rotation: 90 });
		expect(b.x1 - b.x0).toBeCloseTo(10);
		expect(b.y1 - b.y0).toBeCloseTo(20);
	});

	it('includes clearance for traced outlines', () => {
		const b = cutoutBox({ ...base, shape: 'outline', outline: [[[-10, -5], [10, -5], [10, 5], [-10, 5]]], clearance: 1 });
		expect(b).toEqual({ x0: 39, y0: 34, x1: 61, y1: 46 });
	});
});

describe('findCutoutSpot', () => {
	const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 1 }, 6), style: 'solid' as const };

	it('starts in the middle of an empty bin', () => {
		expect(findCutoutSpot(bin, 20, 20)).toEqual({ x: 42, y: 21 });
	});

	it('goes beside existing cutouts, or nowhere in a full bin', () => {
		const first = { ...createCutout(bin, 'rect'), x: 21, y: 21, width: 30, height: 30 };
		const spot = findCutoutSpot({ ...bin, cutouts: [first] }, 20, 20)!;
		expect(spot.x - 10).toBeGreaterThanOrEqual(36 + CUTOUT_MARGIN);
		const big = { ...first, x: 42, width: 74, height: 30 };
		expect(findCutoutSpot({ ...bin, cutouts: [big] }, 10, 10)).toBeNull();
	});
});

describe('tidy up', () => {
	const box = (x: number, y: number, w = 10, h = 10): Box => ({ x0: x, y0: y, x1: x + w, y1: y + h });
	const moved = (boxes: Box[]) => tidyBoxes(boxes).map(({ dx, dy }, i) => box(boxes[i].x0 + dx, boxes[i].y0 + dy, boxes[i].x1 - boxes[i].x0, boxes[i].y1 - boxes[i].y0));

	it('lines a rough row up, evenly spaced by its average gap, from where it started', () => {
		const out = moved([box(0, 0), box(14, 3), box(32, -2)]);
		expect(out.map((b) => b.y0)).toEqual([-2, -2, -2]);
		// Gaps of 4 and 8 become 6 each.
		expect(out.map((b) => b.x0)).toEqual([0, 16, 32]);
	});

	it('puts a rough grid in neat rows and columns, each box centred in its cell', () => {
		const out = moved([box(0, 0), box(22, 1, 14, 6), box(1, 19), box(21, 21)]);
		// Columns 10 and 14 wide, 10 apart (as the columns were); rows 10 tall, 9 apart.
		expect(out[0]).toEqual(box(0, 0));
		expect(out[1]).toEqual(box(20, 2, 14, 6));
		expect(out[2]).toEqual(box(0, 19));
		expect(out[3]).toEqual(box(22, 19));
	});

	it('keeps at least a little space between boxes that overlapped', () => {
		const out = moved([box(0, 0), box(5, 0)]);
		expect(out[1].x0 - out[0].x1).toBe(2);
	});

	it('counts along each row when its columns can’t be read from where they are', () => {
		// The second row is shifted half a column: both its boxes would fall in one column.
		const out = moved([box(0, 0), box(15, 0), box(30, 0), box(6, 20), box(14, 20)]);
		expect(out[3].x0).toBe(out[0].x0);
		expect(out[4].x0).toBe(out[1].x0);
		expect(new Set(out.map((b) => b.y0)).size).toBe(2);
	});

	it('spaces them evenly across a bin, the gaps between them the same as to its sides', () => {
		const area = box(0, 0, 100, 60);
		const boxes = [box(5, 5), box(40, 8, 20, 10), box(70, 3), box(8, 40), box(42, 38), box(75, 41)];
		const out = tidyInArea(boxes, area).map(({ dx, dy }, i) => box(boxes[i].x0 + dx, boxes[i].y0 + dy, boxes[i].x1 - boxes[i].x0, boxes[i].y1 - boxes[i].y0));
		// Columns 10, 20 and 10 wide in 100: four gaps of 15. Rows 10 tall in 60: three of 40/3.
		expect(out.map((b) => b.x0).slice(0, 3)).toEqual([15, 40, 75]);
		expect(out[0].y0).toBeCloseTo(40 / 3);
		expect(out[3].y0).toBeCloseTo(40 / 3 + 10 + 40 / 3);
		expect(readGrid(out).gaps.x).toBeCloseTo(15);
	});

	it('spaces them as asked, in the middle of the bin', () => {
		const boxes = [box(5, 5), box(40, 5), box(70, 5)];
		const out = tidyInArea(boxes, box(0, 0, 100, 60), { x: 4 }).map(({ dx, dy }, i) => boxes[i].x0 + dx);
		// 3 × 10 + 2 × 4 = 38 wide, centred in 100.
		expect(out).toEqual([31, 45, 59]);
		const g = readGrid(boxes);
		expect([g.widths.length, g.heights.length]).toEqual([3, 1]);
	});
});

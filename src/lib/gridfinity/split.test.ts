import { describe, expect, it } from 'vitest';
import { computeGrid } from './layout';
import { DRAWER_CLEARANCE, GRID } from './spec';
import { splitBaseplate } from './split';

describe('splitBaseplate', () => {
	it('keeps a baseplate that fits in one piece', () => {
		expect(splitBaseplate({ width: 200, depth: 150, height: 60 }, 246, 246)).toEqual([
			{ x0: DRAWER_CLEARANCE, x1: 200 - DRAWER_CLEARANCE, y0: DRAWER_CLEARANCE, y1: 150 - DRAWER_CLEARANCE }
		]);
	});

	it('cuts a large drawer on grid lines into pieces that fit the bed', () => {
		const drawer = { width: 300, depth: 520.7, height: 60 };
		const grid = computeGrid(drawer); // 7 × 12
		const pieces = splitBaseplate(drawer, 246, 246);
		for (const p of pieces) {
			expect(p.x1 - p.x0).toBeLessThanOrEqual(246);
			expect(p.y1 - p.y0).toBeLessThanOrEqual(246);
		}
		// 2 across × 3 down, cut between pockets.
		expect(pieces).toHaveLength(6);
		const inner = pieces.flatMap((p) => [p.x0, p.x1]).filter((x) => x > 1 && x < drawer.width - 1);
		for (const x of inner) expect(((x - grid.offsetX) / GRID) % 1).toBeCloseTo(0);
		// The pieces cover the whole plate.
		const area = pieces.reduce((a, p) => a + (p.x1 - p.x0) * (p.y1 - p.y0), 0);
		expect(area).toBeCloseTo((drawer.width - 2 * DRAWER_CLEARANCE) * (drawer.depth - 2 * DRAWER_CLEARANCE));
	});

	it('shares cells out evenly', () => {
		const pieces = splitBaseplate({ width: 400, depth: 100, height: 60 }, 246, 246); // 9 columns
		const widths = pieces.map((p) => p.x1 - p.x0);
		expect(pieces).toHaveLength(2);
		expect(Math.abs(widths[0] - widths[1])).toBeLessThanOrEqual(GRID);
	});
});

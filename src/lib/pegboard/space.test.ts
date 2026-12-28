import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../gridfinity/types';
import { holderRect } from './skadis';
import { freeSlotFor, placeShape, rectShape, shapesClash, SPACE_GAP } from './space';

const square = (x: number, y: number, s: number): Vec2[] => [
	[x, y],
	[x + s, y],
	[x + s, y + s],
	[x, y + s]
];
const shape = (...polys: Vec2[][]) => ({ polys, box: box(polys) });
const box = (polys: Vec2[][]) => {
	const pts = polys.flat();
	return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
};

describe('the space things take on a pegboard', () => {
	it('clashes when shapes overlap, touch, or come closer than the gap', () => {
		const a = shape(square(0, 0, 10));
		expect(shapesClash(a, shape(square(5, 5, 10)))).toBe(true);
		expect(shapesClash(a, shape(square(10 + SPACE_GAP / 2, 0, 10)))).toBe(true);
		expect(shapesClash(a, shape(square(10 + SPACE_GAP * 2, 0, 10)))).toBe(false);
		// One wholly inside the other, edges never crossing.
		expect(shapesClash(shape(square(0, 0, 100)), shape(square(40, 40, 5)))).toBe(true);
	});

	it('lets a shape sit in another’s notch, where boxes round them would clash', () => {
		// An L: a 60-wide bar along the top, a 20-wide leg down the left; its notch is the
		// 40 × 40 corner to the bottom right.
		const L: Vec2[] = [
			[0, 0],
			[60, 0],
			[60, 20],
			[20, 20],
			[20, 60],
			[0, 60]
		];
		const inNotch = shape(square(30, 30, 20));
		expect(shapesClash(shape(L), inNotch)).toBe(false);
		expect(shapesClash(rectShape(box([L])), inNotch)).toBe(true);
	});

	it('finds the first slot where a shape hangs clear of what’s taken', () => {
		const board = { width: 560, height: 560 };
		const plate: Vec2[][] = [square(-30, 0, 60)];
		const hook: Vec2 = [0, 48];
		const first = freeSlotFor(board, plate, plate, hook, [])!;
		const taken = [placeShape(plate, hook, first)];
		const next = freeSlotFor(board, plate, plate, hook, taken)!;
		expect(next).not.toEqual(first);
		expect(shapesClash(placeShape(plate, hook, next), taken[0])).toBe(false);
		// And it's on the board.
		const r = holderRect(plate, hook, next);
		expect(r.x0).toBeGreaterThanOrEqual(0);
		expect(r.y0).toBeGreaterThanOrEqual(0);
	});
});

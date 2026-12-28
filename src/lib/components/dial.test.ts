import { describe, expect, it } from 'vitest';
import { dialCells, nearestPosition, wheelPosition } from './dial';

const wheels = (value: number, decimals = 0) =>
	dialCells(value, decimals).map((c) => (c.kind === 'wheel' ? Math.round(c.pos * 100) / 100 : c.ch));

describe('odometer wheels', () => {
	it('shows whole numbers digit by digit', () => {
		expect(wheels(42)).toEqual([4, 2]);
		expect(wheels(7)).toEqual([7]);
	});

	it('turns the ones wheel with the value, and carries only past 9', () => {
		expect(wheels(42.5)).toEqual([4, 2.5]);
		// 49.5: the ones wheel is half way from 9 to 0, taking the tens half way from 4 to 5.
		expect(wheels(49.5)).toEqual([4.5, 9.5]);
		expect(wheelPosition(199.25, 2)).toBeCloseTo(1.25);
	});

	it('brings in a new wheel while rolling over into it', () => {
		const cells = dialCells(99.5, 0);
		expect(cells).toHaveLength(3);
		expect(cells[0]).toMatchObject({ kind: 'wheel', leading: true });
		expect(wheels(99.5)).toEqual([0.5, 9.5, 9.5]);
		expect(wheels(100)).toEqual([1, 0, 0]);
	});

	it('shows decimals with a point and a leading zero', () => {
		expect(wheels(0.5, 1)).toEqual([0, '.', 5]);
		expect(wheels(12.25, 2)).toEqual([1, 2, '.', 2, 5]);
	});

	it('settles the short way round', () => {
		expect(nearestPosition(0, 9.7)).toBe(10);
		expect(nearestPosition(9, 0.2)).toBe(-1);
		expect(nearestPosition(4, 3.6)).toBe(4);
	});
});

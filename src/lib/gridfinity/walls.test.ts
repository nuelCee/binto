import { describe, expect, it } from 'vitest';
import { createBin } from './factory';
import type { Bin } from './types';
import { MIN_COMPARTMENT as M, addWall, pickAll, removePieces, binWalls, compartments, continuations, drawStops, endStops, evenGrid, extendEnd, fitNew, insideSize, moveWall, moveWalls, removePiece, removeWall, roomBeside, setDividerCount, setEnd, wallAt, wallsOf, type WallPick } from './walls';

const at = (b: Bin, axis: 'x' | 'y') => wallsOf(b).filter((w) => w.axis === axis).map((w) => [+w.at.toFixed(2), +w.from.toFixed(2), +w.to.toFixed(2)]);
/** Each line of walls end to end, as one (crossings cut them in pieces). */
const lines = (b: Bin, axis: 'x' | 'y') =>
	at(b, axis).reduce<number[][]>((out, w) => {
		const last = out[out.length - 1];
		if (last && last[0] === w[0] && Math.abs(last[2] - w[1]) < 0.01) last[2] = w[2];
		else out.push([...w]);
		return out;
	}, []);
const sizes = (b: Bin) => compartments(b).map((c) => `${Math.floor(c.x1 - c.x0)}×${Math.floor(c.y1 - c.y0)}`);

describe('insideSize', () => {
	const bin = (w: number, d: number, more = {}) => ({ ...createBin({ x: 0, y: 0, w, d }, 6), ...more });

	it('is the room inside the walls, rounded down', () => {
		// 3 cells: 126 − 0.5 clearance − 2 × 1.2 walls = 123.1
		expect(insideSize(bin(3, 4))).toEqual([123, 165]);
	});

	it('takes the lip in, since things go in through it', () => {
		expect(insideSize(bin(3, 4, { lip: true }))).toEqual([120, 162]);
	});

	it('gives the smallest compartment when there are dividers', () => {
		// 81.1 inside, split in two round a 1.2 mm divider: 39.95 each
		expect(insideSize(bin(2, 2, { dividersX: 1 }))).toEqual([39, 81]);
		const [w] = insideSize(bin(3, 1, { dividersX: 2, lip: true }));
		expect(w).toBe(Math.floor(Math.min(123.1 / 3 - 0.6 - 1.4, 123.1 / 3 - 1.2)));
	});
});

describe('divider walls', () => {
	// 3 × 2 cells: 123.1 × 81.1 inside.
	const bin = (more: Partial<Bin> = {}): Bin => ({ ...createBin({ x: 0, y: 0, w: 3, d: 2 }, 6), dividersX: 2, ...more });
	const pick = (axis: 'x' | 'y', a: number, along: number): WallPick => ({ axis, at: a, along });

	it('spaces them evenly until one is moved', () => {
		const b = bin();
		expect(evenGrid(b)).toBe(true);
		expect(at(b, 'x')).toEqual([
			[41.03, 0, 81.1],
			[82.07, 0, 81.1]
		]);
	});

	it('moves one, the rest staying where they were, and the counts follow', () => {
		const b = bin();
		expect(moveWall(b, pick('x', wallsOf(b)[0].at, 40), 30)).toBe(30);
		expect(evenGrid(b)).toBe(false);
		expect(at(b, 'x').map((w) => w[0])).toEqual([30, 82.07]);
		expect(b.dividersX).toBe(2);
	});

	it('leaves the least room beside it, and no more', () => {
		const b = bin();
		const p = pick('x', wallsOf(b)[0].at, 40);
		p.at = moveWall(b, p, -0.5);
		expect(p.at).toBeCloseTo(0.6 + M);
		// Any whole mm short of that is where it's put.
		p.at = moveWall(b, p, 3);
		expect(p.at).toBeCloseTo(3);
		p.at = moveWall(b, p, 80.5);
		expect(p.at).toBeCloseTo(82.07 - 1.2 - M);
	});

	it('moves a row in one column on its own', () => {
		const b = bin({ dividersX: 1, dividersY: 1 });
		const [x] = wallsOf(b).filter((w) => w.axis === 'x');
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		// The row is in two, either side of the column.
		expect(at(b, 'y')).toHaveLength(2);
		moveWall(b, pick('y', y.at, 20), 25);
		expect(at(b, 'y').map((w) => w[0]).sort()).toEqual([25, 40.55]);
		// The column is whole again, and the right-hand row piece hangs on it.
		expect(at(b, 'x')).toEqual([[+x.at.toFixed(2), 0, 81.1]]);
		expect(sizes(b)).toHaveLength(4);
	});

	it('moves several picked together, as far as they all can go', () => {
		const b = bin({ dividersX: 1, dividersY: 1 });
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		// The row's two halves, either side of the column.
		const picks = [pick('y', y.at, 20), pick('y', y.at, 100)];
		expect(moveWalls(b, picks, 10)).toBeCloseTo(10);
		expect(lines(b, 'y')).toEqual([[+(y.at + 10).toFixed(2), 0, 123.1]]);
		expect(picks.map((p) => p.at)).toEqual([+(y.at + 10).toFixed(2), +(y.at + 10).toFixed(2)]);
		// Two columns side by side, moved right: the one in front goes first, so they don't stop each other.
		const c = bin();
		const xs = wallsOf(c).map((w) => pick('x', w.at, 40));
		expect(moveWalls(c, xs, 15)).toBeCloseTo(15);
		// Up against the wall: both stop where the right-hand one must.
		const went = moveWalls(c, xs, 100);
		expect(lines(c, 'x').map((w) => w[0])).toEqual([+(41.03 + 15 + went).toFixed(2), +(82.07 + 15 + went).toFixed(2)]);
		expect(82.07 + 15 + went).toBeCloseTo(123.1 - 0.6 - M);
	});

	it('carries the rows that end on a column with it', () => {
		const b = bin({ dividersX: 1, dividersY: 1 });
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		moveWall(b, pick('y', y.at, 20), 25);
		const x = wallsOf(b).find((w) => w.axis === 'x')!;
		moveWall(b, pick('x', x.at, 10), 50);
		// Both rows meet it where it went.
		expect(at(b, 'y')).toEqual([
			[25, 0, 50],
			[40.55, 50, 123.1]
		]);
	});

	it('measures the room either side where it was picked', () => {
		const b = bin({ dividersX: 1, dividersY: 1, lip: true });
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		moveWall(b, pick('y', y.at, 20), 30);
		const walls = wallsOf(b);
		const x = walls.find((w) => w.axis === 'x')!;
		// Across the column, left of the row moved: to the wall inside the lip, and to the column.
		const room = roomBeside(b, walls, x, 10);
		expect(room.before[0]).toBeCloseTo(1.4);
		expect(room.before[1]).toBeCloseTo(x.at - 0.6);
		expect(room.after[1]).toBeCloseTo(123.1 - 1.4);
	});

	it('takes a piece out between the dividers meeting it, and the whole of it', () => {
		const b = bin({ dividersX: 2, dividersY: 1 });
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		// The middle third of the row (between the columns).
		removePiece(b, pick('y', y.at, 60));
		expect(at(b, 'y')).toHaveLength(2);
		expect(compartments(b)).toHaveLength(5);
		const x = wallsOf(b).find((w) => w.axis === 'x')!;
		removeWall(b, pick('x', x.at, 10));
		expect(b.dividersX).toBe(1);
		// The row piece that hung on it carries on to the wall.
		expect(at(b, 'y')[0]).toEqual([+y.at.toFixed(2), 0, +wallsOf(b).find((w) => w.axis === 'x')!.at.toFixed(2)]);
	});

	it('takes an end on to the next divider or the wall, and back', () => {
		const b = bin({ dividersX: 2, dividersY: 1 });
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		removePiece(b, pick('y', y.at, 60));
		removePiece(b, pick('y', y.at, 100));
		// What's left runs from the left wall to the first column.
		const p = pick('y', y.at, 10);
		expect(endStops(b, p, 'to').map((s) => +s.toFixed(2))).toEqual([41.03, 82.07, 123.1]);
		extendEnd(b, p, 'to', false);
		expect(lines(b, 'y')).toEqual([[+y.at.toFixed(2), 0, 82.07]]);
		extendEnd(b, p, 'to', true);
		expect(lines(b, 'y')).toEqual([[+y.at.toFixed(2), 0, 123.1]]);
		setEnd(b, p, 'to', 41.03);
		expect(lines(b, 'y')).toEqual([[+y.at.toFixed(2), 0, 41.03]]);
		expect(wallAt(wallsOf(b), p)).toBeGreaterThanOrEqual(0);
	});

	it('finds where a line could carry on, a compartment at a time', () => {
		const b = bin({ dividersX: 2, dividersY: 1 });
		expect(continuations(b)).toEqual([]);
		const y = wallsOf(b).find((w) => w.axis === 'y')!;
		removePiece(b, pick('y', y.at, 60));
		removePiece(b, pick('y', y.at, 100));
		// The row stops at the first column: it could go on to the second.
		const gaps = continuations(b);
		expect(gaps.map((g) => [g.axis, +g.at.toFixed(2), +g.from.toFixed(2), +g.to.toFixed(2), g.which])).toEqual([['y', +y.at.toFixed(2), 41.03, 82.07, 'to']]);
		extendEnd(b, gaps[0].pick, gaps[0].which, false);
		expect(lines(b, 'y')).toEqual([[+y.at.toFixed(2), 0, 82.07]]);
		expect(continuations(b).map((g) => [+g.from.toFixed(2), +g.to.toFixed(2)])).toEqual([[82.07, 123.1]]);
	});

	it('takes an end back past crossings, but not past a divider that ends on it', () => {
		const full = bin({ dividersX: 2, dividersY: 1 });
		const y = wallsOf(full).find((w) => w.axis === 'y')!;
		expect(endStops(full, pick('y', y.at, 10), 'to').map((s) => +s.toFixed(2))).toEqual([41.03, 82.07, 123.1]);
		const b = bin({ dividersX: 1, dividersY: 1 });
		moveWall(b, pick('y', y.at, 20), 25);
		const x = wallsOf(b).find((w) => w.axis === 'x')!;
		// Rows end on it at 25 and 40.55 from either side: it can't come back past them.
		expect(endStops(b, pick('x', x.at, 70), 'to').map((s) => +s.toFixed(2))).toEqual([40.55, 81.1]);
	});

	it('adds a new one across the widest space once moved, and takes the last away', () => {
		const b = bin();
		moveWall(b, pick('x', wallsOf(b)[1].at, 40), 100);
		setDividerCount(b, 'x', 3);
		expect(at(b, 'x').map((w) => +w[0].toFixed(1))).toEqual([41, 70.5, 100]);
		setDividerCount(b, 'x', 1);
		expect(at(b, 'x').map((w) => +w[0].toFixed(1))).toEqual([41]);
		setDividerCount(b, 'x', 0);
		expect(b.walls).toBeUndefined();
	});

	it('trims and drops walls when the bin gets smaller', () => {
		const b = bin({ walls: [{ axis: 'x', at: 30, from: 0, to: 81.1 }, { axis: 'x', at: 110, from: 0, to: 81.1 }] });
		b.w = 2; // 81.1 inside
		expect(at(b, 'x')).toEqual([[30, 0, 81.1]]);
	});

	it('gives the biggest box that fits an L-shaped compartment', () => {
		const b = bin({ dividersX: 1, dividersY: 1 });
		const walls = wallsOf(b);
		const x = walls.find((w) => w.axis === 'x')!;
		const y = walls.find((w) => w.axis === 'y')!;
		removePiece(b, pick('x', x.at, 70));
		removePiece(b, pick('y', y.at, 100));
		// Three cells joined in an L, beside the top-left one: its biggest box is the right-hand column.
		expect(compartments(b)).toHaveLength(2);
		expect(sizes(b)).toEqual(['60×39', '60×81']);
	});
});

describe('taking several out', () => {
	it('takes out every piece picked at once, and all of them', () => {
		const b: Bin = { ...createBin({ x: 0, y: 0, w: 3, d: 2 }, 6), dividersX: 2, dividersY: 1 };
		const row = wallsOf(b).find((w) => w.axis === 'y')!;
		// The row's left and right thirds: the middle stays.
		removePieces(b, [{ axis: 'y', at: row.at, along: 10 }, { axis: 'y', at: row.at, along: 110 }]);
		expect(lines(b, 'y')).toEqual([[+row.at.toFixed(2), 41.03, 82.07]]);
		removePieces(b, pickAll(b));
		expect(b.walls).toBeUndefined();
		expect([b.dividersX, b.dividersY]).toEqual([0, 0]);
	});
});

describe('drawing a divider', () => {
	const bin = (more: Partial<Bin> = {}): Bin => ({ ...createBin({ x: 0, y: 0, w: 3, d: 2 }, 6), ...more });

	it('runs from a line to each divider in its way, then the far wall', () => {
		const b = bin({ dividersY: 1 });
		const [row] = wallsOf(b);
		// Down from the back wall at 30 mm across: the row first, then the front wall.
		expect(drawStops(b, binWalls(b)[2], 30, 1).map((s) => +s.toFixed(2))).toEqual([+row.at.toFixed(2), 81.1]);
		// Up from the row.
		expect(drawStops(b, row, 30, -1)).toEqual([0]);
	});

	it('fits it the least room from the walls and dividers beside it', () => {
		const b = bin({ dividersX: 1 });
		const col = wallsOf(b)[0].at;
		expect(fitNew(b, 'x', 0.5, 0, 81.1)!.at).toBeCloseTo(0.6 + M);
		expect(fitNew(b, 'x', col + 1, 0, 81.1)!.at).toBeCloseTo(col + 1.2 + M);
		const fit = fitNew(b, 'x', 30, 0, 81.1)!;
		expect(fit.before).toEqual([0, 29.4]);
		expect(fit.after[1]).toBeCloseTo(col - 0.6);
		// Nowhere for it in a slot too narrow for two compartments and a divider.
		const slot = 0.6 + 2 * M + 1.2 - 0.1;
		const narrow = bin({ w: 1, d: 1, walls: [{ axis: 'x', at: slot, from: 0, to: 39.1 }] });
		expect(fitNew(narrow, 'x', slot / 2, 0, 39.1)).toBeNull();
	});

	it('adds it standing on the line it was drawn from', () => {
		const b = bin({ dividersY: 1 });
		const [row] = wallsOf(b);
		addWall(b, { axis: 'x', at: 30, from: 0, to: row.at });
		expect(compartments(b)).toHaveLength(3);
		expect(b.dividersX).toBe(1);
	});
});

import { describe, expect, it } from 'vitest';
import { gripAxis, gripOutline } from './grip';
import { GRIP } from './spec';
import type { Cutout, Vec2 } from './types';

const rect = (width: number, height: number): Pick<Cutout, 'shape' | 'width' | 'height'> => ({ shape: 'rect', width, height });
const span = (pts: Vec2[], axis: 0 | 1) => Math.max(...pts.map((p) => p[axis])) - Math.min(...pts.map((p) => p[axis]));
const ends = (pts: Vec2[], axis: 0 | 1) => [Math.min(...pts.map((p) => p[axis])), Math.max(...pts.map((p) => p[axis]))];

/** A tool 60 × 24 traced lying at `turn` degrees: a bar with one corner cut off and a notch in one side. */
const traced = (turn: number): Pick<Cutout, 'shape' | 'width' | 'height' | 'outline' | 'clearance'> => {
	const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
	const pts: Vec2[] = [[-30, -12], [22, -12], [30, -4], [30, 12], [-10, 12], [-10, 8], [-22, 8], [-22, 12], [-30, 12]];
	return { shape: 'outline', width: 60, height: 24, clearance: 0, outline: [pts.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as Vec2)] };
};

describe('the way a grip crosses a tool', () => {
	it('is across its narrow side', () => {
		expect(gripAxis(rect(100, 20))).toBe(90);
		expect(gripAxis(rect(20, 100))).toBe(0);
		expect(gripAxis({ shape: 'circle', width: 30, height: 30 })).toBe(90);
	});

	it('is across a traced tool’s narrow side, whichever way it lay in the photo', () => {
		expect(gripAxis(traced(0))).toBe(90);
		expect(gripAxis(traced(90))).toBe(0);
		expect(gripAxis(traced(30))).toBeCloseTo(120, 0);
	});

	it('is square for a tool lying all but square', () => {
		expect(gripAxis(traced(2))).toBe(90);
		expect(gripAxis(traced(-3))).toBe(90);
	});

	it('is the same wherever the grip is put: it never tilts', () => {
		// Up by a cut corner, the shortest line across the tool cuts the corner off. The grip doesn't.
		for (const at of [[0, 0], [27, -9], [29, 11], [-29, -11], [40, 30], [-15, 10]]) {
			const bar = gripOutline({ ...traced(0), grip: { x: at[0], y: at[1] } })!;
			expect(span(bar, 0)).toBeCloseTo(GRIP.width);
		}
	});
});

describe('a finger grip', () => {
	it('starts across the middle of the tool, reaching the same way past it each side', () => {
		const bar = gripOutline({ ...rect(100, 20), grip: { x: 0, y: 0 } })!;
		expect(span(bar, 0)).toBeCloseTo(GRIP.width);
		expect(ends(bar, 0)[0]).toBeCloseTo(-GRIP.width / 2);
		expect(ends(bar, 1)[0]).toBeCloseTo(-(10 + GRIP.reach));
		expect(ends(bar, 1)[1]).toBeCloseTo(10 + GRIP.reach);
	});

	it('reaches past a traced tool’s clearance too', () => {
		const traced = { shape: 'outline' as const, width: 100, height: 20, clearance: 1, outline: [[[-50, -10], [50, -10], [50, 10], [-50, 10]] as Vec2[]] };
		expect(span(gripOutline({ ...traced, grip: { x: 0, y: 0 } })!, 1)).toBeCloseTo(20 + 2 * (1 + GRIP.reach));
	});

	it('slides along the tool with its point', () => {
		const bar = gripOutline({ ...rect(100, 20), grip: { x: 30, y: 0 } })!;
		expect(ends(bar, 0)[0]).toBeCloseTo(30 - GRIP.width / 2);
		expect(ends(bar, 1)[1]).toBeCloseTo(10 + GRIP.reach);
	});

	it('draws back on one side as its point moves to the other, and is inside the tool by the time the point is at its edge', () => {
		const inside = Math.min(10, GRIP.corner + GRIP.blend);
		// 4 mm below the middle of a tool 10 mm either side of it: the same below, 4 tenths of the way back above.
		const bar = gripOutline({ ...rect(100, 20), grip: { x: 0, y: 4 } })!;
		expect(ends(bar, 1)[1]).toBeCloseTo(10 + GRIP.reach);
		expect(ends(bar, 1)[0]).toBeCloseTo(-(10 + GRIP.reach - 0.4 * (GRIP.reach + inside)));
		const edge = gripOutline({ ...rect(100, 20), grip: { x: 0, y: 10 } })!;
		expect(ends(edge, 1)[1]).toBeCloseTo(10 + GRIP.reach);
		expect(ends(edge, 1)[0]).toBeCloseTo(-10 + inside);
	});

	it('shows nothing on the far side of a notched tool once it’s drawn back', () => {
		// Over the notch (4 mm deep, in the tool's lower side), drawn back from that side.
		const bar = gripOutline({ ...traced(0), grip: { x: -16, y: -12 } })!;
		expect(ends(bar, 1)[1]).toBeLessThan(8);
		expect(ends(bar, 1)[0]).toBeCloseTo(-(12 + GRIP.reach));
	});

	it('reaches further out on that side as its point moves on past the tool’s edge, up to its most', () => {
		const beside = gripOutline({ ...rect(100, 20), grip: { x: 20, y: 10 + GRIP.most / 2 } })!;
		expect(ends(beside, 0)[0]).toBeCloseTo(20 - GRIP.width / 2);
		expect(ends(beside, 1)[1]).toBeCloseTo(10 + (GRIP.reach + GRIP.most) / 2);
		// (The other side is drawn back inside the tool.)
		expect(ends(beside, 1)[0]).toBeGreaterThan(-10);
		const far = gripOutline({ ...rect(100, 20), grip: { x: 20, y: 60 } })!;
		expect(ends(far, 1)[1]).toBeCloseTo(10 + GRIP.most);
	});

	it('is wider than it is deep, however far it’s pulled out', () => {
		expect(GRIP.most).toBeLessThan(GRIP.width);
	});

	it('stays within the tool’s length: at its end, the grip’s side is level with the end', () => {
		for (const x of [45, 50, 80]) expect(ends(gripOutline({ ...rect(100, 20), grip: { x, y: 0 } })!, 0)[1]).toBeCloseTo(50);
		// A tool shorter than the grip is wide has it across its middle.
		const short = ends(gripOutline({ ...rect(12, 14), grip: { x: 0, y: 5 } })!, 1);
		expect(short[0] + short[1]).toBeCloseTo(0);
	});

	it('has squircle corners: fuller than a round end, softer than a rounded square', () => {
		const bar = gripOutline({ ...rect(100, 20), grip: { x: 0, y: 0 } })!;
		const end = 10 + GRIP.reach;
		// On the corner's diagonal, a round end would be 0.707 of the way out; a square one, all the way.
		const diagonal = Math.max(...bar.filter((p) => p[0] > 0 && p[1] > 0).map((p) => Math.min(p[0] / (GRIP.width / 2), (p[1] - (end - GRIP.corner)) / GRIP.corner)));
		expect(diagonal).toBeGreaterThan(0.75);
		expect(diagonal).toBeLessThan(0.95);
	});

	it('is still there after the tool is resized from under its point', () => {
		const bar = gripOutline({ ...rect(40, 20), grip: { x: 45, y: 0 } })!;
		expect(ends(bar, 0)[1]).toBeLessThan(20 + GRIP.width / 2 + 0.01);
		expect(span(bar, 1)).toBeCloseTo(20 + 2 * GRIP.reach);
	});
});

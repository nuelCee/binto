import { describe, expect, it } from 'vitest';
import type { Cutout, Vec2 } from '../gridfinity/types';
import { toActualSize } from '../trace/parallax';
import { editor } from './editor.svelte';
import { outlineEdit } from './outline-edit.svelte';

/** Where each outline point sits in the bin (mm), after the cutout's position and rotation. */
function inBin(c: Cutout): Vec2[] {
	const t = (c.rotation * Math.PI) / 180;
	return (c.outline ?? []).flat().map(([x, y]) => [c.x + x * Math.cos(t) - y * Math.sin(t), c.y + x * Math.sin(t) + y * Math.cos(t)]);
}

/** How far `p` is from a closed line. */
function fromLine(line: Vec2[], [px, py]: Vec2): number {
	return Math.min(
		...line.map(([ax, ay], i) => {
			const [bx, by] = line[(i + 1) % line.length];
			const [ex, ey] = [bx - ax, by - ay];
			const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)));
			return Math.hypot(px - ax - t * ex, py - ay - t * ey);
		})
	);
}

function setup() {
	editor.clear();
	const bin = editor.addBin({ x: 0, y: 0, w: 4, d: 4 })!;
	// A 60 × 30 tool on the photo page, photographed from 400 mm up, 20 mm tall.
	const traced: Vec2[][] = [[[70, 35], [130, 35], [130, 65], [70, 65]]];
	const camera = { x: 100, y: 120, height: 400 };
	const source = { photoId: 'p1', paper: 'letter' as const, sensitivity: 1, camera, toolHeight: 20 };
	editor.addTracedCutout(bin.id, toActualSize(traced, camera, 20), 1, source);
	const cutout = editor.layout.bins[0].cutouts[0];
	cutout.rotation = 30;
	outlineEdit.start(bin.id, cutout);
	return { bin, cutout, traced, camera };
}

describe('editing a traced outline on the canvas', () => {
	it('deletes every selected point in one undo step, keeping at least three', () => {
		setup();
		outlineEdit.insertPoint(0, 0, [100, 35]);
		outlineEdit.insertPoint(0, 2, [130, 50]);
		outlineEdit.commit();
		expect(outlineEdit.points[0]).toHaveLength(6);

		outlineEdit.selected = new Set(['0:1', '0:3']);
		outlineEdit.removeSelected();
		expect(outlineEdit.points[0]).toHaveLength(4);
		expect(outlineEdit.selected.size).toBe(0);
		editor.undo();
		outlineEdit.resync();
		expect(outlineEdit.points[0]).toHaveLength(6);

		// Selecting everything can't take the outline below three points.
		outlineEdit.selected = new Set(outlineEdit.points[0].map((_, i) => `0:${i}`));
		outlineEdit.removeSelected();
		expect(outlineEdit.points[0]).toHaveLength(3);
		outlineEdit.stop();
	});

	it('shows the points where the tool appears in the photo', () => {
		const { traced } = setup();
		outlineEdit.points[0].forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(traced[0][i][0], 1);
			expect(pt[1]).toBeCloseTo(traced[0][i][1], 1);
		});
		outlineEdit.stop();
	});

	it('saves without drifting: the cut stays put however often it is saved', () => {
		const { cutout } = setup();
		const before = inBin(cutout);
		for (let k = 0; k < 5; k++) outlineEdit.commit();
		inBin(cutout).forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(before[i][0], 1);
			expect(pt[1]).toBeCloseTo(before[i][1], 1);
		});
		outlineEdit.stop();
	});

	it('cuts the edited points at real size, and leaves the untouched edge where it was', () => {
		const { cutout, camera } = setup();
		const before = inBin(cutout);
		// Pull the right edge out 10 mm in the photo.
		outlineEdit.movePoint(0, 1, [140, 35]);
		outlineEdit.movePoint(0, 2, [140, 65]);
		outlineEdit.commit();

		const expected = toActualSize([[[70, 35], [140, 35], [140, 65], [70, 65]]], camera, 20)[0];
		const real = (cutout.outline ?? [])[0].map(([x, y]) => [x + cutout.source!.center[0], y + cutout.source!.center[1]]);
		real.forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(expected[i][0], 1);
			expect(pt[1]).toBeCloseTo(expected[i][1], 1);
		});
		// The left edge (points 0 and 3) hasn't moved in the bin.
		const after = inBin(cutout);
		for (const i of [0, 3]) {
			expect(after[i][0]).toBeCloseTo(before[i][0], 1);
			expect(after[i][1]).toBeCloseTo(before[i][1], 1);
		}
		outlineEdit.stop();
	});

	it('picks the points up again after an undo', async () => {
		const { traced } = setup();
		outlineEdit.movePoint(0, 1, [150, 35]);
		outlineEdit.commit();
		editor.undo();
		outlineEdit.resync();
		expect(outlineEdit.points[0][1][0]).toBeCloseTo(traced[0][1][0], 1);
		outlineEdit.stop();
	});

	it('smooths the line and keeps the points: the cut is the smoothed line, the points are saved beside it', () => {
		const { bin, cutout, traced, camera } = setup();
		const real = toActualSize(traced, camera, 20)[0];
		const before = inBin(cutout);
		outlineEdit.smoothing = 1;
		outlineEdit.commit();

		// The points are the ones traced, where they were.
		expect(outlineEdit.points[0]).toHaveLength(4);
		outlineEdit.points[0].forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(traced[0][i][0], 1);
			expect(pt[1]).toBeCloseTo(traced[0][i][1], 1);
		});
		// Saved at real size, in the outline's own frame.
		expect(cutout.smoothing).toBe(1);
		const [cx, cy] = cutout.source!.center;
		cutout.points![0].forEach(([x, y], i) => {
			expect(x + cx).toBeCloseTo(real[i][0], 1);
			expect(y + cy).toBeCloseTo(real[i][1], 1);
		});
		// The cut: the tool's corners rounded off, by no more than 0.6 mm, and nowhere beyond its edges by more than a hair.
		const line = cutout.outline![0].map(([x, y]) => [x + cx, y + cy]);
		expect(line.length).toBeGreaterThan(4);
		const [x0, x1, y0, y1] = [real[0][0], real[1][0], real[0][1], real[2][1]];
		for (const [x, y] of line) {
			expect(x).toBeGreaterThan(x0 - 0.3);
			expect(x).toBeLessThan(x1 + 0.3);
			expect(y).toBeGreaterThan(y0 - 0.3);
			expect(y).toBeLessThan(y1 + 0.3);
		}
		for (const corner of real) {
			const off = Math.min(...line.map(([x, y]) => Math.hypot(x - corner[0], y - corner[1])));
			expect(off).toBeGreaterThan(0.2);
			expect(off).toBeLessThanOrEqual(0.61);
		}
		// The tool hasn't moved in the bin: the line still runs through the middles of its edges.
		const mid = (pts: Vec2[], i: number): Vec2 => [(pts[i][0] + pts[(i + 1) % 4][0]) / 2, (pts[i][1] + pts[(i + 1) % 4][1]) / 2];
		const after = inBin(cutout);
		for (let i = 0; i < 4; i++) expect(fromLine(after, mid(before, i))).toBeLessThan(0.1);

		// Opened again, it's the same four points and the same smoothing; saving again changes nothing.
		outlineEdit.stop();
		outlineEdit.start(bin.id, cutout);
		expect(outlineEdit.smoothing).toBe(1);
		expect(outlineEdit.points[0]).toHaveLength(4);
		const saved = JSON.stringify(cutout.outline);
		for (let k = 0; k < 3; k++) outlineEdit.commit();
		expect(JSON.stringify(cutout.outline)).toBe(saved);
		inBin(cutout).forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(after[i][0], 1);
			expect(pt[1]).toBeCloseTo(after[i][1], 1);
		});
		outlineEdit.stop();
	});

	it('moves a point of a smoothed outline, and the line follows', () => {
		const { cutout, camera } = setup();
		outlineEdit.smoothing = 0.5;
		outlineEdit.commit();
		outlineEdit.movePoint(0, 1, [140, 35]);
		outlineEdit.movePoint(0, 2, [140, 65]);
		outlineEdit.commit();
		const expected = toActualSize([[[70, 35], [140, 35], [140, 65], [70, 65]]], camera, 20)[0];
		const [cx, cy] = cutout.source!.center;
		cutout.points![0].forEach(([x, y], i) => {
			expect(x + cx).toBeCloseTo(expected[i][0], 1);
			expect(y + cy).toBeCloseTo(expected[i][1], 1);
		});
		// The line reaches out to the moved edge.
		expect(Math.max(...cutout.outline![0].map(([x]) => x + cx))).toBeCloseTo(expected[1][0], 1);
		outlineEdit.stop();
	});

	it('goes back to the plain outline at no smoothing, and undoes a change of smoothing', () => {
		const { cutout } = setup();
		const plain = JSON.stringify(cutout.outline);
		outlineEdit.smoothing = 0.7;
		outlineEdit.commit();
		expect(cutout.points).toBeDefined();
		outlineEdit.smoothing = 0;
		outlineEdit.commit();
		expect(cutout.points).toBeUndefined();
		expect(cutout.smoothing).toBeUndefined();
		expect(JSON.stringify(cutout.outline)).toBe(plain);

		editor.undo();
		outlineEdit.resync();
		expect(outlineEdit.smoothing).toBe(0.7);
		expect(outlineEdit.points[0]).toHaveLength(4);
		editor.undo();
		outlineEdit.resync();
		expect(outlineEdit.smoothing).toBe(0);
		expect(outlineEdit.points[0]).toHaveLength(4);
		outlineEdit.stop();
	});

	it("saves the slider's last place when you leave while it's still settling", () => {
		const { cutout } = setup();
		outlineEdit.setSmoothing(0.3);
		outlineEdit.setSmoothing(0.45);
		expect(cutout.smoothing).toBeUndefined();
		outlineEdit.stop();
		expect(cutout.smoothing).toBe(0.45);
		expect(cutout.points![0]).toHaveLength(4);
	});

	it('starts a reset from the traced points, smoothed as much as is set', () => {
		const { cutout, traced } = setup();
		outlineEdit.smoothing = 0.5;
		outlineEdit.insertPoint(0, 0, [100, 20]);
		outlineEdit.commit();
		expect(cutout.points![0]).toHaveLength(5);
		outlineEdit.reset();
		expect(outlineEdit.smoothing).toBe(0.5);
		expect(cutout.points![0]).toHaveLength(4);
		outlineEdit.points[0].forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(traced[0][i][0], 1);
			expect(pt[1]).toBeCloseTo(traced[0][i][1], 1);
		});
		outlineEdit.stop();
	});

	it('opens an outline saved as Simple as it was cut: its line as the points, not smoothed', () => {
		const { bin, cutout } = setup();
		outlineEdit.stop();
		// As saved before: the rounded shape as the outline, its few corners beside the photo.
		const rounded: Vec2[] = Array.from({ length: 16 }, (_, i) => [30 * Math.cos((i * Math.PI) / 8), 15 * Math.sin((i * Math.PI) / 8)]);
		cutout.outline = [rounded];
		Object.assign(cutout.source!, { corners: [[[70, 35], [130, 35], [130, 65], [70, 65]]] });
		const cut = inBin(cutout);
		outlineEdit.start(bin.id, cutout);
		expect(outlineEdit.smoothing).toBe(0);
		expect(outlineEdit.points[0]).toHaveLength(16);
		outlineEdit.commit();
		expect(cutout.outline![0]).toHaveLength(16);
		inBin(cutout).forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(cut[i][0], 1);
			expect(pt[1]).toBeCloseTo(cut[i][1], 1);
		});
		expect(cutout.source).not.toHaveProperty('corners');
		outlineEdit.stop();
	});

	it('cuts a new tool height at real size, keeping the tool where it is in the bin', () => {
		const { cutout, traced, camera } = setup();
		const [x, y] = [cutout.x, cutout.y];
		outlineEdit.toolHeight = 40;
		outlineEdit.commit(true);

		// The same as the photo window: the traced points corrected for a 40 mm tool.
		const expected = toActualSize(traced, camera, 40)[0];
		const real = (cutout.outline ?? [])[0].map(([px, py]) => [px + cutout.source!.center[0], py + cutout.source!.center[1]]);
		real.forEach((pt, i) => {
			expect(pt[0]).toBeCloseTo(expected[i][0], 1);
			expect(pt[1]).toBeCloseTo(expected[i][1], 1);
		});
		expect(cutout.source?.toolHeight).toBe(40);
		expect([cutout.x, cutout.y]).toEqual([x, y]);
		outlineEdit.stop();
	});
});

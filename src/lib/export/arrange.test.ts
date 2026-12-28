import { describe, expect, it } from 'vitest';
import type { MeshData } from '../geometry/build';
import { arrangeOnBed, standOnBed } from './arrange';

/** A box mesh (just its 8 corners matter for footprints), centred on X/Y like our bins. */
function box(w: number, d: number, h: number): MeshData {
	const positions: number[] = [];
	for (const x of [-w / 2, w / 2]) for (const y of [-d / 2, d / 2]) for (const z of [0, h]) positions.push(x, y, z);
	return { positions: new Float32Array(positions), indices: new Uint32Array() };
}

describe('arrangeOnBed', () => {
	it('centres a single part', () => {
		const [p] = arrangeOnBed([{ name: 'a', mesh: box(83.5, 41.5, 21) }]);
		expect(p.offset).toEqual([128, 128, 0]);
	});

	it('packs parts in rows without overlaps, inside the bed', () => {
		const parts = [83.5, 41.5, 125.5, 41.5, 83.5].map((w, i) => ({ name: `p${i}`, mesh: box(w, 41.5, 21) }));
		const placed = arrangeOnBed(parts);
		const rects = placed.map((p) => {
			const [x, y] = p.offset!;
			const w = parts.find((q) => q.name === p.name)!.mesh.positions[3 * 4] * 2; // +x corner × 2
			return { x0: x - w / 2, x1: x + w / 2, y0: y - 41.5 / 2, y1: y + 41.5 / 2 };
		});
		for (const r of rects) {
			expect(r.x0).toBeGreaterThanOrEqual(0);
			expect(r.x1).toBeLessThanOrEqual(256);
			expect(r.y0).toBeGreaterThanOrEqual(0);
		}
		for (let i = 0; i < rects.length; i++)
			for (let j = i + 1; j < rects.length; j++) {
				const [a, b] = [rects[i], rects[j]];
				const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
				expect(overlap).toBe(false);
			}
	});
});

describe('standOnBed', () => {
	it('centres a part’s footprint on the origin and stands it on Z = 0', () => {
		const m = box(60, 30, 80);
		// A holder piece as built: off to one side, its hooks dipping below its bottom.
		for (let i = 0; i < m.positions.length; i += 3) {
			m.positions[i] += 40;
			m.positions[i + 1] -= 12;
			m.positions[i + 2] -= 7;
		}
		const { mesh, w, d } = standOnBed(m);
		expect([w, d]).toEqual([60, 30]);
		const xs = [...mesh.positions].filter((_, i) => i % 3 === 0);
		const ys = [...mesh.positions].filter((_, i) => i % 3 === 1);
		const zs = [...mesh.positions].filter((_, i) => i % 3 === 2);
		expect([Math.min(...xs), Math.max(...xs)]).toEqual([-30, 30]);
		expect([Math.min(...ys), Math.max(...ys)]).toEqual([-15, 15]);
		expect(Math.min(...zs)).toBe(0);
	});
});

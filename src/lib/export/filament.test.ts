import { describe, expect, it } from 'vitest';
import type { MeshData } from '../geometry/build';
import { describeFilament, filamentAmount, filamentGrams, meshMeasure } from './filament';

/** An axis-aligned box from the origin, outward-facing triangles. */
function box(w: number, d: number, h: number): MeshData {
	const positions = new Float32Array([0, 0, 0, w, 0, 0, w, d, 0, 0, d, 0, 0, 0, h, w, 0, h, w, d, h, 0, d, h]);
	// prettier-ignore
	const indices = new Uint32Array([
		0, 2, 1, 0, 3, 2, // bottom
		4, 5, 6, 4, 6, 7, // top
		0, 1, 5, 0, 5, 4, // front
		1, 2, 6, 1, 6, 5, // right
		2, 3, 7, 2, 7, 6, // back
		3, 0, 4, 3, 4, 7 // left
	]);
	return { positions, indices };
}

describe('meshMeasure', () => {
	it('measures a closed box', () => {
		const { volume, area } = meshMeasure(box(10, 20, 30));
		expect(volume).toBeCloseTo(6000);
		expect(area).toBeCloseTo(2 * (200 + 300 + 600));
	});

	it('does not care where the part sits or which way its triangles wind', () => {
		const m = box(10, 10, 10);
		const moved = { positions: m.positions.map((v, i) => v + [50, -20, 7][i % 3]), indices: m.indices };
		const flipped = { positions: m.positions, indices: m.indices.map((_, i, a) => a[i - (i % 3) + [0, 2, 1][i % 3]]) };
		expect(meshMeasure(moved).volume).toBeCloseTo(1000);
		expect(meshMeasure(flipped).volume).toBeCloseTo(1000);
	});
});

describe('filamentGrams', () => {
	it('prints a thin part solid', () => {
		// 1 mm thick: the shell fills it, 10 × 10 × 1 mm = 0.1 cm³ of PLA.
		expect(filamentGrams(box(10, 10, 1))).toBeCloseTo(0.124);
	});

	it('fills the inside of a chunky part sparsely', () => {
		// 40 mm cube: 9600 mm² of shell at 0.8 mm, the rest at 15%.
		const shell = 9600 * 0.8;
		const expected = ((shell + (64000 - shell) * 0.15) / 1000) * 1.24;
		expect(filamentGrams(box(40, 40, 40))).toBeCloseTo(expected);
		expect(filamentGrams(box(40, 40, 40))).toBeLessThan(64 * 1.24);
	});
});

describe('filamentAmount', () => {
	it('rounds the weight and counts whole spools', () => {
		expect(filamentAmount(1000)).toEqual({ amount: '1 kg', spools: 1 });
		expect(filamentAmount(1001)).toEqual({ amount: '1 kg', spools: 2 });
		expect(filamentAmount(1284)).toEqual({ amount: '1.3 kg', spools: 2 });
	});
});

describe('describeFilament', () => {
	it('rounds and counts spools', () => {
		expect(describeFilament(643)).toBe('about 640 g of PLA, one 1 kg spool');
		expect(describeFilament(23)).toBe('about 25 g of PLA, one 1 kg spool');
		expect(describeFilament(0.4)).toBe('about 1 g of PLA, one 1 kg spool');
		expect(describeFilament(1480)).toBe('about 1.5 kg of PLA, 2 × 1 kg spools');
		expect(describeFilament(2004)).toBe('about 2 kg of PLA, 3 × 1 kg spools');
	});
});

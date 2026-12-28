import { describe, expect, it } from 'vitest';
import { packPlates, PRIME_TOWER, type Plate, type PlatePart } from './plates';

const bed = { w: 256, d: 256 };

function overlap(plate: Plate, sizes: Record<string, PlatePart>) {
	const boxes = plate.parts.map((p) => {
		const { w, d } = sizes[p.key];
		return { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - d / 2, y1: p.y + d / 2 };
	});
	return boxes.some((a, i) => boxes.some((b, j) => i < j && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1));
}

describe('packPlates', () => {
	it('puts parts on separate plates per group, without overlaps, inside the bed', () => {
		const bin: PlatePart = { key: 'bin', w: 83.5, d: 83.5 };
		const piece: PlatePart = { key: 'piece', w: 170, d: 200 };
		const { plates } = packPlates(
			[
				{ name: 'Baseplate', parts: [piece, piece, piece] },
				{ name: 'Bins', parts: Array(10).fill(bin) }
			],
			bed
		);
		// 2 × 2 bins of 83.5 mm fit a 256 mm bed with gaps (3 × 3 doesn't), so 10 bins need 3 plates.
		expect(plates.map((p) => p.name)).toEqual(['Baseplate 1', 'Baseplate 2', 'Baseplate 3', 'Bins 1', 'Bins 2', 'Bins 3']);
		const sizes = { bin, piece };
		for (const p of plates) {
			expect(overlap(p, sizes)).toBe(false);
			for (const part of p.parts) {
				const { w, d } = sizes[part.key as 'bin' | 'piece'];
				expect(part.x - w / 2).toBeGreaterThanOrEqual(0);
				expect(part.x + w / 2).toBeLessThanOrEqual(bed.w);
				expect(part.y + d / 2).toBeLessThanOrEqual(bed.d);
			}
		}
		expect(plates.filter((p) => p.name.startsWith('Bins')).reduce((n, p) => n + p.parts.length, 0)).toBe(10);
	});

	it('can keep parts in the order given, set by set, top-aligned in a row', () => {
		// Two sets of four strips, short and long mixed, as the baseplate fit test sends them.
		const strip = (key: string, d: number, set: string) => ({ key, w: 10, d, set });
		const parts = [strip('a1', 166, 'a'), strip('a2', 134, 'a'), strip('a3', 179, 'a'), strip('a4', 221, 'a'), strip('b1', 168, 'b'), strip('b2', 136, 'b'), strip('b3', 181, 'b'), strip('b4', 223, 'b')];
		const { plates } = packPlates([{ name: 'Baseplate fit test', parts, inOrder: true }], bed);
		expect(plates).toHaveLength(1);
		const placed = plates[0].parts;
		// Left to right in the order given, not sorted by length.
		expect(placed.map((p) => p.key)).toEqual(parts.map((p) => p.key));
		for (let i = 1; i < placed.length; i++) expect(placed[i].x).toBeGreaterThan(placed[i - 1].x);
		// All hang from the same top line.
		for (const [i, p] of placed.entries()) expect(p.y - parts[i].d / 2).toBeCloseTo(5);
		// A wider gap where the second set starts.
		const gap = (i: number) => placed[i].x - placed[i - 1].x;
		expect(gap(4)).toBeGreaterThan(gap(3));
	});

	it('leaves nothing out: a part too big to pack gets a plate of its own, centred', () => {
		// A 6-unit bin just fits the bed but not with the gap all round; a 7-unit one is bigger than the bed.
		const parts = [
			{ key: 'six', w: 251.5, d: 41.5 },
			{ key: 'seven', w: 293.5, d: 41.5 },
			{ key: 'small', w: 41.5, d: 41.5 },
			{ key: 'small', w: 41.5, d: 41.5 }
		];
		const { plates } = packPlates([{ name: 'Bins', parts }], bed);
		expect(plates.flatMap((p) => p.parts.map((q) => q.key)).sort()).toEqual(['seven', 'six', 'small', 'small']);
		for (const key of ['six', 'seven']) {
			const plate = plates.find((p) => p.parts.some((q) => q.key === key))!;
			expect(plate.parts).toEqual([{ key, x: 128, y: 128 }]);
		}
		// The small ones share a plate of their own.
		expect(plates.find((p) => p.parts[0].key === 'small')!.parts).toHaveLength(2);
	});

	it('centres a lone part on the whole bed where the print area leaves a strip out', () => {
		// The P1 and X1 keep an 18 mm strip at the front left clear: packed in 238 mm, moved along 18.
		const { plates } = packPlates([{ name: 'Bins', parts: [{ key: 'six', w: 251.5, d: 41.5 }] }], { w: 238, d: 256, x0: 18, y0: 0 });
		// 128 mm across the bed is 110 into the area.
		expect(plates[0].parts).toEqual([{ key: 'six', x: 110, y: 128 }]);
	});
});

describe('a prime tower, for labels in two colours', () => {
	it('keeps the back-left corner of every bin plate clear for it, and says where it goes', () => {
		const bins = Array.from({ length: 60 }, (_, i) => ({ key: `bin-${i}`, w: 41.5, d: 41.5 }));
		const sizes = Object.fromEntries(bins.map((b) => [b.key, b]));
		const { plates } = packPlates([{ name: 'Bins', parts: bins, tower: true }], bed);
		expect(plates.length).toBeGreaterThan(1);
		for (const plate of plates) {
			expect(overlap(plate, sizes)).toBe(false);
			expect(plate.tower).toEqual({ x: 5, y: 256 - 5 - PRIME_TOWER });
			// Nothing within a gap of the tower and its brim; everything on the bed.
			const t = { x0: 5 - 3 - 5, x1: 5 + PRIME_TOWER + 3 + 5, y0: 256 - 5 - PRIME_TOWER - 3 - 5, y1: 256 };
			for (const p of plate.parts) {
				const { w, d } = sizes[p.key];
				expect(p.x - w / 2 < t.x1 && p.x + w / 2 > t.x0 && p.y - d / 2 < t.y1 && p.y + d / 2 > t.y0).toBe(false);
				expect(p.x + w / 2).toBeLessThanOrEqual(256 - 5);
				expect(p.y + d / 2).toBeLessThanOrEqual(256 - 5);
			}
		}
		// Without it, the corner's used.
		expect(packPlates([{ name: 'Bins', parts: bins }], bed).plates[0].tower).toBeUndefined();
	});
});

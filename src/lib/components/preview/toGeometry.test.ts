import { BoxGeometry, BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { creaseLines } from './toGeometry';

const lineCount = (g: BufferGeometry) => g.getAttribute('position').count / 2;

describe('crease lines', () => {
	it('outlines every edge of a box', () => {
		// BoxGeometry keeps each face's corners separate; weld them as the builder's meshes are.
		const box = new BoxGeometry(10, 10, 10).toNonIndexed();
		const p = box.getAttribute('position').array;
		const ids = new Map<string, number>();
		const positions: number[] = [];
		const index: number[] = [];
		for (let i = 0; i < p.length / 3; i++) {
			const key = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].join(',');
			if (!ids.has(key)) {
				ids.set(key, ids.size);
				positions.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
			}
			index.push(ids.get(key)!);
		}
		const g = new BufferGeometry();
		g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
		g.setIndex(index);
		expect(lineCount(creaseLines(g))).toBe(12);
	});

	it('draws no line across a flat surface for a sliver or a lone edge', () => {
		// A flat square in two triangles, plus a zero-area sliver along its diagonal.
		const g = new BufferGeometry();
		g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 5, 5, 0]), 3));
		g.setIndex([0, 1, 2, 0, 2, 3, 0, 4, 2]);
		expect(lineCount(creaseLines(g))).toBe(0);
	});

	it('draws no line across a flat surface for a long, thin sliver facing the wrong way', () => {
		// A flat 180 × 10 strip, its diagonal split by a sliver 0.0004 mm wide that faces down:
		// big enough to have area, too thin to trust which way it faces (as a blank label's top had).
		const g = new BufferGeometry();
		g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 180, 0, 0, 180, 10, 0, 0, 10, 0, 90, 5.0004, 0]), 3));
		g.setIndex([0, 1, 2, 0, 4, 2, 0, 4, 3, 4, 2, 3]);
		expect(lineCount(creaseLines(g))).toBe(0);
	});
});

import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { MeshData } from '../geometry/build';
import { mergeMeshes, to3mf, toStl } from './files';

// A single right triangle in the XY plane, facing +Z.
const tri: MeshData = {
	positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
	indices: new Uint32Array([0, 1, 2])
};

describe('toStl', () => {
	it('writes a binary STL with normals and vertices', () => {
		const stl = toStl(tri);
		const view = new DataView(stl.buffer);
		expect(stl.byteLength).toBe(84 + 50);
		expect(view.getUint32(80, true)).toBe(1);
		expect(view.getFloat32(84 + 8, true)).toBeCloseTo(1); // normal z
		expect(view.getFloat32(84 + 12 + 12, true)).toBeCloseTo(10); // second vertex x
	});
});

describe('to3mf', () => {
	it('packages each part as a placed object', () => {
		const files = unzipSync(to3mf([{ name: 'a & b', mesh: tri, offset: [5, 6, 0] }, { name: 'c', mesh: tri }]));
		expect(Object.keys(files).sort()).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
		const model = strFromU8(files['3D/3dmodel.model']);
		expect(model).toContain('unit="millimeter"');
		expect(model).toContain('name="a &#38; b"');
		expect(model).toContain('transform="1 0 0 0 1 0 0 0 1 5 6 0"');
		expect(model.match(/<object /g)).toHaveLength(2);
	});
});

describe('mergeMeshes', () => {
	it('offsets vertices and re-bases triangle indices', () => {
		const merged = mergeMeshes([
			{ name: 'a', mesh: tri },
			{ name: 'b', mesh: tri, offset: [100, 0, 5] }
		]);
		expect(merged.positions.length).toBe(18);
		expect(Array.from(merged.indices)).toEqual([0, 1, 2, 3, 4, 5]);
		expect(Array.from(merged.positions.slice(9, 12))).toEqual([100, 0, 5]);
	});
});

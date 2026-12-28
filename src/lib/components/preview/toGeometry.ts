import { BufferAttribute, BufferGeometry } from 'three';
import type { MeshData } from '#lib/geometry/build.ts';

// Meshes are cached in the geometry client, so this keeps one GPU geometry per mesh.
const cache = new WeakMap<MeshData, BufferGeometry>();

export function toGeometry(mesh: MeshData): BufferGeometry {
	let geometry = cache.get(mesh);
	if (!geometry) {
		geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
		geometry.setIndex(new BufferAttribute(mesh.indices, 1));
		cache.set(mesh, geometry);
	}
	return geometry;
}

/**
 * Crease lines for a mesh: the edges where its surface turns by more than `angle` degrees,
 * giving each shape a crisp outline. Edges are matched by where their ends are (the mesh can
 * hold separate corners at one point). Unlike three's EdgesGeometry, triangles too thin to have
 * a reliable facing are skipped and unpaired edges aren't drawn, so slivers left over from the
 * modelling never show as stray lines across a flat surface.
 */
export function creaseLines(geometry: BufferGeometry, angle = 25): BufferGeometry {
	const p = geometry.getAttribute('position').array;
	const idx = geometry.index!.array;
	const cos = Math.cos((angle * Math.PI) / 180);
	const normals: number[][] = [];
	const open = new Map<string, number>();
	const lines: number[] = [];
	const where = (i: number) => Math.round(p[i * 3] * 1e4) + ',' + Math.round(p[i * 3 + 1] * 1e4) + ',' + Math.round(p[i * 3 + 2] * 1e4);
	for (let t = 0; t < idx.length; t += 3) {
		const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
		const u = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
		const v = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
		const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
		const len = Math.hypot(n[0], n[1], n[2]);
		// Too thin to say which way it faces: under a thousandth of a mm across (twice its area,
		// over its longest side). A long sliver can have area enough and still face any way,
		// even backwards, which would draw a line right across a flat face.
		const w = [p[c * 3] - p[b * 3], p[c * 3 + 1] - p[b * 3 + 1], p[c * 3 + 2] - p[b * 3 + 2]];
		const longest = Math.max(Math.hypot(u[0], u[1], u[2]), Math.hypot(v[0], v[1], v[2]), Math.hypot(w[0], w[1], w[2]));
		if (len < 2e-5 || len / longest < 1e-3) continue;
		const face = normals.push(n.map((x) => x / len)) - 1;
		for (const [i, j] of [[a, b], [b, c], [c, a]]) {
			const [wi, wj] = [where(i), where(j)];
			if (wi === wj) continue;
			const key = wi < wj ? wi + '|' + wj : wj + '|' + wi;
			const other = open.get(key);
			if (other === undefined) {
				open.set(key, face);
				continue;
			}
			open.delete(key);
			const m = normals[other];
			if (n[0] / len * m[0] + n[1] / len * m[1] + n[2] / len * m[2] < cos) lines.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
		}
	}
	const result = new BufferGeometry();
	result.setAttribute('position', new BufferAttribute(new Float32Array(lines), 3));
	return result;
}

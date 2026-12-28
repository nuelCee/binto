import type { MeshData } from '../geometry/build';
import type { NamedMesh } from './files';

/** Build plate of Bambu Lab X1/P1/A1 printers (mm). The A1 mini is 180. */
export const BED_MM = 256;
const GAP_MM = 5;

function footprint({ positions }: MeshData) {
	let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (let i = 0; i < positions.length; i += 3) {
		minX = Math.min(minX, positions[i]);
		maxX = Math.max(maxX, positions[i]);
		minY = Math.min(minY, positions[i + 1]);
		maxY = Math.max(maxY, positions[i + 1]);
		minZ = Math.min(minZ, positions[i + 2]);
	}
	return { minX, minY, minZ, w: maxX - minX, d: maxY - minY };
}

/**
 * Lay parts out on the build plate in rows (largest first), so a slicer opens
 * them on the bed rather than where they sit in the drawer. Parts that don't fit
 * continue past the bed edge; the slicer's Arrange spreads them over more plates.
 * A single part is centred.
 */
export function arrangeOnBed(parts: { name: string; mesh: MeshData }[], bed = BED_MM): NamedMesh[] {
	const items = parts.map((p) => ({ ...p, box: footprint(p.mesh) }));
	if (items.length === 1) {
		const { box } = items[0];
		return [{ ...parts[0], offset: [bed / 2 - box.minX - box.w / 2, bed / 2 - box.minY - box.d / 2, -box.minZ || 0] }];
	}

	items.sort((a, b) => b.box.d - a.box.d || b.box.w - a.box.w);
	const placed: NamedMesh[] = [];
	let x = GAP_MM;
	let y = GAP_MM;
	let rowDepth = 0;
	for (const { name, mesh, box } of items) {
		if (x > GAP_MM && x + box.w > bed - GAP_MM) {
			x = GAP_MM;
			y += rowDepth + GAP_MM;
			rowDepth = 0;
		}
		placed.push({ name, mesh, offset: [x - box.minX, y - box.minY, -box.minZ || 0] });
		x += box.w + GAP_MM;
		rowDepth = Math.max(rowDepth, box.d);
	}
	return placed;
}

/**
 * A part moved so its footprint is centred on the origin and it stands on Z = 0, as bins
 * are built, with its footprint's size (mm): ready to place on a plate by its centre.
 */
export function standOnBed(mesh: MeshData): { mesh: MeshData; w: number; d: number };
/** ...and `with` (its label's letters, say) moved the same way, so it keeps its place on it. */
export function standOnBed(mesh: MeshData, with_: MeshData): { mesh: MeshData; w: number; d: number; with: MeshData };
export function standOnBed(mesh: MeshData, with_?: MeshData) {
	const box = footprint(mesh);
	const [cx, cy] = [box.minX + box.w / 2, box.minY + box.d / 2];
	const move = (m: MeshData): MeshData => {
		const positions = new Float32Array(m.positions.length);
		for (let i = 0; i < positions.length; i += 3) {
			positions[i] = m.positions[i] - cx;
			positions[i + 1] = m.positions[i + 1] - cy;
			positions[i + 2] = m.positions[i + 2] - box.minZ;
		}
		return { positions, indices: m.indices };
	};
	return { mesh: move(mesh), w: box.w, d: box.d, ...(with_ && { with: move(with_) }) };
}

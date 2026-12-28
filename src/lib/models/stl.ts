import type { MeshData } from '../geometry/build';

/** The biggest file taken in (bytes): past this, a browser struggles to show it. */
export const MAX_STL_BYTES = 60 * 1024 * 1024;

/**
 * What a model is called, from its file's name: without ".stl" (or ".step"), or what model sites put round
 * the name they export under ("obj_1_" in front, ".stl_1" behind), with spaces for underscores
 * and a capital to start. "obj_1_skadis battery.stl_1.stl" is "Skadis battery".
 */
export function modelName(fileName: string): string {
	const name = fileName
		.replace(/(\.(stl|step|stp)(_\d+)?)+$/i, '')
		.replace(/^obj_\d+_/i, '')
		.replace(/[_\s]+/g, ' ')
		.trim();
	return name ? name[0].toUpperCase() + name.slice(1) : 'Import';
}

/** Corners closer than this are one (mm): an STL lists every triangle's corners on its own. */
const WELD = 1e-4;

/**
 * An STL, binary or text, as a mesh with its triangles joined at their corners (slicers take
 * loose ones for a broken model). STLs have no units: they're read as millimetres, as slicers
 * do. Throws, in words to show, if it isn't one or has nothing in it.
 */
export function parseStl(bytes: Uint8Array): MeshData {
	const corners = binaryCorners(bytes) ?? textCorners(bytes);
	if (!corners) throw new Error('It isn’t an STL, or it’s damaged.');
	for (const v of corners) if (!Number.isFinite(v)) throw new Error('It isn’t an STL, or it’s damaged.');
	const mesh = weld(corners);
	if (!mesh.indices.length) throw new Error('There’s no model in it.');
	return mesh;
}

/** Nine numbers a triangle, or null if the file's length doesn't match a binary STL's count. */
function binaryCorners(bytes: Uint8Array): Float32Array | null {
	if (bytes.length < 84) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const n = view.getUint32(80, true);
	// Some writers leave a little after the last triangle. (A text one's "count" is letters: far too many.)
	if (bytes.length < 84 + n * 50) return null;
	const out = new Float32Array(n * 9);
	for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) out[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
	return out;
}

function textCorners(bytes: Uint8Array): Float32Array | null {
	if (!/^\s*solid/i.test(new TextDecoder().decode(bytes.subarray(0, 200)))) return null;
	const text = new TextDecoder().decode(bytes);
	const out: number[] = [];
	for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) out.push(Number(m[1]), Number(m[2]), Number(m[3]));
	return out.length % 9 ? null : new Float32Array(out);
}

/** Triangles joined where their corners meet; ones with no area left are dropped. */
function weld(corners: Float32Array): MeshData {
	const count = corners.length / 3;
	const size = 2 ** Math.ceil(Math.log2(Math.max(16, count * 2)));
	const table = new Int32Array(size).fill(-1);
	const positions = new Float32Array(corners.length);
	const grid = new Float64Array(corners.length);
	let used = 0;
	const at = new Uint32Array(count);
	for (let i = 0; i < count; i++) {
		const [x, y, z] = [Math.round(corners[i * 3] / WELD), Math.round(corners[i * 3 + 1] / WELD), Math.round(corners[i * 3 + 2] / WELD)];
		let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)) >>> 0;
		h = (h ^ (h >>> 15)) & (size - 1);
		for (;;) {
			const v = table[h];
			if (v < 0) {
				table[h] = used;
				grid.set([x, y, z], used * 3);
				positions.set([corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2]], used * 3);
				at[i] = used++;
				break;
			}
			if (grid[v * 3] === x && grid[v * 3 + 1] === y && grid[v * 3 + 2] === z) {
				at[i] = v;
				break;
			}
			h = (h + 1) & (size - 1);
		}
	}
	const indices = new Uint32Array(count);
	let n = 0;
	for (let i = 0; i < count; i += 3) {
		const [a, b, c] = [at[i], at[i + 1], at[i + 2]];
		if (a === b || b === c || c === a) continue;
		indices.set([a, b, c], n);
		n += 3;
	}
	return { positions: positions.slice(0, used * 3), indices: indices.slice(0, n) };
}

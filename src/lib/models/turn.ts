import type { MeshData } from '../geometry/build';
import type { Turn } from './types';

export const AS_IT_IS: Turn = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Quarter turns: spun round where it stands, rolled over sideways (clockwise, seen from the front), and tipped forward. */
export const QUARTER = {
	floor: [0, 1, 0, -1, 0, 0, 0, 0, 1] as Turn,
	board: [0, 0, 1, 0, 1, 0, -1, 0, 0] as Turn,
	tip: [1, 0, 0, 0, 0, -1, 0, 1, 0] as Turn
};

/** One turn after another: `b`, then `a`. */
export function after(a: Turn, b: Turn): Turn {
	const out: Turn = [];
	for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] || 0);
	return out;
}

/** The same turn, undone. */
export const undone = (t: Turn): Turn => [t[0], t[3], t[6], t[1], t[4], t[7], t[2], t[5], t[8]];

export const isTurned = (t: Turn) => t.some((v, i) => v !== AS_IT_IS[i]);

/** All 24 ways round a model can be, the way it is first. */
export const EVERY_WAY: Turn[] = (() => {
	const ways = [AS_IT_IS];
	for (let i = 0; i < ways.length; i++)
		for (const q of Object.values(QUARTER)) {
			const next = after(q, ways[i]);
			if (!ways.some((w) => w.every((v, k) => v === next[k]))) ways.push(next);
		}
	return ways;
})();

export function turnMesh({ positions, indices }: MeshData, t: Turn): MeshData {
	const p = new Float32Array(positions.length);
	for (let i = 0; i < p.length; i += 3) {
		const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]];
		p[i] = t[0] * x + t[1] * y + t[2] * z;
		p[i + 1] = t[3] * x + t[4] * y + t[5] * z;
		p[i + 2] = t[6] * x + t[7] * y + t[8] * z;
	}
	return { positions: p, indices };
}

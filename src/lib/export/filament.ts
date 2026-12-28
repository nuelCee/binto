import type { MeshData } from '../geometry/build';

/**
 * A rough filament estimate, close to what a slicer reports with its default settings.
 * Slicers print a solid shell over every surface and fill the inside sparsely, so each
 * part is its surface area times the shell thickness (never more than the whole part),
 * plus the rest of its volume at the infill density. Gridfinity bins are mostly thin
 * walls, so most of them comes out solid.
 */
/** PLA, g/cm³. */
const PLA_DENSITY = 1.24;
/** Average solid shell under each surface (mm): two 0.42 mm walls, ~1 mm top, 0.6 mm bottom. */
const SHELL = 0.8;
/** Sparse infill, as a fraction of the space inside the shell. */
const INFILL = 0.15;
export const SPOOL_GRAMS = 1000;

/** Volume (mm³) and surface area (mm²) of a closed mesh. */
export function meshMeasure({ positions: p, indices }: MeshData): { volume: number; area: number } {
	let volume = 0;
	let area = 0;
	for (let i = 0; i < indices.length; i += 3) {
		const a = indices[i] * 3;
		const b = indices[i + 1] * 3;
		const c = indices[i + 2] * 3;
		const [ax, ay, az] = [p[a], p[a + 1], p[a + 2]];
		const [ux, uy, uz] = [p[b] - ax, p[b + 1] - ay, p[b + 2] - az];
		const [vx, vy, vz] = [p[c] - ax, p[c + 1] - ay, p[c + 2] - az];
		const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
		// Signed volume of the tetrahedron from the origin, and the triangle's area.
		volume += (ax * nx + ay * ny + az * nz) / 6;
		area += Math.hypot(nx, ny, nz) / 2;
	}
	return { volume: Math.abs(volume), area };
}

/** Grams of PLA to print one part. */
export function filamentGrams(mesh: MeshData): number {
	const { volume, area } = meshMeasure(mesh);
	const shell = Math.min(volume, area * SHELL);
	return ((shell + (volume - shell) * INFILL) / 1000) * PLA_DENSITY;
}

/** A rounded weight ("640 g", "1.3 kg") and how many 1 kg spools it takes. */
export function filamentAmount(grams: number): { amount: string; spools: number } {
	const g = grams < 100 ? Math.max(1, Math.round(grams / 5) * 5) : Math.round(grams / 10) * 10;
	return {
		amount: g >= 1000 ? `${(g / 1000).toFixed(1).replace(/\.0$/, '')} kg` : `${g} g`,
		spools: Math.max(1, Math.ceil(grams / SPOOL_GRAMS))
	};
}

/** "about 640 g of PLA, one 1 kg spool" */
export function describeFilament(grams: number): string {
	const { amount, spools } = filamentAmount(grams);
	return `about ${amount} of PLA, ${spools === 1 ? 'one 1 kg spool' : `${spools} × 1 kg spools`}`;
}

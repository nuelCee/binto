import type { Occt } from 'occt-import-js';
import { toStl } from '../export/files';
import type { MeshData } from '../geometry/build';

/**
 * How finely a STEP file's curves are turned into flat triangles: none further than this from
 * the true surface (mm), and no bend between two sharper than this (radians). Fine enough to
 * print round; an STL from a slicer is about as fine.
 */
const FINE = { linearDeflection: 0.02, angularDeflection: 0.2 };

export const isStep = (name: string) => /\.(step|stp)$/i.test(name);

/**
 * A STEP file as triangles: every body in it, in one mesh, in millimetres. A STEP describes
 * exact surfaces, so it takes a CAD engine (OpenCascade, see step.worker.ts) to read one.
 * Throws, in words to show, if it isn't one or has nothing solid in it.
 */
export function readStep(occt: Occt, bytes: Uint8Array): MeshData {
	const read = occt.ReadStepFile(bytes, { linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', ...FINE });
	if (!read?.success) throw new Error('It isn’t a STEP file, or it’s damaged.');
	const bodies = read.meshes.filter((m) => m.index.array.length);
	if (!bodies.length) throw new Error('There’s no model in it.');
	const positions = new Float32Array(bodies.reduce((n, m) => n + m.attributes.position.array.length, 0));
	const indices = new Uint32Array(bodies.reduce((n, m) => n + m.index.array.length, 0));
	let [p, i] = [0, 0];
	for (const m of bodies) {
		const first = p / 3;
		positions.set(m.attributes.position.array, p);
		for (const v of m.index.array) indices[i++] = first + v;
		p += m.attributes.position.array.length;
	}
	return { positions, indices };
}

/** A STEP file as a binary STL: what Binto keeps and works from, as it does a model that came as one. */
export const stepToStl = (occt: Occt, bytes: Uint8Array): Uint8Array<ArrayBuffer> => toStl(readStep(occt, bytes));

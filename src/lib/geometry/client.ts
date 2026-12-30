import type { RoundedSpot } from '../gridfinity/layout';
import type { PlatePiece } from '../gridfinity/split';
import { bodyCornerRadius } from '../gridfinity/layout';
import type { Bin, CornerStyle, Cutout, Drawer, Vec2 } from '../gridfinity/types';
import type { MeshData } from './build';
import type { ModelRead, ModelUse } from '../models/read';
import type { ImportedModel, Turn } from '../models/types';
import { hasPhoto, loadPhoto } from '../state/photos';
import type { GeometryRequest, GeometryResponse } from './geometry.worker';

type Answer = MeshData | MeshData[] | Vec2[][] | ModelRead;
type Pending = { resolve: (m: Answer) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
	if (worker) return worker;
	worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
	worker.onmessage = (e: MessageEvent<GeometryResponse>) => {
		const res = e.data;
		const p = pending.get(res.id);
		if (!p) return;
		pending.delete(res.id);
		if (!res.ok) p.reject(new Error(res.error));
		else if ('polygons' in res) p.resolve(res.polygons);
		else if ('read' in res) p.resolve(res.read);
		else p.resolve('meshes' in res ? res.meshes : { positions: res.positions, indices: res.indices });
	};
	return worker;
}

type Request = GeometryRequest extends infer R ? (R extends GeometryRequest ? Omit<R, 'id'> : never) : never;

function send<T extends Answer = MeshData>(req: Request): Promise<T> {
	const id = nextId++;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve: resolve as Pending['resolve'], reject });
		getWorker().postMessage({ ...req, id });
	});
}

// Identical bins share one mesh, and moving a bin never triggers a rebuild,
// because position is not part of the key.
const MAX_CACHE = 200;
const cache = new Map<string, Promise<MeshData>>();

function cached(key: string, build: () => Promise<MeshData>): Promise<MeshData> {
	const hit = cache.get(key);
	if (hit) {
		cache.delete(key);
		cache.set(key, hit);
		return hit;
	}
	const p = build();
	p.catch(() => cache.delete(key));
	cache.set(key, p);
	if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
	return p;
}

/** The shape of a bin, ignoring where it sits in the drawer, with the drawer's corner style applied. */
export function binShape(bin: Bin, corners: CornerStyle | undefined): Bin {
	const shape = { ...bin, id: '', x: 0, y: 0, cornerRadius: bodyCornerRadius(bin, corners) };
	// An imported one is its file, however it's turned: not what it's called, or how it's drawn.
	if (bin.model) {
		const { id, size, turned } = bin.model;
		shape.model = { id, name: '', size, ...(turned && { turned }) };
	}
	// The same bin on any layer, and whatever colour its label prints in (the letters are the same).
	delete shape.layer;
	delete shape.twoColourLabel;
	if (shape.cutouts.some((c) => c.twoColourLabel)) shape.cutouts = shape.cutouts.map(({ twoColourLabel: _, ...c }) => c);
	// A blank label prints nothing, whatever name or icon it once had.
	if (bin.blankLabel) {
		delete shape.label;
		delete shape.icon;
	}
	return shape;
}

export function buildBin(bin: Bin, corners: CornerStyle | undefined): Promise<MeshData> {
	if (bin.model) return buildModel(bin.model, 'bin');
	const shape = binShape(bin, corners);
	return cached('bin:' + JSON.stringify(shape), () => send({ kind: 'bin', bin: shape }));
}

/** `rounded`: bins rounder than standard, whose cells follow their corners (see build.ts). */
/** The letters of a bin's name, filling their engraving (empty if it has no name). */
/**
 * What's printed in a bin's second filament: its own name and icon when they're coloured, and
 * its pockets' names that are. The key the preview and print files share it by.
 */
export function labelShape(bin: Bin, corners: CornerStyle | undefined): Bin {
	const shape = { ...binShape(bin, corners), cutouts: bin.cutouts };
	if (!bin.twoColourLabel) {
		delete shape.label;
		delete shape.icon;
	}
	return shape;
}

export function buildBinLabel(bin: Bin, corners: CornerStyle | undefined): Promise<MeshData> {
	const shape = labelShape(bin, corners);
	return cached('label:' + JSON.stringify(shape), () => send({ kind: 'binLabel', bin: shape }));
}

// --- Models brought in as STLs. Files are read from browser storage; one that couldn't be kept
// there (a private window) stays here for as long as the page is open.
const unkept = new Map<string, Blob>();
export const holdModel = (id: string, stl: Blob) => void unkept.set(id, stl);

/** Work out what an STL is like: its size, its look on the canvas, and a holder's hooks. Throws, in words to show, if it can't be used. */
export async function readModel(stl: Blob, use: ModelUse, turned?: Turn): Promise<ModelRead> {
	return send<ModelRead>({ kind: 'readModel', stl: new Uint8Array(await stl.arrayBuffer()), use, turned });
}

/** An imported model's file, or null when it isn't in this browser. */
export const modelFile = async (id: string): Promise<Blob | null> => unkept.get(id) ?? (await loadPhoto(id));

export const hasModelFile = async (id: string): Promise<boolean> => unkept.has(id) || (await hasPhoto(id));

/** An imported model's mesh, placed as a bin (standing on 0, its middle at 0, 0) or as a holder's piece. */
export function buildModel({ id, name, turned }: Pick<ImportedModel, 'id' | 'name' | 'turned'>, use: ModelUse): Promise<MeshData> {
	return cached('model:' + JSON.stringify([id, use, turned ?? null]), async () => {
		const file = await modelFile(id);
		if (!file) throw new Error(`The STL for “${name}” isn’t in this browser. Add it again from its card.`);
		return send({ kind: 'model', stl: new Uint8Array(await file.arrayBuffer()), use, turned: turned && [...turned] });
	});
}

export function buildBaseplate(drawer: Drawer, rounded: RoundedSpot[] = []): Promise<MeshData> {
	return cached('plate:' + JSON.stringify([drawer, rounded]), () => send({ kind: 'baseplate', drawer, rounded }));
}

/** Fit-test plates for a traced tool, one per clearance (not cached: built on demand). */
export function buildFitTest(cutout: Cutout, clearances: number[]): Promise<MeshData[]> {
	return send<MeshData[]>({ kind: 'fitTest', cutout, clearances });
}

/** Grow or shrink a flat outline in steps (mm, rounded joins); see `offsetOutline` in build.ts. */
export function offsetOutline(polys: Vec2[][], steps: number[]): Promise<Vec2[][]> {
	return send<Vec2[][]>({ kind: 'offsetOutline', polys, steps });
}

/** A cutout's pocket as it's cut, its finger grip made one with it: polygons in its own frame, y down (see `cutoutSection` in build.ts). */
export function cutoutOutline(cutout: Cutout): Promise<Vec2[][]> {
	return send<Vec2[][]>({ kind: 'cutoutOutline', cutout });
}

/** The baseplate test's strips (see testStrips), across then along, each centred on the origin (built on demand). */
export function buildBaseplateTest(drawer: Drawer, strips: { across: PlatePiece[]; along: PlatePiece[] }): Promise<MeshData[]> {
	return send<MeshData[]>({ kind: 'baseplateTest', drawer, strips });
}

/** The baseplate cut into bed-sized pieces, each centred on the origin (built on demand). */
export function buildBaseplatePieces(drawer: Drawer, pieces: PlatePiece[], rounded: RoundedSpot[] = []): Promise<MeshData[]> {
	return send<MeshData[]>({ kind: 'baseplatePieces', drawer, pieces, rounded });
}

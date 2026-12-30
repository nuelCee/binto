import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import type { RoundedSpot } from '../gridfinity/layout';
import type { PlatePiece } from '../gridfinity/split';
import type { Bin, Cutout, Drawer, Vec2 } from '../gridfinity/types';
import { createBuilder } from './build';
import { createModelReader, type ModelRead, type ModelUse } from '../models/read';
import { parseStl } from '../models/stl';
import type { Turn } from '../models/types';
import { loadLabelFonts } from './fonts';

export type GeometryRequest =
	| { id: number; kind: 'bin'; bin: Bin }
	| { id: number; kind: 'binLabel'; bin: Bin }
	| { id: number; kind: 'baseplate'; drawer: Drawer; rounded: RoundedSpot[] }
	| { id: number; kind: 'fitTest'; cutout: Cutout; clearances: number[] }
	| { id: number; kind: 'offsetOutline'; polys: Vec2[][]; steps: number[] }
	| { id: number; kind: 'cutoutOutline'; cutout: Cutout }
	| { id: number; kind: 'baseplatePieces'; drawer: Drawer; pieces: PlatePiece[]; rounded: RoundedSpot[] }
	| { id: number; kind: 'baseplateTest'; drawer: Drawer; strips: { across: PlatePiece[]; along: PlatePiece[] } }
	/** An STL someone brought in: what it's like, or its mesh, placed as a bin or a holder. */
	| { id: number; kind: 'readModel'; stl: Uint8Array; use: ModelUse; turned?: Turn }
	| { id: number; kind: 'model'; stl: Uint8Array; use: ModelUse; turned?: Turn };

export type GeometryResponse =
	| { id: number; ok: true; positions: Float32Array; indices: Uint32Array }
	| { id: number; ok: true; meshes: { positions: Float32Array; indices: Uint32Array }[] }
	| { id: number; ok: true; polygons: Vec2[][] }
	| { id: number; ok: true; read: ModelRead }
	| { id: number; ok: false; error: string };

const ready = Promise.all([Module({ locateFile: () => wasmUrl }), loadLabelFonts()]).then(([wasm, fonts]) => {
	wasm.setup();
	return { ...createBuilder(wasm, { fonts }), models: createModelReader(wasm) };
});

self.onmessage = async (e: MessageEvent<GeometryRequest>) => {
	const req = e.data;
	try {
		const builder = await ready;
		if (req.kind === 'offsetOutline' || req.kind === 'cutoutOutline') {
			const polygons = req.kind === 'cutoutOutline' ? builder.cutoutOutline(req.cutout) : builder.offsetOutline(req.polys, req.steps);
			self.postMessage({ id: req.id, ok: true, polygons } satisfies GeometryResponse);
			return;
		}
		if (req.kind === 'readModel') {
			const read = builder.models.read(parseStl(req.stl), req.use, req.turned);
			self.postMessage({ id: req.id, ok: true, read } satisfies GeometryResponse);
			return;
		}
		if (req.kind === 'fitTest' || req.kind === 'baseplatePieces' || req.kind === 'baseplateTest') {
			const meshes =
				req.kind === 'fitTest'
					? builder.fitTest(req.cutout, req.clearances)
					: req.kind === 'baseplateTest'
						? builder.baseplateTest(req.drawer, req.strips)
						: builder.baseplatePieces(req.drawer, req.pieces, req.rounded);
			const transfer = meshes.flatMap((m) => [m.positions.buffer, m.indices.buffer]);
			self.postMessage({ id: req.id, ok: true, meshes } satisfies GeometryResponse, { transfer });
			return;
		}
		const mesh =
			req.kind === 'model' ? builder.models.mesh(parseStl(req.stl), req.use, req.turned) : req.kind === 'bin' ? builder.bin(req.bin) : req.kind === 'binLabel' ? builder.binLabel(req.bin) : builder.baseplate(req.drawer, req.rounded);
		const res: GeometryResponse = { id: req.id, ok: true, ...mesh };
		self.postMessage(res, { transfer: [mesh.positions.buffer, mesh.indices.buffer] });
	} catch (err) {
		self.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies GeometryResponse);
	}
};

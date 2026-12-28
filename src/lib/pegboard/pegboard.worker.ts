import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { loadLabelFonts } from '#lib/geometry/fonts.ts';
import { createPegboardBuilder, type ForkPiece } from './build';
import type { PegBin } from './bin';
import type { Hanger } from './hanger';
import type { ToolRack } from './rack';
import type { ForkRequest } from './fork';
import type { Vec2 } from '#lib/gridfinity/types.ts';

export type PegboardRequest = { id: number; kind: 'fork'; req: ForkRequest } | { id: number; kind: 'bin'; bin: PegBin } | { id: number; kind: 'rack'; rack: ToolRack } | { id: number; kind: 'hanger'; hanger: Hanger } | { id: number; kind: 'calm'; outline: Vec2[][] };

export type PegboardResponse =
	| { id: number; ok: true; pieces: ForkPiece[] }
	| { id: number; ok: true; polys: Vec2[][] }
	| { id: number; ok: false; error: string };

const ready = Promise.all([Module({ locateFile: () => wasmUrl }), loadLabelFonts()]).then(([wasm, fonts]) => {
	wasm.setup();
	return createPegboardBuilder(wasm, { fonts });
});

self.onmessage = async (e: MessageEvent<PegboardRequest>) => {
	const msg = e.data;
	try {
		const builder = await ready;
		if (msg.kind === 'calm') {
			self.postMessage({ id: msg.id, ok: true, polys: builder.calmOutline(msg.outline) } satisfies PegboardResponse);
			return;
		}
		const pieces = msg.kind === 'fork' ? builder.fork(msg.req) : msg.kind === 'bin' ? builder.pegBin(msg.bin) : msg.kind === 'hanger' ? builder.hanger(msg.hanger) : builder.toolRack(msg.rack);
		const meshes = pieces.flatMap((p) => (p.ok ? [p.mesh, ...(p.label ? [p.label] : [])] : []));
		self.postMessage({ id: msg.id, ok: true, pieces } satisfies PegboardResponse, {
			transfer: meshes.flatMap((m) => [m.positions.buffer, m.indices.buffer])
		});
	} catch (err) {
		self.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies PegboardResponse);
	}
};

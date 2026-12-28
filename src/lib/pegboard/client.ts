import type { ForkPiece } from './build';
import type { PegBin } from './bin';
import type { Hanger } from './hanger';
import type { ToolRack } from './rack';
import type { ForkRequest } from './fork';
import type { Vec2 } from '#lib/gridfinity/types.ts';
import type { PegboardRequest, PegboardResponse } from './pegboard.worker';

type Pending = { resolve: (r: never) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
	if (worker) return worker;
	worker = new Worker(new URL('./pegboard.worker.ts', import.meta.url), { type: 'module' });
	worker.onmessage = (e: MessageEvent<PegboardResponse>) => {
		const res = e.data;
		const p = pending.get(res.id);
		if (!p) return;
		pending.delete(res.id);
		if (!res.ok) p.reject(new Error(res.error));
		else p.resolve(('polys' in res ? res.polys : res.pieces) as never);
	};
	return worker;
}

type Request = PegboardRequest extends infer R ? (R extends PegboardRequest ? Omit<R, 'id'> : never) : never;

function send<T>(req: Request): Promise<T> {
	const id = nextId++;
	return new Promise<T>((resolve, reject) => {
		pending.set(id, { resolve, reject });
		getWorker().postMessage({ ...req, id });
	});
}

/** The holder for a traced tool: a piece per box, each with its outline and where it hangs. */
export const buildFork = (req: ForkRequest) => send<ForkPiece[]>({ kind: 'fork', req });

/** A bin for the pegboard, in one piece. */
export const buildPegBin = (bin: PegBin) => send<ForkPiece[]>({ kind: 'bin', bin });

/** A tool rack for the pegboard, in one piece. */
export const buildToolRack = (rack: ToolRack) => send<ForkPiece[]>({ kind: 'rack', rack });

/** A single hook for the pegboard, in one piece. */
export const buildHanger = (hanger: Hanger) => send<ForkPiece[]>({ kind: 'hanger', hanger });

/** A traced tool's outline as a smooth, rounded silhouette round it (wall mm), for the space it takes. */
export const calmOutline = (outline: Vec2[][]) => send<Vec2[][]>({ kind: 'calm', outline });

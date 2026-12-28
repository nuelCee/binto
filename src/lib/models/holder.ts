import type { Holder } from '../pegboard/types';
import type { Slot } from '../pegboard/skadis';
import type { ModelRead } from './read';
import type { ImportedModel } from './types';

/** An imported model hung on a board: one piece, the model itself, pinned to `slot` by its first hook. */
export function importedHolder({ id, name }: Pick<ImportedModel, 'id' | 'name'>, { size, turned, front = [], hooks = [[0, 0]] }: ModelRead, holderId: string, slot: Slot): Holder {
	const [w, d, h] = size;
	return {
		id: holderId,
		slot,
		hook: hooks[0],
		outline: [],
		boxes: [{ x0: -w / 2, x1: w / 2, z0: 0, z1: h }],
		clearance: 0,
		thickness: d,
		plateHeight: h,
		front,
		model: { id, name, size, hooks, ...(turned && { turned }) }
	};
}

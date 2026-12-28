import { buildModel } from '../geometry/client';
import type { ForkPiece } from './build';
import { buildFork, buildHanger, buildPegBin, buildToolRack } from './client';
import type { Vec2 } from '../gridfinity/types';
import { DEFAULT_FORK, HOUSE_LOOK, type Box } from './fork';
import { SKADIS, slotCentre } from './skadis';
import type { Holder } from './types';

/**
 * The printed pieces of holders hung on boards, built once per shape and shared: moving a
 * holder to another slot, or showing its board again, never builds it again.
 */

/** Shapes kept, newest last; the oldest go first. */
const KEEP = 40;
const cache = new Map<string, Promise<ForkPiece[]>>();

/** What a holder's pieces depend on: its slot doesn't change them. */
export const holderShapeKey = (h: Holder) =>
	h.model
		? JSON.stringify(['model', h.model.id, h.model.turned ?? null])
		: h.bin
			? JSON.stringify(['bin', h.bin.width, h.bin.depth, h.bin.height, h.bin.label?.trim() ?? '', h.bin.icon ?? '', !!h.bin.clip, h.bin.dividers ?? [], h.bin.labelAt ?? null])
		: h.rack
			? JSON.stringify(['rack', h.rack.holes, h.rack.spacing])
			: h.hanger
				? JSON.stringify(['hanger', h.hanger.reach])
				: JSON.stringify([h.outline, h.boxes, h.clearance, h.thickness, h.plateHeight, h.liftOut ?? 'forward', h.label?.trim() ?? '', h.icon ?? '', h.style ?? 'fitted', h.pegs ?? [], h.labelAt ?? null]);

export function holderPieces(h: Holder): Promise<ForkPiece[]> {
	const key = holderShapeKey(h);
	let pieces = cache.get(key);
	if (!pieces) {
		// Plain copies from the key: the holder itself may be reactive state, which can't go to a worker.
		if (h.model) {
			const { id, name } = h.model;
			const [, , turned] = JSON.parse(key);
			// (Its drawing goes with the file and how it's turned, so with the key too.)
			const { front, box, hook, height } = JSON.parse(JSON.stringify({ front: h.front, box: h.boxes[0], hook: h.hook, height: h.plateHeight })) as { front: Vec2[][]; box: Box; hook: Vec2; height: number };
			const mount = { x0: box.x0, x1: box.x1, height, columns: [hook[0]], hookZ: hook[1], pegZ: null };
			pieces = buildModel({ id, name, ...(turned && { turned }) }, 'holder').then((mesh): ForkPiece[] => [{ ok: true, mesh, profile: [], plate: front, mount }]);
		} else if (h.rack) {
			const [, holes, spacing] = JSON.parse(key);
			pieces = buildToolRack({ holes, spacing });
		} else if (h.hanger) {
			const [, reach] = JSON.parse(key);
			pieces = buildHanger({ reach });
		} else if (h.bin) {
			const [, width, depth, height, label, icon, clip, dividers, labelAt] = JSON.parse(key);
			pieces = buildPegBin({ width, depth, height, ...(label && { label }), ...(icon && { icon }), ...(clip && { clip }), ...(dividers.length && { dividers }), ...(labelAt && { labelAt }) });
		} else {
			const [outline, boxes, clearance, thickness, plateHeight, liftOut, name, icon, style, pegs, at] = JSON.parse(key);
			const settings = { ...DEFAULT_FORK, clearance, thickness, plateHeight, liftOut, style, look: { ...HOUSE_LOOK } };
			pieces = buildFork({ outline, boxes, settings, ...(pegs.length && { pegs }), ...((name || icon) && { label: { name, icon, ...(at && { at }) } }) });
		}
		cache.set(key, pieces);
		pieces.catch(() => cache.delete(key));
		while (cache.size > KEEP) cache.delete(cache.keys().next().value!);
	}
	return pieces;
}

/**
 * Where a holder's own frame (wall mm, z up) lands on its board, in the board's 3D frame:
 * x from the board's left edge, z up from its bottom edge.
 */
export function hungAt(h: Holder, boardHeight: number): { x: number; z: number } {
	const [sx, sy] = slotCentre(h.slot);
	// The hook's arm rests on the slot's bottom edge, half a slot below its centre.
	return { x: sx - h.hook[0], z: boardHeight - sy - SKADIS.slotHeight / 2 - h.hook[1] };
}

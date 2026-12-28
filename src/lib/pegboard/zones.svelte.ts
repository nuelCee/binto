import type { Vec2 } from '../gridfinity/types';
import { calmOutline } from './client';
import { joinedBoards } from './joined';
import { placeShape, rectShape, type Shape } from './space';
import { screwRects } from './skadis';
import type { Holder, PlacedPegboard } from './types';

/**
 * The zone each tool takes on a pegboard: its traced outline calmed into soft curves (notches
 * filled, bumps rounded off) and stood a few mm off it, worked out in the background and kept
 * by outline. Until a tool's zone is ready, its outline as traced stands in.
 */
const zones = new Map<string, Vec2[][]>();
const pending = new Set<string>();
let ready = $state(0);

/** The tool's zone (wall mm), or its outline while the zone is worked out. */
export function toolZone(outline: Vec2[][]): Vec2[][] {
	void ready;
	if (!outline.length) return [];
	const key = JSON.stringify(outline);
	const zone = zones.get(key);
	if (zone) return zone;
	if (!pending.has(key) && typeof Worker !== 'undefined') {
		pending.add(key);
		calmOutline(JSON.parse(key))
			.then((polys) => {
				zones.set(key, polys);
				ready++;
			})
			.catch(() => {})
			.finally(() => pending.delete(key));
	}
	return outline;
}

/** The space a holder takes, hung where it is (or at `slot`): its blocks and its tool's zone. */
export const holderShape = (h: Pick<Holder, 'front' | 'outline' | 'hook' | 'slot'>, slot = h.slot): Shape =>
	placeShape([...h.front, ...toolZone(h.outline)], h.hook, slot);

/** The shape a holder takes, in its own frame (wall mm), for placing it. */
export const holderShapeLocal = (h: Pick<Holder, 'front' | 'outline'>): Vec2[][] => [...h.front, ...toolZone(h.outline)];

/** Everything already on a board, but `except`: its holders' shapes and the screws' caps. */
export const takenOn = (board: PlacedPegboard, except?: string): Shape[] => [
	...board.holders.filter((h) => h.id !== except).map((h) => holderShape(h)),
	...screwRects(board.width, board.height).map(rectShape)
];

/** A shape moved by (dx, dy). */
const moved = (s: Shape, dx: number, dy: number): Shape =>
	dx || dy
		? { polys: s.polys.map((p) => p.map(([x, y]): Vec2 => [x + dx, y + dy])), box: { x0: s.box.x0 + dx, x1: s.box.x1 + dx, y0: s.box.y0 + dy, y1: s.box.y1 + dy } }
		: s;

/**
 * Everything on a board and the boards joined to it, but `except`, in its board mm: what a holder
 * reaching across onto them could run into.
 */
export const takenAround = (boards: readonly PlacedPegboard[], board: PlacedPegboard, except?: string): Shape[] =>
	joinedBoards(boards, board).flatMap(({ board: b, dx, dy }) => takenOn(b, except).map((s) => moved(s, dx, dy)));

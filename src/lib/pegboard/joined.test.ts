import { describe, expect, it } from 'vitest';
import { binHolder, binHooks, binRect } from './bin';
import { boardsJoin, groupSlots, hangsOn, holderHooks, holdersAcross, hookSlots, joinedBoards, onBoards, rehomeHolders, snapJoined } from './joined';
import { slotCentre, type Slot } from './skadis';
import type { Holder, PlacedPegboard } from './types';

const board = (id: string, x: number, y: number, holders: Holder[] = []): PlacedPegboard => ({ id, name: id, x, y, width: 560, height: 560, holders });

describe('joined pegboards', () => {
	it('joins boards flush side by side or one above another, their slots in line', () => {
		const a = board('a', 0, 0);
		expect(boardsJoin(a, board('b', 560, 0))).toBe(true);
		expect(boardsJoin(a, board('b', 0, 560))).toBe(true);
		// A slot's step up or down along the join: the rows don't carry on.
		expect(boardsJoin(a, board('b', 560, 20))).toBe(false);
		expect(boardsJoin(a, board('b', 560, 40))).toBe(true);
		// Not touching, or only at a corner.
		expect(boardsJoin(a, board('b', 561, 0))).toBe(false);
		expect(boardsJoin(a, board('b', 560, 560))).toBe(false);
	});

	it('gathers boards joined through others, each where it is from the first', () => {
		const boards = [board('a', 100, 100), board('b', 660, 100), board('c', 1220, 100), board('d', 3000, 0)];
		const group = joinedBoards(boards, boards[0]);
		expect(group.map((g) => [g.board.id, g.dx, g.dy])).toEqual([
			['a', 0, 0],
			['b', 560, 0],
			['c', 1120, 0]
		]);
	});

	it('knows when something lies wholly on the boards', () => {
		const group = joinedBoards([board('a', 0, 0), board('b', 560, 0)], board('a', 0, 0));
		expect(onBoards(group, { x0: 500, x1: 620, y0: 100, y1: 200 })).toBe(true);
		expect(onBoards(group, { x0: 1100, x1: 1130, y0: 100, y1: 200 })).toBe(false);
		expect(onBoards(group, { x0: 500, x1: 620, y0: 500, y1: 600 })).toBe(false);
	});

	it('finds a holder’s hooks and pegs where it’s built with them', () => {
		const h = binHolder({ width: 120, depth: 60, height: 60 }, 'h', { col: 4, row: 6 });
		const l = binHooks(h.bin!)!;
		// A bin with no clip: a hook in each slot along its top, and a prong under the outermost two, a row of slots lower.
		expect(l.pegZ).toBe(l.hookZ - 40);
		expect(holderHooks(h)).toEqual([...l.columns.map((x) => [x, l.hookZ]), [l.columns[0], l.pegZ], [l.columns.at(-1), l.pegZ]]);
		// The first hook goes in the slot it hangs from; the others a pitch apart in its row.
		const slots = hookSlots(h, h.slot);
		expect(slots[0]).toEqual(h.slot);
		expect(slots.slice(0, l.columns.length).map((s) => s.col)).toEqual(l.columns.map((_, i) => 4 + 2 * i));
	});

	it('hangs a bin across the join, but not with a hook in it', () => {
		const a = board('a', 0, 0);
		const group = joinedBoards([a, board('b', 560, 0)], a);
		const h = binHolder({ width: 120, depth: 60, height: 60 }, 'h', { col: 0, row: 0 });
		const across: Slot[] = [];
		for (const slot of groupSlots(group)) {
			const r = binRect(h.bin!, slot);
			if (r.x0 < 560 && r.x1 > 560 && hangsOn(group, h, slot)) across.push(slot);
		}
		expect(across.length).toBeGreaterThan(0);
		// None of them with a hook on the join itself, where neither board has a slot.
		for (const slot of across) for (const s of hookSlots(h, slot)) expect(Math.abs(slotCentre(s)[0] - 560)).toBeGreaterThan(1);
		// In a row where the join would take a hook: not there.
		const onJoin = groupSlots(group).find((slot) => hookSlots(h, slot).some((s) => s.row === slot.row && Math.abs(slotCentre(s)[0] - 560) < 1));
		expect(onJoin).toBeDefined();
		expect(hangsOn(group, h, onJoin!)).toBe(false);
		// Alone, the board doesn't let it reach past its edge.
		expect(hangsOn(joinedBoards([a], a), h, across[0])).toBe(false);
	});

	it('snaps a holder dragged over the join onto slots across it', () => {
		const a = board('a', 0, 0);
		const group = joinedBoards([a, board('b', 560, 0)], a);
		const h = binHolder({ width: 120, depth: 60, height: 60 }, 'h', { col: 0, row: 6 });
		const slot = snapJoined(group, h, 540, 140);
		const r = binRect(h.bin!, slot);
		expect(r.x0).toBeLessThan(560);
		expect(r.x1).toBeGreaterThan(560);
		expect(hangsOn(group, h, slot)).toBe(true);
	});

	it('says what hangs across two boards, from either', () => {
		const h = binHolder({ width: 120, depth: 60, height: 60 }, 'h', { col: 0, row: 6 });
		const a = board('a', 0, 0, [h]);
		const b = board('b', 560, 0);
		const boards = [a, b];
		h.slot = snapJoined(joinedBoards(boards, a), h, 540, 140);
		expect(holdersAcross(boards, a).map((x) => [x.holder.id, x.on.id, x.other.id])).toEqual([['h', 'a', 'b']]);
		expect(holdersAcross(boards, b).map((x) => [x.holder.id, x.on.id, x.other.id])).toEqual([['h', 'a', 'b']]);
		// Back on its own board, nothing holds them.
		h.slot = { col: 4, row: 6 };
		expect(holdersAcross(boards, a)).toEqual([]);
		expect(holdersAcross(boards, b)).toEqual([]);
	});

	it('hands a holder carried onto the next board over to it, hanging where it was', () => {
		const h = binHolder({ width: 80, depth: 60, height: 60 }, 'h', { col: 4, row: 6 });
		const stays = binHolder({ width: 80, depth: 60, height: 60 }, 's', { col: 4, row: 12 });
		const a = board('a', 0, 0, [h, stays]);
		const b = board('b', 560, 0);
		const boards = [a, b];
		// Still on its own board: nothing changes hands.
		expect(rehomeHolders(boards)).toEqual([]);
		h.slot = snapJoined(joinedBoards(boards, a), h, 560 + 300, 140);
		const [x, y] = slotCentre(h.slot);
		expect(x).toBeGreaterThan(560);
		expect(rehomeHolders(boards)).toEqual([{ holderId: 'h', from: 'a', to: 'b' }]);
		expect(a.holders.map((o) => o.id)).toEqual(['s']);
		expect(b.holders.map((o) => o.id)).toEqual(['h']);
		// The same place on the wall, counted from its new board.
		expect(slotCentre(h.slot)).toEqual([x - 560, y]);
		expect(hangsOn(joinedBoards(boards, b), h, h.slot)).toBe(true);
		expect(rehomeHolders(boards)).toEqual([]);
	});
});

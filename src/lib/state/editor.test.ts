import { describe, expect, it } from 'vitest';
import { editor } from './editor.svelte';

describe('updateTracedCutout', () => {
	it('keeps unchanged parts of the tool in place when one edge is edited', () => {
		editor.clear();
		const bin = editor.addBin({ x: 0, y: 0, w: 3, d: 3 })!;
		// A 40 × 20 rectangle on the photo page, centred at (100, 50).
		const traced: [number, number][][] = [[[80, 40], [120, 40], [120, 60], [80, 60]]];
		const source = { photoId: 'p1', paper: 'letter' as const, sensitivity: 1 };
		editor.addTracedCutout(bin.id, traced, 1, source);
		const cutout = editor.layout.bins[0].cutouts[0];
		cutout.rotation = 90;
		const [x, y] = [cutout.x, cutout.y];

		// Pull the right edge out by 10 mm; the left edge must not move in the bin.
		const edited: [number, number][][] = [[[80, 40], [130, 40], [130, 60], [80, 60]]];
		editor.updateTracedCutout(bin.id, cutout.id, edited, 0.75, source);

		expect(cutout.width).toBe(50);
		expect(cutout.clearance).toBe(0.75);
		expect(cutout.source?.center).toEqual([105, 50]);
		// Centre moved 5 mm along the outline's x, which points down the bin when rotated 90° clockwise.
		expect(cutout.x).toBeCloseTo(x);
		expect(cutout.y).toBeCloseTo(y + 5);
	});
});

describe('resizeBin', () => {
	it('keeps cutouts in place in the drawer when resized from the left or top', () => {
		editor.clear();
		const bin = editor.addBin({ x: 2, y: 2, w: 2, d: 2 })!;
		editor.addCutout(bin.id, 'rect');
		const cutout = editor.layout.bins[0].cutouts[0];
		const [x, y] = [cutout.x, cutout.y]; // 42, 42 from the bin's top-left

		expect(editor.resizeBin(bin.id, { x: 1, y: 1, w: 3, d: 3 })).toBe(true);
		const b = editor.layout.bins[0];
		expect([b.x, b.y, b.w, b.d]).toEqual([1, 1, 3, 3]);
		// One cell (42 mm) further from the new top-left corner: same spot in the drawer.
		expect(cutout.x).toBe(x + 42);
		expect(cutout.y).toBe(y + 42);
	});

	it('refuses to overlap another bin', () => {
		editor.clear();
		const a = editor.addBin({ x: 0, y: 0, w: 1, d: 1 })!;
		const b = editor.addBin({ x: 2, y: 0, w: 1, d: 1 })!;
		expect(editor.resizeBin(b.id, { x: 0, y: 0, w: 3, d: 1 })).toBe(false);
		expect(editor.layout.bins.find((x) => x.id === a.id)).toBeTruthy();
	});
});

describe('drawers on the canvas', () => {
	it('adds a drawer to the right of the others and selects it', () => {
		const first = editor.project.drawers[0];
		const d = editor.addDrawer();
		expect(editor.layout.id).toBe(d.id);
		expect(editor.drawerSelected).toBe(true);
		expect(d.x).toBeGreaterThanOrEqual(first.x + first.drawer.width);
		expect(d.bins).toHaveLength(0);
		editor.removeDrawer(d.id);
	});

	it('works on bins of the active drawer only', () => {
		const d = editor.addDrawer();
		editor.addBin({ x: 0, y: 0, w: 1, d: 1 });
		expect(d.bins).toHaveLength(1);
		editor.activate(editor.project.drawers[0].id);
		expect(editor.layout.bins).not.toContain(d.bins[0]);
		editor.removeDrawer(d.id);
	});

	it('keeps at least one drawer', () => {
		while (editor.project.drawers.length > 1) editor.removeDrawer(editor.project.drawers[1].id);
		editor.removeDrawer(editor.project.drawers[0].id);
		expect(editor.project.drawers).toHaveLength(1);
	});

	it('opens an older single-drawer file as a new drawer', () => {
		const count = editor.project.drawers.length;
		const ok = editor.openFile({ version: 1, drawer: { width: 200, depth: 150, height: 40 }, baseplate: false, bins: [] });
		expect(ok).toBe(true);
		expect(editor.project.drawers).toHaveLength(count + 1);
		expect(editor.layout.drawer.width).toBe(200);
		expect(editor.openFile({ nope: true })).toBe(false);
	});
});

describe('copy and paste', () => {
	it('pastes a cutout into another solid bin, in the same spot when free', () => {
		editor.clear();
		const a = editor.addBin({ x: 0, y: 0, w: 2, d: 2 })!;
		const b = editor.addBin({ x: 2, y: 0, w: 2, d: 2 })!;
		a.style = b.style = 'solid';
		editor.addCutout(a.id, 'rect');
		const src = a.cutouts[0];
		expect(editor.copy()).toBe('cutout');

		editor.select(b.id);
		expect(editor.paste()).toBeNull();
		expect(b.cutouts).toHaveLength(1);
		expect(b.cutouts[0].id).not.toBe(src.id);
		expect([b.cutouts[0].x, b.cutouts[0].y]).toEqual([src.x, src.y]);
		expect(editor.selectedCutoutId).toBe(b.cutouts[0].id);
	});

	it('moves a pasted cutout to a free spot, and refuses hollow or full bins', () => {
		editor.clear();
		const a = editor.addBin({ x: 0, y: 0, w: 3, d: 2 })!;
		const hollow = editor.addBin({ x: 3, y: 0, w: 1, d: 1 })!;
		a.style = 'solid';
		editor.addCutout(a.id, 'circle');
		const c = a.cutouts[0];
		c.width = 20;
		editor.copy();

		editor.select(a.id);
		expect(editor.paste()).toBeNull();
		const [first, second] = a.cutouts;
		expect(Math.hypot(second.x - first.x, second.y - first.y)).toBeGreaterThanOrEqual(20 + 3);

		editor.select(hollow.id);
		expect(editor.paste()).toMatch(/solid/);
		hollow.style = 'solid';
		c.width = 34;
		editor.select(a.id, c.id);
		editor.copy();
		editor.select(hollow.id);
		hollow.cutouts.push({ ...JSON.parse(JSON.stringify(c)), id: 'x' });
		expect(editor.paste()).toMatch(/No room/);
	});

	it('pastes a bin into another drawer, or into the first gap if its spot is taken', () => {
		editor.clear();
		const bin = editor.addBin({ x: 1, y: 1, w: 2, d: 1 })!;
		bin.style = 'solid';
		editor.addCutout(bin.id, 'rect');
		editor.select(bin.id);
		expect(editor.copy()).toBe('bin');

		// Same drawer: its spot is taken, so it goes in the first gap.
		expect(editor.paste()).toBeNull();
		const copy = editor.layout.bins.at(-1)!;
		expect(copy.id).not.toBe(bin.id);
		expect([copy.x, copy.y]).not.toEqual([1, 1]);
		expect(copy.cutouts[0].id).not.toBe(bin.cutouts[0].id);

		// Another drawer: same spot.
		const other = editor.addDrawer();
		expect(editor.paste()).toBeNull();
		expect(other.bins).toHaveLength(1);
		expect([other.bins[0].x, other.bins[0].y, other.bins[0].w]).toEqual([1, 1, 2]);
		editor.removeDrawer(other.id);
	});
});

describe('cut and paste', () => {
	it('cuts a bin out of one drawer and pastes it into another, once each time', () => {
		editor.clear();
		const bin = editor.addBin({ x: 1, y: 1, w: 2, d: 1 })!;
		bin.label = 'Nuts';
		editor.select(bin.id);
		expect(editor.cut()).toBeNull();
		expect(editor.layout.bins).toHaveLength(0);
		expect(editor.selectedBinId).toBeNull();

		const other = editor.addDrawer();
		expect(editor.paste()).toBeNull();
		expect(other.bins).toHaveLength(1);
		expect([other.bins[0].x, other.bins[0].y, other.bins[0].label]).toEqual([1, 1, 'Nuts']);
		editor.removeDrawer(other.id);
	});

	it('cuts a cutout, and won’t cut a bin with bins stacked on it', () => {
		editor.clear();
		const bin = editor.addBin({ x: 0, y: 0, w: 2, d: 2 })!;
		bin.style = 'solid';
		editor.addCutout(bin.id, 'rect');
		editor.select(bin.id, bin.cutouts[0].id);
		expect(editor.cut()).toBeNull();
		expect(bin.cutouts).toHaveLength(0);
		editor.select(bin.id);
		expect(editor.paste()).toBeNull();
		expect(bin.cutouts).toHaveLength(1);

		const base = editor.addBin({ x: 2, y: 0, w: 1, d: 1 })!;
		base.lip = true;
		editor.layout.bins.push({ ...JSON.parse(JSON.stringify(base)), id: 'top', layer: 2 });
		editor.select(base.id);
		expect(editor.cut()).toMatch(/stacked/);
		expect(editor.layout.bins.some((b) => b.id === base.id)).toBe(true);
	});
});

describe('moveCutout', () => {
	it('moves a cutout into another solid bin, but never into a hollow one', () => {
		editor.clear();
		const a = editor.addBin({ x: 0, y: 0, w: 2, d: 2 })!;
		const b = editor.addBin({ x: 2, y: 0, w: 2, d: 2 })!;
		a.style = b.style = 'solid';
		editor.addCutout(a.id, 'rect');
		const id = a.cutouts[0].id;

		editor.moveCutout(a.id, id, editor.layout.id, b.id, { x: 30, y: 40 });
		expect(a.cutouts).toHaveLength(0);
		expect(b.cutouts.map((c) => [c.id, c.x, c.y])).toEqual([[id, 30, 40]]);
		expect([editor.selectedBinId, editor.selectedCutoutId]).toEqual([b.id, id]);

		a.style = 'hollow';
		editor.moveCutout(b.id, id, editor.layout.id, a.id, { x: 10, y: 10 });
		expect(b.cutouts).toHaveLength(1);
		expect(a.cutouts).toHaveLength(0);
	});
});

describe('pegboards on the canvas', () => {
	it('adds an IKEA board to the right of everything, selected and in focus', () => {
		const drawers = editor.project.drawers;
		const board = editor.addPegboard();
		expect(board.name).toMatch(/^Pegboard \d+$/);
		expect([board.width, board.height]).toEqual([560, 560]);
		expect(board.x).toBeGreaterThan(Math.max(...drawers.map((d) => d.x + d.drawer.width)));
		expect(editor.pegboard?.id).toBe(board.id);
		expect(editor.pegboardSelected).toBe(true);
		expect(editor.focus).toBe('pegboard');
		expect(editor.drawerSelected).toBe(false);
		editor.removePegboard(board.id);
	});

	it('puts the focus back on drawers when a drawer or bin is picked', () => {
		const board = editor.addPegboard();
		editor.selectDrawer(editor.project.drawers[0].id);
		expect(editor.focus).toBe('drawer');
		expect(editor.pegboardSelected).toBe(false);
		editor.selectPegboard(board.id);
		expect(editor.focus).toBe('pegboard');
		editor.removePegboard(board.id);
	});

	it('removes a board, and undo brings it back', () => {
		const board = editor.addPegboard();
		editor.checkpoint();
		editor.removePegboard(board.id);
		expect(editor.pegboardById(board.id)).toBeNull();
		expect(editor.focus).toBe('drawer');
		editor.undo();
		expect(editor.pegboardById(board.id)?.name).toBe(board.name);
		editor.removePegboard(board.id);
	});

	it('places a new drawer clear of the boards too', () => {
		const board = editor.addPegboard();
		const d = editor.addDrawer();
		expect(d.x).toBeGreaterThanOrEqual(board.x + board.width);
		editor.removeDrawer(d.id);
		editor.removePegboard(board.id);
	});

	it('hangs a holder, reshapes it in place, and takes it down again', () => {
		const board = editor.addPegboard();
		const holder = {
			id: 'h1',
			slot: { col: 2, row: 2 },
			hook: [0, 0] as [number, number],
			outline: [],
			boxes: [{ x0: 0, x1: 40, z0: 0, z1: 30 }],
			clearance: 1.5,
			thickness: 65,
			plateHeight: 70,
			front: []
		};
		editor.saveHolder(board.id, holder);
		editor.saveHolder(board.id, { ...holder, clearance: 2 });
		expect(editor.pegboardById(board.id)!.holders).toHaveLength(1);
		expect(editor.pegboardById(board.id)!.holders[0].clearance).toBe(2);
		editor.removeHolder(board.id, 'h1');
		expect(editor.pegboardById(board.id)!.holders).toHaveLength(0);
		editor.undo();
		expect(editor.pegboardById(board.id)!.holders).toHaveLength(1);
		editor.removePegboard(board.id);
	});

	it('selects a holder on its board, and goes back to the board when it’s deleted', () => {
		const board = editor.addPegboard();
		const holder = { id: 'h2', slot: { col: 0, row: 0 }, hook: [0, 0] as [number, number], outline: [], boxes: [], clearance: 1.5, thickness: 65, plateHeight: 70, front: [] };
		editor.saveHolder(board.id, holder);
		editor.selectDrawer(editor.project.drawers[0].id);
		editor.selectHolder(board.id, 'h2');
		expect(editor.selectedHolder?.id).toBe('h2');
		expect(editor.focus).toBe('pegboard');
		expect(editor.pegboardSelected).toBe(false);
		editor.select(null);
		expect(editor.selectedHolder).toBeNull();
		editor.selectHolder(board.id, 'h2');
		editor.removeHolder(board.id, 'h2');
		expect(editor.selectedHolder).toBeNull();
		expect(editor.pegboardSelected).toBe(true);
		editor.removePegboard(board.id);
	});
});

describe('setMagnets', () => {
	it('gives every bin in the drawer magnet holes, new ones too, and takes them away again', () => {
		editor.clear();
		editor.setMagnets(false);
		const first = editor.addBin({ x: 0, y: 0, w: 1, d: 1 })!;
		editor.setMagnets(true);
		expect(editor.layout.drawer.magnets).toBe(true);
		expect(first.magnets).toBe(true);
		expect(editor.addBin({ x: 1, y: 0, w: 1, d: 1 })!.magnets).toBe(true);
		editor.setMagnets(false);
		expect(editor.layout.drawer.magnets).toBeUndefined();
		expect(editor.layout.bins.every((b) => !b.magnets)).toBe(true);
	});

	it('lowers a bin that the plate’s floor would lift past the drawer’s top', () => {
		editor.clear();
		editor.setMagnets(false);
		const height = editor.layout.drawer.height;
		editor.layout.drawer.height = 63;
		const tall = editor.addBin({ x: 0, y: 0, w: 1, d: 1 })!;
		tall.heightUnits = 9;
		const short = editor.addBin({ x: 1, y: 0, w: 1, d: 1 })!;
		editor.setMagnets(true);
		expect(tall.heightUnits).toBe(8);
		expect(short.heightUnits).toBe(3);
		expect(editor.invalidBins).toEqual([]);
		editor.setMagnets(false);
		editor.layout.drawer.height = height;
	});
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { editor } from './editor.svelte';
import { onboarding } from './onboarding.svelte';

// Effects don't run here, so the drawers are checked with sync(), as the effect does in the app.
describe('getting started', () => {
	beforeEach(() => {
		editor.clear();
		editor.select(null);
		onboarding.done = [];
		onboarding.sized = false;
		onboarding.hidden = true;
		onboarding.celebrating = false;
	});

	it('starts at the first step not done', () => {
		onboarding.complete('size');
		expect(onboarding.current).toBe('bin');
		expect(onboarding.number).toBe(1);
		expect(onboarding.count).toBe(1);
	});

	it('ticks steps off from what happens in the drawer, in any order', () => {
		const bin = editor.addBin({ x: 0, y: 0, w: 2, d: 2 })!;
		onboarding.sync();
		expect(onboarding.done).toEqual(['bin']);
		expect(onboarding.current).toBe('size');
	});

	it('sets the size in two halves: width and depth, then a look at the height', () => {
		const placed = editor.project.drawers[0];
		const was = { ...placed.drawer };
		// Typed on the canvas, the drawer's card opens on its height: the step waits there.
		placed.drawer.width = 313;
		editor.selectDrawer(placed.id);
		onboarding.sync();
		expect(onboarding.footprintSet).toBe(true);
		expect(onboarding.done).not.toContain('size');
		// Leaving the card is the step done: the height doesn't have to change.
		editor.select(null);
		onboarding.sync();
		expect(onboarding.done).toContain('size');
		// So is leaving the height field, with the card still open.
		onboarding.done = [];
		editor.selectDrawer(placed.id);
		onboarding.sync();
		expect(onboarding.done).not.toContain('size');
		onboarding.confirmHeight();
		expect(onboarding.done).toContain('size');
		Object.assign(placed.drawer, was);
	});

	it('counts a size typed as it was: a drawer can be the size a new one starts at', () => {
		const placed = editor.project.drawers[0];
		onboarding.sync();
		expect(onboarding.footprintSet).toBe(false);
		// 400 typed over 400: nothing changed, and it's measured all the same.
		onboarding.confirmSize();
		editor.selectDrawer(placed.id);
		onboarding.sync();
		expect(onboarding.footprintSet).toBe(true);
		expect(onboarding.done).not.toContain('size');
		editor.select(null);
		onboarding.sync();
		expect(onboarding.done).toContain('size');
	});

	it('begins from the welcome, or not at all if that is closed', () => {
		onboarding.hidden = true;
		onboarding.welcome = true;
		onboarding.dismiss();
		expect(onboarding.welcome).toBe(false);
		expect(onboarding.visible).toBe(false);
		onboarding.welcome = true;
		onboarding.start();
		expect(onboarding.welcome).toBe(false);
		expect(onboarding.visible).toBe(true);
		// The dialog closing after Get started doesn't put the guide away again.
		onboarding.dismiss();
		expect(onboarding.visible).toBe(true);
	});

	it('counts a traced tool, not a drawn shape', () => {
		const bin = editor.addBin({ x: 0, y: 0, w: 2, d: 2 })!;
		bin.style = 'solid';
		editor.addCutout(bin.id, 'rect');
		onboarding.sync();
		expect(onboarding.done).not.toContain('trace');

		const source = { photoId: 'p1', paper: 'letter' as const, sensitivity: 1 };
		editor.addTracedCutout(bin.id, [[[0, 0], [20, 0], [20, 10], [0, 10]]], 1, source);
		onboarding.sync();
		expect(onboarding.done).toContain('trace');
	});

	it('is finished once every step is done', () => {
		for (const id of ['size', 'bin', 'trace', 'print'] as const) onboarding.complete(id);
		expect(onboarding.finished).toBe(false);
		onboarding.complete('save');
		expect(onboarding.finished).toBe(true);
	});

	it('sees itself off by itself on the last step, with nothing to press', () => {
		vi.useFakeTimers();
		onboarding.show();
		for (const id of ['size', 'bin', 'trace', 'print'] as const) onboarding.complete(id);
		expect(onboarding.celebrating).toBe(false);
		onboarding.complete('save');
		expect(onboarding.celebrating).toBe(true);
		vi.runAllTimers();
		expect(onboarding.visible).toBe(false);
		vi.useRealTimers();
	});

	it('comes back from the menu', () => {
		onboarding.hide();
		expect(onboarding.visible).toBe(false);
		onboarding.show();
		expect(onboarding.visible).toBe(true);
	});

	it('sees itself off when finished, then goes', () => {
		vi.useFakeTimers();
		onboarding.show();
		onboarding.finish(1700);
		expect(onboarding.celebrating).toBe(true);
		expect(onboarding.visible).toBe(true);
		vi.advanceTimersByTime(1700);
		expect(onboarding.celebrating).toBe(false);
		expect(onboarding.visible).toBe(false);
		vi.useRealTimers();
	});
});

import { describe, expect, it } from 'vitest';
import { createBin, createCutout } from '../gridfinity/factory';
import { decodeClip, encodeClip } from './clip';
import { sameTool } from './photos';

describe('clipboard copies', () => {
	it('round-trips a bin with its cutouts', () => {
		const bin = createBin({ x: 1, y: 2, w: 2, d: 3 }, 3);
		bin.style = 'solid';
		bin.cutouts = [createCutout(bin, 'circle')];
		const clip = decodeClip(encodeClip({ kind: 'bin', bin }));
		expect(clip).toEqual({ kind: 'bin', bin });
	});

	it('round-trips an imported bin, and refuses one with a broken model', () => {
		const bin = createBin({ x: 0, y: 0, w: 1, d: 2 }, 3.5);
		bin.style = 'solid';
		bin.model = { id: 'm1', name: 'Tray', size: [41.5, 83.5, 24.5], turned: [0, 1, 0, -1, 0, 0, 0, 0, 1], plan: [[[0, 0], [10, 0], [10, 5]]] };
		expect(decodeClip(encodeClip({ kind: 'bin', bin }))).toEqual({ kind: 'bin', bin });
		expect(decodeClip(encodeClip({ kind: 'bin', bin: { ...bin, model: { ...bin.model, size: [1, 2] as never } } }))).toBeNull();
	});

	it('round-trips a traced cutout, its photo key and all', () => {
		const cutout = {
			...createCutout(createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), 'rect'),
			shape: 'outline' as const,
			outline: [[[0, 0], [10, 0], [10, 5]] as [number, number][]],
			source: { photoId: 'p1', center: [50, 60] as [number, number], paper: 'a4' as const, sensitivity: 1 }
		};
		expect(decodeClip(encodeClip({ kind: 'cutout', cutout }))).toEqual({ kind: 'cutout', cutout });
	});

	it("keeps a smoothed cutout's points with it, or neither its points nor how much it's smoothed", () => {
		const cutout = {
			...createCutout(createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), 'rect'),
			shape: 'outline' as const,
			outline: [[[0, 0.2], [9.8, 0], [10, 4.8], [5, 2.4]] as [number, number][]],
			smoothing: 0.5,
			points: [[[0, 0], [10, 0], [10, 5]] as [number, number][]]
		};
		expect(decodeClip(encodeClip({ kind: 'cutout', cutout }))).toEqual({ kind: 'cutout', cutout });

		const { points: _, ...halved } = cutout;
		const pasted = decodeClip(encodeClip({ kind: 'cutout', cutout: halved }));
		expect(pasted?.kind === 'cutout' && pasted.cutout).not.toHaveProperty('smoothing');
		const broken = decodeClip(encodeClip({ kind: 'cutout', cutout: { ...cutout, points: 'none' as never } }));
		expect(broken?.kind === 'cutout' && broken.cutout).not.toHaveProperty('points');
		expect(broken?.kind === 'cutout' && broken.cutout).not.toHaveProperty('smoothing');
	});

	it("isn't fooled by other text, other JSON, or a broken copy", () => {
		expect(decodeClip('hello')).toBeNull();
		expect(decodeClip('{"kind":"bin"}')).toBeNull();
		expect(decodeClip('{"binto-clip":1,"kind":"bin","bin":{"x":0}}')).toBeNull();
		expect(decodeClip('{"binto-clip":2,"kind":"cutout","cutout":{}}')).toBeNull();
		expect(decodeClip('{"binto-clip":1,')).toBeNull();
	});

	it('fills in what an older copy left out', () => {
		const clip = decodeClip('{"binto-clip":1,"kind":"cutout","cutout":{"id":"a","shape":"rect","x":1,"y":2,"width":3,"height":4,"depth":5}}');
		expect(clip?.kind === 'cutout' && clip.cutout).toMatchObject({ rotation: 0, cornerRadius: 0 });
	});
});

describe('a photo added again', () => {
	const square = (x: number, y: number, s: number): [number, number][][] => [
		[
			[x, y],
			[x + s, y],
			[x + s, y + s],
			[x, y + s]
		]
	];
	it('is the one when its trace lies where the shape kept is', () => {
		expect(sameTool(square(100, 100, 50), square(102, 99, 48))).toBe(true);
		// Kept with rounded room round it.
		expect(sameTool(square(100, 100, 50), square(97, 97, 56))).toBe(true);
	});
	it("isn't when the tool is elsewhere or another size", () => {
		expect(sameTool(square(100, 100, 50), square(160, 100, 50))).toBe(false);
		expect(sameTool(square(100, 100, 50), square(100, 100, 20))).toBe(false);
		// Two tools both in the middle of the sheet: scissors kept, a multitool's trace.
		expect(sameTool([[[81, 76], [126, 76], [126, 197], [81, 197]]], [[[76, 70], [134, 70], [134, 214], [76, 214]]])).toBe(false);
	});
});

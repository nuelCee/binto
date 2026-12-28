import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { paintedOver, plainSheet, readJpeg } from './fixtures/photos';
import { readyOpenCV } from './opencv';
import { applyHomography, isPlain, locate, pageSize, printScale, TraceError, type OpenCV, type RgbaImage, type Vec2 } from './page';

let cv: OpenCV;

beforeAll(async () => {
	cv = await readyOpenCV(createRequire(import.meta.url)('@techstark/opencv-js'));
}, 60_000);

describe('the scale a sheet was printed at, from the paper it is on', () => {
	const all = ['left', 'right', 'top', 'bottom'] as const;
	// The paper as it measures in the sheet's own printed millimetres.
	const paperIn = (w: number, h: number, scale: number) => ({ x: 0, y: 0, w: w / scale, h: h / scale });

	it('is the shrink of a sheet printed "fit to page"', () => {
		expect(printScale('letter', paperIn(215.9, 279.4, 0.96), [...all])).toBeCloseTo(0.96, 4);
	});

	it('takes a print within a hair of full size as true', () => {
		expect(printScale('letter', paperIn(215.9, 279.4, 0.996), [...all])).toBe(1);
		expect(printScale('a4', paperIn(210, 297, 1.006), [...all])).toBe(1);
	});

	it('knows the Letter sheet printed on A4, at full size or fitted to it', () => {
		expect(printScale('letter', paperIn(210, 297, 1), [...all])).toBe(1);
		const fitted = Math.min(210 / 215.9, 297 / 279.4);
		expect(printScale('letter', paperIn(210, 297, fitted), [...all])).toBeCloseTo(fitted, 4);
	});

	it('trusts the print when the paper does not show all round, or is neither size', () => {
		expect(printScale('letter', paperIn(215.9, 279.4, 0.96), ['left', 'right', 'top'])).toBe(1);
		// Legal paper: its two sides tell different scales.
		expect(printScale('letter', paperIn(215.9, 355.6, 1), [...all])).toBe(1);
	});
});

describe('the calibration sheet', () => {
	it('is taken as printed true when the paper says so', () => {
		const page = locate(cv, readJpeg('scissors-a4.jpg'));
		expect(page.paper).toBe('a4');
		expect(page.markerIds).toEqual([0, 1, 2, 3]);
		expect(isPlain(page)).toBe(false);
		expect(page.scale).toBe(1);
	});

	// Both of these were printed "fit to page", at 96%: every millimetre read off them was 4% too big.
	it('is corrected when it was printed smaller than full size', () => {
		for (const name of ['multitool-letter.jpg', 'camera-letter.jpg']) {
			const page = locate(cv, readJpeg(name));
			expect(page.paper).toBe('letter');
			expect(page.edges).toHaveLength(4);
			expect(page.scale).toBeGreaterThan(0.955);
			expect(page.scale).toBeLessThan(0.965);
		}
	});

	it('reads at the scale it is told, as a photo read before is read again', () => {
		expect(locate(cv, readJpeg('multitool-letter.jpg'), { scale: 1 }).scale).toBe(1);
	});
});

describe('a plain sheet of paper', () => {
	const corners = (paper: 'a4' | 'letter'): Vec2[] => {
		const [w, h] = pageSize(paper);
		return [[0, 0], [w, 0], [w, h], [0, h], [w / 2, h / 2], [40, 200]];
	};

	it('places the page by its corners, and tells Letter from A4 by its shape', () => {
		for (const paper of ['a4', 'letter'] as const) {
			const photo = plainSheet(paper, [{ x: 60, y: 80, w: 40, h: 120 }]);
			const page = locate(cv, photo.image);
			expect(page.paper).toBe(paper);
			expect(isPlain(page)).toBe(true);
			expect(page.scale).toBe(1);
			for (const p of corners(paper)) {
				const [x, y] = applyHomography(page.photoToPage, photo.toPhoto(p));
				expect(Math.hypot(x - p[0], y - p[1])).toBeLessThan(0.5);
			}
		}
	});

	it('is found with a tool lying across its edge', () => {
		const photo = plainSheet('letter', [{ x: 150, y: 100, w: 110, h: 45 }]);
		const page = locate(cv, photo.image);
		expect(page.paper).toBe('letter');
		for (const p of corners('letter')) {
			const [x, y] = applyHomography(page.photoToPage, photo.toPhoto(p));
			expect(Math.hypot(x - p[0], y - p[1])).toBeLessThan(0.7);
		}
	});

	it('is the size it is told to be', () => {
		expect(locate(cv, plainSheet('a4').image, { paper: 'letter' }).paper).toBe('letter');
	});

	it('is asked for when there is no sheet to find', () => {
		const blank: RgbaImage = { width: 400, height: 300, data: new Uint8Array(400 * 300 * 4).fill(255) };
		expect(() => locate(cv, blank)).toThrow(TraceError);
		expect(() => locate(cv, blank)).toThrow(/No sheet found in the photo/);
	});

	it('keeps the markers it sees: the calibration sheet with most of them covered', () => {
		const image = readJpeg('scissors-a4.jpg');
		const seen = locate(cv, image).markers;
		const page = locate(cv, paintedOver(cv, image, seen.slice(1)));
		expect(isPlain(page)).toBe(true);
		expect(page.paper).toBe('a4');
		expect(page.markers).toHaveLength(1);
	});
});

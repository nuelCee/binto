import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { paintedOver, plainSheet, readJpeg } from './fixtures/photos';
import { readyOpenCV } from './opencv';
import { locate } from './page';
import { addToolColour, alongEdges, howTraced, trace, traceAgain, TraceError, type OpenCV, type RgbaImage, type Vec2 } from './trace';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

let cv: OpenCV;

beforeAll(async () => {
	// In Node, plain require() gets the package's Promise export intact.
	cv = await readyOpenCV(createRequire(import.meta.url)('@techstark/opencv-js'));
}, 60_000);

describe('trace', () => {
	// Synthetic phone photo: tilted A4 sheet, uneven light, soft shadow, red handles,
	// a highlight on the blade. Scissors are exactly 58 × 144 mm at (76, 70).
	it('finds the sheet and measures the scissors within 1 mm', () => {
		const expected = JSON.parse(readFileSync(fixture('scissors-a4.json'), 'utf8'));
		const result = trace(cv, readJpeg('scissors-a4.jpg'));

		expect(result.paper).toBe('a4');
		expect(result.markerIds).toEqual([0, 1, 2, 3]);
		expect(result.fitErrorMm).toBeLessThan(0.5);
		expect(result.outlines).toHaveLength(1);
		// All of it is inside the corner marks.
		expect(result.cutOff).toEqual([]);
		// By its edges, on the calibration sheet, printed true.
		expect(result).toMatchObject({ tracer: 'classic', plain: false, scale: 1, offPhoto: false });

		const b = result.bounds!;
		const e = expected.bounds_mm;
		expect(Math.abs(b.x - e.x)).toBeLessThan(1);
		expect(Math.abs(b.y - e.y)).toBeLessThan(1);
		expect(Math.abs(b.w - e.w)).toBeLessThan(1);
		expect(Math.abs(b.h - e.h)).toBeLessThan(1);
	});

	// Real phone photo: a polished steel multitool on US Letter, with soft shadows.
	// Shiny metal is brighter than the paper in places, so this needs edge-based tracing.
	it('traces a shiny multitool as one piece, ignoring shadows and printed text', () => {
		const result = trace(cv, readJpeg('multitool-letter.jpg'));

		expect(result.paper).toBe('letter');
		expect(result.markerIds).toEqual([0, 1, 2, 3]);
		expect(result.outlines).toHaveLength(1);
		// Its sheet was printed at 96% ("fit to page"), which the paper's own size gives away:
		// corrected, it's the 108 mm its maker lists.
		expect(result.scale).toBeGreaterThan(0.955);
		expect(result.scale).toBeLessThan(0.965);
		const b = result.bounds!;
		expect(b.w).toBeGreaterThan(43.5);
		expect(b.w).toBeLessThan(46.5);
		expect(b.h).toBeGreaterThan(107);
		expect(b.h).toBeLessThan(109.5);
	});

	// A tool traced before the paper was measured keeps the size it had: its photo is read again
	// at the sheet's own scale. (These are that trace's reviewed values.)
	it('reads a photo again as it was read before', () => {
		const how = { paper: 'letter' as const };
		expect(traceAgain(how, 1)).toEqual({ paper: 'letter', sensitivity: 1, tracer: 'classic', scale: 1 });
		const result = trace(cv, readJpeg('multitool-letter.jpg'), traceAgain(how, 1));
		expect(result.scale).toBe(1);
		expect(howTraced(result)).toEqual(how);
		const b = result.bounds!;
		expect(b.w).toBeGreaterThan(45);
		expect(b.w).toBeLessThan(49);
		expect(b.h).toBeGreaterThan(111.5);
		expect(b.h).toBeLessThan(115.5);
	});

	it('remembers how a photo was read only where it differs from before', () => {
		expect(howTraced({ paper: 'a4', tracer: 'classic', scale: 1 })).toEqual({ paper: 'a4' });
		expect(howTraced({ paper: 'a4', tracer: 'learned', scale: 0.96 })).toEqual({ paper: 'a4', tracer: 'learned', scale: 0.96 });
		expect(traceAgain({ paper: 'a4', tracer: 'learned', scale: 0.96 }, 1)).toEqual({ paper: 'a4', sensitivity: 1, tracer: 'learned', scale: 0.96 });
	});

	it('gives a stable outline across sensitivity settings', () => {
		const photo = readJpeg('multitool-letter.jpg');
		const sizes = [0.6, 1, 1.6].map((sensitivity) => {
			const r = trace(cv, photo, { sensitivity });
			expect(r.sensitivity).toBe(sensitivity);
			expect(r.outlines).toHaveLength(1);
			return r.bounds!;
		});
		for (const b of sizes) {
			expect(Math.abs(b.w - sizes[1].w)).toBeLessThan(2);
			expect(Math.abs(b.h - sizes[1].h)).toBeLessThan(2);
		}
	});

	it('explains when there is no sheet in the photo', () => {
		const blank: RgbaImage = { width: 400, height: 300, data: new Uint8Array(400 * 300 * 4).fill(255) };
		expect(() => trace(cv, blank)).toThrow(TraceError);
		expect(() => trace(cv, blank)).toThrow(/No sheet found in the photo/);
	});

	// With most of its markers covered the calibration sheet could pass for plain paper, and its
	// print for the tool: it's asked for again instead.
	it('explains when too few of the markers show', () => {
		const image = readJpeg('scissors-a4.jpg');
		const covered = paintedOver(cv, image, locate(cv, image).markers.slice(1));
		expect(() => trace(cv, covered)).toThrow(TraceError);
		expect(() => trace(cv, covered)).toThrow(/Found 1 of the 4 corner markers/);
	});
});

describe('trace, on a plain sheet of paper', () => {
	it('measures a tool by the paper it lies on', () => {
		const block = { x: 60, y: 80, w: 40, h: 120 };
		const result = trace(cv, plainSheet('a4', [block]).image);
		expect(result).toMatchObject({ paper: 'a4', plain: true, tracer: 'classic', scale: 1, markerIds: [], cutOff: [] });
		expect(result.outlines).toHaveLength(1);
		const b = result.bounds!;
		for (const side of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(b[side] - block[side])).toBeLessThan(1);
	});

	it('says where a tool runs off the paper', () => {
		const result = trace(cv, plainSheet('letter', [{ x: 150, y: 100, w: 110, h: 45 }]).image);
		expect(result.plain).toBe(true);
		expect(result.cutOff).toEqual(['right']);
	});
});

describe('tool colour, for tools running off the sheet', () => {
	// A flattened tool area: paper at 230, a black tool at 60, and a deep contact shadow at 120
	// beside it (110 darker than the paper, more than a soft shadow's 60).
	const [w, h] = [120, 80];
	const flat = { cols: w, rows: h, data: new Uint8Array(w * h * 4) };
	const grey = (x: number, y: number) => (x >= 40 && x < 70 && y >= 20 && y < 60 ? 60 : x >= 70 && x < 80 && y >= 20 && y < 60 ? 120 : 230);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			flat.data.set([grey(x, y), grey(x, y), grey(x, y), 255], i);
		}
	const marked = (sensitivity: number) => {
		const mask = { data: new Uint8Array(w * h) };
		addToolColour(flat, mask, [-1, -1, -1, -1], sensitivity);
		return { tool: mask.data[40 * w + 55], shadow: mask.data[40 * w + 75], paper: mask.data[40 * w + 100] };
	};

	it('takes a deep shadow for tool at the default setting', () => {
		expect(marked(1)).toEqual({ tool: 255, shadow: 255, paper: 0 });
	});

	it('ignores it towards Ignore shadows, but keeps black plastic', () => {
		expect(marked(0.5)).toEqual({ tool: 255, shadow: 0, paper: 0 });
	});
});

describe('a tool running past the tool area', () => {
	// A contour (pixels) of a shape in a 100 × 80 image that runs off its top for 40 px.
	const contour: Vec2[] = [
		...Array.from({ length: 41 }, (_, i): Vec2 => [30 + i, 0]),
		[70, 20],
		[50, 50],
		[30, 20]
	];

	it('finds the side it lies along', () => {
		expect(alongEdges(contour, 100, 80)).toEqual(['top']);
	});

	it('ignores a shape that only touches an edge at a point', () => {
		expect(alongEdges([[30, 0], [31, 0], [70, 20], [50, 50], [30, 20]], 100, 80)).toEqual([]);
	});
});

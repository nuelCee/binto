import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { plainSheet, readJpeg, type MadePhoto } from './fixtures/photos';
import { traceLearned, type See } from './learned';
import { readyOpenCV } from './opencv';
import { applyHomography, inv3, locate, type Box, type OpenCV, type Vec2 } from './page';

/**
 * The learned tracer without its model: a stand-in that "sees" a block wherever the test says
 * the tool is, in whichever picture it's shown. What's tested is everything round the model:
 * what it's shown, and where its answer ends up on the page.
 */

let cv: OpenCV;

beforeAll(async () => {
	cv = await readyOpenCV(createRequire(import.meta.url)('@techstark/opencv-js'));
}, 60_000);

const SPEC = { size: 256, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] };
/** The stand-in answers at this size, in logits. */
const GRID = 512;
const SHEET_INSET_MM = 1.5;

const inside = (b: Box, [x, y]: Vec2) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

/**
 * A model that finds `tool` (page mm). Its first picture is the flattened paper (`paper`: the
 * page's own box, in a little); its second, if asked, the whole photo.
 */
function sees(tool: Box | null, paper: Box, toPage: (photo: Vec2) => Vec2, photo: { width: number; height: number }): { see: See; looks: () => number } {
	let looks = 0;
	const see: See = async () => {
		const first = looks++ === 0;
		const data = new Float32Array(GRID * GRID);
		for (let j = 0; j < GRID; j++)
			for (let i = 0; i < GRID; i++) {
				const [u, v] = [(i + 0.5) / GRID, (j + 0.5) / GRID];
				const at: Vec2 = first ? [paper.x + u * paper.w, paper.y + v * paper.h] : toPage([u * photo.width, v * photo.height]);
				data[j * GRID + i] = tool && inside(tool, at) ? 10 : -10;
			}
		return { data, width: GRID, height: GRID };
	};
	return { see, looks: () => looks };
}

/** Trace a made-up plain A4 photo with a stand-in model that finds `tool`. */
async function traced(tool: Box | null, photo: MadePhoto = plainSheet('a4')) {
	const page = locate(cv, photo.image);
	const b = page.paperBox;
	const paper = { x: b.x + SHEET_INSET_MM, y: b.y + SHEET_INSET_MM, w: b.w - 2 * SHEET_INSET_MM, h: b.h - 2 * SHEET_INSET_MM };
	const model = sees(tool, paper, photo.toPage, photo.image);
	return { result: await traceLearned(cv, model.see, SPEC, photo.image, page), looks: model.looks() };
}

const near = (b: Box | null, tool: Box, mm: number) => {
	expect(b).not.toBeNull();
	for (const side of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(b![side] - tool[side])).toBeLessThan(mm);
};

describe('the learned tracer, round its model', () => {
	it('puts what the model finds on the sheet where it is on the page', async () => {
		const tool = { x: 60, y: 80, w: 40, h: 120 };
		const { result, looks } = await traced(tool);
		expect(looks).toBe(1);
		expect(result).toMatchObject({ tracer: 'learned', paper: 'a4', plain: true, scale: 1, cutOff: [], offPhoto: false });
		expect(result.outlines).toHaveLength(1);
		near(result.bounds, tool, 1.5);
		// The preview is the photo round the tool.
		const p = result.preview;
		expect(p.origin[0]).toBeCloseTo(result.bounds!.x - 20, 5);
		expect(p.width / p.pxPerMm).toBeCloseTo(result.bounds!.w + 40, 0);
	});

	it('follows a tool past the edge of the paper', async () => {
		const tool = { x: 80, y: 200, w: 50, h: 135 };
		const { result, looks } = await traced(tool);
		expect(looks).toBe(2);
		expect(result.outlines).toHaveLength(1);
		near(result.bounds, tool, 2.5);
		expect(result.offPhoto).toBe(false);
	});

	it('says when the tool runs out of the photo', async () => {
		const { result } = await traced({ x: 80, y: 200, w: 50, h: 400 });
		expect(result.outlines).toHaveLength(1);
		expect(result.offPhoto).toBe(true);
	});

	it('finds a tool lying beside the sheet', async () => {
		const tool = { x: -48, y: 100, w: 30, h: 90 };
		const { result, looks } = await traced(tool);
		expect(looks).toBe(2);
		expect(result.outlines).toHaveLength(1);
		near(result.bounds, tool, 2.5);
	});

	it('leaves other things on the table out', async () => {
		// The tool on the sheet, and something else beside it.
		const photo = plainSheet('a4');
		const page = locate(cv, photo.image);
		const tool = { x: 100, y: 240, w: 40, h: 90 };
		const other = { x: 235, y: 40, w: 20, h: 60 };
		const b = page.paperBox;
		const paper = { x: b.x + SHEET_INSET_MM, y: b.y + SHEET_INSET_MM, w: b.w - 2 * SHEET_INSET_MM, h: b.h - 2 * SHEET_INSET_MM };
		let looks = 0;
		const see: See = async () => {
			const first = looks++ === 0;
			const data = new Float32Array(GRID * GRID);
			for (let j = 0; j < GRID; j++)
				for (let i = 0; i < GRID; i++) {
					const [u, v] = [(i + 0.5) / GRID, (j + 0.5) / GRID];
					const at: Vec2 = first ? [paper.x + u * paper.w, paper.y + v * paper.h] : photo.toPage([u * photo.image.width, v * photo.image.height]);
					data[j * GRID + i] = inside(tool, at) || inside(other, at) ? 10 : -10;
				}
			return { data, width: GRID, height: GRID };
		};
		const result = await traceLearned(cv, see, SPEC, photo.image, page);
		expect(looks).toBe(2);
		expect(result.outlines).toHaveLength(1);
		near(result.bounds, tool, 2.5);
	});

	it('comes back empty-handed when the model finds nothing, for the first tracer to try', async () => {
		const { result, looks } = await traced(null);
		expect(looks).toBe(2);
		expect(result.outlines).toEqual([]);
		expect(result.bounds).toBeNull();
	});

	it("never takes the calibration sheet's markers for the tool", async () => {
		// A model that calls everything dark "tool": the markers are, and so is the scissors' steel.
		const image = readJpeg('scissors-a4.jpg');
		const page = locate(cv, image);
		const pageToPhoto = inv3(page.photoToPage);
		const dark: See = async (picture) => {
			const n = SPEC.size * SPEC.size;
			const data = new Float32Array(n);
			for (let i = 0; i < n; i++) data[i] = picture[i] * SPEC.std[0] + SPEC.mean[0] < 0.2 ? 10 : -10;
			return { data, width: SPEC.size, height: SPEC.size };
		};
		/** How many of the markers lie inside something traced. */
		const taken = (outlines: Vec2[][]) =>
			page.markers.filter((quad) => {
				const cx = quad.reduce((s, p) => s + p[0], 0) / 4;
				const cy = quad.reduce((s, p) => s + p[1], 0) / 4;
				return outlines.some((outline) => {
					const pts = outline.map((p) => applyHomography(pageToPhoto, p));
					let hit = false;
					for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
						const [[xi, yi], [xj, yj]] = [pts[i], pts[j]];
						if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) hit = !hit;
					}
					return hit;
				});
			}).length;
		expect(taken((await traceLearned(cv, dark, SPEC, image, page)).outlines)).toBe(0);
		// And it would have, had the markers not been known: this model does call them tool.
		expect(taken((await traceLearned(cv, dark, SPEC, image, { ...page, markers: [] })).outlines)).toBeGreaterThan(0);
	});
});

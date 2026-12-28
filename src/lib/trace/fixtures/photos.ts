import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { pageSize, type Box, type OpenCV, type Paper, type RgbaImage, type Vec2 } from '../page';

/** Photos for the tracer's tests: the fixtures here, and ones made up with a known answer. */

export function readJpeg(name: string): RgbaImage {
	const { width, height, data } = jpeg.decode(readFileSync(new URL(`./${name}`, import.meta.url)), { useTArray: true });
	return { width, height, data };
}

/** A photo with these shapes (photo px) painted over in paper white: markers covered up, say. */
export function paintedOver(cv: OpenCV, image: RgbaImage, quads: Vec2[][], grow = 1.3): RgbaImage {
	const mat = new cv.Mat(image.height, image.width, cv.CV_8UC4);
	mat.data.set(image.data);
	for (const quad of quads) {
		const cx = quad.reduce((s, p) => s + p[0], 0) / quad.length;
		const cy = quad.reduce((s, p) => s + p[1], 0) / quad.length;
		const points = cv.matFromArray(quad.length, 1, cv.CV_32SC2, quad.flatMap(([x, y]) => [Math.round(cx + (x - cx) * grow), Math.round(cy + (y - cy) * grow)]));
		const polys = new cv.MatVector();
		polys.push_back(points);
		cv.fillPoly(mat, polys, new cv.Scalar(238, 238, 236, 255));
		points.delete();
		polys.delete();
	}
	const data = new Uint8ClampedArray(mat.data);
	mat.delete();
	return { width: image.width, height: image.height, data };
}

export interface MadePhoto {
	image: RgbaImage;
	/** Where a point of the page (mm) is in the photo (px), and back. */
	toPhoto: (p: Vec2) => Vec2;
	toPage: (p: Vec2) => Vec2;
}

/**
 * A made-up photo from straight above: a plain white sheet on a dark table, turned a little, with
 * dark blocks lying where `blocks` says (page mm; they may run off the paper, or lie beside it).
 */
export function plainSheet(paper: Paper, blocks: Box[] = [], { turn = 4, pxPerMm = 4, tableMm = 60 } = {}): MadePhoto {
	const [w, h] = pageSize(paper);
	const [width, height] = [Math.round((w + 2 * tableMm) * pxPerMm), Math.round((h + 2 * tableMm) * pxPerMm)];
	const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
	// The page turns about its middle, which is the photo's middle.
	const toPhoto = ([x, y]: Vec2): Vec2 => {
		const [dx, dy] = [(x - w / 2) * pxPerMm, (y - h / 2) * pxPerMm];
		return [width / 2 + dx * cos - dy * sin, height / 2 + dx * sin + dy * cos];
	};
	const toPage = ([px, py]: Vec2): Vec2 => {
		const [dx, dy] = [px - width / 2, py - height / 2];
		return [w / 2 + (dx * cos + dy * sin) / pxPerMm, h / 2 + (-dx * sin + dy * cos) / pxPerMm];
	};
	const data = new Uint8ClampedArray(width * height * 4);
	for (let py = 0; py < height; py++)
		for (let px = 0; px < width; px++) {
			const [x, y] = toPage([px + 0.5, py + 0.5]);
			const block = blocks.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
			const sheet = x >= 0 && x < w && y >= 0 && y < h;
			// A table with a little grain to it, as a real one has.
			const v = block ? 38 : sheet ? 244 : 78 + ((px * 7 + py * 13) % 5);
			data.set([v, v, v, 255], (py * width + px) * 4);
		}
	return { image: { width, height, data }, toPhoto, toPage };
}

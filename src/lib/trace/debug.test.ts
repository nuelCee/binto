/**
 * Visual debugging for the tracer. Skipped unless TRACE_DEBUG is set:
 *   TRACE_DEBUG=1 npx vitest run src/lib/trace/debug.test.ts
 * Traces every photo in fixtures/ and writes each stage plus an outline
 * overlay to trace-debug/ (git-ignored) as JPEGs.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import jpeg from 'jpeg-js';
import { describe, it } from 'vitest';
import { readyOpenCV } from './opencv';
import { trace, type RgbaImage, type TraceOptions } from './trace';

const OUT = new URL('../../../trace-debug/', import.meta.url);
const FIXTURES = new URL('./fixtures/', import.meta.url);

function toRgba(mat: { rows: number; cols: number; channels(): number; data: Uint8Array }): RgbaImage {
	const n = mat.channels();
	const data = new Uint8Array(mat.rows * mat.cols * 4);
	for (let i = 0; i < mat.rows * mat.cols; i++) {
		for (let k = 0; k < 3; k++) data[i * 4 + k] = mat.data[i * n + (n === 1 ? 0 : k)];
		data[i * 4 + 3] = 255;
	}
	return { width: mat.cols, height: mat.rows, data };
}

function save(name: string, img: RgbaImage) {
	const encoded = jpeg.encode({ width: img.width, height: img.height, data: new Uint8Array(img.data) }, 90);
	writeFileSync(new URL(name, OUT), new Uint8Array(encoded.data));
}

/** Draws outlines onto the preview, 2 px wide, in orange. */
function overlay(img: RgbaImage, outlines: [number, number][][], origin: [number, number], scale: number): RgbaImage {
	const data = new Uint8Array(img.data);
	const plot = (x: number, y: number) => {
		for (let dx = -1; dx <= 1; dx++)
			for (let dy = -1; dy <= 1; dy++) {
				const px = Math.round(x) + dx;
				const py = Math.round(y) + dy;
				if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
				const i = (py * img.width + px) * 4;
				data.set([255, 90, 0], i);
			}
	};
	for (const poly of outlines) {
		for (let i = 0; i < poly.length; i++) {
			const [ax, ay] = poly[i];
			const [bx, by] = poly[(i + 1) % poly.length];
			const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * scale);
			for (let s = 0; s <= steps; s++) {
				const t = s / Math.max(1, steps);
				plot((ax + (bx - ax) * t - origin[0]) * scale, (ay + (by - ay) * t - origin[1]) * scale);
			}
		}
	}
	return { ...img, data };
}

describe.skipIf(!process.env.TRACE_DEBUG)('trace debug', () => {
	it('writes stages for every fixture photo', async () => {
		mkdirSync(OUT, { recursive: true });
		const cv = await readyOpenCV(createRequire(import.meta.url)('@techstark/opencv-js'));
		for (const file of readdirSync(FIXTURES).filter((f) => f.endsWith('.jpg'))) {
			const name = file.replace(/\.jpg$/, '');
			const { width, height, data } = jpeg.decode(readFileSync(new URL(file, FIXTURES)), { useTArray: true });
			const options: TraceOptions = {
				debug: (stage, mat) => save(`${name}.${stage}.jpg`, toRgba(mat))
			};
			const r = trace(cv, { width, height, data }, options);
			const p = r.preview;
			save(`${name}.4-outline.jpg`, overlay(p, r.outlines, p.origin, p.pxPerMm));
			writeFileSync(new URL(`${name}.outline.json`, OUT), JSON.stringify({ outlines: r.outlines, origin: p.origin }));
			console.log(
				name,
				JSON.stringify({
					paper: r.paper,
					markers: r.markerIds,
					fit: +r.fitErrorMm.toFixed(3),
					sensitivity: r.sensitivity,
					pieces: r.outlines.length,
					points: r.outlines.map((o) => o.length),
					bounds: r.bounds && Object.fromEntries(Object.entries(r.bounds).map(([k, v]) => [k, +v.toFixed(1)]))
				})
			);
		}
	});
});

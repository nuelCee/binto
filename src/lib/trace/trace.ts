import sheetSpec from '../../../calibration/sheet-spec.json';
import { inv3, isPlain, locate, mul3, onPage, tooFewMarkers, TraceError, type Box, type LocateOptions, type OpenCV, type Page, type Paper, type RgbaImage, type Side, type Vec2 } from './page';
import { ASSUMED_FOCAL_35, cameraPose, type CameraPose } from './parallax';

export { TraceError, type OpenCV, type Paper, type RgbaImage, type Side, type Vec2 } from './page';

/**
 * Photo → tool outline, using OpenCV. The first tracer: it works in any browser, and is what
 * traces where the learned one (learned.ts) can't run.
 *
 * 1. Find the page (page.ts): the calibration sheet's markers, or a plain sheet's corners.
 * 2. That gives photo pixels → page millimetres, true to size.
 * 3. Warp the tool area (and a little past it) flat at a fixed px/mm.
 * 4. Find edges. Brightness alone fails for shiny metal, which can be brighter
 *    than the paper, and shadows are as dark as some tools. But a tool is full of
 *    sharp edges, while paper and shadows are smooth. So: Canny edges (thresholds
 *    relative to the photo's own noise), then close the gaps to get a solid shape.
 *    Edges alone only make a solid shape when they close round the tool, which they
 *    don't where it runs off the tool area (a drill is bigger than the sheet's marks), so
 *    anything darker or more coloured than the paper counts as tool too.
 * 5. Trace the outer contours, smooth them, simplify, and convert to millimetres.
 */

/** How the tool is found on the page: by a learned model (learned.ts), or by its edges (here). */
export type Tracer = 'learned' | 'classic';

export interface TraceOptions extends LocateOptions {
	/** Which way to find the tool. Left out: the learned way where this browser can, else by its edges. */
	tracer?: Tracer;
	/**
	 * Edge sensitivity, 1 = default. Higher picks up fainter edges; lower ignores more. It
	 * also sets how much darker than the paper counts as tool, so lower ignores deeper
	 * shadows too.
	 */
	sensitivity?: number;
	/** Receives intermediate single-channel or RGBA images, for debugging. */
	debug?: (stage: string, mat: { rows: number; cols: number; channels(): number; data: Uint8Array }) => void;
}

export interface TraceResult {
	paper: Paper;
	markerIds: number[];
	/** RMS distance (mm) between where the markers are and where the fitted page puts them. */
	fitErrorMm: number;
	sensitivity: number;
	/** Where the phone was, for parallax correction; null if it couldn't be worked out. */
	camera: (CameraPose & { focal35: number; focalFromPhoto: boolean }) | null;
	/** Outer contours in page millimetres (y down), largest first. Holes are filled. */
	outlines: Vec2[][];
	bounds: { x: number; y: number; w: number; h: number } | null;
	/** The tool area (page mm): inside the calibration sheet's corner marks, or a plain sheet's paper. */
	area: { x: number; y: number; w: number; h: number };
	/**
	 * The sides the tool runs past, more than `PAST_MARKS_MM` past the marks, so it's cut off
	 * there. The preview
	 * then reaches `REVEAL_MM` past the area all round, to show what was left out.
	 */
	cutOff: Side[];
	/** What's traced (the tool area and a little past it, or round the tool), flattened, for previews. `origin` is its top-left in page mm. */
	preview: { width: number; height: number; data: Uint8ClampedArray; pxPerMm: number; origin: Vec2 };
	/** How the tool was found. */
	tracer: Tracer;
	/** What the calibration sheet's millimetres were multiplied by to make them true (see `Page.scale`). */
	scale: number;
	/** The page was placed by a plain sheet of paper, not the calibration sheet. */
	plain: boolean;
	/** The tool runs off the photo itself: it isn't all in the picture. (The learned tracer; the first is `cutOff` at its area.) */
	offPhoto: boolean;
}

/**
 * How a photo was read, kept with what was traced from it so it reads the same way again.
 * Tools traced before the learned tracer have only their paper: by their edges, at the sheet's
 * own printed scale.
 */
export interface TraceHow {
	paper: Paper;
	tracer?: 'learned';
	scale?: number;
}

export const howTraced = (r: Pick<TraceResult, 'paper' | 'tracer' | 'scale'>): TraceHow => ({
	paper: r.paper,
	...(r.tracer === 'learned' && { tracer: 'learned' as const }),
	...((r.scale ?? 1) !== 1 && { scale: r.scale })
});

/** The options that read a photo again as it was read before. */
export const traceAgain = (how: TraceHow, sensitivity: number): TraceOptions => ({
	paper: how.paper,
	sensitivity,
	tracer: how.tracer ?? 'classic',
	scale: how.scale ?? 1
});

/** Resolution of the flattened image. 5 px/mm gives 0.2 mm pixels. */
export const PX_PER_MM = 5;
/** Ignore specks smaller than this (mm²), and pieces smaller than this share of the largest. */
export const MIN_AREA_MM2 = 60;
export const MIN_SHARE = 0.03;
/** Outline smoothing (Gaussian along the contour) and simplification tolerance (mm). */
export const SMOOTH_MM = 0.6;
export const SIMPLIFY_MM = 0.6;
/** An outline lying along the traced area's edge for at least this long runs off it (mm). */
export const CUT_OFF_MM = 3;
/**
 * How far past the corner marks the tool is traced (mm): a tool just over them still traces
 * whole. The sheet's corner squares and printing are further out, 9 mm or more.
 */
export const PAST_MARKS_MM = 6;
/** How far past the tool area the preview reaches when the tool runs past it (mm). */
export const REVEAL_MM = 40;
/** On a plain sheet, the first tracer keeps this far inside the paper's edge (mm): the edge itself isn't a tool. */
const PLAIN_INSET_MM = 4;
/** Edge gaps up to this size are bridged when turning edges into a solid shape (mm). */
const CLOSE_MM = 4;
/** Canny thresholds, as multiples of the photo's typical gradient (its noise). */
const CANNY_LOW = 5;
const CANNY_HIGH = 12.5;
/** Photos are scaled down to this long edge first; markers stay well above 100 px. */
export const MAX_PHOTO_EDGE = 2400;

/** The tool area on a page (mm): inside the calibration sheet's corner marks, or a plain sheet's paper. */
export function toolArea(page: Page): Box {
	if (isPlain(page)) {
		const b = page.paperBox;
		return { x: b.x + PLAIN_INSET_MM, y: b.y + PLAIN_INSET_MM, w: b.w - 2 * PLAIN_INSET_MM, h: b.h - 2 * PLAIN_INSET_MM };
	}
	const [[x0, y0], [x1, y1]] = (sheetSpec.sheets[page.paper].tool_area_mm as Vec2[]).map((p) => onPage(page, p));
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Gaussian-smooth a closed contour along its length. */
export function smoothContour(points: Vec2[], sigma: number): Vec2[] {
	const n = points.length;
	const r = Math.min(Math.floor(n / 2), Math.ceil(sigma * 3));
	if (r < 1) return points;
	const weights = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2));
	const total = weights.reduce((a, b) => a + b, 0);
	return points.map((_, i) => {
		let x = 0;
		let y = 0;
		for (let k = -r; k <= r; k++) {
			const [px, py] = points[(i + k + n) % n];
			x += px * weights[k + r];
			y += py * weights[k + r];
		}
		return [x / total, y / total];
	});
}

/** Median of a sample of values; plenty accurate for a noise estimate. */
function sampledMedian(values: Float32Array, step = 7): number {
	const sample: number[] = [];
	for (let i = 0; i < values.length; i += step) sample.push(values[i]);
	sample.sort((a, b) => a - b);
	return sample[Math.floor(sample.length / 2)] ?? 0;
}

/** Find the page in a photo, then the tool on it by its edges. */
export function trace(cv: OpenCV, image: RgbaImage, options: TraceOptions = {}): TraceResult {
	return traceByEdges(cv, image, locate(cv, image, options), options);
}

/** The first tracer, on a page already found: steps 3 to 5 above. */
export function traceByEdges(cv: OpenCV, image: RgbaImage, page: Page, options: TraceOptions = {}): TraceResult {
	const mats: { delete(): void }[] = [];
	const keep = <T extends { delete(): void }>(m: T): T => (mats.push(m), m);

	try {
		const src = keep(new cv.Mat(image.height, image.width, cv.CV_8UC4));
		src.data.set(image.data);
		const plain = isPlain(page);
		// A plain sheet that shows a marker is the calibration sheet with most of its markers
		// hidden: by edges alone, its print can't be told from the tool.
		if (plain && page.markers.length) throw new TraceError(tooFewMarkers(page.markers.length));

		// 3. Flatten the tool area
		// The tool area, and (on the calibration sheet) a little past its corner marks, which is what's traced.
		const area = toolArea(page);
		const [ax0, ay0, ax1, ay1] = [area.x, area.y, area.x + area.w, area.y + area.h];
		const past = plain ? 0 : PAST_MARKS_MM;
		const [tx0, ty0, tx1, ty1] = [ax0 - past, ay0 - past, ax1 + past, ay1 + past];
		const outW = Math.round((tx1 - tx0) * PX_PER_MM);
		const outH = Math.round((ty1 - ty0) * PX_PER_MM);
		const toPixels = [PX_PER_MM, 0, -tx0 * PX_PER_MM, 0, PX_PER_MM, -ty0 * PX_PER_MM, 0, 0, 1];
		const warpMat = keep(cv.matFromArray(3, 3, cv.CV_64F, mul3(toPixels, page.photoToPage)));
		const flat = keep(new cv.Mat());
		cv.warpPerspective(
			src,
			flat,
			warpMat,
			new cv.Size(outW, outH),
			cv.INTER_LINEAR,
			cv.BORDER_CONSTANT,
			new cv.Scalar(255, 255, 255, 255)
		);

		// 4. Edges, relative to this photo's noise (grain, JPEG artefacts, paper texture).
		const sensitivity = options.sensitivity ?? 1;
		const flatGray = keep(new cv.Mat());
		cv.cvtColor(flat, flatGray, cv.COLOR_RGBA2GRAY);
		cv.GaussianBlur(flatGray, flatGray, new cv.Size(0, 0), 1.2);
		const gx = keep(new cv.Mat());
		const gy = keep(new cv.Mat());
		const magnitude = keep(new cv.Mat());
		cv.Sobel(flatGray, gx, cv.CV_32F, 1, 0);
		cv.Sobel(flatGray, gy, cv.CV_32F, 0, 1);
		cv.magnitude(gx, gy, magnitude);
		// The floor stops very clean images (scans, renders) from treating faint shadows as edges.
		const noise = Math.max(3, sampledMedian(magnitude.data32F));

		const edges = keep(new cv.Mat());
		cv.Canny(flatGray, edges, (noise * CANNY_LOW) / sensitivity, (noise * CANNY_HIGH) / sensitivity, 3, true);
		// Ignore the hint text printed inside the calibration sheet's tool area.
		let hint: [number, number, number, number] = [-1, -1, -1, -1];
		if (!plain) {
			const [[hx0, hy0], [hx1, hy1]] = (sheetSpec.sheets[page.paper].hint_text_mm as Vec2[]).map((p) => onPage(page, p));
			hint = [Math.round((hx0 - tx0) * PX_PER_MM), Math.round((hy0 - ty0) * PX_PER_MM), Math.round((hx1 - tx0) * PX_PER_MM), Math.round((hy1 - ty0) * PX_PER_MM)];
			cv.rectangle(edges, new cv.Point(hint[0], hint[1]), new cv.Point(hint[2], hint[3]), new cv.Scalar(0), -1);
		}
		options.debug?.('1-flat', flat);
		options.debug?.('2-edges', edges);

		addToolColour(flat, edges, hint, sensitivity);
		// Bridge the gaps between edges into one solid shape.
		const mask = keep(new cv.Mat());
		const closeSize = Math.round(CLOSE_MM * PX_PER_MM) | 1;
		cv.morphologyEx(edges, mask, cv.MORPH_CLOSE, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(closeSize, closeSize))));
		options.debug?.('3-mask', mask);

		// 5. Outer contours only, which also fills holes like scissor finger loops.
		const contours = keep(new cv.MatVector());
		const hierarchy = keep(new cv.Mat());
		cv.findContours(mask, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);

		const candidates: { area: number; points: Vec2[]; cutOff: Side[] }[] = [];
		for (let i = 0; i < contours.size(); i++) {
			const c = contours.get(i);
			const area = cv.contourArea(c) / PX_PER_MM ** 2;
			if (area >= MIN_AREA_MM2) {
				const d = c.data32S;
				const raw: Vec2[] = [];
				for (let k = 0; k < d.length; k += 2) raw.push([d[k], d[k + 1]]);
				const smoothed = smoothContour(raw, SMOOTH_MM * PX_PER_MM);
				const curve = new cv.Mat(smoothed.length, 1, cv.CV_32FC2);
				curve.data32F.set(smoothed.flat());
				const approx = new cv.Mat();
				cv.approxPolyDP(curve, approx, SIMPLIFY_MM * PX_PER_MM, true);
				const a = approx.data32F;
				const points: Vec2[] = [];
				for (let k = 0; k < a.length; k += 2) points.push([tx0 + a[k] / PX_PER_MM, ty0 + a[k + 1] / PX_PER_MM]);
				curve.delete();
				approx.delete();
				if (points.length >= 3) candidates.push({ area, points, cutOff: alongEdges(raw, outW, outH) });
			}
			c.delete();
		}
		candidates.sort((a, b) => b.area - a.area);
		const largest = candidates[0]?.area ?? 0;
		const kept = candidates.filter((c) => c.area >= largest * MIN_SHARE);
		const outlines = kept.map((c) => c.points);

		let bounds: TraceResult['bounds'] = null;
		if (outlines.length) {
			const xs = outlines.flat().map((p) => p[0]);
			const ys = outlines.flat().map((p) => p[1]);
			const x = Math.min(...xs);
			const y = Math.min(...ys);
			bounds = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
		}

		// Run past the area: flatten a wider stretch of the photo for the preview, so what was
		// cut off shows.
		const cutOff = [...new Set(kept.flatMap((c) => c.cutOff))];
		let preview: TraceResult['preview'] = { width: outW, height: outH, data: new Uint8ClampedArray(flat.data), pxPerMm: PX_PER_MM, origin: [tx0, ty0] };
		if (cutOff.length) {
			const [px0, py0] = [tx0 - REVEAL_MM, ty0 - REVEAL_MM];
			const [w, h] = [outW + 2 * REVEAL_MM * PX_PER_MM, outH + 2 * REVEAL_MM * PX_PER_MM];
			const wide = keep(new cv.Mat());
			const toWide = [PX_PER_MM, 0, -px0 * PX_PER_MM, 0, PX_PER_MM, -py0 * PX_PER_MM, 0, 0, 1];
			const wideMat = keep(cv.matFromArray(3, 3, cv.CV_64F, mul3(toWide, page.photoToPage)));
			cv.warpPerspective(src, wide, wideMat, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
			preview = { width: w, height: h, data: new Uint8ClampedArray(wide.data), pxPerMm: PX_PER_MM, origin: [px0, py0] };
		}

		return {
			paper: page.paper,
			markerIds: page.markerIds,
			fitErrorMm: page.fitErrorMm,
			sensitivity,
			camera: locateCamera(page.photoToPage, image, options.focal35),
			outlines,
			bounds,
			area,
			cutOff,
			preview,
			tracer: 'classic',
			scale: page.scale,
			plain,
			offPhoto: false
		};
	} finally {
		for (const m of mats) m.delete();
	}
}

/**
 * The sides of an image that a traced contour (pixels) lies along for at least `CUT_OFF_MM`:
 * where the shape runs off the image.
 */
export function alongEdges(contour: Vec2[], width: number, height: number): Side[] {
	const min = CUT_OFF_MM * PX_PER_MM;
	const sides: { side: Side; on: (p: Vec2) => boolean; along: 0 | 1 }[] = [
		{ side: 'top', on: ([, y]) => y <= 0, along: 0 },
		{ side: 'right', on: ([x]) => x >= width - 1, along: 1 },
		{ side: 'bottom', on: ([, y]) => y >= height - 1, along: 0 },
		{ side: 'left', on: ([x]) => x <= 0, along: 1 }
	];
	return sides
		.filter(({ on, along }) => {
			const ts = contour.filter(on).map((p) => p[along]).sort((a, b) => a - b);
			for (let i = 0; i < ts.length; ) {
				let j = i;
				while (j + 1 < ts.length && ts[j + 1] - ts[j] <= 2) j++;
				if (ts[j] - ts[i] >= min) return true;
				i = j + 1;
			}
			return false;
		})
		.map(({ side }) => side);
}

/**
 * How much darker than the paper around it, or how coloured, a pixel must be to count as tool,
 * at sensitivity 1. A tool's shadow can be 60 darker than the paper, or more right against the
 * tool; black plastic is 140 or more. The tone scales with 1/√sensitivity: 127 at 0.5 ("ignore
 * shadows") still keeps black plastic, and 64 at 2 picks up pale tools.
 */
const PAPER_TONE = 90;
const PAPER_CHROMA = 45;

/**
 * The paper's brightness across the tool area, as a plane fitted to the border: lighting
 * falls off across a sheet, so one level for the whole page would take the shaded side for
 * tool. Border pixels that are coloured or much darker than the fit (the tool, its shadow)
 * are dropped and the plane fitted again.
 */
function paperLevel(gray: (i: number) => number, chroma: (i: number) => number, w: number, h: number): (x: number, y: number) => number {
	let samples: [number, number, number][] = [];
	const add = (x: number, y: number) => {
		const i = y * w + x;
		if (chroma(i) < 25) samples.push([x, y, gray(i)]);
	};
	for (let x = 0; x < w; x += 2) (add(x, 0), add(x, h - 1));
	for (let y = 0; y < h; y += 2) (add(0, y), add(w - 1, y));
	let plane = [0, 0, samples.length ? Math.max(...samples.map((s) => s[2])) : 255];
	const at = (x: number, y: number) => plane[0] * x + plane[1] * y + plane[2];
	for (let round = 0; round < 4 && samples.length >= 3; round++) {
		// Least squares for g = a·x + b·y + c.
		const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
		const v = [0, 0, 0];
		for (const [x, y, g] of samples) {
			const row = [x, y, 1];
			for (let r = 0; r < 3; r++) {
				for (let c = 0; c < 3; c++) m[r * 3 + c] += row[r] * row[c];
				v[r] += row[r] * g;
			}
		}
		const mi = inv3(m);
		if (!mi.every(Number.isFinite)) break;
		plane = [0, 1, 2].map((r) => mi[r * 3] * v[0] + mi[r * 3 + 1] * v[1] + mi[r * 3 + 2] * v[2]);
		samples = samples.filter(([x, y, g]) => g > at(x, y) - 20);
	}
	return at;
}

/**
 * Add everything that isn't paper-coloured to the edge mask: pixels darker than the paper
 * around them, or coloured, are tool. The tool becomes a solid area rather than a ring of
 * edges, so where it runs off the tool area its outline closes along the edge. (Shiny metal
 * can pass for paper, but its edges are still in the mask.)
 */
export function addToolColour(
	flat: { cols: number; rows: number; data: Uint8Array },
	mask: { data: Uint8Array },
	skip: [number, number, number, number],
	sensitivity: number
) {
	const tone = PAPER_TONE / Math.sqrt(sensitivity);
	const [w, h] = [flat.cols, flat.rows];
	const px = flat.data;
	const gray = (i: number) => (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3;
	const chroma = (i: number) => Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) - Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
	const paper = paperLevel(gray, chroma, w, h);
	const [sx0, sy0, sx1, sy1] = skip;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (x >= sx0 && x <= sx1 && y >= sy0 && y <= sy1) continue;
			const i = y * w + x;
			if (paper(x, y) - gray(i) > tone || chroma(i) > PAPER_CHROMA) mask.data[i] = 255;
		}
	}
}

/** Where the phone was, from where the page is in its photo. */
export function locateCamera(photoToPage: number[], image: RgbaImage, focal35?: number | null): TraceResult['camera'] {
	const focal = focal35 ?? ASSUMED_FOCAL_35;
	const pose = cameraPose(inv3(photoToPage), image, focal);
	return pose && { ...pose, focal35: focal, focalFromPhoto: focal35 != null };
}

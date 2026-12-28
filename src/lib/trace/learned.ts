import { applyHomography, flattenView, inv3, isPlain, mul3, pageSize, type Box, type OpenCV, type Page, type RgbaImage, type Side, type Vec2 } from './page';
import {
	alongEdges,
	CUT_OFF_MM,
	locateCamera,
	MIN_AREA_MM2,
	MIN_SHARE,
	PX_PER_MM,
	SIMPLIFY_MM,
	SMOOTH_MM,
	smoothContour,
	toolArea,
	type TraceOptions,
	type TraceResult
} from './trace';

/**
 * Photo → tool outline, by a learned model that tells an object from what it lies on. It sees
 * the tool itself, so a shadow isn't part of it, and the sheet's corner marks aren't a limit:
 *
 * 1. Find the page (page.ts), as the first tracer does.
 * 2. Flatten the whole sheet and ask the model what on it is the tool. On the sheet the paper
 *    is the background, so the tool is the only thing there to find.
 * 3. If that runs off the paper (or the paper is bare), ask about the whole photo too, and take
 *    from it what lies beyond the paper: the sheet gives the scale, it isn't a limit.
 * 4. Trace the outer contour with the first tracer's own smoothing and simplifying, so the two
 *    outlines differ only in how the tool was found.
 *
 * The model itself is given: the browser's is in model.ts. The same code runs in Node.
 */

/** What a model expects of its picture. */
export interface ModelSpec {
	/** Side of the square it looks at (px). */
	size: number;
	mean: number[];
	std: number[];
}

/**
 * The model: a square picture in (channels first, normalised: see `ModelSpec`), and out how
 * sure it is that each spot is the object, as logits or 0–1, at whatever size it answers in.
 */
export type See = (picture: Float32Array) => Promise<{ data: ArrayLike<number>; width: number; height: number }>;

/** The sheet is looked at up to this far inside its edge (mm): the edge itself, and the table under a curled corner, stay out. */
const SHEET_INSET_MM = 1.5;
/** Beyond the paper, the photo is followed this far from the page at most (mm). */
const REACH_MM = 450;
/**
 * The whole-photo look can take the sheet itself for the object. If it calls more than this
 * share of the bare paper "tool", what it found beyond the paper is the paper's rim plus
 * whatever sticks out, and anything thinner than `RIM_MM` out there is dropped (mm).
 */
const TOOK_SHEET = 0.3;
const RIM_MM = 5;
/** With bare paper, this much around the paper is left out too: its edge's own shadow isn't a tool (mm). */
const PAPER_CLEAR_MM = 2;
/** The flattened photo kept for previews reaches this far round the tool (mm), and is no bigger than this (px). */
const PREVIEW_MARGIN_MM = 20;
const PREVIEW_PIXELS = 2_400_000;

type Keep = <T extends { delete(): void }>(m: T) => T;

/** Run `work` with a `keep` that frees every OpenCV object handed to it afterwards. */
async function withMats<T>(work: (keep: Keep) => Promise<T>): Promise<T> {
	const mats: { delete(): void }[] = [];
	try {
		return await work((m) => (mats.push(m), m));
	} finally {
		for (const m of mats) m.delete();
	}
}

/** A picture as the model wants it: squeezed to its square, normalised, channels first. */
function toPicture(cv: OpenCV, keep: Keep, src: OpenCV, spec: ModelSpec): Float32Array {
	const small = keep(new cv.Mat());
	const shrinking = src.cols > spec.size || src.rows > spec.size;
	cv.resize(src, small, new cv.Size(spec.size, spec.size), 0, 0, shrinking ? cv.INTER_AREA : cv.INTER_LINEAR);
	const px = small.data as Uint8Array;
	const n = spec.size * spec.size;
	const out = new Float32Array(3 * n);
	for (let c = 0; c < 3; c++) {
		const [m, s] = [spec.mean[c], spec.std[c]];
		for (let i = 0; i < n; i++) out[c * n + i] = (px[i * 4 + c] / 255 - m) / s;
	}
	return out;
}

/** The model's answer for a picture, as 0–255 at the picture's own size. */
async function look(cv: OpenCV, keep: Keep, see: See, spec: ModelSpec, picture: OpenCV): Promise<OpenCV> {
	const { data, width, height } = await see(toPicture(cv, keep, picture, spec));
	let [lo, hi] = [Infinity, -Infinity];
	for (let i = 0; i < width * height; i++) {
		const v = data[i];
		if (v < lo) lo = v;
		if (v > hi) hi = v;
	}
	if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error('The model gave no answer.');
	// Some models answer in logits, some in 0–1 (stretched to its full range, as their authors do).
	const logits = lo < -0.01 || hi > 1.01;
	const small = keep(new cv.Mat(height, width, cv.CV_8UC1));
	const out = small.data as Uint8Array;
	for (let i = 0; i < width * height; i++) {
		const v = data[i];
		out[i] = Math.round(255 * (logits ? 1 / (1 + Math.exp(-v)) : (v - lo) / Math.max(1e-6, hi - lo)));
	}
	const sized = keep(new cv.Mat());
	cv.resize(small, sized, new cv.Size(picture.cols, picture.rows), 0, 0, cv.INTER_LINEAR);
	return sized;
}

interface Piece {
	area: number;
	raw: Vec2[];
}

/** The pieces of a 0–255 answer worth keeping (the first tracer's rule), as contours in its own pixels. */
function pieces(cv: OpenCV, keep: Keep, answer: OpenCV, minArea: number, leaveOut?: (contour: OpenCV) => boolean): Piece[] {
	const mask = keep(new cv.Mat());
	cv.threshold(answer, mask, 127, 255, cv.THRESH_BINARY);
	const contours = keep(new cv.MatVector());
	cv.findContours(mask, contours, keep(new cv.Mat()), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
	const found: Piece[] = [];
	for (let i = 0; i < contours.size(); i++) {
		const c = contours.get(i);
		const area = cv.contourArea(c);
		if (area >= minArea && !leaveOut?.(c)) {
			const d = c.data32S;
			const raw: Vec2[] = [];
			for (let k = 0; k < d.length; k += 2) raw.push([d[k], d[k + 1]]);
			found.push({ area, raw });
		}
		c.delete();
	}
	found.sort((a, b) => b.area - a.area);
	const largest = found[0]?.area ?? 0;
	return found.filter((p) => p.area >= largest * MIN_SHARE);
}

/** A filled disc for morphology, `mm` across at the tracing scale. */
function disc(cv: OpenCV, keep: Keep, mm: number): OpenCV {
	const size = Math.max(3, Math.round(mm * PX_PER_MM) | 1);
	return keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(size, size)));
}

/**
 * The tool's outline on a page already found, by the model `see`. Comes back with no outlines
 * if the model finds nothing: the first tracer can try then.
 */
export function traceLearned(cv: OpenCV, see: See, spec: ModelSpec, image: RgbaImage, page: Page, options: TraceOptions = {}): Promise<TraceResult> {
	return withMats(async (keep) => {
		const [pageW, pageH] = pageSize(page.paper);
		const pageToPhoto = inv3(page.photoToPage);
		// How many photo pixels a millimetre of page is, at the page's middle.
		const photoPxPerMm = (() => {
			const [a, b] = [applyHomography(pageToPhoto, [pageW / 2, pageH / 2]), applyHomography(pageToPhoto, [pageW / 2 + 1, pageH / 2])];
			return Math.hypot(b[0] - a[0], b[1] - a[1]);
		})();
		const minArea = MIN_AREA_MM2 * PX_PER_MM ** 2;

		/** Whether these contours lie along a side of the photo: the tool isn't all in the picture there. */
		const offPhoto = (found: Piece[], origin: Vec2): boolean => {
			const pts = found.flatMap((piece) => piece.raw.map(([x, y]) => applyHomography(pageToPhoto, [origin[0] + x / PX_PER_MM, origin[1] + y / PX_PER_MM])));
			const sides: { off: (p: Vec2) => number; along: 0 | 1 }[] = [
				{ off: ([, y]) => y, along: 0 },
				{ off: ([x]) => image.width - 1 - x, along: 1 },
				{ off: ([, y]) => image.height - 1 - y, along: 0 },
				{ off: ([x]) => x, along: 1 }
			];
			return sides.some(({ off, along }) => {
				const ts = pts
					.filter((p) => off(p) <= photoPxPerMm)
					.map((p) => p[along])
					.sort((a, b) => a - b);
				for (let i = 0; i < ts.length; ) {
					let j = i;
					while (j + 1 < ts.length && ts[j + 1] - ts[j] <= 4) j++;
					if (ts[j] - ts[i] >= CUT_OFF_MM * photoPxPerMm) return true;
					i = j + 1;
				}
				return false;
			});
		};
		/** Contours (px at the tracing scale, from `origin` mm) → finished outlines in page mm. */
		const finish = (found: Piece[], origin: Vec2): Vec2[][] =>
			found.flatMap((piece) => {
				const smoothed = smoothContour(piece.raw, SMOOTH_MM * PX_PER_MM);
				const curve = keep(new cv.Mat(smoothed.length, 1, cv.CV_32FC2));
				curve.data32F.set(smoothed.flat());
				const approx = keep(new cv.Mat());
				cv.approxPolyDP(curve, approx, SIMPLIFY_MM * PX_PER_MM, true);
				const a = approx.data32F;
				const points: Vec2[] = [];
				for (let k = 0; k < a.length; k += 2) points.push([origin[0] + a[k] / PX_PER_MM, origin[1] + a[k + 1] / PX_PER_MM]);
				return points.length >= 3 ? [points] : [];
			});
		const done = (found: Piece[], origin: Vec2): TraceResult => {
			const outlines = finish(found, origin);
			let bounds: Box | null = null;
			if (outlines.length) {
				const [xs, ys] = [outlines.flat().map((p) => p[0]), outlines.flat().map((p) => p[1])];
				const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
				bounds = { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
			}
			// For previews: round the tool, or the paper if there's none.
			const m = PREVIEW_MARGIN_MM;
			const shown = bounds ? { x: bounds.x - m, y: bounds.y - m, w: bounds.w + 2 * m, h: bounds.h + 2 * m } : page.paperBox;
			const preview = flattenView(cv, image, page.photoToPage, shown, Math.min(PX_PER_MM, Math.sqrt(PREVIEW_PIXELS / (shown.w * shown.h))));
			return {
				paper: page.paper,
				markerIds: page.markerIds,
				fitErrorMm: page.fitErrorMm,
				sensitivity: options.sensitivity ?? 1,
				camera: locateCamera(page.photoToPage, image, options.focal35),
				outlines,
				bounds,
				area: toolArea(page),
				// The corner marks are no limit to it; the photo itself is.
				cutOff: [] as Side[],
				preview,
				tracer: 'learned',
				scale: page.scale,
				plain: isPlain(page),
				offPhoto: offPhoto(found, origin)
			};
		};
		/** A marker in view is paper, whatever the model makes of a black square. */
		const dropMarkers = (answer: OpenCV, quads: Vec2[][]) => {
			for (const quad of quads) {
				const cx = quad.reduce((s, p) => s + p[0], 0) / 4;
				const cy = quad.reduce((s, p) => s + p[1], 0) / 4;
				const grown = quad.flatMap(([x, y]) => [Math.round(cx + (x - cx) * 1.15), Math.round(cy + (y - cy) * 1.15)]);
				const polys = keep(new cv.MatVector());
				polys.push_back(keep(cv.matFromArray(4, 1, cv.CV_32SC2, grown)));
				cv.fillPoly(answer, polys, new cv.Scalar(0));
			}
		};
		const flatten = (from: OpenCV, region: Box, fill: number[]) => {
			const toPixels = [PX_PER_MM, 0, -region.x * PX_PER_MM, 0, PX_PER_MM, -region.y * PX_PER_MM, 0, 0, 1];
			const flat = keep(new cv.Mat());
			cv.warpPerspective(
				from,
				flat,
				keep(cv.matFromArray(3, 3, cv.CV_64F, mul3(toPixels, page.photoToPage))),
				new cv.Size(Math.round(region.w * PX_PER_MM), Math.round(region.h * PX_PER_MM)),
				cv.INTER_LINEAR,
				cv.BORDER_CONSTANT,
				new cv.Scalar(...fill)
			);
			return flat;
		};

		const src = keep(new cv.Mat(image.height, image.width, cv.CV_8UC4));
		src.data.set(image.data);

		// The sheet, flat: what's on the paper, out to where the paper really ends.
		const b = page.paperBox;
		const paper: Box = { x: b.x + SHEET_INSET_MM, y: b.y + SHEET_INSET_MM, w: b.w - 2 * SHEET_INSET_MM, h: b.h - 2 * SHEET_INSET_MM };
		const onSheet = await look(cv, keep, see, spec, flatten(src, paper, [255, 255, 255, 255]));
		// The markers seen in the photo, on the flattened sheet.
		const markersOnSheet = page.markers.map((quad) =>
			quad.map((p): Vec2 => {
				const [x, y] = applyHomography(page.photoToPage, p);
				return [(x - paper.x) * PX_PER_MM, (y - paper.y) * PX_PER_MM];
			})
		);
		dropMarkers(onSheet, markersOnSheet);
		const sheetPieces = pieces(cv, keep, onSheet, minArea);
		const runsOff = sheetPieces.some((p) => alongEdges(p.raw, onSheet.cols, onSheet.rows).length > 0);
		if (sheetPieces.length && !runsOff) return done(sheetPieces, [paper.x, paper.y]);

		// It runs off the paper, or the paper is bare: the whole photo, for what lies beyond.
		const inPhoto = await look(cv, keep, see, spec, src);
		dropMarkers(inPhoto, page.markers);
		// A flat canvas over as much of the table as the photo shows, the paper included.
		const corners = ([[0, 0], [image.width, 0], [image.width, image.height], [0, image.height]] as Vec2[]).map((p) => applyHomography(page.photoToPage, p));
		const x0 = Math.floor(Math.max(-REACH_MM, Math.min(0, b.x, ...corners.map((p) => p[0]))));
		const y0 = Math.floor(Math.max(-REACH_MM, Math.min(0, b.y, ...corners.map((p) => p[1]))));
		const x1 = Math.ceil(Math.min(pageW + REACH_MM, Math.max(pageW, b.x + b.w, ...corners.map((p) => p[0]))));
		const y1 = Math.ceil(Math.min(pageH + REACH_MM, Math.max(pageH, b.y + b.h, ...corners.map((p) => p[1]))));
		const table = flatten(inPhoto, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, [0]);
		cv.threshold(table, table, 127, 255, cv.THRESH_BINARY);
		const onPaper = keep(new cv.Mat());
		cv.threshold(onSheet, onPaper, 127, 255, cv.THRESH_BINARY);
		const where = new cv.Rect(Math.round((paper.x - x0) * PX_PER_MM), Math.round((paper.y - y0) * PX_PER_MM), onPaper.cols, onPaper.rows);
		const paperOnTable = keep(table.roi(where));

		// Did this look take the sheet itself for the object? Count what it calls tool on the bare paper.
		const bare = keep(new cv.Mat());
		cv.dilate(onPaper, bare, disc(cv, keep, 6));
		cv.bitwise_not(bare, bare);
		dropMarkers(bare, markersOnSheet);
		const claimed = keep(new cv.Mat());
		cv.bitwise_and(paperOnTable, bare, claimed);
		const tookSheet = cv.countNonZero(claimed) > TOOK_SHEET * Math.max(1, cv.countNonZero(bare));

		if (!sheetPieces.length) {
			// Bare paper: the tool lies beside the sheet. The paper, and whatever goes round it, isn't the tool.
			const clear = Math.round((SHEET_INSET_MM + PAPER_CLEAR_MM) * PX_PER_MM);
			cv.rectangle(table, new cv.Point(where.x - clear, where.y - clear), new cv.Point(where.x + where.width + clear, where.y + where.height + clear), new cv.Scalar(0), -1);
			const centre = new cv.Point((pageW / 2 - x0) * PX_PER_MM, (pageH / 2 - y0) * PX_PER_MM);
			return done(
				pieces(cv, keep, table, minArea, (contour) => cv.pointPolygonTest(contour, centre, false) >= 0),
				[x0, y0]
			);
		}

		// Beyond the paper, the photo's answer; on it, the sheet's own.
		paperOnTable.setTo(new cv.Scalar(0));
		if (tookSheet) {
			// Keep only what's thicker than the paper's rim, with its corners as they were.
			const thick = keep(new cv.Mat());
			cv.morphologyEx(table, thick, cv.MORPH_OPEN, disc(cv, keep, RIM_MM));
			cv.dilate(thick, thick, disc(cv, keep, RIM_MM + 1));
			cv.bitwise_and(table, thick, table);
		}
		onPaper.copyTo(paperOnTable);
		// The tool is what's on the paper, and whatever of it carries on beyond: other things on the table aren't.
		const found = pieces(cv, keep, table, minArea).filter((piece) => {
			const filled = keep(new cv.Mat(table.rows, table.cols, cv.CV_8UC1, new cv.Scalar(0)));
			const one = keep(new cv.MatVector());
			one.push_back(keep(cv.matFromArray(piece.raw.length, 1, cv.CV_32SC2, piece.raw.flat())));
			cv.fillPoly(filled, one, new cv.Scalar(255));
			const shared = keep(new cv.Mat());
			cv.bitwise_and(keep(filled.roi(where)), onPaper, shared);
			return cv.countNonZero(shared) > 0;
		});
		return done(found, [x0, y0]);
	});
}

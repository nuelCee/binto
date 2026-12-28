import sheetSpec from '../../../calibration/sheet-spec.json';
import { ASSUMED_FOCAL_35 } from './parallax';

/**
 * Where the page is in a photo, and how big it really is.
 *
 * Everything traced is measured against the sheet of paper under the tool:
 *
 * - The calibration sheet. Its four printed markers place the page (and tell A4 from Letter).
 *   They're only the right size if the sheet was printed at 100%, so the paper's own edges are
 *   measured too: Letter and A4 are fixed sizes, and a paper that measures bigger than it is,
 *   by the markers' scale, was printed smaller. The page is corrected by that much.
 * - A plain sheet of Letter or A4 paper. Its four corners place the page.
 *
 * Either way the answer is the same thing: photo pixels → page millimetres, true to size.
 */

// OpenCV.js has no useful static types for most of what we use.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OpenCV = any;

export type Paper = keyof typeof sheetSpec.sheets;
export type Vec2 = [number, number];
export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface RgbaImage {
	width: number;
	height: number;
	data: Uint8ClampedArray | Uint8Array;
}

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

export class TraceError extends Error {}

export interface Page {
	paper: Paper;
	/** Photo pixels → page millimetres, 3×3 row-major. The millimetres are true to size. */
	photoToPage: number[];
	/** The calibration sheet's markers that placed the page. None: a plain sheet, placed by its own corners. */
	markerIds: number[];
	/** RMS distance (mm) between where the markers are and where the fitted page puts them. */
	fitErrorMm: number;
	/** Every marker seen in the photo, its corners in photo pixels (on a plain sheet too: it may be the calibration sheet with its markers covered). */
	markers: Vec2[][];
	/**
	 * What the sheet's printed millimetres were multiplied by to make them true: 1, unless the
	 * paper's own size showed the sheet was printed smaller or bigger than 100%.
	 */
	scale: number;
	/** The paper itself, in page mm: measured where its edges show in the photo, else where the page should be. */
	paperBox: Box;
	/** The sides of the paper whose edge was found in the photo. */
	edges: Side[];
}

export interface LocateOptions {
	/** Force a paper size instead of picking the best fit. */
	paper?: Paper;
	/**
	 * The calibration sheet's scale, to read a photo again as it was read before (see `Page.scale`).
	 * Left out, the paper is measured.
	 */
	scale?: number;
	/** Lens focal length (35 mm-equivalent) from the photo's EXIF. */
	focal35?: number | null;
}

const PAPERS = Object.keys(sheetSpec.sheets) as Paper[];
export const pageSize = (paper: Paper) => sheetSpec.sheets[paper].page_mm as Vec2;

/** The paper's edge is looked for this far around the page (mm), at this scale (px per mm). */
const PAPER_SEARCH_MM = 30;
const PAPER_PX_PER_MM = 3;
/** The look for the paper's edge starts this far inside the page: nothing is printed there (mm). */
const PAPER_START_MM = 3;
/** Paper in shade is still paper, down to this share of its brightness. */
const PAPER_SHADE = 0.55;
/** The paper's two ways across must tell the same scale, this closely. */
const SCALES_AGREE = 0.015;
/**
 * A sheet within this of full size is taken as printed true: the markers place the page more
 * finely than the paper's edge can. "Fit to page" is 3% out or more.
 */
const TRUE_TO_SIZE = 0.01;
/** No printer is further out than this: a scale beyond it is a mismeasured paper. */
const SCALE_RANGE = [0.8, 1.25];
/** A plain sheet is looked for in the photo scaled to this long edge (px), and must fill this share of it. */
const FIND_EDGE = 800;
const MIN_PAPER_SHARE = 0.08;
/** How much more coloured than the paper a spot can be and still be paper (0–255). */
const TINT_ROOM = 30;
/** A paper's side counts once this share of it shows against the table. */
const SIDE_SHOWS = 0.3;
/** A plain sheet is taken for Letter or A4 only if it's shaped like one, this closely (see `misfit`): they're 0.09 apart. */
const PAPER_SHAPED = 0.045;
export const tooFewMarkers = (found: number) => `Found ${found} of the 4 corner markers. Make sure all four black corner squares are in the photo, sharp, and not covered.`;
const NO_SHEET = 'No sheet found in the photo. Show all four corner squares of the calibration sheet, or the whole of a plain Letter or A4 sheet on a darker table.';

export function applyHomography(h: number[], [x, y]: Vec2): Vec2 {
	const w = h[6] * x + h[7] * y + h[8];
	return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/** Inverse of a 3×3 row-major matrix. */
export function inv3(m: number[]): number[] {
	const [a, b, c, d, e, f, g, h, i] = m;
	const A = e * i - f * h;
	const B = -(d * i - f * g);
	const C = d * h - e * g;
	const det = a * A + b * B + c * C;
	return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
}

/** a · b for 3×3 row-major matrices. */
export function mul3(a: number[], b: number[]): number[] {
	const out = new Array(9).fill(0);
	for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) out[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
	return out;
}

/** Whether the page was placed by a plain sheet's corners, not the calibration sheet's markers. */
export const isPlain = (page: Pick<Page, 'markerIds'>) => page.markerIds.length === 0;

/** A spot printed on the calibration sheet (its spec's mm) → page mm: the sheet's scale, about its middle. */
export function onPage(page: Pick<Page, 'paper' | 'scale'>, [x, y]: Vec2): Vec2 {
	const [w, h] = pageSize(page.paper);
	return [w / 2 + (x - w / 2) * page.scale, h / 2 + (y - h / 2) * page.scale];
}

/** The calibration sheet's markers as they lie on the page (mm), each a square's four corners. */
export function markersOnPage(page: Pick<Page, 'paper' | 'scale'>): Vec2[][] {
	const markers = sheetSpec.sheets[page.paper].markers as Record<string, { corners_mm: number[][] }>;
	return Object.values(markers).map((m) => m.corners_mm.map((c) => onPage(page, c as Vec2)));
}

type Keep = <T extends { delete(): void }>(m: T) => T;

function withMats<T>(work: (keep: Keep) => T): T {
	const mats: { delete(): void }[] = [];
	try {
		return work((m) => (mats.push(m), m));
	} finally {
		for (const m of mats) m.delete();
	}
}

/** A stretch of the page (mm), flattened from the photo at `pxPerMm`; beyond the photo it's white. */
export function flattenView(cv: OpenCV, image: RgbaImage, photoToPage: number[], region: Box, pxPerMm: number) {
	return withMats((keep) => {
		const src = keep(new cv.Mat(image.height, image.width, cv.CV_8UC4));
		src.data.set(image.data);
		const [w, h] = [Math.round(region.w * pxPerMm), Math.round(region.h * pxPerMm)];
		const toPixels = [pxPerMm, 0, -region.x * pxPerMm, 0, pxPerMm, -region.y * pxPerMm, 0, 0, 1];
		const flat = keep(new cv.Mat());
		cv.warpPerspective(
			src,
			flat,
			keep(cv.matFromArray(3, 3, cv.CV_64F, mul3(toPixels, photoToPage))),
			new cv.Size(w, h),
			cv.INTER_LINEAR,
			cv.BORDER_CONSTANT,
			new cv.Scalar(255, 255, 255, 255)
		);
		return { width: w, height: h, data: new Uint8ClampedArray(flat.data), pxPerMm, origin: [region.x, region.y] as Vec2 };
	});
}

const middle = (values: number[], share = 0.5) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)];

// --- The calibration sheet

/** The calibration sheet's markers in the photo, by id, each its four corners (px). */
function findMarkers(cv: OpenCV, keep: Keep, gray: OpenCV): Map<number, Vec2[]> {
	const detector = keep(
		new cv.aruco_ArucoDetector(
			keep(cv.getPredefinedDictionary(cv.DICT_4X4_50)),
			keep(new cv.aruco_DetectorParameters()),
			keep(new cv.aruco_RefineParameters(10, 3, true))
		)
	);
	const corners = keep(new cv.MatVector());
	const ids = keep(new cv.Mat());
	detector.detectMarkers(gray, corners, ids);
	const found = new Map<number, Vec2[]>();
	// `ids` is a 1×N row; `corners` holds one 1×4 point Mat per marker.
	for (let i = 0; i < corners.size(); i++) {
		const id = ids.data32S[i];
		if (id > 3 || found.has(id)) continue;
		const c = corners.get(i);
		const d = c.data32F;
		found.set(id, [[d[0], d[1]], [d[2], d[3]], [d[4], d[5]], [d[6], d[7]]]);
		c.delete();
	}
	return found;
}

/** Photo px → the sheet's printed mm, for each paper size the markers could be on; the best fit. */
function fitMarkers(cv: OpenCV, keep: Keep, found: Map<number, Vec2[]>, only?: Paper): { paper: Paper; h: number[]; error: number } | null {
	let best: { paper: Paper; h: number[]; error: number } | null = null;
	for (const paper of only ? [only] : PAPERS) {
		const page = sheetSpec.sheets[paper].markers as Record<string, { corners_mm: number[][] }>;
		const from: number[] = [];
		const to: number[] = [];
		for (const [id, pts] of found) pts.forEach((p, k) => (from.push(...p), to.push(...page[id].corners_mm[k])));
		const hMat = keep(
			cv.findHomography(keep(cv.matFromArray(from.length / 2, 1, cv.CV_32FC2, from)), keep(cv.matFromArray(to.length / 2, 1, cv.CV_32FC2, to)), 0)
		);
		if (hMat.rows !== 3) continue;
		const h = Array.from(hMat.data64F as Float64Array);
		let sq = 0;
		for (let i = 0; i < from.length; i += 2) {
			const [x, y] = applyHomography(h, [from[i], from[i + 1]]);
			sq += (x - to[i]) ** 2 + (y - to[i + 1]) ** 2;
		}
		const error = Math.sqrt(sq / (from.length / 2));
		if (!best || error < best.error) best = { paper, h, error };
	}
	return best;
}

/**
 * Where the paper really ends, in the millimetres `photoToPage` gives. The markers say where the
 * page should be; the paper's own edge, against the table, says where it is. Each side is walked
 * outwards from just inside the page.
 */
export function measurePaper(cv: OpenCV, image: RgbaImage, paper: Paper, photoToPage: number[]): { box: Box; edges: Side[] } {
	const [pageW, pageH] = pageSize(paper);
	const [pad, scale] = [PAPER_SEARCH_MM, PAPER_PX_PER_MM];
	const view = flattenView(cv, image, photoToPage, { x: -pad, y: -pad, w: pageW + 2 * pad, h: pageH + 2 * pad }, scale);
	const toPhoto = inv3(photoToPage);
	const inPhoto = (p: Vec2) => {
		const [x, y] = applyHomography(toPhoto, p);
		return x >= 1 && y >= 1 && x <= image.width - 2 && y <= image.height - 2;
	};
	/** A spot's brightness (its lightest channel), how coloured it is, and its luma: each 0–255. */
	const look = ([x, y]: Vec2): [number, number, number] => {
		const i = (Math.min(view.height - 1, Math.max(0, Math.round((y + pad) * scale))) * view.width + Math.min(view.width - 1, Math.max(0, Math.round((x + pad) * scale)))) * 4;
		const [r, g, b] = [view.data[i], view.data[i + 1], view.data[i + 2]];
		const most = Math.max(r, g, b);
		return [most, most - Math.min(r, g, b), 0.299 * r + 0.587 * g + 0.114 * b];
	};
	// What this photo's paper looks like: the bright, colourless spots of the page.
	const bright: number[] = [];
	const tints: number[] = [];
	for (let y = 4; y < pageH - 4; y += 4)
		for (let x = 4; x < pageW - 4; x += 4) {
			if (!inPhoto([x, y])) continue;
			const [light, tint] = look([x, y]);
			if (light > 100 && tint < 60) (bright.push(light), tints.push(tint));
		}
	const box: Box = { x: 0, y: 0, w: pageW, h: pageH };
	if (bright.length < 50) return { box, edges: [] };
	const [white, tint] = [middle(bright, 0.7), middle(tints)];
	const walks: Record<Side, (along: number, out: number) => Vec2> = {
		left: (t, d) => [-d, t],
		right: (t, d) => [pageW + d, t],
		top: (t, d) => [t, -d],
		bottom: (t, d) => [t, pageH + d]
	};
	/** How far beyond the page's own edge the paper goes on one side (mm), or null if it can't be told. */
	const edge = (side: Side): number | null => {
		const span = side === 'left' || side === 'right' ? pageH : pageW;
		const ends: number[] = [];
		let tried = 0;
		for (let t = span * 0.1; t <= span * 0.9; t += 1) {
			tried++;
			// Going out from just inside the page: the first sharp step down from paper. A shadow
			// on the paper fades in; the paper's edge doesn't.
			const values: number[] = []; // how like this photo's paper: its brightness, less for any colour the paper hasn't
			const lumas: number[] = [];
			for (let d = -PAPER_START_MM; d < pad - 0.5; d += 1 / scale) {
				const p = walks[side](t, d);
				if (!inPhoto(p)) break; // the photo ends before the paper does
				const [light, colour, luma] = look(p);
				values.push(Math.max(0, light - 1.5 * Math.max(0, colour - tint)));
				lumas.push(luma);
			}
			const drop = (i: number) => (values[i - 2] + values[i - 1]) / 2 - (values[i + 1] + values[i + 2]) / 2;
			for (let i = 2; i < values.length - 2; i++) {
				if (Math.min(values[i - 2], values[i - 1]) < white * PAPER_SHADE) break; // something lies on the edge here
				if (drop(i) < Math.max(20, white * 0.12)) continue;
				while (i + 1 < values.length - 2 && drop(i + 1) > drop(i)) i++;
				// Found by brightness and colour; placed by brightness alone, which a photo keeps the sharper.
				const step = (j: number) => lumas[j - 1] - lumas[j + 1];
				let [sharpest, at] = [8, -1];
				for (let j = Math.max(2, i - 3); j <= Math.min(lumas.length - 3, i + 3); j++) if (step(j) > sharpest) [sharpest, at] = [step(j), j];
				if (at < 0) ends.push(-PAPER_START_MM + i / scale);
				else {
					// To a fraction of a sample: the top of a parabola through the step and its neighbours.
					const [l, c, r] = [step(at - 1), step(at), step(at + 1)];
					const shift = l - 2 * c + r < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / (l - 2 * c + r))) : 0;
					ends.push(-PAPER_START_MM + (at + shift) / scale);
				}
				break;
			}
		}
		// The edge is where most of them agree, within a millimetre.
		ends.sort((a, b) => a - b);
		let [from, most] = [0, 0];
		for (let i = 0, j = 0; i < ends.length; i++) {
			while (ends[i] - ends[j] > 1) j++;
			if (i - j + 1 > most) [from, most] = [j, i - j + 1];
		}
		return most < tried * SIDE_SHOWS ? null : ends[from + Math.floor(most / 2)];
	};
	const beyond = { left: edge('left'), right: edge('right'), top: edge('top'), bottom: edge('bottom') };
	box.x = -(beyond.left ?? 0);
	box.y = -(beyond.top ?? 0);
	box.w = pageW + (beyond.right ?? 0) - box.x;
	box.h = pageH + (beyond.bottom ?? 0) - box.y;
	return { box, edges: (Object.keys(beyond) as Side[]).filter((side) => beyond[side] !== null) };
}

/**
 * What the sheet's printed millimetres must be multiplied by to be true, from the paper as it
 * measures in them. The paper is Letter or A4 (the sheet may be printed on either), and both ways
 * across it must tell the same scale; without all four edges, or within a hair of full size, the
 * print is taken as true.
 */
export function printScale(paper: Paper, measured: Box, edges: Side[]): number {
	if (edges.length < 4) return 1;
	for (const candidate of [paper, ...PAPERS.filter((p) => p !== paper)]) {
		const [w, h] = pageSize(candidate);
		const [wide, tall] = [w / measured.w, h / measured.h];
		if (Math.abs(wide - tall) >= SCALES_AGREE) continue;
		const scale = (wide + tall) / 2;
		if (scale < SCALE_RANGE[0] || scale > SCALE_RANGE[1]) continue;
		return Math.abs(1 - scale) < TRUE_TO_SIZE ? 1 : scale;
	}
	return 1;
}

// --- A plain sheet of paper

/** Otsu's threshold for values 0–255: the level that best splits them into a dark and a light lot. */
function otsu(values: Uint8Array): number {
	const counts = new Array(256).fill(0);
	for (let i = 0; i < values.length; i++) counts[values[i]]++;
	let sum = 0;
	for (let v = 0; v < 256; v++) sum += v * counts[v];
	let [below, sumBelow, best, level] = [0, 0, -1, 127];
	for (let v = 0; v < 256; v++) {
		below += counts[v];
		if (below === 0) continue;
		const above = values.length - below;
		if (above === 0) break;
		sumBelow += v * counts[v];
		const between = below * above * (sumBelow / below - (sum - sumBelow) / above) ** 2;
		if (between > best) [best, level] = [between, v];
	}
	return level;
}

/** A line through `p` along the unit vector `d`. */
interface Line {
	p: Vec2;
	d: Vec2;
}

function meet(a: Line, b: Line): Vec2 | null {
	const cross = a.d[0] * b.d[1] - a.d[1] * b.d[0];
	if (Math.abs(cross) < 1e-9) return null;
	const t = ((b.p[0] - a.p[0]) * b.d[1] - (b.p[1] - a.p[1]) * b.d[0]) / cross;
	return [a.p[0] + a.d[0] * t, a.p[1] + a.d[1] * t];
}

/** The line that best fits points, dropping those that stray (a tool across the edge, a shadow). */
function fitLine(points: Vec2[]): { line: Line; kept: Vec2[] } | null {
	let kept = points;
	let line: Line | null = null;
	for (let round = 0; round < 4 && kept.length >= 2; round++) {
		const mx = kept.reduce((s, p) => s + p[0], 0) / kept.length;
		const my = kept.reduce((s, p) => s + p[1], 0) / kept.length;
		let [sxx, sxy, syy] = [0, 0, 0];
		for (const [x, y] of kept) {
			sxx += (x - mx) ** 2;
			sxy += (x - mx) * (y - my);
			syy += (y - my) ** 2;
		}
		const angle = Math.atan2(2 * sxy, sxx - syy) / 2;
		const fitted: Line = { p: [mx, my], d: [Math.cos(angle), Math.sin(angle)] };
		line = fitted;
		const off = (p: Vec2) => Math.abs((p[0] - mx) * fitted.d[1] - (p[1] - my) * fitted.d[0]);
		const limit = Math.max(1.2, 2.5 * middle(kept.map(off)));
		const next = kept.filter((p) => off(p) <= limit);
		if (next.length === kept.length) break;
		kept = next;
	}
	return line ? { line, kept } : null;
}

/** The line most of the points lie along (given in order along it): a notch, a bump or a corner among them doesn't pull it. */
function mainLine(points: Vec2[], near: number): { line: Line; kept: Vec2[] } | null {
	if (points.length < 8) return null;
	const every = Math.max(1, Math.floor(points.length / 40));
	const some = points.filter((_, i) => i % every === 0);
	const off = (p: Vec2, a: Vec2, n: Vec2) => Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]);
	let best: { a: Vec2; n: Vec2; count: number } | null = null;
	for (let i = 0; i < some.length; i++)
		for (let j = i + Math.ceil(some.length / 3); j < some.length; j++) {
			const [a, b] = [some[i], some[j]];
			const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
			if (length < 1e-6) continue;
			const n: Vec2 = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
			let count = 0;
			for (const p of points) if (off(p, a, n) <= near) count++;
			if (!best || count > best.count) best = { a, n, count };
		}
	if (!best) return null;
	const { a, n } = best;
	return fitLine(points.filter((p) => off(p, a, n) <= near));
}

/**
 * A plain sheet's four corners in the photo (px), clockwise as the photo shows them; null if no
 * sheet can be made out (none there, a table as light as the paper, an edge out of the photo).
 *
 * The sheet is the bright, colourless part of the photo. Which way it lies comes from the
 * straight stretches of its outline; how far it reaches, from how much of it lies along each line
 * across it, so a dark tool lying right across it doesn't cut it short, and a shiny one sticking
 * out past an edge doesn't stretch it. Each side is then a line through the outline near it, and
 * last placed on the full photo along the sharpest step from paper to table.
 */
export function findPaper(cv: OpenCV, image: RgbaImage): Vec2[] | null {
	return withMats((keep) => {
		const src = keep(new cv.Mat(image.height, image.width, cv.CV_8UC4));
		src.data.set(image.data);
		const k = Math.min(1, FIND_EDGE / Math.max(image.width, image.height));
		const small = keep(new cv.Mat());
		cv.resize(src, small, new cv.Size(Math.round(image.width * k), Math.round(image.height * k)), 0, 0, cv.INTER_AREA);
		const [w, h] = [small.cols, small.rows];
		const px = small.data as Uint8Array;
		const light = new Uint8Array(w * h);
		const tint = new Uint8Array(w * h);
		for (let i = 0; i < w * h; i++) {
			const [r, g, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
			light[i] = Math.max(r, g, b);
			tint[i] = light[i] - Math.min(r, g, b);
		}
		// Paper is on the light side of the photo, and no more coloured than the lightest of it.
		const level = otsu(light);
		const lit: number[] = [];
		for (let i = 0; i < w * h; i += 3) if (light[i] > level) lit.push(i);
		if (lit.length < 100) return null;
		const brightest = middle(lit.map((i) => light[i]), 0.6);
		const whites = lit.filter((i) => light[i] >= brightest);
		const paperTint = middle(whites.map((i) => tint[i]));
		const paperLight = middle(whites.map((i) => light[i]));
		const mask = keep(new cv.Mat(h, w, cv.CV_8UC1));
		for (let i = 0; i < w * h; i++) mask.data[i] = light[i] > level && tint[i] <= paperTint + TINT_ROOM ? 255 : 0;
		cv.morphologyEx(mask, mask, cv.MORPH_OPEN, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(5, 5))));

		// Its pieces (a tool across it can cut it in two), filled: what lies on the paper is paper here.
		const contours = keep(new cv.MatVector());
		cv.findContours(mask, contours, keep(new cv.Mat()), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
		const pieces: { area: number; points: Vec2[] }[] = [];
		for (let i = 0; i < contours.size(); i++) {
			const c = contours.get(i);
			const area = cv.contourArea(c);
			if (area >= 0.01 * w * h) {
				const points: Vec2[] = [];
				for (let j = 0; j < c.data32S.length; j += 2) points.push([c.data32S[j], c.data32S[j + 1]]);
				pieces.push({ area, points });
			}
			c.delete();
		}
		const biggest = Math.max(0, ...pieces.map((piece) => piece.area));
		if (biggest < MIN_PAPER_SHARE * w * h) return null;
		const filled = keep(new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(0)));
		for (const piece of pieces) {
			const one = keep(new cv.MatVector());
			one.push_back(keep(cv.matFromArray(piece.points.length, 1, cv.CV_32SC2, piece.points.flat())));
			cv.fillPoly(filled, one, new cv.Scalar(255));
		}

		// Which way the sheet lies: the direction most of its outline runs in, a quarter turn either way.
		// Along the photo's own border the outline says nothing about the sheet.
		const onBorder = (p: Vec2) => p[0] <= 1 || p[1] <= 1 || p[0] >= w - 2 || p[1] >= h - 2;
		const chord = Math.max(12, Math.round(Math.sqrt(biggest) * 0.12));
		const runs: number[] = [];
		for (const { points } of pieces) {
			if (points.length < chord * 4) continue;
			for (let i = 0; i < points.length; i += 2) {
				const [a, b] = [points[i], points[(i + chord) % points.length]];
				if (onBorder(a) || onBorder(b)) continue;
				runs.push(((((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) % 90) + 90) % 90);
			}
		}
		if (runs.length < 20) return null;
		const votes = new Array(90).fill(0);
		for (const run of runs) votes[Math.floor(run) % 90]++;
		const gathered = votes.map((_, i) => {
			let sum = 0;
			for (let d = -6; d <= 6; d++) sum += votes[(i + d + 90) % 90];
			return sum;
		});
		const peak = gathered.indexOf(Math.max(...gathered)) + 0.5;
		// A sheet seen at a slant has its sides a few degrees apart: the middle of them.
		let [turned, counted] = [0, 0];
		for (const run of runs) {
			const off = ((run - peak + 135) % 90) - 45;
			if (Math.abs(off) > 8) continue;
			turned += off;
			counted++;
		}
		const angle = ((peak + (counted ? turned / counted : 0)) * Math.PI) / 180;
		const [cos, sin] = [Math.cos(angle), Math.sin(angle)];

		// How far it reaches along each way: where at least half as much of it lies as at its fullest.
		const reach = Math.ceil(Math.hypot(w, h));
		const [alongU, alongV] = [new Float64Array(2 * reach + 1), new Float64Array(2 * reach + 1)];
		const on = filled.data as Uint8Array;
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				if (!on[y * w + x]) continue;
				alongU[Math.round(x * cos + y * sin) + reach]++;
				alongV[Math.round(-x * sin + y * cos) + reach]++;
			}
		const extent = (profile: Float64Array): [number, number] | null => {
			const full = middle(Array.from(profile).filter((v) => v > 0), 0.9);
			if (!full) return null;
			let [from, to] = [-1, -1];
			for (let i = 0; i < profile.length; i++) {
				if (profile[i] < full / 2) continue;
				if (from < 0) from = i;
				to = i;
			}
			return from < 0 ? null : [from - reach, to - reach];
		};
		const [us, vs] = [extent(alongU), extent(alongV)];
		if (!us || !vs) return null;
		const shorter = Math.min(us[1] - us[0], vs[1] - vs[0]);
		if (shorter < 60) return null;
		// Its four corners, roughly, in order round it.
		const rough = ([[us[0], vs[0]], [us[1], vs[0]], [us[1], vs[1]], [us[0], vs[1]]] as Vec2[]).map(([u, v]): Vec2 => [u * cos - v * sin, u * sin + v * cos]);

		// Each side: the line most of the outline near it lies along.
		const outline = pieces.flatMap((piece) => piece.points).filter((p) => !onBorder(p));
		const sides: { line: Line; a: Vec2; b: Vec2 }[] = [];
		for (let i = 0; i < 4; i++) {
			const [a, b] = [rough[i], rough[(i + 1) % 4]];
			const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
			const d: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
			const near = outline
				.map((p) => ({ p, along: (p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1], off: (p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0] }))
				.filter(({ along, off }) => along > length * 0.08 && along < length * 0.92 && Math.abs(off) < shorter * 0.08)
				.sort((p, q) => p.along - q.along)
				.map(({ p }) => p);
			const fitted = mainLine(near, 1.5);
			// A side that doesn't show (it runs out of the photo, or under something) can't be placed.
			if (!fitted || fitted.kept.length < length * 0.25) return null;
			const up = (p: Vec2): Vec2 => [p[0] / k, p[1] / k];
			sides.push({ line: { p: up(fitted.line.p), d: fitted.line.d }, a: up(a), b: up(b) });
		}

		// Each side again, on the full photo: the sharpest step from paper to table across it.
		const gray = keep(new cv.Mat());
		cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
		cv.GaussianBlur(gray, gray, new cv.Size(0, 0), 1);
		const g = gray.data as Uint8Array;
		const [W, H] = [image.width, image.height];
		const at = (x: number, y: number): number | null => {
			if (x < 1 || y < 1 || x > W - 2 || y > H - 2) return null;
			const [x0, y0] = [Math.floor(x), Math.floor(y)];
			const [fx, fy] = [x - x0, y - y0];
			const i = y0 * W + x0;
			return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + W] * (1 - fx) * fy + g[i + W + 1] * fx * fy;
		};
		const centre: Vec2 = [(rough[0][0] + rough[2][0]) / 2 / k, (rough[0][1] + rough[2][1]) / 2 / k];
		const STEPS = 90;
		/** One side placed again: searched `within` px either way of where it's thought to be, over its `from`–`to` share. */
		const place = (line: Line, a: Vec2, b: Vec2, within: number, from: number, to: number): Line | null => {
			// Out of the paper: the side's normal, pointing away from the sheet's middle.
			let n: Vec2 = [line.d[1], -line.d[0]];
			if ((centre[0] - line.p[0]) * n[0] + (centre[1] - line.p[1]) * n[1] > 0) n = [-n[0], -n[1]];
			const along = (p: Vec2) => (p[0] - line.p[0]) * line.d[0] + (p[1] - line.p[1]) * line.d[1];
			const [t0, t1] = [along(a), along(b)];
			const points: Vec2[] = [];
			for (let s = 0; s <= STEPS; s++) {
				const t = t0 + (t1 - t0) * (from + ((to - from) * s) / STEPS);
				const [x, y] = [line.p[0] + line.d[0] * t, line.p[1] + line.d[1] * t];
				const profile: (number | null)[] = [];
				for (let d = -within - 2; d <= within + 2; d++) profile.push(at(x + n[0] * d, y + n[1] * d));
				let [drop, where] = [0, -1];
				for (let i = 4; i < profile.length - 2; i++) {
					const [before, after] = [profile[i - 1], profile[i + 1]];
					if (before === null || after === null) continue;
					if (before - after > drop) [drop, where] = [before - after, i];
				}
				// A real edge: a clear step down, from something as light as paper.
				if (where < 0 || drop < 10) continue;
				const inside = [profile[where - 2], profile[where - 4]].filter((v): v is number => v !== null);
				if (!inside.length || Math.max(...inside) < paperLight * 0.6) continue;
				// To a fraction of a pixel: the top of a parabola through the step and its neighbours.
				const slope = (i: number) => (profile[i - 1] ?? 0) - (profile[i + 1] ?? 0);
				const [l, c, r] = [slope(where - 1), slope(where), slope(where + 1)];
				const shift = l - 2 * c + r === 0 ? 0 : Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / (l - 2 * c + r)));
				const d = where - (within + 2) + shift;
				points.push([x + n[0] * d, y + n[1] * d]);
			}
			const fitted = mainLine(points, 1.5);
			return fitted && fitted.kept.length >= SIDE_SHOWS * STEPS ? fitted.line : null;
		};
		const placed: Line[] = [];
		for (const side of sides) {
			let line: Line | null = side.line;
			// Its middle first, a few millimetres either way; then all of it, close in.
			for (const [within, from, to] of [
				[Math.max(8, Math.round((shorter / k) * 0.012)), 0.1, 0.9],
				[5, 0.05, 0.95]
			]) {
				line = place(line, side.a, side.b, within, from, to);
				if (!line) return null;
			}
			placed.push(line);
		}
		const corners: Vec2[] = [];
		for (let i = 0; i < 4; i++) {
			const corner = meet(placed[(i + 3) % 4], placed[i]);
			if (!corner) return null;
			corners.push(corner);
		}
		if (!squareEnough(corners)) return null;
		// Clockwise as the photo shows them (y down), so the page is never mirrored.
		const turning = corners.reduce((sum, p, i) => sum + p[0] * corners[(i + 1) % 4][1] - corners[(i + 1) % 4][0] * p[1], 0);
		return turning > 0 ? corners : [...corners].reverse();
	});
}

/** Four corners that could be a sheet of paper seen from above: every corner near a right angle, facing sides alike. */
function squareEnough(c: Vec2[]): boolean {
	const side = (i: number) => Math.hypot(c[(i + 1) % 4][0] - c[i][0], c[(i + 1) % 4][1] - c[i][1]);
	for (let i = 0; i < 4; i++) {
		const [p, q, r] = [c[(i + 3) % 4], c[i], c[(i + 1) % 4]];
		const cos = ((p[0] - q[0]) * (r[0] - q[0]) + (p[1] - q[1]) * (r[1] - q[1])) / (Math.hypot(p[0] - q[0], p[1] - q[1]) * Math.hypot(r[0] - q[0], r[1] - q[1]));
		if (!Number.isFinite(cos) || Math.abs(cos) > 0.5) return false;
	}
	const alike = (a: number, b: number) => Math.min(a, b) / Math.max(a, b) > 0.6;
	return alike(side(0), side(2)) && alike(side(1), side(3));
}

/**
 * How far a page → photo fit is from what a camera sees of a flat sheet that size: with the lens
 * K, K⁻¹·H = λ[r1 r2 t], and r1 and r2 are as long as each other. The wrong paper size, or the
 * sheet turned a quarter, stretches one against the other. (They're square to each other too, but
 * that's the same whatever the paper, so it tells nothing here.)
 */
function misfit(pageToPhoto: number[], image: { width: number; height: number }, focal35: number): number {
	const f = (focal35 / 43.27) * Math.hypot(image.width, image.height);
	const [cx, cy] = [image.width / 2, image.height / 2];
	const h = pageToPhoto;
	const length = (c: number) => Math.hypot((h[c] - cx * h[6 + c]) / f, (h[3 + c] - cy * h[6 + c]) / f, h[6 + c]);
	const [n1, n2] = [length(0), length(1)];
	return Math.abs(n1 - n2) / Math.max(n1, n2);
}

/** Photo px → page mm from a plain sheet's corners: the paper size (unless given) and way round that fit best. */
function fitPaper(cv: OpenCV, keep: Keep, corners: Vec2[], image: RgbaImage, focal35: number, only?: Paper): { paper: Paper; h: number[] } | null {
	// From the corner nearest the photo's top-left, so the page reads the way the photo does.
	const first = corners.reduce((best, p, i) => (p[0] + p[1] < corners[best][0] + corners[best][1] ? i : best), 0);
	let best: { paper: Paper; h: number[]; error: number } | null = null;
	for (const paper of only ? [only] : PAPERS) {
		const [w, h] = pageSize(paper);
		const to = [0, 0, w, 0, w, h, 0, h];
		for (const turn of [0, 1]) {
			const from = [0, 1, 2, 3].flatMap((i) => corners[(first + turn + i) % 4]);
			const hMat = keep(cv.findHomography(keep(cv.matFromArray(4, 1, cv.CV_32FC2, from)), keep(cv.matFromArray(4, 1, cv.CV_32FC2, to)), 0));
			if (hMat.rows !== 3) continue;
			const fit = Array.from(hMat.data64F as Float64Array);
			const error = misfit(inv3(fit), image, focal35);
			if (Number.isFinite(error) && (!best || error < best.error)) best = { paper, h: fit, error };
		}
	}
	// Some other size of sheet (or not a sheet at all) would give sizes that are simply wrong.
	return best && (only || best.error < PAPER_SHAPED) ? best : null;
}

// --- Either

/** Where the page is in a photo: by the calibration sheet's markers, or a plain sheet's corners. */
export function locate(cv: OpenCV, image: RgbaImage, options: LocateOptions = {}): Page {
	return withMats((keep) => {
		const src = keep(new cv.Mat(image.height, image.width, cv.CV_8UC4));
		src.data.set(image.data);
		const gray = keep(new cv.Mat());
		cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
		const found = findMarkers(cv, keep, gray);
		const markers = [...found.values()];

		if (found.size >= 3) {
			const best = fitMarkers(cv, keep, found, options.paper);
			if (!best) throw new TraceError('Could not work out the page position from the markers.');
			const [w, h] = pageSize(best.paper);
			const measured = measurePaper(cv, image, best.paper, best.h);
			const scale = options.scale ?? printScale(best.paper, measured.box, measured.edges);
			// The sheet's own millimetres, made true about its middle.
			const toTrue = [scale, 0, (w / 2) * (1 - scale), 0, scale, (h / 2) * (1 - scale), 0, 0, 1];
			const b = measured.box;
			return {
				paper: best.paper,
				photoToPage: scale === 1 ? best.h : mul3(toTrue, best.h),
				markerIds: [...found.keys()].sort(),
				fitErrorMm: best.error * scale,
				markers,
				scale,
				paperBox: { x: w / 2 + (b.x - w / 2) * scale, y: h / 2 + (b.y - h / 2) * scale, w: b.w * scale, h: b.h * scale },
				edges: measured.edges
			};
		}

		const sheet = findPaper(cv, image);
		if (!sheet) {
			// Some markers show: it's the calibration sheet, with too few of them to go by.
			throw new TraceError(found.size > 0 ? tooFewMarkers(found.size) : NO_SHEET);
		}
		const fit = fitPaper(cv, keep, sheet, image, options.focal35 ?? ASSUMED_FOCAL_35, options.paper);
		if (!fit) throw new TraceError(NO_SHEET);
		const [w, h] = pageSize(fit.paper);
		return {
			paper: fit.paper,
			photoToPage: fit.h,
			markerIds: [],
			fitErrorMm: 0,
			markers,
			scale: 1,
			paperBox: { x: 0, y: 0, w, h },
			edges: ['top', 'right', 'bottom', 'left']
		};
	});
}

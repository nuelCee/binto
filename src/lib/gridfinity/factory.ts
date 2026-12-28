import { GRID } from './spec';
import type { Bin, Cutout, CutoutShape, Layout, PlacedDrawer, Rect, Smoothed, TraceSource, Vec2 } from './types';

export const uid = () => crypto.randomUUID();

export function createBin(rect: Rect, heightUnits: number): Bin {
	return {
		id: uid(),
		...rect,
		heightUnits,
		style: 'hollow',
		magnets: false,
		dividersX: 0,
		dividersY: 0,
		lip: false,
		cutouts: []
	};
}

/** A cutout centred in the bin, sized to fit comfortably. */
export function createCutout(bin: Bin, shape: CutoutShape): Cutout {
	const size = Math.min(bin.w, bin.d) * GRID * 0.5;
	return {
		id: uid(),
		shape,
		x: (bin.w * GRID) / 2,
		y: (bin.d * GRID) / 2,
		width: Math.round(size),
		height: Math.round(shape === 'circle' ? size : size * 0.6),
		cornerRadius: 2,
		depth: 10,
		rotation: 0
	};
}

export function defaultLayout(): Layout {
	return {
		version: 1,
		drawer: { width: 400, depth: 300, height: 60 },
		baseplate: true,
		bins: [
			createBin({ x: 0, y: 0, w: 2, d: 2 }, 6),
			createBin({ x: 2, y: 0, w: 1, d: 2 }, 6),
			{ ...createBin({ x: 3, y: 0, w: 3, d: 1 }, 4), dividersX: 2 }
		]
	};
}

/** A drawer on the canvas, from a single-drawer layout. */
export function placeDrawer(layout: Omit<Layout, 'version'>, name: string, x = 0, y = 0): PlacedDrawer {
	return { id: uid(), name, x, y, drawer: layout.drawer, baseplate: true, bins: layout.bins, ...(layout.corners && { corners: layout.corners }) };
}

/** A new, empty drawer. */
export function emptyDrawer(name: string, x: number, y: number): PlacedDrawer {
	return placeDrawer({ drawer: { width: 400, depth: 300, height: 60 }, baseplate: true, bins: [] }, name, x, y);
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Re-centre outlines (page mm, any position) on their bounding-box centre. */
export function centerOutline(outlines: Vec2[][], points?: Vec2[][]) {
	const pts = outlines.flat();
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const center: Vec2 = [(minX + maxX) / 2, (minY + maxY) / 2];
	const centred = (polys: Vec2[][]) => polys.map((poly) => poly.map(([x, y]) => [round2(x - center[0]), round2(y - center[1])] as Vec2));
	return {
		center,
		width: round2(maxX - minX),
		height: round2(maxY - minY),
		outline: centred(outlines),
		// A smoothed outline's points, moved along with it.
		points: points && centred(points)
	};
}

/**
 * A cutout from traced outlines (page mm, any position). The outline is
 * re-centred on (0, 0) and the cutout is placed in the middle of the bin.
 * `source` remembers the photo, so the outline can be edited later; `smoothed`, the
 * points a smoothed outline is drawn through.
 */
export function createOutlineCutout(
	bin: Bin,
	outlines: Vec2[][],
	clearance: number,
	depth: number,
	source?: Omit<TraceSource, 'center'>,
	smoothed?: Smoothed
): Cutout {
	const { center, width, height, outline, points } = centerOutline(outlines, smoothed?.points);
	return {
		id: uid(),
		shape: 'outline',
		x: (bin.w * GRID) / 2,
		y: (bin.d * GRID) / 2,
		width,
		height,
		cornerRadius: 0,
		depth,
		rotation: 0,
		outline,
		clearance,
		...(smoothed && { smoothing: smoothed.smoothing, points }),
		...(source && { source: { ...source, center } })
	};
}

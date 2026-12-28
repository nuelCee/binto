import { n, xy, type P } from './view.ts';

/*
 * The calibration sheet (US Letter), as scripts/calibration_sheet.py prints it: mm from its top
 * left. A 25 mm marker 12 mm in from each corner, its heading between the top two, and its
 * 100 mm ruler between the bottom two.
 */
export const PAGE: P = [215.9, 279.4];
const EDGE = 12;
export const MARK = 25;
export const MARKS: P[] = [
	[EDGE, EDGE],
	[PAGE[0] - EDGE - MARK, EDGE],
	[PAGE[0] - EDGE - MARK, PAGE[1] - EDGE - MARK],
	[EDGE, PAGE[1] - EDGE - MARK]
];
/** The markers' white cells (ArUco 4×4, ids 0 to 3, clockwise from the top left): a bit a cell, row by row. */
export const BITS = [0xb532, 0x0f9a, 0x332d, 0x9946];
/** A marker's white cells as one path, the marker `size` across with its top left at x, y. */
export function cells(bits: number, x: number, y: number, size: number) {
	const c = size / 6;
	let d = '';
	for (let i = 0; i < 16; i++) if ((bits >> (15 - i)) & 1) d += `M${n(x + ((i % 4) + 1) * c)} ${n(y + ((i >> 2) + 1) * c)}h${n(c)}v${n(c)}h${n(-c)}z`;
	return d;
}
/** The four markers' black squares, and the white cells in them. */
export const INK = MARKS.map(([x, y]) => `M${x} ${y}h${MARK}v${MARK}h${-MARK}z`).join('');
export const BLANK = MARKS.map(([x, y], i) => cells(BITS[i], x, y, MARK)).join('');
export const RULER = (() => {
	const [x, y] = [PAGE[0] / 2 - 50, PAGE[1] - EDGE - MARK + 9];
	let d = `M${x} ${y}h100`;
	for (let i = 0; i <= 10; i++) d += `M${n(x + i * 10)} ${y}v5`;
	return d;
})();

/** Where the tool's two heads are centred along it. */
export const HEADS = [-61, 65] as const;
/**
 * A combination wrench from above, lying along x, mm from its middle: an open jaw on the left
 * and a ring on the right, built from circles and the arcs that join them. `grow` widens it all
 * round, as its pocket is.
 */
function wrench(grow = 0) {
	const [x1, x2] = HEADS;
	const [R1, R2, w, f] = [13.5 + grow, 9.5 + grow, 4.5 + grow, 9 - grow];
	// The jaw: half its gap, how far in past the head's middle it goes, and its corners.
	const [jaw, end, rj, rt] = [6 - grow, 5.5 - grow, 3 - grow, 1 + grow];
	const lean = (195 * Math.PI) / 180;
	const [ax, ay] = [Math.cos(lean), Math.sin(lean)];
	/** A point of the jaw: s out along it, t across it. */
	const j = (s: number, t: number) => xy([x1 + s * ax - t * ay, s * ay + t * ax]);
	// Where the handle's edges round into the heads.
	const f1 = x1 + Math.sqrt((R1 + f) ** 2 - (w + f) ** 2);
	const f2 = x2 - Math.sqrt((R2 + f) ** 2 - (w + f) ** 2);
	const t1: P = [x1 + ((f1 - x1) * R1) / (R1 + f), (-(w + f) * R1) / (R1 + f)];
	const t2: P = [x2 + ((f2 - x2) * R2) / (R2 + f), (-(w + f) * R2) / (R2 + f)];
	// The jaw's two tips, rounded.
	const s = Math.sqrt((R1 - rt) ** 2 - (jaw + rt) ** 2);
	const out = R1 / (R1 - rt);
	const round = (r: number, turn: 0 | 1, to: string) => `A${n(r)} ${n(r)} 0 0 ${turn} ${to}`;
	return [
		`M${xy(t1)}`,
		round(f, 0, `${n(f1)} ${n(-w)}`),
		`L${n(f2)} ${n(-w)}`,
		round(f, 0, xy(t2)),
		`A${n(R2)} ${n(R2)} 0 1 1 ${xy([t2[0], -t2[1]])}`,
		round(f, 0, `${n(f2)} ${n(w)}`),
		`L${n(f1)} ${n(w)}`,
		round(f, 0, xy([t1[0], -t1[1]])),
		round(R1, 1, j(s * out, -(jaw + rt) * out)),
		round(rt, 1, j(s, -jaw)),
		`L${j(rj - end, -jaw)}`,
		round(rj, 0, j(-end, rj - jaw)),
		`L${j(-end, jaw - rj)}`,
		round(rj, 0, j(rj - end, jaw)),
		`L${j(s, jaw)}`,
		round(rt, 1, j(s * out, (jaw + rt) * out)),
		round(R1, 1, xy(t1)),
		'Z'
	].join('');
}
const RING = 6;
/** The tool, its ring's hole cut through it (fill it evenodd). */
export const TOOL = `${wrench()}M${HEADS[1] + RING} 0a${RING} ${RING} 0 1 0 ${-2 * RING} 0a${RING} ${RING} 0 1 0 ${2 * RING} 0Z`;
/** The pocket Binto cuts for it: its outline, with room to lift it out. */
export const POCKET = wrench(1.5);
/** How thick the tool is, and how deep its pocket. */
export const TOOL_THICK = 5;
export const POCKET_DEEP = 6;

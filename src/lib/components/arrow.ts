type Pt = [number, number];

/** How far each side of an arrowhead opens from the line (radians, about 25°). */
const SPREAD = 0.44;

/**
 * A hand-drawn arrow as one SVG path: a gentle curve from `from` to `to`, then its head,
 * laid along the curve's direction where it arrives, so the two always line up.
 *
 * `bend` bows the curve sideways at its middle, by that many units: positive to the right of
 * the way it travels (on screen, y down), negative to the left. `head` is each side's length.
 */
export function arrowPath(from: Pt, to: Pt, bend: number, head: number): string {
	const [x0, y0] = from;
	const [x1, y1] = to;
	const len = Math.hypot(x1 - x0, y1 - y0) || 1;
	// The control point: the midpoint, pushed sideways.
	const cx = (x0 + x1) / 2 - ((y1 - y0) / len) * bend;
	const cy = (y0 + y1) / 2 + ((x1 - x0) / len) * bend;
	// The way the curve is going at its end.
	const tl = Math.hypot(x1 - cx, y1 - cy) || 1;
	const [ux, uy] = [(x1 - cx) / tl, (y1 - cy) / tl];
	const side = (s: number): Pt => {
		const [cos, sin] = [Math.cos(s * SPREAD), Math.sin(s * SPREAD)];
		return [x1 - head * (ux * cos - uy * sin), y1 - head * (uy * cos + ux * sin)];
	};
	const [a, b] = [side(1), side(-1)];
	const n = (v: number) => Math.round(v * 100) / 100;
	return `M${n(x0)} ${n(y0)}Q${n(cx)} ${n(cy)} ${n(x1)} ${n(y1)}M${n(a[0])} ${n(a[1])}L${n(x1)} ${n(y1)}L${n(b[0])} ${n(b[1])}`;
}

import type { Vec2 } from './types';

/** SVG path data for a set of polygons, optionally shifted by (dx, dy). */
export function outlinePath(polys: Vec2[][], dx = 0, dy = 0): string {
	return polys
		.map((poly) => 'M' + poly.map(([x, y]) => `${(x + dx).toFixed(2)},${(y + dy).toFixed(2)}`).join('L') + 'Z')
		.join('');
}

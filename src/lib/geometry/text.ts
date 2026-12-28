import type { Font, Glyph } from 'opentype.js';
import svgpath from 'svgpath';
import type { Vec2 } from '../gridfinity/types';

/** Steps per curve when flattening letter outlines: smooth at label sizes, still light. */
const CURVE_STEPS = 6;

/**
 * A line of text as flat outlines in mm, for engraving: the baseline runs along +x from the
 * origin and letters stand in +y. `capHeight` is the height of a capital letter.
 *
 * Each character comes from the first font in `fonts` that has it, so a fallback font can
 * fill in what the main one lacks (Greek, Cyrillic, symbols). Every font is scaled to the same
 * capital height, so the letters match in size. Characters no font has are left out and
 * listed in `missing`. Outlines keep the font's winding (fill them nonzero), so the holes in
 * letters like O and A stay holes.
 */
export function textOutline(fonts: Font[], text: string, capHeight: number): { polys: Vec2[][]; width: number; missing: string[] } {
	const polys: Vec2[][] = [];
	const missing: string[] = [];
	let pen = 0;
	for (const ch of text) {
		const found = pick(fonts, ch);
		if (!found) {
			missing.push(ch);
			continue;
		}
		const { font, glyph } = found;
		const capUnits = font.tables.os2?.sCapHeight || font.unitsPerEm * 0.7;
		const size = (capHeight * font.unitsPerEm) / capUnits;
		polys.push(...flatten(glyph.getPath(pen, 0, size).commands));
		pen += ((glyph.advanceWidth ?? font.unitsPerEm * 0.6) * size) / font.unitsPerEm;
	}
	return { polys, width: pen, missing };
}

/** The first font with a real glyph for `ch` (a space counts, though it has no outline). */
function pick(fonts: Font[], ch: string): { font: Font; glyph: Glyph } | null {
	for (const font of fonts) {
		const glyph = font.charToGlyph(ch);
		if (glyph.index !== 0) return { font, glyph };
	}
	return null;
}

/**
 * A Binto icon (an SVG path of lines on a 24-unit grid, y down; see binIcons.ts) as flat
 * outlines `size` mm square, bottom-left at the origin, standing in +y. Each line is drawn
 * `stroke` mm wide with round ends and joins: a bar along every segment and a disc at every
 * point, all wound the same way, so they merge when filled nonzero.
 */
export function iconOutline(d: string, size: number, stroke: number): Vec2[][] {
	const k = size / 24;
	const at = (x: number, y: number): Vec2 => [x * k, (24 - y) * k];
	const lines: Vec2[][] = [];
	let line: Vec2[] = [];
	const end = () => line.length && lines.push(line);
	// Plain absolute moves, lines and curves (no shorthands or arcs); curves become points.
	svgpath(d)
		.abs()
		.unshort()
		.unarc()
		.iterate((seg, _i, x, y) => {
			const [cmd, ...v] = seg as [string, ...number[]];
			if (cmd === 'M') {
				end();
				line = [at(v[0], v[1])];
			} else if (cmd === 'L') line.push(at(v[0], v[1]));
			else if (cmd === 'H') line.push(at(v[0], y));
			else if (cmd === 'V') line.push(at(x, v[0]));
			else if (cmd === 'Q') {
				for (let i = 1; i <= CURVE_STEPS; i++) {
					const t = i / CURVE_STEPS;
					const u = 1 - t;
					line.push(at(u * u * x + 2 * u * t * v[0] + t * t * v[2], u * u * y + 2 * u * t * v[1] + t * t * v[3]));
				}
			} else if (cmd === 'C') {
				for (let i = 1; i <= CURVE_STEPS; i++) {
					const t = i / CURVE_STEPS;
					const u = 1 - t;
					line.push(
						at(
							u * u * u * x + 3 * u * u * t * v[0] + 3 * u * t * t * v[2] + t * t * t * v[4],
							u * u * u * y + 3 * u * u * t * v[1] + 3 * u * t * t * v[3] + t * t * t * v[5]
						)
					);
				}
			} else if (cmd === 'Z' && line.length) {
				line.push(line[0]);
				end();
				line = [line[0]];
			}
		});
	end();

	const r = stroke / 2;
	const polys: Vec2[][] = [];
	for (const pts of lines) {
		pts.forEach((p, i) => {
			polys.push(disc(p, r));
			if (i) {
				const q = pts[i - 1];
				const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
				if (len < 1e-6) return;
				const nx = (-(p[1] - q[1]) / len) * r;
				const ny = ((p[0] - q[0]) / len) * r;
				polys.push([
					[q[0] - nx, q[1] - ny],
					[p[0] - nx, p[1] - ny],
					[p[0] + nx, p[1] + ny],
					[q[0] + nx, q[1] + ny]
				]);
			}
		});
	}
	return polys;
}

/** A round dot (counter-clockwise, like the bars), for line ends and joins. */
function disc([x, y]: Vec2, r: number, sides = 16): Vec2[] {
	return Array.from({ length: sides }, (_, i) => [x + r * Math.cos((i / sides) * 2 * Math.PI), y + r * Math.sin((i / sides) * 2 * Math.PI)] as Vec2);
}

/** A glyph's path commands as polygons, curves flattened, y flipped so letters stand up. */
function flatten(commands: ReturnType<Glyph['getPath']>['commands']): Vec2[][] {
	const polys: Vec2[][] = [];
	let poly: Vec2[] = [];
	let x = 0;
	let y = 0;
	// opentype.js draws with y down; flip it so letters stand up in +y.
	const push = (px: number, py: number) => poly.push([px, -py]);
	for (const c of commands) {
		if (c.type === 'M') {
			if (poly.length > 2) polys.push(poly);
			poly = [];
			push(c.x, c.y);
		} else if (c.type === 'L') {
			push(c.x, c.y);
		} else if (c.type === 'Q') {
			for (let i = 1; i <= CURVE_STEPS; i++) {
				const t = i / CURVE_STEPS;
				const u = 1 - t;
				push(u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y);
			}
		} else if (c.type === 'C') {
			for (let i = 1; i <= CURVE_STEPS; i++) {
				const t = i / CURVE_STEPS;
				const u = 1 - t;
				push(
					u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
					u * u * u * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y
				);
			}
		} else if (c.type === 'Z') {
			if (poly.length > 2) polys.push(poly);
			poly = [];
		}
		if (c.type !== 'Z') {
			x = c.x;
			y = c.y;
		}
	}
	if (poly.length > 2) polys.push(poly);
	return polys;
}

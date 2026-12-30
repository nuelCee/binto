import type { CrossSection, Manifold, ManifoldToplevel, Vec3 } from 'manifold-3d/manifold';
import type { Font } from 'opentype.js';
import { gripOutline } from '../gridfinity/grip';
import { computeGrid, cutoutLabelRow, labelCentre, labelRow, plateFloor, tapeArea, type RoundedSpot } from '../gridfinity/layout';
import { compartments, wallsOf } from '../gridfinity/walls';
import {
	BASEPLATE,
	BIN_CLEARANCE,
	BIN_LABEL,
	BIN_RADIUS,
	CUTOUT_CHAMFER,
	DIVIDER,
	BASEPLATE_TEST,
	DRAWER_CLEARANCE,
	FLOOR,
	FOOT,
	GRID,
	GRIP,
	HEIGHT_UNIT,
	MAGNET,
	STACKING_LIP,
	ROUNDED_BASE,
	SCOOP,
	TOP_CHAMFER,
	WALL,
	type RoundedBase
} from '../gridfinity/spec';
import type { PlatePiece } from '../gridfinity/split';
import type { Bin, Cutout, Drawer, Vec2 } from '../gridfinity/types';
import { binIcon } from '../icons/binIcons';
import { iconOutline, textOutline } from './text';

/** Plain mesh data that can be sent between threads. Units are mm, Z up. */
export interface MeshData {
	positions: Float32Array;
	indices: Uint32Array;
}

/**
 * Geometry builders. Coordinates are Z up with +Y pointing to the back of the
 * drawer, so layout rows (which grow toward the front) map to -Y.
 * WASM objects are not garbage collected, so everything created goes through
 * `keep()` and is freed once the final mesh has been extracted.
 */
/**
 * `roundedBase` overrides ROUNDED_BASE, to compare the approaches side by side. `fonts` are
 * for engraving bin labels, main font first, then fallbacks for characters it lacks; without
 * them, labels are left off.
 */
/**
 * A closed outline thinned out (Douglas–Peucker): points are dropped while the line between the
 * ones kept stays within `tolerance` (mm) of every point dropped.
 */
function thin(poly: Vec2[], tolerance: number): Vec2[] {
	if (poly.length <= 4) return poly;
	const keep = new Array<boolean>(poly.length).fill(false);
	const offLine = ([px, py]: Vec2, [ax, ay]: Vec2, [bx, by]: Vec2) => {
		const [dx, dy] = [bx - ax, by - ay];
		const len2 = dx * dx + dy * dy;
		const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
		return Math.hypot(px - ax - t * dx, py - ay - t * dy);
	};
	const split = (from: number, to: number) => {
		let worst = -1;
		let at = -1;
		for (let i = from + 1; i < to; i++) {
			const d = offLine(poly[i], poly[from], poly[to % poly.length]);
			if (d > worst) [worst, at] = [d, i];
		}
		if (worst > tolerance) {
			keep[at] = true;
			split(from, at);
			split(at, to);
		}
	};
	// A closed loop: start from the first point and the one farthest from it, both kept.
	let far = 0;
	for (let i = 1; i < poly.length; i++) if (Math.hypot(poly[i][0] - poly[0][0], poly[i][1] - poly[0][1]) > Math.hypot(poly[far][0] - poly[0][0], poly[far][1] - poly[0][1])) far = i;
	keep[0] = keep[far] = true;
	split(0, far);
	split(far, poly.length);
	return poly.filter((_, i) => keep[i]);
}

export function createBuilder(
	wasm: ManifoldToplevel,
	{ roundedBase = ROUNDED_BASE, fonts = [] }: { roundedBase?: RoundedBase; fonts?: Font[] } = {}
) {
	const { Manifold, CrossSection } = wasm;
	let garbage: { delete(): void }[] = [];
	const keep = <T extends { delete(): void }>(obj: T): T => (garbage.push(obj), obj);

	/** Extract a mesh, then free every WASM object created for it. */
	function finish(solid: Manifold): MeshData {
		const data = meshOf(solid);
		release();
		return data;
	}

	function release() {
		for (const g of garbage) g.delete();
		garbage = [];
	}

	/**
	 * A solid's triangles, first cleared of slivers (left where surfaces meet at a tangent, such
	 * as a fillet meeting a wall), moving nothing more than a micron. Vertices that share a
	 * position are left apart: Manifold keeps them so where separate parts of the surface only
	 * touch, and merging them would tear the mesh.
	 */
	function meshOf(solid: Manifold): MeshData {
		const mesh = keep(solid.simplify(0.001)).getMesh();
		const vertCount = mesh.vertProperties.length / mesh.numProp;
		const positions = new Float32Array(vertCount * 3);
		for (let i = 0; i < vertCount; i++) {
			for (let k = 0; k < 3; k++) positions[i * 3 + k] = mesh.vertProperties[i * mesh.numProp + k];
		}
		return { positions, indices: new Uint32Array(mesh.triVerts) };
	}


	/** Rounded rectangle centred on the origin. */
	function roundedRect(w: number, d: number, r: number): CrossSection {
		const radius = Math.max(0, Math.min(r, w / 2 - 0.01, d / 2 - 0.01));
		const core = keep(CrossSection.square([w - 2 * radius, d - 2 * radius], true));
		return radius > 0 ? keep(core.offset(radius, 'Round', 2, 32)) : core;
	}

	/** Convex hull between two horizontal outlines, i.e. a straight or chamfered band. */
	function loft(bottom: CrossSection, z0: number, top: CrossSection, z1: number): Manifold {
		const pts: Vec3[] = [];
		for (const poly of bottom.toPolygons()) for (const [x, y] of poly) pts.push([x, y, z0]);
		for (const poly of top.toPolygons()) for (const [x, y] of poly) pts.push([x, y, z1]);
		return keep(Manifold.hull(pts));
	}

	function prism(cs: CrossSection, z0: number, z1: number): Manifold {
		return keep(keep(Manifold.extrude(cs, z1 - z0)).translate([0, 0, z0]));
	}

	/**
	 * A hollow bin's divider walls seen from above: a strip for each, reaching over the divider
	 * it ends on (or a little into the bin's wall) so they join.
	 */
	function dividerOutlines(bin: Bin, innerW: number, innerD: number): CrossSection[] {
		const h = DIVIDER / 2;
		return wallsOf(bin).map((w) => {
			const run = w.axis === 'x' ? innerD : innerW;
			const a = w.from <= 0.01 ? -0.5 : w.from - h;
			const b = w.to >= run - 0.01 ? run + 0.5 : w.to + h;
			const [x0, x1, y0, y1] = w.axis === 'x' ? [w.at - h, w.at + h, a, b] : [a, b, w.at - h, w.at + h];
			return keep(roundedRect(x1 - x0, y1 - y0, 0).translate([-innerW / 2 + (x0 + x1) / 2, innerD / 2 - (y0 + y1) / 2]));
		});
	}

	/**
	 * A hollow bin's rows of compartments right across it, from the back: how far each one's back
	 * and front faces are from the inside of the back wall (mm). Only dividers that run the whole
	 * way across make a row.
	 */
	function rowsFromBack(bin: Bin, innerW: number, innerD: number): { back: number; front: number }[] {
		// Walls in line count as one (a divider crossed by another is in pieces).
		const lines = Map.groupBy(
			wallsOf(bin).filter((w) => w.axis === 'y'),
			(w) => w.at.toFixed(2)
		);
		const faces = [...lines.values()]
			.filter((line) => {
				let reach = 0;
				for (const w of line.sort((a, b) => a.from - b.from)) if (w.from <= reach + 0.01) reach = Math.max(reach, w.to);
				return reach >= innerW - 0.01;
			})
			.map((line) => line[0].at)
			.sort((a, b) => a - b);
		const edges = [0, ...faces.flatMap((p) => [p - DIVIDER / 2, p + DIVIDER / 2]), innerD];
		return Array.from({ length: faces.length + 1 }, (_, k) => ({ back: edges[2 * k], front: edges[2 * k + 1] }));
	}

	/** One Gridfinity foot (chamfer, straight, chamfer), plus a little overlap into the body. */
	function foot(): Manifold {
		const outer = GRID - BIN_CLEARANCE;
		const inset2 = FOOT.topChamfer;
		const inset1 = inset2 + FOOT.bottomChamfer;
		const z1 = FOOT.bottomChamfer;
		const z2 = z1 + FOOT.straight;
		const z3 = FOOT.height;
		const bottom = roundedRect(outer - 2 * inset1, outer - 2 * inset1, BIN_RADIUS - inset1);
		const mid = roundedRect(outer - 2 * inset2, outer - 2 * inset2, BIN_RADIUS - inset2);
		const top = roundedRect(outer, outer, BIN_RADIUS);
		return keep(
			Manifold.union([loft(bottom, 0, mid, z1), prism(mid, z1, z2), loft(mid, z2, top, z3), prism(top, z3 - 0.01, z3 + 0.5)])
		);
	}

	/** Centres of each grid cell of a w×d bin, relative to the bin centre. */
	function cellCentres(w: number, d: number): [number, number][] {
		const out: [number, number][] = [];
		for (let i = 0; i < w; i++) {
			for (let j = 0; j < d; j++) out.push([(i + 0.5 - w / 2) * GRID, -(j + 0.5 - d / 2) * GRID]);
		}
		return out;
	}

	/** A traced outline grown by its clearance. Outline points are y down, so flip them. */
	function outline(c: Cutout): CrossSection {
		const polys = (c.outline ?? []).map((poly) => poly.map(([x, y]) => [x, -y] as [number, number]));
		const cs = keep(new CrossSection(polys, 'EvenOdd'));
		const clearance = c.clearance ?? 0;
		const grown = clearance > 0 ? keep(cs.offset(clearance, 'Round', 2, 32)) : cs;
		// Thinned to the points that matter: a trace (and growing it) leaves runs of tiny, nearly
		// straight edges, each costing the chamfer a piece. The shape moves by at most OUTLINE_TOLERANCE.
		return keep(new CrossSection((grown.toPolygons() as Vec2[][]).map((poly) => thin(poly, OUTLINE_TOLERANCE)), 'Positive'));
	}

		/** How far (mm) a cutout's traced outline may move when thinned out. */
	const OUTLINE_TOLERANCE = 0.02;

	/**
	 * A cutout's pocket seen from above, in its own frame (y up here), before it's turned: the
	 * tool's shape, and its finger grip if it has one, made one outline. Where the grip meets the
	 * tool the corner between them is filled to a soft curve (GRIP.blend), only there: the rest of
	 * the tool's outline is left as traced.
	 */
	function cutoutSection(c: Cutout): CrossSection {
		let cs: CrossSection;
		if (c.shape === 'circle') cs = keep(CrossSection.circle(c.width / 2, 64));
		else if (c.shape === 'outline') cs = outline(c);
		else cs = roundedRect(c.width, c.height, c.cornerRadius);
		const bar = gripOutline(c);
		if (!bar) return cs;
		const grip = keep(new CrossSection([bar.map(([x, y]) => [x, -y] as Vec2)], 'EvenOdd'));
		const both = keep(cs.add(grip));
		const b = GRIP.blend;
		const close = (shape: CrossSection) => keep(keep(shape.offset(b, 'Round', 2, 48)).offset(-b, 'Round', 2, 48));
		// The corners the grip makes with the tool, not the tool's own (a notch in it stays a notch).
		const joins = keep(close(both).subtract(close(cs)));
		const near = keep(grip.offset(b, 'Round', 2, 32));
		const blended = keep(both.add(keep(joins.intersect(near))));
		return keep(new CrossSection((blended.toPolygons() as Vec2[][]).map((poly) => thin(poly, OUTLINE_TOLERANCE)), 'Positive'));
	}

	/** That outline as the 2D editor draws it: polygons in the cutout's frame, y down. */
	function cutoutOutline(c: Cutout): Vec2[][] {
		const polys = (cutoutSection(c).toPolygons() as Vec2[][]).map((poly) => poly.map(([x, y]) => [x, -y] as Vec2));
		release();
		return polys;
	}

	function cutoutSolid(c: Cutout, bin: Bin, top: number): Manifold {
		let cs = cutoutSection(c);
		if (c.rotation) cs = keep(cs.rotate(-c.rotation));
		cs = keep(cs.translate([c.x - (bin.w * GRID) / 2, -(c.y - (bin.d * GRID) / 2)]));
		const pocket = prism(cs, top - c.depth, top + 1);
		if (c.chamfer === false) return pocket;
		return keep(Manifold.union([pocket, chamfer(cs, top, Math.min(CUTOUT_CHAMFER, c.depth))]));
	}

	/**
	 * A 45° chamfer flaring out from an outline, `size` deep, up to `top` (and on up a little to
	 * cut clean through it): the outline swept with an upside-down cone, point at the foot. Each
	 * edge's share is the hull of the cones at its two ends, so neighbours share a whole cone
	 * where they meet; overlapping that much, they merge cleanly (pieces that only touched, or
	 * met nearly flat to each other, would leave slivers and nicks of uncut plastic). Inside the
	 * outline is the pocket's to cut.
	 */
	function chamfer(cs: CrossSection, top: number, size: number): Manifold {
		const z0 = top - size;
		const SIDES = 24;
		/** The cone above a point: its tip at the foot, and its rim at the top (and on up). */
		const cone = ([x, y]: Vec2): Vec3[] => {
			const pts: Vec3[] = [[x, y, z0]];
			for (let k = 0; k < SIDES; k++) {
				const t = (k / SIDES) * 2 * Math.PI;
				const [px, py] = [x + Math.cos(t) * size, y + Math.sin(t) * size];
				pts.push([px, py, top], [px, py, top + 1]);
			}
			return pts;
		};
		const pieces: Manifold[] = [];
		for (const poly of cs.toPolygons() as Vec2[][]) {
			const n = poly.length;
			for (let i = 0; i < n; i++) pieces.push(keep(Manifold.hull([...cone(poly[i]), ...cone(poly[(i + 1) % n])])));
		}
		return keep(Manifold.union(pieces));
	}

	/**
	 * The space the stacking lip leaves open above the walls (z = H up): chamfer, straight,
	 * chamfer outward to the outside of the bin, less a small flat on the top edge.
	 */
	/**
	 * The fill that makes each compartment's front a scoop: a quarter-round where the floor
	 * meets the front wall (the bin's own, or a divider's), across the compartment, trimmed to
	 * the pocket's rounded corners. At full size (`size` 1) the radius is a share of the
	 * compartment's height (at least SCOOP.min, room allowing), or of its length if that's less.
	 */
	function scoops(bin: Bin, size: number, innerW: number, innerD: number, floorTop: number, top: number, r: number): Manifold {
		const room = top - floorTop;
		const h = DIVIDER / 2;
		const walls = wallsOf(bin);
		const across = walls.filter((w) => w.axis === 'y');
		// Where the compartments' sides can change, across the bin.
		const cuts = [...walls.filter((w) => w.axis === 'x').map((w) => w.at), ...across.flatMap((w) => [w.from, w.to])];
		// Each compartment's front: the bin's front wall, or the back of a divider across.
		const fronts = [{ at: innerD, from: 0, to: innerW }, ...across.map((w) => ({ at: w.at - h, from: w.from, to: w.to }))];
		const parts: Manifold[] = [];
		for (const f of fronts) {
			const stops = [...new Set([f.from, ...cuts.filter((c) => c > f.from + 0.01 && c < f.to - 0.01), f.to])].sort((p, q) => p - q);
			for (let k = 0; k < stops.length - 1; k++) {
				const [a, b] = [stops[k], stops[k + 1]];
				// The compartment's length there: back to the divider behind it, or the back wall.
				const m = (a + b) / 2;
				const behind = across.filter((q) => q.at < f.at && q.from <= m && q.to >= m).map((q) => q.at + h);
				const length = f.at - Math.max(0, ...behind);
				const full = Math.min(Math.max(SCOOP.ofHeight * room, Math.min(SCOOP.min, room - 1)), SCOOP.ofLength * length);
				const R = Math.max(0.5, size * full);
				const [x0, x1] = [a <= 0.01 ? -0.5 : a, b >= innerW - 0.01 ? innerW + 0.5 : b];
				const curve = keep(keep(keep(Manifold.cylinder(x1 - x0 + 2, R, R, 96, true)).rotate([0, 90, 0])).translate([0, R, R]));
				const block = keep(keep(Manifold.cube([x1 - x0, R + 0.01, R + 0.01])).translate([-(x1 - x0) / 2, -0.01, -0.01]));
				parts.push(keep(keep(block.subtract(curve)).translate([-innerW / 2 + (x0 + x1) / 2, innerD / 2 - f.at, floorTop])));
			}
		}
		// The inside, reaching a little into the walls so the scoops join them cleanly.
		const inside = prism(roundedRect(innerW + 0.2, innerD + 0.2, Math.max(0.5, r - WALL) + 0.1), floorTop - 0.01, top);
		return keep(keep(Manifold.union(parts)).intersect(inside));
	}

	function lipVoid(W: number, D: number, H: number): Manifold {
		const { bottomChamfer: c1, straight, topChamfer: c2, depth, flat } = STACKING_LIP;
		const ring = (inset: number) => roundedRect(W - 2 * inset, D - 2 * inset, BIN_RADIUS - inset);
		const z1 = H + c1;
		const z2 = z1 + straight;
		const zTop = z2 + c2 - flat;
		return keep(
			Manifold.union([loft(ring(depth), H - 0.01, ring(c2), z1), prism(ring(c2), z1, z2), loft(ring(c2), z2, ring(flat), zTop), prism(ring(flat), zTop - 0.01, zTop + 1)])
		);
	}

	/**
	 * The lip overhangs the wall below it, so a 45° ledge inside the walls holds it up:
	 * from the wall's inner face up and in to the lip's inner edge at z = H. It reaches a
	 * little into the wall, so the two join cleanly instead of meeting in a knife edge.
	 */
	function lipSupport(W: number, D: number, H: number): Manifold {
		const rise = STACKING_LIP.depth - WALL;
		const inner = (inset: number) => roundedRect(W - 2 * inset, D - 2 * inset, BIN_RADIUS - inset);
		const band = prism(inner(WALL - 0.1), H - rise, H);
		return keep(band.subtract(loft(inner(WALL), H - rise - 0.01, inner(STACKING_LIP.depth), H + 0.01)));
	}

	function bin(bin: Bin): MeshData {
		const W = bin.w * GRID - BIN_CLEARANCE;
		const D = bin.d * GRID - BIN_CLEARANCE;
		const H = Math.max(bin.heightUnits * HEIGHT_UNIT, FOOT.height + FLOOR);
		const floorTop = FOOT.height + FLOOR;
		const lip = !!bin.lip;
		// Where the inside stops: dividers and a solid insert's top stay clear of a stacked bin's feet.
		const top = lip ? H - STACKING_LIP.clearance : H;

		const f = foot();
		const centres = cellCentres(bin.w, bin.d);
		const feet = centres.map(([x, y]) => keep(f.translate([x, y, 0])));
		// The drawer's corner style, filled in by binShape; a lip always keeps the standard corner.
		const r = bin.lip ? BIN_RADIUS : (bin.cornerRadius ?? BIN_RADIUS);
		const outline = roundedRect(W, D, r);
		const rounder = r > BIN_RADIUS;
		const c = TOP_CHAMFER;
		// Rounder than standard, a flare eases the body out over its bottom few mm to the feet's
		// standard corner: a concave curve, flat where it meets the feet and upright where it
		// meets the body, sized to how far the corner pulls in (and kept below the top chamfer).
		const pullIn = (r - BIN_RADIUS) * (Math.SQRT2 - 1);
		const flare = rounder && roundedBase === 'flare' ? Math.min(Math.max(2, pullIn), H - c - FOOT.height - 0.5) : 0;
		const sides = (z0: number, z1: number): Manifold => {
			if (flare <= 0) return prism(outline, z0, z1);
			const parts = [prism(outline, z0 + flare - 0.01, z1)];
			const steps = 8;
			const at = (t: number) => roundedRect(W, D, BIN_RADIUS + (r - BIN_RADIUS) * Math.sqrt(1 - (1 - t) ** 2));
			for (let k = 0; k < steps; k++) {
				parts.push(loft(at(k / steps), z0 + (flare * k) / steps, at((k + 1) / steps), z0 + (flare * (k + 1)) / steps + 0.01));
			}
			return keep(Manifold.union(parts));
		};
		let body: Manifold;
		if (lip) body = prism(outline, FOOT.height, H + STACKING_LIP.height);
		else if (bin.style === 'solid') {
			// A flat-topped insert gets a soft 45° edge round its top, like a machined block.
			const top = roundedRect(W - 2 * c, D - 2 * c, r - c);
			body = keep(Manifold.union([sides(FOOT.height, H - c + 0.01), loft(outline, H - c, top, H)]));
		} else body = prism(outline, FOOT.height, H);
		// Trimming instead: cut the feet's corners to the body's outline (the baseplate follows).
		const allFeet = keep(Manifold.union(feet));
		const trimmedFeet = rounder && roundedBase === 'trim' ? keep(allFeet.intersect(prism(outline, -1, FOOT.height + 1))) : allFeet;
		let solid = keep(Manifold.union([body, trimmedFeet]));

		if (bin.style === 'hollow') {
			const innerW = W - 2 * WALL;
			const innerD = D - 2 * WALL;
			let pocket = prism(roundedRect(innerW, innerD, Math.max(0.5, r - WALL)), floorTop, H + 1);
			const walls = dividerOutlines(bin, innerW, innerD).map((strip) => prism(strip, floorTop - 0.1, top));
			if (walls.length) pocket = keep(pocket.subtract(keep(Manifold.union(walls))));
			solid = keep(solid.subtract(pocket));
			// (An older layout may say `true` for a full scoop.)
			const scoop = Math.min(1, Number(bin.scoop ?? 0));
			if (scoop > 0) solid = keep(Manifold.union([solid, scoops(bin, scoop, innerW, innerD, floorTop, top, r)]));
		}

		if (lip) {
			// Cut the lip's own profile, then put back the ledge under it. A solid insert is also
			// opened from its top up to the lip (a hollow bin's dividers already stop there, and
			// cutting along its walls would leave slivers).
			const cuts = [lipVoid(W, D, H)];
			if (bin.style === 'solid') cuts.push(prism(roundedRect(W - 2 * WALL, D - 2 * WALL, BIN_RADIUS - WALL), top, H + 0.01));
			solid = keep(solid.subtract(cuts.length === 1 ? cuts[0] : keep(Manifold.union(cuts))));
			solid = keep(Manifold.union([solid, lipSupport(W, D, H)]));
		}

		// Cutouts belong to solid inserts; a hollow bin keeps them (for switching back) but doesn't cut them.
		const holes: Manifold[] = bin.style === 'solid' ? bin.cutouts.map((c) => cutoutSolid(c, bin, top)) : [];
		if (bin.magnets) {
			const m = MAGNET.offset;
			const hole = keep(
				keep(Manifold.cylinder(MAGNET.depth + 1, MAGNET.diameter / 2, MAGNET.diameter / 2, 48)).translate([0, 0, -1])
			);
			for (const [cx, cy] of centres) {
				for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
					holes.push(keep(hole.translate([cx + sx * m, cy + sy * m, 0])));
				}
			}
		}
		if (holes.length) solid = keep(solid.subtract(keep(Manifold.union(holes))));
		const named = cutoutLetters(bin, top);
		if (named.length) solid = keep(solid.subtract(keep(Manifold.union(named.map((n) => prism(n.letters, n.floor - BIN_LABEL.depth, n.floor + 0.01))))));

		if (hasLabel(bin)) solid = engraveLabel(solid, bin, top);
		return finish(solid);
	}

	/**
	 * A bin's name and icon, centred along its back (the front is kept clear for a scoop): the
	 * icon first, then the name, the icon centred on the letters' height (or a little larger,
	 * on its own). A blank label is left flat, with room for label tape. A solid bin has them cut
	 * into its top. A hollow bin's walls are too thin, so it gets a flat shelf at rim height
	 * across the whole back, joined to the back and side walls (bridging between the sides,
	 * so no slope underneath), as deep as the label needs. Returns the label's outline at the
	 * top surface `top` (none when blank), how deep to cut it, and the shelf if any.
	 */
	function labelLayout(bin: Bin, top: number) {
		const W = bin.w * GRID - BIN_CLEARANCE;
		const D = bin.d * GRID - BIN_CLEARANCE;
		const { plate, iconGap, iconStroke, iconMinStroke } = BIN_LABEL;
		const name = fonts.length ? (bin.label?.trim() ?? '') : '';
		const icon = binIcon(bin.icon);

		// The icon and name's sizes, shrunk to fit if too long for the bin.
		const row = labelRow({ ...bin, label: name }, !!icon, (n, cap) => textOutline(fonts, n, cap).width);
		const text = name ? textOutline(fonts, name, row.cap) : null;
		const size = bin.blankLabel ? tapeArea(bin) : row;
		// A hollow bin's shelf is one depth, blank or not, with an icon or without: room for tape,
		// the name and icon centred on it. A solid bin's label just takes the room it needs.
		const depth = bin.style === 'hollow' ? tapeArea(bin).height : size.height;

		let nameplate: Manifold | null = null;
		if (bin.style === 'hollow') {
			// The shelf: from the back wall forward as deep as the label plus a margin above and
			// below, across the whole inside (reaching a little into the walls, so it joins them).
			const innerW = W - 2 * WALL;
			const innerD = D - 2 * WALL;
			const wallY = innerD / 2;
			const r = Math.max(0.5, (bin.lip ? BIN_RADIUS : (bin.cornerRadius ?? BIN_RADIUS)) - WALL);
			const inside = roundedRect(innerW + 0.2, innerD + 0.2, r + 0.1);
			const band = (y0: number, y1: number) => keep(keep(roundedRect(W, y1 - y0, 0).translate([0, (y0 + y1) / 2])).intersect(inside));
			const edge = wallY - (depth + 2 * plate.edge);
			// The rows of compartments, from the back: a row the shelf would cover (or all but a
			// slot too narrow to use) would be sealed under it, so it's filled in solid instead,
			// up to the label. The shelf overhangs the first row left open.
			const fills: CrossSection[] = [];
			let open: { front: number } | null = null;
			for (const row of rowsFromBack(bin, innerW, innerD)) {
				const back = wallY - row.back;
				const front = wallY - row.front;
				if (edge - front < 4) fills.push(band(front - 0.1, back + 0.1));
				else {
					open = { front };
					break;
				}
			}
			const parts: Manifold[] = [];
			if (fills.length) parts.push(prism(keep(CrossSection.union(fills)), FOOT.height + FLOOR - 0.01, top));
			if (open) {
				const shelf = [band(edge, wallY + 1)];
				// Where its edge meets a side wall or a divider across it, it curves into it.
				const compW = Math.min(...compartments(bin).map((c) => c.x1 - c.x0));
				const R = Math.min(plate.fillet, (edge - open.front) / 2, compW / 2 - 0.5);
				if (R > 0.2) {
					const sides: [number, number][] = [[-innerW / 2, 1], [innerW / 2, -1]];
					// The dividers across that reach the back wall.
					for (const w of wallsOf(bin).filter((w) => w.axis === 'x' && w.from <= 0.01)) {
						const x = -innerW / 2 + w.at;
						sides.push([x - DIVIDER / 2, -1], [x + DIVIDER / 2, 1]);
					}
					// The corner's fill: a square less a circle, for a wall on its left and the shelf above.
					const square = keep(CrossSection.square([R + 0.1, R + 0.1]));
					const round = keep(keep(CrossSection.circle(R, 32)).translate([R + 0.1, 0]));
					const fillet = keep(square.subtract(round));
					for (const [x, dir] of sides) {
						const piece = dir > 0 ? fillet : keep(fillet.mirror([1, 0]));
						shelf.push(keep(piece.translate([x - dir * 0.1, edge - R])));
					}
				}
				parts.push(prism(keep(keep(CrossSection.union(shelf)).intersect(inside)), top - plate.thickness, top));
			}
			nameplate = parts.length === 1 ? parts[0] : keep(Manifold.union(parts));
		}
		if (bin.blankLabel) return { letters: null, depth: 0, nameplate };
		// Where it's been put (in the bin's own mm, y from the back), here from its middle, y up.
		const at = labelCentre(bin, { width: row.width, height: depth });
		const mid = bin.d * GRID / 2 - at.y;
		// Lay the row out left to right, everything centred on the row's middle line.
		const parts: CrossSection[] = [];
		let x = at.x - bin.w * GRID / 2 - row.width / 2;
		if (icon) {
			const stroke = Math.max((row.iconSize * iconStroke) / 24, iconMinStroke);
			parts.push(keep(keep(new CrossSection(iconOutline(icon.d, row.iconSize, stroke), 'NonZero')).translate([x, mid - row.iconSize / 2])));
			x += row.iconSize + (text ? iconGap : 0);
		}
		if (text) parts.push(keep(keep(new CrossSection(text.polys, 'NonZero')).translate([x, mid - row.cap / 2])));
		const letters = parts.length === 1 ? parts[0] : keep(CrossSection.union(parts));
		return { letters, depth: BIN_LABEL.depth, nameplate };
	}

	/**
	 * The names in a solid bin's pockets, each laid on its pocket's floor (`floor`, its height),
	 * reading along it, turned and placed with it. A pocket that goes so deep its floor couldn't
	 * take the engraving goes without.
	 */
	function cutoutLetters(bin: Bin, top: number): { cutout: Cutout; letters: CrossSection; floor: number }[] {
		if (bin.style !== 'solid' || !fonts.length) return [];
		return bin.cutouts.flatMap((c) => {
			const row = cutoutLabelRow(c, (n, cap) => textOutline(fonts, n, cap).width);
			const floor = top - c.depth;
			if (!row || floor - BIN_LABEL.depth < FOOT.height + 0.4) return [];
			let letters = keep(keep(new CrossSection(textOutline(fonts, row.name, row.cap).polys, 'NonZero')).translate([-row.width / 2, -row.cap / 2]));
			// Up a pocket longer front to back, read from the front.
			if (row.upright) letters = keep(letters.rotate(90));
			if (c.rotation) letters = keep(letters.rotate(-c.rotation));
			letters = keep(letters.translate([c.x - (bin.w * GRID) / 2, -(c.y - (bin.d * GRID) / 2)]));
			return [{ cutout: c, letters, floor }];
		});
	}

	/** Whether a bin has a label to make: a blank one (for tape), an icon, or a name (and fonts to draw it). */
	const hasLabel = (bin: Bin) => !!bin.blankLabel || !!binIcon(bin.icon) || (!!bin.label?.trim() && fonts.length > 0);

	function engraveLabel(solid: Manifold, bin: Bin, top: number): Manifold {
		const { letters, depth, nameplate } = labelLayout(bin, top);
		if (nameplate) solid = keep(Manifold.union([solid, nameplate]));
		if (!letters) return solid;
		return keep(solid.subtract(prism(letters, top - depth, top + 1)));
	}

	/**
	 * The letters (and icon) of a bin's label as a part of their own, exactly filling their
	 * engraving, so the preview can show them in another colour, with the names of its pockets
	 * marked coloured. Empty when there's none of that (a blank label, for tape, has none).
	 */
	function binLabel(bin: Bin): MeshData {
		const H = Math.max(bin.heightUnits * HEIGHT_UNIT, FOOT.height + FLOOR);
		const top = bin.lip ? H - STACKING_LIP.clearance : H;
		const parts: Manifold[] = [];
		if (hasLabel(bin) && !bin.blankLabel) parts.push(prism(labelLayout(bin, top).letters!, top - BIN_LABEL.depth, top));
		// Coloured names in its pockets, filling their engraving in the floor.
		for (const n of cutoutLetters(bin, top)) if (n.cutout.twoColourLabel) parts.push(prism(n.letters, n.floor - BIN_LABEL.depth, n.floor));
		if (!parts.length) return { positions: new Float32Array(), indices: new Uint32Array() };
		return finish(parts.length === 1 ? parts[0] : keep(Manifold.union(parts)));
	}

	/** A baseplate filling the whole drawer floor, in drawer coordinates (origin at the back-left corner). */
	/** The whole baseplate as a solid (kept until `release`). */
	/**
	 * `rounded`: spots taken by bins rounder than standard. The pockets under them follow the
	 * bin's corners (with the usual 0.25 mm gap), so the plate fills in round the curve instead
	 * of showing an empty pocket corner. Those cells then only take a bin that round or rounder.
	 */
	function baseplateSolid(drawer: Drawer, rounded: RoundedSpot[] = []): Manifold {
		const grid = computeGrid(drawer);
		const W = drawer.width - 2 * DRAWER_CLEARANCE;
		const D = drawer.depth - 2 * DRAWER_CLEARANCE;
		// With magnets, a floor under the pockets holds them, and the pockets start on top of it.
		const f = plateFloor(drawer);
		const h = f + BASEPLATE.height;
		let plate = keep(prism(roundedRect(W, D, 1), 0, h).translate([drawer.width / 2, -drawer.depth / 2, 0]));

		const r = BASEPLATE.cornerRadius;
		const i2 = BASEPLATE.topChamfer;
		const i1 = i2 + BASEPLATE.bottomChamfer;
		const z1 = f + BASEPLATE.bottomChamfer;
		const z2 = z1 + BASEPLATE.straight;
		const bottom = roundedRect(GRID - 2 * i1, GRID - 2 * i1, r - i1);
		const mid = roundedRect(GRID - 2 * i2, GRID - 2 * i2, r - i2);
		const top = roundedRect(GRID, GRID, r);
		const parts = [loft(bottom, f, mid, z1), prism(mid, z1, z2), loft(mid, z2, top, h), prism(top, h - 0.01, h + 1)];
		if (f) {
			// A magnet under each corner of a bin's foot, set down into the floor from its top. Between
			// them the floor is opened in a cross, wall to wall, leaving a pad round each magnet for the
			// foot to stand on.
			const m = MAGNET.offset;
			const hole = keep(keep(Manifold.cylinder(MAGNET.depth + 0.01, MAGNET.diameter / 2, MAGNET.diameter / 2, 48)).translate([0, 0, f - MAGNET.depth]));
			for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(keep(hole.translate([sx * m, sy * m, 0])));
			const side = GRID - 2 * i1;
			const arm = 2 * (m - MAGNET.diameter / 2 - MAGNET.wall);
			const cross = keep(CrossSection.union(keep(CrossSection.square([side, arm], true)), keep(CrossSection.square([arm, side], true))));
			// The pads' corners rounded, as the pockets' are.
			parts.push(prism(keep(keep(cross.offset(MAGNET.wall, 'Round', 2, 32)).offset(-MAGNET.wall, 'Round', 2, 32)), -1, f + 0.01));
		} else {
			// Open-bottom pocket: bins rest on the drawer floor through the plate.
			parts.push(prism(bottom, -1, 0.01));
		}
		const pocket = keep(Manifold.union(parts));
		const shapes = rounded.map((s) => ({
			s,
			outline: prism(
				keep(roundedRect(s.w * GRID, s.d * GRID, s.r + BIN_CLEARANCE / 2).translate([grid.offsetX + (s.x + s.w / 2) * GRID, -(grid.offsetY + (s.y + s.d / 2) * GRID)])),
				-2,
				h + 2
			)
		}));
		const pockets: Manifold[] = [];
		for (let i = 0; i < grid.cols; i++) {
			for (let j = 0; j < grid.rows; j++) {
				const x = grid.offsetX + (i + 0.5) * GRID;
				const y = -(grid.offsetY + (j + 0.5) * GRID);
				let cell = keep(pocket.translate([x, y, 0]));
				const under = shapes.find(({ s }) => i >= s.x && i < s.x + s.w && j >= s.y && j < s.y + s.d);
				if (under) cell = keep(cell.intersect(under.outline));
				pockets.push(cell);
			}
		}
		if (pockets.length) plate = keep(plate.subtract(keep(Manifold.union(pockets))));
		return plate;
	}

	function baseplate(drawer: Drawer, rounded: RoundedSpot[] = []): MeshData {
		return finish(baseplateSolid(drawer, rounded));
	}

	/**
	 * The baseplate cut into pieces (see split.ts), each centred on the origin and
	 * resting on z = 0, ready to lay out on a print bed.
	 */
	function baseplatePieces(drawer: Drawer, pieces: PlatePiece[], rounded: RoundedSpot[] = []): MeshData[] {
		const plate = baseplateSolid(drawer, rounded);
		const meshes = pieces.map((p) => {
			const box = keep(
				Manifold.cube([p.x1 - p.x0, p.y1 - p.y0, plateFloor(drawer) + BASEPLATE.height + 2]).translate([p.x0, -p.y1, -1])
			);
			const cx = (p.x0 + p.x1) / 2;
			const cy = -(p.y0 + p.y1) / 2;
			return meshOf(keep(keep(plate.intersect(box)).translate([-cx, -cy, 0])));
		});
		release();
		return meshes;
	}

	/**
	 * The baseplate test's strips (see testStrips), cut from a thin plate the drawer's size so
	 * their ends round off as the plate's corners do. Each carries the size it tests (the strips
	 * across the drawer's width, those up the side its depth), so several sizes can share a
	 * plate, and its place counted from the L's corner: "313-1" lies in the corner, "313-2" next
	 * to it. Each is centred on the origin and lies lengthwise along y, so they pack side by side.
	 */
	function baseplateTest(drawer: Drawer, strips: { across: PlatePiece[]; along: PlatePiece[] }): MeshData[] {
		const W = drawer.width - 2 * DRAWER_CLEARANCE;
		const D = drawer.depth - 2 * DRAWER_CLEARANCE;
		const T = BASEPLATE_TEST.thickness;
		const plate = keep(prism(roundedRect(W, D, 1), 0, T).translate([drawer.width / 2, -drawer.depth / 2, 0]));
		const strip = (p: PlatePiece, size: number, piece: number, across: boolean) => {
			const box = keep(Manifold.cube([p.x1 - p.x0, p.y1 - p.y0, T + 2]).translate([p.x0, -p.y1, -1]));
			const cx = (p.x0 + p.x1) / 2;
			const cy = -(p.y0 + p.y1) / 2;
			let solid = keep(keep(plate.intersect(box)).translate([-cx, -cy, 0]));
			// Lengthwise along y, the label reading along it.
			if (across) solid = keep(solid.rotate([0, 0, 90]));
			const text = digitsLabel(`${Math.round(size * 10) / 10}-${piece}`);
			const w = text.bounds().max[0];
			const length = across ? p.x1 - p.x0 : p.y1 - p.y0;
			if (w + 4 < length) {
				const label = keep(keep(text.rotate(90)).translate([LABEL.height / 2, -w / 2]));
				solid = keep(Manifold.union([solid, prism(label, T - 0.01, T + LABEL.raise)]));
			}
			return meshOf(solid);
		};
		const meshes = [
			// Along the front, from the left; up the side, from the front (they're listed from the back).
			...strips.across.map((p, i) => strip(p, drawer.width, i + 1, true)),
			...strips.along.map((p, j) => strip(p, drawer.depth, strips.along.length - j, false))
		];
		release();
		return meshes;
	}

	/** Raised label, e.g. "0.75", in segmented digits (like a digital clock), bottom-left at the origin. */
	function digitsLabel(text: string): CrossSection {
		const { height: H, width: W, stroke: t, gap } = LABEL;
		const seg: Record<string, [number, number, number, number]> = {
			a: [0, H - t, W, H],
			b: [W - t, H / 2, W, H],
			c: [W - t, 0, W, H / 2],
			d: [0, 0, W, t],
			e: [0, 0, t, H / 2],
			f: [0, H / 2, t, H],
			g: [0, H / 2 - t / 2, W, H / 2 + t / 2]
		};
		const digits: Record<string, string> = {
			'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc',
			'5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g'
		};
		const boxes: CrossSection[] = [];
		const box = (x0: number, y0: number, x1: number, y1: number) =>
			keep(keep(CrossSection.square([x1 - x0, y1 - y0])).translate([x0, y0]));
		let x = 0;
		for (const ch of text) {
			if (ch === '.') {
				boxes.push(box(x, 0, x + t, t));
				x += t + gap;
			} else if (digits[ch]) {
				for (const name of digits[ch]) {
					const [x0, y0, x1, y1] = seg[name];
					boxes.push(box(x + x0, y0, x + x1, y1));
				}
				x += W + gap;
			}
		}
		return keep(CrossSection.union(boxes));
	}

	/**
	 * Thin "fit test" plates for a traced tool: the outline cut through at each
	 * clearance, with the clearance raised on a strip along the front edge.
	 * All plates are the same size, centred on the outline.
	 */
	function fitTest(c: Cutout, clearances: number[]): MeshData[] {
		const outlineOnly = { ...c, clearance: 0 };
		const largest = outline({ ...outlineOnly, clearance: Math.max(...clearances) });
		const { min, max } = largest.bounds();
		const m = FIT_TEST.margin;
		const x0 = min[0] - m;
		const x1 = max[0] + m;
		const y0 = min[1] - m - FIT_TEST.labelStrip;
		const y1 = max[1] + m;
		const T = FIT_TEST.thickness;
		const plateShape = keep(roundedRect(x1 - x0, y1 - y0, 3).translate([(x0 + x1) / 2, (y0 + y1) / 2]));

		// Shapes are shared between plates, so free them only after all are built.
		const meshes = clearances.map((clearance) => {
			const hole = prism(outline({ ...outlineOnly, clearance }), -1, T + 1);
			let solid = keep(prism(plateShape, 0, T).subtract(hole));
			const text = digitsLabel(formatClearance(clearance));
			const tb = text.bounds();
			const tx = (x0 + x1) / 2 - (tb.max[0] - tb.min[0]) / 2;
			const ty = y0 + (FIT_TEST.labelStrip + m - LABEL.height) / 2;
			const label = prism(keep(text.translate([tx, ty])), T - 0.01, T + LABEL.raise);
			solid = keep(Manifold.union([solid, label]));
			return meshOf(solid);
		});
		release();
		return meshes;
	}

	/**
	 * Grow (positive) or shrink (negative) a flat outline, step by step, with rounded
	 * joins. Growing then shrinking by the same amount fills gaps narrower than twice it.
	 */
	function offsetOutline(polys: Vec2[][], steps: number[]): Vec2[][] {
		let cs = keep(new CrossSection(polys, 'EvenOdd'));
		for (const d of steps) cs = keep(cs.offset(d, 'Round', 2, 32));
		const out = cs.toPolygons().map((poly) => poly.map(([x, y]): Vec2 => [x, y]));
		release();
		return out;
	}

	return { bin, binLabel, baseplate, baseplatePieces, baseplateTest, fitTest, offsetOutline, cutoutOutline };
}

/** "0.75", "1.0", "0.5": short enough to fit, and always reads as a measurement. */
export function formatClearance(c: number): string {
	const rounded = Math.round(c * 100) / 100;
	return Number.isInteger(rounded) ? rounded.toFixed(1) : String(rounded);
}

/** Fit-test plate dimensions (mm). */
/** 1.2 mm is six 0.2 mm layers: stiff enough to handle, and quick to print. */
const FIT_TEST = { thickness: 1.2, margin: 5, labelStrip: 9 };
/** Segmented-digit label: sized so a 0.4 mm nozzle prints each stroke as two lines. */
const LABEL = { height: 6, width: 3.6, stroke: 0.8, gap: 1.2, raise: 0.6 };

import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d/manifold';
import type { MeshData } from '#lib/geometry/build.ts';
import type { Vec2 } from '#lib/gridfinity/types.ts';
import type { Font } from 'opentype.js';
import { iconOutline, textOutline } from '#lib/geometry/text.ts';
import { BIN_LABEL } from '#lib/gridfinity/spec.ts';
import { binIcon, type BinIconDef } from '#lib/icons/binIcons.ts';
import { PEG_BIN, binDividers, binFront, binFrontHeight, binHooks, binLabelCentre, binLabelRow, binProngs, clipTooth, type PegBin } from './bin';
import { armDepth, forkMount, HOUSE_LOOK, labelSpot, PEG, pegRise, pegsMount, type Box, type ForkRequest, type Mount } from './fork';
import { BIN_CLIP, DROP, HOOK, SKADIS, SWING, type HookLayout } from './skadis';
import { HANGER, hangerAxis, hangerEnd, hangerFront, hangerHooks, lockDepths, roundedRect, TILE, TILE_REACH, type Hanger } from './hanger';
import { rackFront, rackHooks, rackLayout, TOOL_RACK, type ToolRack } from './rack';

/**
 * Pegboard holder solids. Z up, X along the wall, and the holder sticks out towards −Y:
 * the back plate is Y 0..thickness and the hooks reach back from it into the board.
 * A holder shaped round a tool prints standing, as it hangs, and only its hook tabs need
 * supports. A bin prints standing with none; a rack prints turned over, and a hook on its end.
 */

/**
 * One printed piece of a holder drawn as several boxes: built in its own frame (its box's
 * middle at X = 0, its bottom at Z = 0), its outline and plate in wall mm. A box that can't
 * be built says why, and the rest still are.
 */
export type ForkPiece =
	| {
			ok: true;
			mesh: MeshData;
			profile: Vec2[][];
			mount: Mount;
			/** The back plate's outline, seen from the front, in wall mm. */
			plate: Vec2[][];
			/** A bin's label letters, exactly filling their engraving, for the preview to colour. */
			label?: MeshData;
			/** A holder's label as engraved, seen from the front (wall mm): its letters, and its middle. */
			labelOutline?: Vec2[][];
			labelAt?: Vec2;
	  }
	| { ok: false; error: string };

/** Pieces of prong smaller than this are crumbs left between the tool and the box (mm²). */
const MIN_PIECE_MM2 = 20;
/** An arm left smaller than this once its thin parts are rounded away isn't kept (mm², seen from the front). */
const MIN_ARM_MM2 = 100;

/** `fonts` are for engraving bins' labels, main font first (as for a drawer's bins); without them, names are left off. */
export function createPegboardBuilder(wasm: ManifoldToplevel, { fonts = [] }: { fonts?: Font[] } = {}) {
	const { Manifold, CrossSection } = wasm;
	let garbage: { delete(): void }[] = [];
	const keep = <T extends { delete(): void }>(obj: T): T => (garbage.push(obj), obj);
	function release() {
		for (const g of garbage) g.delete();
		garbage = [];
	}

	function meshOf(solid: Manifold): MeshData {
		const mesh = keep(solid.simplify(0.001)).getMesh();
		const count = mesh.vertProperties.length / mesh.numProp;
		const positions = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = mesh.vertProperties[i * mesh.numProp + k];
		return { positions, indices: new Uint32Array(mesh.triVerts) };
	}

	/** Everything the shape passes through on its way straight up by `rise`. */
	function sweepUp(cs: CrossSection, rise: number): CrossSection {
		const quads: Vec2[][] = [];
		for (const poly of cs.toPolygons() as Vec2[][]) {
			for (let i = 0; i < poly.length; i++) {
				const a = poly[i];
				const b = poly[(i + 1) % poly.length];
				const quad: Vec2[] = [a, b, [b[0], b[1] + rise], [a[0], a[1] + rise]];
				// Twice the signed area; upright edges sweep nothing.
				const area = (b[0] - a[0]) * rise;
				if (Math.abs(area) < 1e-9) continue;
				quads.push(area > 0 ? quad : quad.reverse());
			}
		}
		if (!quads.length) return cs;
		return keep(CrossSection.union([cs, keep(new CrossSection(quads, 'Positive'))]));
	}

	/** A shape in the wall plane (x, z) pushed out from the wall: Y from `back` to `back − length`. */
	function outFromWall(cs: CrossSection, length: number, back: number): Manifold {
		// Extruded along +Z, then turned so the section's y becomes Z and the extrusion runs to −Y.
		return keep(keep(keep(Manifold.extrude(cs, length)).rotate([90, 0, 0])).translate([0, back, 0]));
	}

	function box(x: number, y: number, z: number, w: number, d: number, h: number): Manifold {
		return keep(keep(Manifold.cube([w, d, h])).translate([x, y, z]));
	}

	/** Skådis hooks behind a plate `thickness` thick, at these columns, with pegs a row lower if asked. */
	function hooksAt(columns: number[], hookZ: number, thickness: number, pegZ: number | null = null): Manifold[] {
		const parts: Manifold[] = [];
		for (const cx of columns) {
			const left = cx - HOOK.width / 2;
			// Arms start inside the plate so they fuse with it.
			parts.push(box(left, thickness - 1, hookZ, HOOK.width, HOOK.reach + 1, HOOK.arm));
			parts.push(box(left, thickness + HOOK.reach, hookZ - HOOK.drop, HOOK.width, HOOK.tab, HOOK.arm + HOOK.drop));
			if (pegZ !== null) parts.push(box(left, thickness - 1, pegZ, HOOK.width, HOOK.peg + 1, HOOK.arm));
		}
		return parts;
	}

	/** A w × h rectangle centred at (cx, cz), its corners rounded to r (as far as it fits). */
	function roundRect(cx: number, cz: number, w: number, h: number, r: number): CrossSection {
		const rr = Math.min(Math.max(r, 0.05), w / 2 - 0.01, h / 2 - 0.01);
		const core = keep(keep(CrossSection.square([w - 2 * rr, h - 2 * rr])).translate([cx - w / 2 + rr, cz - h / 2 + rr]));
		return keep(core.offset(rr, 'Round', 2, 32));
	}

	/**
	 * The holder for a traced tool, one piece per box: a band hugging the tool inside each box,
	 * less the tool (and, to lift it straight out, everything above the tool inside the box). The
	 * first piece that builds fixes the board's slots; the others hook onto the same ones.
	 */
	function fork(req: ForkRequest): ForkPiece[] {
		if (req.settings.style === 'pegs') {
			try {
				return [{ ok: true, ...pegsPiece(req) }];
			} catch (err) {
				return [{ ok: false, error: err instanceof Error ? err.message : String(err) }];
			} finally {
				release();
			}
		}
		try {
			// Each piece seen from the front first, so its label can go on whichever has room.
			let anchor: Vec2 | undefined;
			const shaped = req.boxes.map((box) => {
				try {
					const shape = forkShape(req, box, anchor);
					anchor ??= [shape.mount.columns[0], shape.mount.hookZ];
					return shape;
				} catch (err) {
					return { error: err instanceof Error ? err.message : String(err) };
				}
			});
			const faces = shaped.flatMap((shape, piece) => ('error' in shape ? [] : shape.faces.map((face) => ({ ...face, piece, offset: shape.offset }))));
			const placed = req.label ? placeLabel(req.label, faces) : null;
			return shaped.map((shape, piece): ForkPiece => {
				if ('error' in shape) return { ok: false, error: shape.error };
				try {
					return { ok: true, ...forkPiece(req, shape, placed?.piece === piece ? placed : null) };
				} catch (err) {
					return { ok: false, error: err instanceof Error ? err.message : String(err) };
				}
			});
		} finally {
			release();
		}
	}

	/**
	 * One piece of a holder for a traced tool, seen from the front: a block on the board, finished
	 * like the board's bins (its corners a bin's, its tips rounded off), and the tool cut into it as
	 * a pocket, its own shape there drawn in straight runs (pulled out towards you), or that swept
	 * up too (lifted straight out). The faces a
	 * label could go on: the pocket's floor (the block's back wall), to read once the tool's out,
	 * or the block's front round the pocket. In the piece's own frame: the box's middle at X = 0
	 * and its bottom at Z = 0 (`offset` is where that is in wall mm).
	 */
	function forkShape({ outline, settings: s }: ForkRequest, band: Box, anchor?: Vec2) {
		const look = s.look;
		const bandBox = keep(keep(CrossSection.square([band.x1 - band.x0, band.z1 - band.z0])).translate([band.x0, band.z0]));
		// Smoothing bridges the outline's dips first, so the cut never comes closer to the tool.
		const traced = keep(new CrossSection(outline, 'EvenOdd'));
		const smoothed = look.smooth > 0 ? keep(keep(traced.offset(look.smooth, 'Round', 2, 32)).offset(-look.smooth, 'Round', 2, 32)) : traced;
		const tool = keep(smoothed.offset(s.clearance, 'Round', 2, 32));
		if (keep(tool.intersect(bandBox)).isEmpty()) throw new Error('The box doesn’t touch the tool. Draw it over the part the holder should grip.');
		// The block is the box drawn, grown only as far as its hooks need.
		const mount = forkMount(band, anchor);

		// The block seen from the front (wall mm), the plate's rectangle with the house's corners.
		const d = look.defined;
		const corner = Math.max(0.05, Math.min(d?.corner ?? look.outside, (mount.x1 - mount.x0) / 2 - 0.1, mount.height / 2 - 0.1));
		const block = roundRect((mount.x0 + mount.x1) / 2, band.z0 + mount.height / 2, mount.x1 - mount.x0, mount.height, corner);
		// The tool where it's in the block, and a little round it: where it runs off the block's edge,
		// the cut runs on past it, so it cuts clean through rather than ending on the block's own
		// faces (which would leave a skin of plastic over the opening).
		// Below the block only a hair: what of the tool is below it (a drill's battery) needn't pass through it.
		const around = keep(keep(block.offset(5, 'Square')).intersect(keep(keep(CrossSection.square([mount.x1 - mount.x0 + 20, mount.height + 20])).translate([mount.x0 - 10, band.z0 - 0.5]))));
		const inside = keep(tool.intersect(around));
		// Lifted straight out, nothing above the tool in the block is in its way.
		const tracedCut = s.liftOut === 'up' ? sweepUp(inside, mount.height + 10) : inside;
		// What holds the tool: the block (or, with a land, arms standing in from the plate's edges),
		// less the cut, its thin tips rounded off (shrunk, then grown back: never closer to the tool).
		const low = d?.under ? d.land : 0;
		const within =
			d && d.land > 0
				? roundRect((mount.x0 + mount.x1) / 2, band.z0 + (mount.height - d.land + low) / 2, mount.x1 - mount.x0 - 2 * d.land, mount.height - d.land - low, Math.max(corner - d.land, d.tips, 0.05))
				: block;
		const cut = d?.straight ? straightened(tracedCut, d.straight) : tracedCut;
		const whole = keep(within.subtract(cut));
		const held = d && d.tips > 0 ? withoutCrumbs(keep(keep(keep(whole.offset(-d.tips, 'Round', 2, 32)).offset(d.tips, 'Round', 2, 32)).intersect(whole)), MIN_ARM_MM2) : whole;
		if (held.area() < MIN_PIECE_MM2) throw new Error('Nothing is left to hold the tool. Make the box wider, or move it lower on the tool.');

		// Built with the box's middle at X = 0 and its bottom at Z = 0.
		const cx = (band.x0 + band.x1) / 2;
		const toLocal = (cs: CrossSection) => keep(cs.translate([-cx, -band.z0]));
		const [localBlock, localCut, localHeld] = [toLocal(block), toLocal(cut), toLocal(held)];
		const depth = armDepth(s);
		const c = d ? d.edge : look.chamfer;
		const face = keep(localBlock.offset(-c - 1, 'Round', 2, 32));
		const faces = [
			{ room: keep(keep(localCut.offset(-2, 'Round', 2, 32)).intersect(face)), y: 0 },
			{ room: d ? keep(localHeld.offset(-c - 2, 'Round', 2, 32)) : keep(face.subtract(keep(localCut.offset(c + 2, 'Round', 2, 32)))), y: -depth }
		];
		return { mount, block, held, localBlock, localCut, localHeld, faces, offset: [cx, band.z0] as Vec2 };
	}

	/**
	 * A shape drawn in straight runs: its outline's bends smaller than `eps` taken out. Each loop is
	 * thinned to the points that matter (none of the rest further than `eps` from the line between
	 * its neighbours), and each run between them moved out just far enough to take in whatever of
	 * the shape bulged past it. So it's never smaller than it was, and a side that was already
	 * straight stays where it is.
	 */
	function straightened(cs: CrossSection, eps: number): CrossSection {
		const loops = (cs.toPolygons() as Vec2[][]).flatMap((poly) => {
			const n = poly.length;
			const at = (i: number) => poly[((i % n) + n) % n];
			/** The points that matter from i to j (j left off), going round. */
			const thin = (i: number, j: number): number[] => {
				const [a, b] = [at(i), at(j)];
				const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
				const len = Math.hypot(ex, ez) || 1;
				let [far, where] = [0, -1];
				for (let m = i + 1; m < j; m++) {
					const dist = Math.abs((at(m)[0] - a[0]) * ez - (at(m)[1] - a[1]) * ex) / len;
					if (dist > far) [far, where] = [dist, m];
				}
				return far <= eps ? [i] : [...thin(i, where), ...thin(where, j)];
			};
			// Split at two points far apart, and thin each half.
			const far = (from: Vec2) => poly.reduce((best, p, i) => (Math.hypot(p[0] - from[0], p[1] - from[1]) > Math.hypot(poly[best][0] - from[0], poly[best][1] - from[1]) ? i : best), 0);
			const i = far(poly[0]);
			const j = far(poly[i]);
			const [lo, hi] = [Math.min(i, j), Math.max(i, j)];
			const kept = [...thin(lo, hi), ...thin(hi, lo + n)];
			if (kept.length < 3) return [];
			// Each run, moved out (the shape is on its left) to take in the points it passed over.
			const runs = kept.map((from, k) => {
				const to = k + 1 < kept.length ? kept[k + 1] : kept[0] + n;
				const [a, b] = [at(from), at(to)];
				const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
				const [nx, nz] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
				let out = 0;
				for (let m = from + 1; m < to; m++) out = Math.max(out, (at(m)[0] - a[0]) * nx + (at(m)[1] - a[1]) * nz);
				return { a: [a[0] + nx * out, a[1] + nz * out] as Vec2, b: [b[0] + nx * out, b[1] + nz * out] as Vec2 };
			});
			// Where one run meets the next: where their lines cross, unless that's far off (a sharp turn).
			const loop: Vec2[] = [];
			for (const [k, run] of runs.entries()) {
				const before = runs[(k + runs.length - 1) % runs.length];
				const [d1x, d1z, d2x, d2z] = [before.b[0] - before.a[0], before.b[1] - before.a[1], run.b[0] - run.a[0], run.b[1] - run.a[1]];
				const cross = d1x * d2z - d1z * d2x;
				const corner = at(kept[k]);
				let met: Vec2 | null = null;
				if (Math.abs(cross) > 1e-6 * Math.hypot(d1x, d1z) * Math.hypot(d2x, d2z)) {
					const t = ((run.a[0] - before.a[0]) * d2z - (run.a[1] - before.a[1]) * d2x) / cross;
					const p: Vec2 = [before.a[0] + t * d1x, before.a[1] + t * d1z];
					if (Math.hypot(p[0] - corner[0], p[1] - corner[1]) <= 3 * eps) met = p;
				}
				if (met) loop.push(met);
				else loop.push(before.b, run.a);
			}
			return [loop];
		});
		if (!loops.length) return cs;
		return keep(CrossSection.union([cs, keep(new CrossSection(loops, 'Positive'))]));
	}

	/** A shape less its pieces smaller than `least` (mm²): the bits a thin neck leaves behind when it's rounded away. */
	function withoutCrumbs(cs: CrossSection, least: number): CrossSection {
		const parts = cs.decompose().map(keep);
		const big = parts.filter((part) => part.area() >= least);
		return big.length === parts.length ? cs : keep(CrossSection.union(big));
	}

	/**
	 * Where a holder's label goes, among the faces of its pieces (each in its piece's own frame,
	 * `offset` from wall mm): where it was put (`at`, its middle in wall mm), on the face it fits
	 * nearest to that, as big as fits there; else on the first face with room, as near its middle.
	 */
	function placeLabel(label: NonNullable<ForkRequest['label']>, faces: { room: CrossSection; y: number; piece: number; offset: Vec2 }[]) {
		let best: { letters: NonNullable<ReturnType<typeof holderLetters>>; y: number; piece: number; offset: Vec2; d: number } | null = null;
		for (const { room, y, piece, offset } of faces) {
			const near: Vec2 | undefined = label.at && [label.at[0] - offset[0], label.at[1] - offset[1]];
			const letters = holderLetters(label, room, near);
			if (!letters) continue;
			if (!near) return { letters, y, piece, offset };
			const d = Math.hypot(letters.at[0] - near[0], letters.at[1] - near[1]);
			if (!best || d < best.d - 1e-6) best = { letters, y, piece, offset, d };
		}
		return best;
	}

	/**
	 * One piece of a holder for a traced tool, as it prints, from how it looks from the front
	 * (`shape`): a plate flat on the board (Y = its thickness) with the drop hooks behind it, and
	 * what holds the tool out from it past the tool, every front edge chamfered like a hook's tile.
	 * The label is cut into its face if it's this piece's.
	 */
	function forkPiece({ settings: s }: ForkRequest, shape: ReturnType<typeof forkShape>, placed: ReturnType<typeof placeLabel>) {
		const { mount, block, held, localBlock, localCut, localHeld, offset } = shape;
		const look = s.look;
		const [cx, z0] = offset;
		const t = look.plateThickness;
		const depth = armDepth(s);
		let solid: Manifold;
		if (look.defined) {
			// A plate on the board, and the arms out from it (run on into it), every front edge chamfered.
			const { edge } = look.defined;
			const arms = keep(outFromWall(localHeld, depth + 1, 1).subtract(rimChamfer(localHeld, edge, -depth)));
			const columns = mount.columns.map((x) => x - cx);
			const prongs = mount.pegZ === null ? [] : columns.map((x) => prong(x, mount.pegZ! - z0));
			solid = keep(Manifold.union([chamferedPlate(localBlock, t, edge), arms, ...columns.map((x) => dropHook(x, mount.hookZ - z0)), ...prongs]));
		} else {
			const c = look.chamfer;
			const body = keep(Manifold.hull([outFromWall(localBlock, t + depth - c, t), outFromWall(keep(localBlock.offset(-c, 'Round', 2, 32)), 0.01, -depth + 0.01)]));
			// The pocket, out of the front down to the back wall; its rim chamfered at 45°, as a drawer cutout's.
			const pocket = keep(Manifold.union([outFromWall(localCut, depth + 1, 0), rimChamfer(localCut, c, -depth)]));
			solid = keep(
				Manifold.union([
					keep(body.subtract(pocket)),
					...hooksAt(
						mount.columns.map((x) => x - cx),
						mount.hookZ - z0,
						t,
						mount.pegZ === null ? null : mount.pegZ - z0
					)
				])
			);
		}
		const engraved = placed ? engrave(solid, placed.letters, placed.y, offset) : null;
		if (engraved) solid = engraved.solid;
		// Seen from the front, in the wall frame as drawn: the block, and what of it holds the tool.
		return { mesh: meshOf(solid), profile: held.toPolygons() as Vec2[][], mount, plate: block.toPolygons() as Vec2[][], ...engraved?.label };
	}

	/**
	 * A holder's label cut into a face of its piece (at Y = `y`, the face's own depth), and the
	 * letters filling it for the preview, with how it looks from the front in wall mm.
	 */
	function engrave(solid: Manifold, letters: NonNullable<ReturnType<typeof holderLetters>>, y: number, [cx, z0]: Vec2) {
		const d = BIN_LABEL.depth;
		return {
			solid: keep(solid.subtract(outFromWall(letters.shape, d + 1, y + d))),
			label: {
				label: meshOf(outFromWall(letters.shape, d, y + d)),
				labelOutline: (letters.shape.toPolygons() as Vec2[][]).map((poly) => poly.map(([x, z]): Vec2 => [x + cx, z + z0])),
				labelAt: [letters.at[0] + cx, letters.at[1] + z0] as Vec2
			}
		};
	}

	/**
	 * A holder in the pegs style: two plain round pegs the tool rests on, one each side of its
	 * handle. Each starts in the plate and rises as it comes out, so the tool settles back against
	 * the board; it runs past the tool, and its end is rounded off by the chamfer, with nothing
	 * there in the way of hanging the tool up or taking it down. A peg's place is its end, just
	 * under the tool. Built like a fitted piece, round the box about the pegs: its middle at X = 0,
	 * its bottom at Z = 0. Nothing of a peg comes closer to the tool than the clearance.
	 */
	function pegsPiece({ outline, pegs, boxes, settings: s, label: wanted }: ForkRequest) {
		if (!pegs?.length) throw new Error('Place the pegs under the tool first.');
		const look = s.look;
		const { band, mount } = pegsMount(pegs, s.thickness, boxes[0]);
		const cx = (band.x0 + band.x1) / 2;
		const toLocal = (cs: CrossSection) => keep(cs.translate([-cx, -band.z0]));
		const traced = keep(new CrossSection(outline, 'EvenOdd'));
		const tool = toLocal(keep(traced.offset(s.clearance, 'Round', 2, 32)));
		const r = PEG.diameter / 2;
		const rise = pegRise(s.thickness);
		const circle = (x: number, z: number) => keep(keep(CrossSection.circle(r, 64)).translate([x - cx, z - band.z0]));
		// Seen from the front, each peg runs from its start at the plate up to its end.
		const fronts = keep(CrossSection.union(pegs.map(([x, z]) => keep(CrossSection.hull([circle(x, z - rise), circle(x, z)])))));
		const local = (z: number) => z - band.z0;

		// The plate, as a fitted piece's, round the pegs and the hooks.
		const [px0, px1] = [mount.x0 - cx, mount.x1 - cx];
		const corner = Math.max(0.05, Math.min(look.outside, (px1 - px0) / 2 - 0.1, mount.height / 2 - 0.1));
		const plateCs = roundRect((px0 + px1) / 2, mount.height / 2, px1 - px0, mount.height, corner);
		const back = (cs: CrossSection) => (cs.toPolygons() as Vec2[][]).map((poly) => poly.map(([x, z]): Vec2 => [x + cx, z + band.z0]));

		// Each peg from inside the plate to past the tool, along its slope, its end chamfered.
		const a = (PEG.angle * Math.PI) / 180;
		const run = (s.thickness + PEG.past + PEG.root) / Math.cos(a);
		const c = Math.min(look.chamfer, r / 2);
		const along = (x: number, zEnd: number, from: number, length: number, r0: number, r1: number) => {
			const [y, z] = [PEG.root - from * Math.cos(a), zEnd - rise + from * Math.sin(a)];
			return keep(keep(keep(Manifold.cylinder(length, r0, r1, 64)).rotate([90 - PEG.angle, 0, 0])).translate([x - cx, y, z - band.z0]));
		};
		const rods = pegs.flatMap(([x, z]) => [along(x, z, 0, run - c, r, r), along(x, z, run - c, c, r, r - c)]);
		const clear = keep(keep(Manifold.union(rods)).subtract(outFromWall(tool, s.thickness + 1, 1)));
		if (clear.isEmpty()) throw new Error('The pegs are inside the tool. Drag them out from under it.');
		const t = look.plateThickness;
		let solid = keep(
			Manifold.union([
				clear,
				chamferedPlate(plateCs, t, look.chamfer),
				...hooksAt(
					mount.columns.map((x) => x - cx),
					local(mount.hookZ),
					t,
					mount.pegZ === null ? null : local(mount.pegZ)
				)
			])
		);
		// The label, on the plate behind the tool, clear of the pegs.
		const room = keep(keep(plateCs.offset(-look.chamfer, 'Round', 2, 32)).subtract(keep(fronts.offset(1, 'Round', 2, 32))));
		const placed = wanted ? placeLabel(wanted, [{ room, y: 0, piece: 0, offset: [cx, band.z0] }]) : null;
		const engraved = placed ? engrave(solid, placed.letters, 0, [cx, band.z0]) : null;
		if (engraved) solid = engraved.solid;
		return { mesh: meshOf(solid), profile: back(fronts), mount, plate: back(plateCs), ...engraved?.label };
	}

	/**
	 * A 45° chamfer flaring out from an outline in the wall plane, `size` deep into a face at
	 * Y = `face` (and on out a little, to cut clean through it), as a drawer cutout's rim: the
	 * outline swept with a cone, its point at the chamfer's foot. Each edge's share is the hull
	 * of the cones at its two ends, so neighbours share a whole cone where they meet and merge
	 * cleanly. Inside the outline is the pocket's to cut.
	 */
	function rimChamfer(cs: CrossSection, size: number, face: number): Manifold {
		const SIDES = 24;
		// Built with z out of the face (the foot at z = 0, the face at z = size), then laid as outFromWall lays an extrusion.
		const cone = ([x, y]: Vec2): [number, number, number][] => {
			const pts: [number, number, number][] = [[x, y, 0]];
			for (let k = 0; k < SIDES; k++) {
				const a = (k / SIDES) * 2 * Math.PI;
				const [px, py] = [x + Math.cos(a) * size, y + Math.sin(a) * size];
				pts.push([px, py, size], [px, py, size + 1]);
			}
			return pts;
		};
		const pieces: Manifold[] = [];
		// Straight edges, each costing the chamfer a piece: fewer of them where the outline barely bends.
		for (const poly of keep(cs.simplify(0.05)).toPolygons() as Vec2[][]) {
			const n = poly.length;
			for (let i = 0; i < n; i++) pieces.push(keep(Manifold.hull([...cone(poly[i]), ...cone(poly[(i + 1) % n])])));
		}
		return keep(keep(keep(Manifold.union(pieces)).rotate([90, 0, 0])).translate([0, face + size, 0]));
	}

	/**
	 * A back plate `t` thick against the board (Y 0..t), its front edges chamfered `c` at 45°.
	 * The plate is a rounded rectangle, so it's convex: the hull of it full size behind the
	 * chamfer and drawn in by `c` on its front face.
	 */
	function chamferedPlate(plateCs: CrossSection, t: number, c: number): Manifold {
		if (c <= 0) return outFromWall(plateCs, t, t);
		return keep(Manifold.hull([outFromWall(plateCs, t - c, t), outFromWall(keep(plateCs.offset(-c, 'Round', 2, 32)), 0.01, 0.01)]));
	}

	/**
	 * A bin hung on the board, moulded in one piece: a block with soft corners all round (seen from
	 * the front and from above), hollowed out, its back wall the thick one the hooks come off, its
	 * sides sloping down to a lower front so it's easy to reach into. Built like a fork's piece: its
	 * middle at X = 0, its bottom at Z = 0, its back on the board at Y = the plate's thickness,
	 * sticking out towards −Y.
	 */
	const rect = (x0: number, x1: number, y0: number, y1: number) => keep(keep(CrossSection.square([Math.max(x1 - x0, 0.01), Math.max(y1 - y0, 0.01)])).translate([x0, y0]));
	const block = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => box(x0, y0, z0, x1 - x0, y1 - y0, z1 - z0);
	/** A rectangle from corner to corner, its corners rounded to r, as far as it allows. */
	function cornered(x0: number, x1: number, y0: number, y1: number, r: number): CrossSection {
		const rr = Math.min(r, (x1 - x0) / 2 - 0.01, (y1 - y0) / 2 - 0.01);
		if (rr < 0.02) return rect(x0, x1, y0, y1);
		return keep(rect(x0 + rr, x1 - rr, y0 + rr, y1 - rr).offset(rr, 'Round', 2, 32));
	}
	/** A shape drawn from the side (y, z), pushed along X from x0 to x1. */
	const alongX = (side: Vec2[], x0: number, x1: number) => keep(keep(keep(Manifold.extrude(keep(new CrossSection([side], 'Positive')), x1 - x0)).rotate([90, 0, 90])).translate([x0, 0, 0]));

	/**
	 * A swing hook (see SWING) behind a back that's on the board at Y = the plate thickness: in the
	 * slot whose bottom edge is at z = `slot`, centred on x = `cx`. Where it leaves the back it
	 * fills the slot's height, and its tab stands up behind the board past the slot's top edge.
	 * `hinge`: its underside an arc about the slot's top front edge, rather than rising at 45°.
	 */
	function swingHook(cx: number, slot: number, { hinge = false } = {}): Manifold {
		const { width, height, room, tab, up, crown, flat } = SWING;
		const face = HOUSE_LOOK.plateThickness;
		const z0 = slot + (SKADIS.slotHeight - height) / 2;
		const z1 = z0 + height;
		const end = face + SKADIS.boardThickness + room + tab;
		const pivot = slot + SKADIS.slotHeight;
		const radius = pivot - z0;
		// Its underside, `u` behind the board's face.
		const under = (u: number) => (hinge ? pivot - Math.sqrt(radius * radius - u * u) : z0 + u);
		// A stadium across the hook, from z = `from` up to its top.
		const stadium = (from: number) => {
			const r = Math.min(width / 2, (z1 - from) / 2) - 0.01;
			return keep(rect(cx - width / 2 + r, cx + width / 2 - r, from + r, z1 - r).offset(r, 'Round', 2, 32));
		};
		const steps = hinge ? 8 : 1;
		const slabs = Array.from({ length: steps + 1 }, (_, i) => {
			const u = ((end - face) * i) / steps;
			// The first runs on into the back.
			return outFromWall(stadium(under(u)), i ? 0.01 : 1, face + u);
		});
		const arm = slabs.slice(1).map((slab, i) => keep(Manifold.hull([slabs[i], slab])));
		const top = pivot + up;
		// The tab, standing on the arm behind the board, seen from the front.
		const [x0, x1, chamfer] = [cx - width / 2, cx + width / 2, (width - flat) / 2];
		const seen = hinge
			? keep(new CrossSection([[[x0, z1 - 3], [x1, z1 - 3], [x1, top - chamfer], [x1 - chamfer, top], [x0 + chamfer, top], [x0, top - chamfer]]], 'Positive'))
			: cornered(x0, x1, z1 - 3, top, crown);
		return keep(Manifold.union([...arm, outFromWall(seen, tab, end)]));
	}

	/** A stadium `width` across, centred on x = `cx`, from z0 up to z1: round-ended, as a slot is (flatter where it's lower than it's wide). */
	const slotShape = (cx: number, width: number, z0: number, z1: number) => {
		const r = Math.min(width / 2, (z1 - z0) / 2) - 0.01;
		return keep(rect(cx - width / 2 + r, cx + width / 2 - r, z0 + r, z1 - r).offset(r, 'Round', 2, 32));
	};

	/**
	 * A drop hook (see DROP) behind a back that's on the board at Y = the plate thickness, centred
	 * on x = `cx`: its arm resting on the bottom edge of its slot, at z = `slot`, and its tab down
	 * behind the board from the arm's end.
	 */
	function dropHook(cx: number, slot: number): Manifold {
		const { width, arm, drop, room, tab, lead } = DROP;
		const face = HOUSE_LOOK.plateThickness;
		const end = face + SKADIS.boardThickness + room + tab;
		// The arm runs on into the back.
		const through = outFromWall(slotShape(cx, width, slot, slot + arm), end - face + 1, end);
		const down = outFromWall(slotShape(cx, width, slot - drop, slot + arm), tab, end);
		// The tab's bottom edge, on the board's side, cut off at 45°.
		const [y, z] = [end - tab, slot - drop];
		const eased = alongX([[y - 0.01, z - 0.01], [y + lead, z - 0.01], [y - 0.01, z + lead]], cx - width, cx + width);
		return keep(Manifold.union([through, keep(down.subtract(eased))]));
	}

	/** A bin's prong (see DROP): into the slot whose bottom edge is at z = `slot`, centred on x = `cx`, its underside rising at 45° from the bin's back. */
	function prong(cx: number, slot: number): Manifold {
		const { width, arm, prong: p } = DROP;
		const face = HOUSE_LOOK.plateThickness;
		// The first runs on into the back.
		const slabs = [0, p.deep].map((u, i) => outFromWall(slotShape(cx, width, slot + u, slot + arm), i ? 0.01 : 1, face + u));
		return keep(Manifold.hull(slabs));
	}

	/**
	 * A back's face against the board, above its hooks' slot (whose bottom edge is at z = `slot`),
	 * cut away up to its `top`: the holder turns about the slot's top edge as it swings in, and
	 * what's above that edge would turn into the board.
	 */
	function swingRelief(x0: number, x1: number, slot: number, top: number): Manifold {
		const face = HOUSE_LOOK.plateThickness;
		const from = slot + SKADIS.slotHeight - SWING.swing.more;
		const deep = (top - from) * Math.tan((SWING.swing.angle * Math.PI) / 180);
		return alongX([[face + 0.01, from], [face + 0.01, top + 0.01], [face - deep, top + 0.01]], x0, x1);
	}

	/**
	 * A bin hung on the board, in one piece (see PegBin): a thin-walled box drawn like a drawer's
	 * bins, its top level along the board then stepping down at 45° to a lower front, so it's easy
	 * to reach into; a band thickens the top of its back, where its hooks come off. Built
	 * like a fork's piece: its middle at X = 0, its bottom at Z = 0, its back on the board at Y =
	 * the plate's thickness, sticking out towards −Y.
	 */
	function pegBin(bin: PegBin): ForkPiece[] {
		try {
			const { width: w } = bin;
			// The label, engraved into the front's outside face (it faces you as it hangs).
			const letters = binLetters(bin);
			const { solid: body, hooks, front } = binBody(bin, !!letters);
			let solid = body;
			let label: MeshData | undefined;
			if (letters) {
				const depth = BIN_LABEL.depth;
				solid = keep(solid.subtract(outFromWall(letters, depth + 1, front + depth)));
				label = meshOf(outFromWall(letters, depth, front + depth));
			}
			const outline = binFront(bin);
			const mount: Mount = { x0: -w / 2, x1: w / 2, height: bin.height, columns: hooks.columns, hookZ: hooks.hookZ, pegZ: hooks.pegZ };
			return [{ ok: true, mesh: meshOf(solid), profile: outline, mount, plate: outline, ...(label && { label }) }];
		} catch (err) {
			return [{ ok: false, error: err instanceof Error ? err.message : String(err) }];
		} finally {
			release();
		}
	}

	/**
	 * A bin's solid, unlabelled, with its hooks and where its front face is (Y). `labelled`: its
	 * front wall thick enough to leave a wall behind a label's letters.
	 */
	function binBody(bin: PegBin, labelled = false): { solid: Manifold; hooks: HookLayout; front: number } {
		const { width: w, depth: d, height: h } = bin;
		const { wall, floor, radius: corner, foot: round, step, level, band, labelWall } = PEG_BIN;
		const t = HOUSE_LOOK.plateThickness;
		const [x0, x1, front] = [-w / 2, w / 2, t - d];
		// Seen from above, `inset` in from its outside (`ahead` at its front): all four corners rounded alike.
		const plan = (inset: number, ahead = inset) => cornered(x0 + inset, x1 - inset, front + ahead, t - inset, Math.max(corner - inset, 0.5));
		// Its bottom edge, rounded all the way round: the plan drawn in at each height as a quarter circle does.
		const RINGS = 24;
		const rings = Array.from({ length: RINGS + 1 }, (_, i) => {
			const z = (round * i) / RINGS;
			return keep(keep(Manifold.extrude(plan(round - Math.sqrt(round * round - (round - z) ** 2)), 0.01)).translate([0, 0, z]));
		});
		const foot = keep(Manifold.hull(rings));
		const outer = keep(Manifold.union([foot, keep(keep(Manifold.extrude(plan(0), h - round)).translate([0, 0, round]))]));
		const hollow = keep(keep(Manifold.extrude(plan(wall, labelled ? labelWall : wall), h + 2)).translate([0, 0, floor]));
		// Its top, seen from the side (y, z): level from the board, a 45° step, then its front.
		const low = binFrontHeight(bin);
		const [stepAt, stepEnd] = [t - level, t - level - (h - low)];
		// The step's two corners are rounded, as far as its length leaves room.
		const turn = Math.tan(Math.PI / 8);
		const r = Math.min(step, ((h - low) * Math.SQRT2) / (2 * turn) - 0.01);
		const arc = (cy: number, cz: number, from: number, to: number): Vec2[] =>
			Array.from({ length: 13 }, (_, i) => {
				const a = ((from + ((to - from) * i) / 12) * Math.PI) / 180;
				return [cy + r * Math.cos(a), cz + r * Math.sin(a)];
			});
		const over = (gap: number): Vec2[] => [
			...(r > 0.2 ? arc(stepAt + r * turn, h - gap - r, 135, 90) : ([[stepAt, h - gap]] as Vec2[])),
			[t + 1, h - gap],
			[t + 1, h + 2],
			[front - 1, h + 2],
			[front - 1, low - gap],
			...(r > 0.2 ? arc(stepEnd - r * turn, low - gap + r, 270, 315) : ([[stepEnd, low - gap]] as Vec2[]))
		];
		const topCut = alongX(over(0), x0 - 1, x1 + 1);
		// The band along the top of its back, inside: its underside at 45°.
		const [bandFront, bandUnder] = [t - wall - band.thickness, h - band.height];
		const bandSolid = alongX([[t - wall + 0.01, bandUnder - band.thickness], [t - wall + 0.01, h], [bandFront, h], [bandFront, bandUnder]], x0 + wall - 0.01, x1 - wall + 0.01);

		const hooks = binHooks(bin);
		if (!hooks) throw new Error('The bin is too small for a Skådis hook.');
		const slot = hooks.hookZ;
		let shell = keep(keep(keep(outer.subtract(hollow)).subtract(topCut)).add(bandSolid));

		// Dividers, front to back: walls across the hollow (into its walls and floor, so they're one
		// with them), their tops following its top the whole way, a little below it.
		const xs = binDividers(bin);
		if (xs.length) {
			const { divider, dividerDrop: gap } = PEG_BIN;
			const slabs = xs.map((x) => block(x - divider / 2, x + divider / 2, front - 1, t + 1, -1, h + 2));
			// The hollow, grown a little into its walls and floor.
			const room = keep(keep(Manifold.extrude(plan(wall - 0.3), h + 2)).translate([0, 0, floor - 0.3]));
			const walls = keep(keep(keep(Manifold.union(slabs)).intersect(room)).subtract(alongX(over(gap), x0 - 1, x1 + 1)));
			shell = keep(Manifold.union([shell, walls]));
		}

		// Clipped, it swings on (the top of its back is left square: the slack its hooks have in their
		// slots lets it); with no clip it drops on, its hooks' tabs down and two prongs a row lower.
		const cuts: Manifold[] = [];
		const added: Manifold[] = bin.clip ? hooks.columns.map((cx) => swingHook(cx, slot)) : [...hooks.columns.map((cx) => dropHook(cx, slot)), ...binProngs(bin).map((cx) => prong(cx, hooks.pegZ!))];
		if (bin.clip) {
			const clip = binClip(bin);
			cuts.push(clip.cut, keep(clip.cut.mirror([1, 0, 0])));
			added.push(clip.tab, keep(clip.tab.mirror([1, 0, 0])));
		}
		const solid = keep(Manifold.union([cuts.length ? keep(shell.subtract(keep(Manifold.union(cuts)))) : shell, ...added]));
		return { solid, hooks, front };
	}

	/**
	 * A bin's clip (see BIN_CLIP), for its right side (its left is this mirrored): what's cut out of
	 * the bin (the slits round the tab, and the room its end has in the back wall to be pinched
	 * in), and the tab with its grip, its tooth and the pins that hold it as it prints. The bin's
	 * sides are in line with the teeth's slots (see fitClip).
	 */
	function binClip(bin: PegBin): { cut: Manifold; tab: Manifold } {
		const { tab, tooth, below } = BIN_CLIP;
		const { wall, floor, radius: corner } = PEG_BIN;
		const t = HOUSE_LOOK.plateThickness;
		const xo = bin.width / 2;
		const { z: z0, top: z1 } = clipTooth(bin.height);
		const low = z0 - tab.slit;
		if (low < floor + below) throw new Error(`The bin is too short for its tabs: make it ${Math.ceil((bin.height + floor + below - low) / 5) * 5} mm tall.`);
		const root = t - tab.length;
		// The wall round the tab, from its root back through the bin's corner.
		const window = block(xo - wall - 0.01, xo + 1, root, t + 0.01, low, z1 + tab.slit);
		// The room its end has in the back wall: as far in as the tooth can go in its slot, and a little.
		const travel = SKADIS.slotWidth - tooth.side - tooth.width;
		const inner = xo - tab.thickness - travel - tooth.room;
		const gap = block(inner, xo + 1, t - wall - 0.01, t + 0.01, low, z1 + tab.slit);
		// The bin's corner is rounded inside too: beside the tab that's cleared, so the tab is free of it.
		const beside = block(xo - corner - 0.01, xo - wall + 0.01, t - corner - 0.01, t - wall + 0.01, low, z1 + tab.slit);
		// The tab: the wall itself, thickened inwards (that part rising at 45° underneath), run on into the wall at its root.
		const more = tab.thickness - wall;
		const section = keep(new CrossSection([[[xo, z0], [xo, z1], [xo - tab.thickness, z1], [xo - tab.thickness, z0 + more], [xo - wall, z0]]], 'Positive'));
		const bar = outFromWall(section, tab.length + 1, t);
		const { grip } = tab;
		const grooves = Array.from({ length: grip.count }, (_, i) => {
			const y = t - 3 - i * grip.pitch;
			return block(xo - grip.depth, xo + 1, y - grip.width / 2, y + grip.width / 2, z0 + 1.5, z1 - 1.5);
		});
		// The tooth: straight back off the tab's end, through the board. Its barb's face leans back towards
		// its root (a hook), so a pull on the bin draws the barb further out behind the board, not off it.
		const xi = xo - tooth.width;
		const at = t + SKADIS.boardThickness + tooth.reach;
		const tip = at + 0.4 + tooth.lead;
		const toothPlan = keep(new CrossSection([[[xi, t - 1], [xo, t - 1], [xo, at + tooth.hook], [xo + tooth.barb, at], [xo + tooth.barb, at + 0.4], [xo - 0.6, tip], [xi, tip]]], 'Positive'));
		const toothSolid = keep(keep(Manifold.extrude(toothPlan, z1 - z0)).translate([0, 0, z0]));
		// The pins that hold it as it prints: one under it, one over it, just ahead of the bin's rounded corner.
		const [px, py] = [xo - wall / 2, t - corner - 0.3 - tab.pin / 2];
		const pin = (from: number, to: number) => block(px - tab.pin / 2, px + tab.pin / 2, py - tab.pin / 2, py + tab.pin / 2, from, to);
		const pins = [pin(low - 0.1, z0 + 0.1), pin(z1 - 0.1, z1 + tab.slit + 0.1)];
		return { cut: keep(Manifold.union([window, gap, beside])), tab: keep(Manifold.union([keep(bar.subtract(keep(Manifold.union(grooves)))), toothSolid, ...pins])) };
	}

	/**
	 * A bin's label as flat outlines on its front (wall mm, seen from the front): the icon, then the
	 * name, in a row centred across the front, shrunk to fit a small one (down to the smallest size
	 * that still prints). Null when there's nothing to engrave.
	 */
	function binLetters(bin: PegBin): CrossSection | null {
		const name = fonts.length ? (bin.label?.trim() ?? '') : '';
		const icon = binIcon(bin.icon);
		if (!name && !icon) return null;
		const { cap } = binLabelRow({ ...bin, label: name }, !!icon, (n, c) => textOutline(fonts, n, c).width);
		const row = labelRow(name, icon, cap);
		const at = binLabelCentre(bin, row);
		return drawRow(row, icon, at.x, at.y);
	}

	/**
	 * A holder's label on a face of one of its pieces (`front`, the face seen from the front, in the
	 * piece's own frame): as big as fits, down to the smallest size that still prints, as near the
	 * face's middle as it fits at that size (or as near `near`), how big that is, and its middle.
	 * Null when there's no label, or no room for it.
	 */
	function holderLetters(label: NonNullable<ForkRequest['label']>, front: CrossSection, near?: Vec2): { shape: CrossSection; cap: number; at: Vec2 } | null {
		const name = fonts.length ? (label.name?.trim() ?? '') : '';
		const icon = binIcon(label.icon);
		if (!name && !icon) return null;
		const polys = front.toPolygons() as Vec2[][];
		const { margin, capHeight } = PEG_BIN.label;
		// As near the middle of the face as it fits.
		const { min, max } = front.bounds();
		const centre: Vec2 = near ?? [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
		for (let cap = capHeight; cap >= BIN_LABEL.minCap - 1e-9; cap -= 0.5) {
			const row = labelRow(name, icon, cap);
			const spot = labelSpot(polys, row.width + 2 * margin, row.height + margin, centre);
			if (spot) return { shape: drawRow(row, icon, spot[0], spot[1]), cap, at: spot };
		}
		return null;
	}

	/** A label's row at a letter height: the icon, then the name, and the size of the two. */
	function labelRow(name: string, icon: BinIconDef | undefined, cap: number) {
		const { iconScale, iconGap, iconAlone, capHeight: drawerCap } = BIN_LABEL;
		const text = name ? textOutline(fonts, name, cap) : null;
		const iconSize = icon ? (name ? cap * iconScale : (iconAlone * cap) / drawerCap) : 0;
		const width = (text?.width ?? 0) + iconSize + (text && icon ? iconGap : 0);
		return { cap, text, iconSize, width, height: Math.max(text ? cap : 0, iconSize) };
	}

	/** A label's row as flat outlines, centred on (x, mid), everything on its middle line. */
	function drawRow(row: ReturnType<typeof labelRow>, icon: BinIconDef | undefined, cx: number, mid: number): CrossSection {
		const parts: CrossSection[] = [];
		let x = cx - row.width / 2;
		if (icon) {
			const stroke = Math.max((row.iconSize * BIN_LABEL.iconStroke) / 24, BIN_LABEL.iconMinStroke);
			parts.push(keep(keep(new CrossSection(iconOutline(icon.d, row.iconSize, stroke), 'NonZero')).translate([x, mid - row.iconSize / 2])));
			x += row.iconSize + (row.text ? BIN_LABEL.iconGap : 0);
		}
		if (row.text) parts.push(keep(keep(new CrossSection(row.text.polys, 'NonZero')).translate([x, mid - row.cap / 2])));
		return parts.length === 1 ? parts[0] : keep(CrossSection.union(parts));
	}

	/**
	 * A tool rack in one piece (see ToolRack): a straight bar with a slot for each tool, open to the
	 * front, a cup round each slot's end, and a low back hanging down from it on hinge hooks. Built
	 * like the others, as it hangs: its middle at X = 0, its bottom at Z = 0, its back on the board.
	 */
	function toolRack(rack: ToolRack): ForkPiece[] {
		try {
			const { holes, width, depth } = rackLayout(rack);
			const { cup, bar, back, corner, mouth, plateHeight: top } = TOOL_RACK;
			const t = HOUSE_LOOK.plateThickness;
			const [x0, x1] = [-width / 2, width / 2];
			const front = t - depth;
			const hooks = rackHooks(rack);
			if (!hooks) throw new Error('The rack is too small for a Skådis hook.');
			const circle = (x: number, y: number, r: number) => keep(keep(CrossSection.circle(r, 64)).translate([x, y]));
			// Seen from above (x, y): its front corners rounded, square at the board.
			const plan = keep(cornered(x0, x1, front, t + 2 * corner, corner).intersect(rect(x0, x1, front, t)));
			const slots = keep(
				CrossSection.union(
					holes.flatMap(({ x, y, d }) => [
						circle(x, t + y, d / 2),
						rect(x - d / 2, x + d / 2, front - 1, t + y),
						// The mouth, opened out a little.
						keep(new CrossSection([[[x - d / 2 - mouth, front - 0.01], [x + d / 2 + mouth, front - 0.01], [x + d / 2, front + mouth], [x - d / 2, front + mouth]]], 'Positive'))
					])
				)
			);
			const cups = holes.map(({ x, y, d }) => keep(keep(Manifold.cylinder(cup + 0.01, d / 2, d / 2 + cup + 0.01, 48)).translate([x, t + y, top - cup])));
			const shelf = keep(keep(keep(Manifold.extrude(keep(plan.subtract(slots)), bar)).translate([0, 0, top - bar])).subtract(keep(Manifold.union(cups))));
			const outline = rackFront(rack);
			const body = keep(keep(Manifold.union([shelf, outFromWall(keep(new CrossSection(outline, 'EvenOdd')), back, t)])).subtract(swingRelief(x0 - 1, x1 + 1, hooks.hookZ, top)));
			const solid = keep(Manifold.union([body, ...hooks.columns.map((cx) => swingHook(cx, hooks.hookZ, { hinge: true }))]));
			const mount: Mount = { x0, x1, height: top, columns: hooks.columns, hookZ: hooks.hookZ, pegZ: hooks.pegZ };
			return [{ ok: true, mesh: meshOf(solid), profile: outline, mount, plate: outline }];
		} catch (err) {
			return [{ ok: false, error: err instanceof Error ? err.message : String(err) }];
		} finally {
			release();
		}
	}

	/**
	 * A single hook (see hanger.ts): the peg laid out from the board's face (see TILE), and behind
	 * it the twist lock: the neck
	 * through the slot, a rounded square, and the tongue behind the board, lying across the slot as
	 * it hangs; on the foot's back, the two lines that take up the play once it's turned. Built like the others: its middle at X = 0, its bottom at Z = 0, the board's face
	 * at Y = the plate thickness.
	 */
	function hanger(h: Hanger): ForkPiece[] {
		try {
			const face = HOUSE_LOOK.plateThickness;
			const axis = hangerAxis();
			const peg = squarePeg(h.reach, axis);
			const { neck: n, neckRound, tongue: tg, grip } = HANGER;
			const depth = lockDepths(face);
			// Seen from the front (x, z), pushed back into the board.
			const back = (shape: Vec2[], [y0, y1]: readonly [number, number]) => outFromWall(keep(new CrossSection([shape.map(([x, z]): Vec2 => [x, z + axis])], 'EvenOdd')), y1 - y0, y1);
			const neck = back(roundedRect(n, n, neckRound), depth.neck);
			const tongue = back(roundedRect(tg.length, tg.height, tg.round), depth.tongue);
			// The lines on the foot's back, either side of the neck, along the tongue: thin tops, their sides sloped out to the foot.
			const line = (grow: number, x: number) => roundedRect(grip.length + 2 * grow, grip.width + 2 * grow, grip.width / 2 + grow).map(([px, pz]): Vec2 => [px + x, pz]);
			const lines = [-grip.out, grip.out].map((x) => keep(Manifold.hull([back(line(grip.slope, x), [face - 0.2, face]), back(line(0, x), [face + grip.high - 0.01, face + grip.high])])));
			const solid = keep(Manifold.union([peg, neck, tongue, ...lines]));
			const outline = hangerFront();
			const r = hangerEnd() / 2;
			const { columns, hookZ } = hangerHooks();
			const mount: Mount = { x0: -r, x1: r, height: 2 * r, columns, hookZ, pegZ: null };
			return [{ ok: true, mesh: meshOf(solid), profile: outline, mount, plate: outline }];
		} catch (err) {
			return [{ ok: false, error: err instanceof Error ? err.message : String(err) }];
		} finally {
			release();
		}
	}

	/** A hook's peg (see TILE), its axis at x = 0, z = `axis`, out from the board's face. */
	function squarePeg(reach: number, axis: number): Manifold {
		const { stem, end, disc, flare, foot, land, corner, edge } = TILE;
		const face = HOUSE_LOOK.plateThickness;
		const out = Math.max(reach, TILE_REACH);
		// A rounded square `a` across, `u` out from the board's face, its corners rounded to r.
		const at = (a: number, u: number, r: number) => outFromWall(cornered(-a / 2, a / 2, axis - a / 2, axis + a / 2, r), 0.01, face - u + 0.01);
		const back = out - disc;
		const stations: [number, number][] = [
			[foot, 0],
			[foot, land],
			[stem, land + (foot - stem) / 2],
			// The flare: a quarter circle from the stem out to the tile's back.
			...Array.from({ length: 13 }, (_, i): [number, number] => {
				const a = (i / 12) * (Math.PI / 2);
				return [stem + 2 * flare * (1 - Math.cos(a)), back - flare * (1 - Math.sin(a))];
			})
		];
		const slabs = stations.map(([a, u]) => at(a, u, corner + (a - stem) / 2));
		const post = slabs.slice(1).map((slab, i) => keep(Manifold.hull([slabs[i], slab])));
		// The tile: a drawer bin's corners, its front edge chamfered.
		const tile = [keep(Manifold.hull([at(end, back, corner), at(end, out - edge, corner)])), keep(Manifold.hull([at(end, out - edge, corner), at(end - 2 * edge, out, corner)]))];
		return keep(Manifold.union([...post, ...tile]));
	}

	/**
	 * A traced tool's outline calmed into a smooth, rounded silhouette, for showing the space it
	 * takes: its small notches and gaps filled (grown by `close`, then shrunk back), its small bumps
	 * rounded off (shrunk by `open`, then grown back), then stood off it by `grow`. Wall mm.
	 */
	function calmOutline(outline: Vec2[][], { close = 8, open = 5, grow = 3 } = {}): Vec2[][] {
		try {
			const tool = keep(new CrossSection(outline, 'EvenOdd'));
			const closed = keep(keep(tool.offset(close, 'Round', 2, 48)).offset(-close, 'Round', 2, 48));
			const opened = keep(keep(closed.offset(-open, 'Round', 2, 48)).offset(open, 'Round', 2, 48));
			// A thin tool can open away to nothing: keep the closed shape then.
			const calm = opened.isEmpty() ? closed : opened;
			return keep(keep(calm.offset(grow, 'Round', 2, 48)).simplify(0.05)).toPolygons() as Vec2[][];
		} finally {
			release();
		}
	}

	return { calmOutline, fork, hanger, pegBin, toolRack };
}

import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
import { parse } from 'opentype.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createBin, createCutout, createOutlineCutout } from '../gridfinity/factory';
import { BIN_RADIUS, CUTOUT_CHAMFER, GRIP, MAGNET, TOP_CHAMFER } from '../gridfinity/spec';
import { creaseLines, toGeometry } from '../components/preview/toGeometry';
import { createBuilder, type MeshData } from './build';

let builder: ReturnType<typeof createBuilder>;
let wasm: Awaited<ReturnType<typeof Module>>;

beforeAll(async () => {
	wasm = await Module();
	wasm.setup();
	builder = createBuilder(wasm);
});

function bounds({ positions }: MeshData) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < positions.length; i += 3) {
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], positions[i + k]);
			max[k] = Math.max(max[k], positions[i + k]);
		}
	}
	return { min, max, size: max.map((v, k) => v - min[k]) };
}

/**
 * Edges not matched by exactly one edge running the other way: a hole, or a triangle facing
 * the wrong way (which the preview shows as a dark notch). A closed, consistent mesh has none.
 */
function tornEdges({ indices }: MeshData) {
	const count = new Map<string, number>();
	for (let t = 0; t < indices.length; t += 3)
		for (let e = 0; e < 3; e++) {
			const key = indices[t + e] + ',' + indices[t + ((e + 1) % 3)];
			count.set(key, (count.get(key) ?? 0) + 1);
		}
	let torn = 0;
	for (const [key, n] of count) {
		const [a, b] = key.split(',');
		if (n !== 1 || count.get(b + ',' + a) !== 1) torn++;
	}
	return torn;
}

/**
 * Long diagonal outline lines on a bin's flat top, outside the middle where its label is: the
 * stray kind left by sliver or flipped triangles, which the preview would draw.
 */
function strayLines(mesh: MeshData, top: number) {
	const p = creaseLines(toGeometry(mesh), 25).getAttribute('position').array;
	let n = 0;
	for (let i = 0; i < p.length; i += 6) {
		const [x1, y1, z1, x2, y2, z2] = [p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]];
		if (Math.abs(z1 - top) > 0.01 || Math.abs(z2 - top) > 0.01 || (Math.abs(x1) < 20 && Math.abs(x2) < 20)) continue;
		if (Math.hypot(x2 - x1, y2 - y1) > 2 && Math.abs(x2 - x1) > 0.3 && Math.abs(y2 - y1) > 0.3) n++;
	}
	return n;
}

describe('bin geometry', () => {
	it('builds a 2×1 bin at the right size', () => {
		const mesh = builder.bin(createBin({ x: 0, y: 0, w: 2, d: 1 }, 3));
		const b = bounds(mesh);
		expect(mesh.indices.length).toBeGreaterThan(0);
		expect(b.size[0]).toBeCloseTo(83.5, 1);
		expect(b.size[1]).toBeCloseTo(41.5, 1);
		// 3 units of 7 mm: new bins are flat-topped.
		expect(b.size[2]).toBeCloseTo(21, 1);
		expect(b.min[2]).toBeCloseTo(0, 3);
	});

	it('chamfers the top edge of a solid insert without a lip', () => {
		const mesh = builder.bin({ ...createBin({ x: 0, y: 0, w: 1, d: 1 }, 3), style: 'solid', lip: false });
		const b = bounds(mesh);
		expect(b.size[2]).toBeCloseTo(21, 1);
		// The widest point on the top face is the chamfer's width in from the sides.
		let topHalfWidth = 0;
		for (let i = 0; i < mesh.positions.length; i += 3) {
			if (Math.abs(mesh.positions[i + 2] - 21) < 1e-3) topHalfWidth = Math.max(topHalfWidth, Math.abs(mesh.positions[i]));
		}
		expect(topHalfWidth).toBeCloseTo(41.5 / 2 - TOP_CHAMFER, 2);
	});

	it('gives a solid flat bin the corner radius asked for', () => {
		// How far the body reaches along the diagonal: further with sharper corners.
		const reach = (mesh: MeshData, z0: number, z1: number) => {
			let best = 0;
			for (let i = 0; i < mesh.positions.length; i += 3) {
				const z = mesh.positions[i + 2];
				if (z >= z0 && z <= z1) best = Math.max(best, Math.abs(mesh.positions[i]) + Math.abs(mesh.positions[i + 1]));
			}
			return best;
		};
		const body = (mesh: MeshData) => reach(mesh, 5.3, 19.5); // above the feet, below the chamfer
		const feet = (mesh: MeshData) => reach(mesh, 0, 4.6);
		const base = { ...createBin({ x: 0, y: 0, w: 1, d: 1 }, 3), style: 'solid' as const };
		const square = builder.bin({ ...base, cornerRadius: 0 });
		const round = builder.bin({ ...base, cornerRadius: 10 });
		// A square corner reaches the full 41.5 mm (20.75 + 20.75) along the diagonal.
		expect(body(square)).toBeCloseTo(41.5, 1);
		expect(body(round)).toBeLessThan(body(builder.bin(base)));
		// Sharper corners leave the standard feet alone.
		expect(feet(square)).toBeCloseTo(feet(builder.bin(base)), 2);
		// Trimming instead, the rounder bin's corner foot is cut to the body: nothing sticks out under it.
		const trimmed = createBuilder(wasm, { roundedBase: 'trim' }).bin({ ...base, cornerRadius: 10 });
		expect(feet(trimmed)).toBeLessThanOrEqual(body(trimmed) + 1e-3);
		// With a stacking lip the radius is ignored.
		const lipped = builder.bin({ ...base, cornerRadius: 0, lip: true });
		expect(body(lipped)).toBeCloseTo(body(builder.bin({ ...base, lip: true })), 2);
	});

	it('adds the 4.4 mm stacking lip on top of the height units', () => {
		const b = bounds(builder.bin({ ...createBin({ x: 0, y: 0, w: 1, d: 1 }, 3), lip: true }));
		expect(b.size[2]).toBeCloseTo(25.4, 1);
	});

	it("takes another bin's feet in its lip", () => {
		const solidOf = ({ positions, indices }: MeshData) =>
			new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
		const below = solidOf(builder.bin({ ...createBin({ x: 0, y: 0, w: 2, d: 1 }, 3), dividersX: 1, lip: true }));
		const above = solidOf(builder.bin(createBin({ x: 0, y: 0, w: 2, d: 1 }, 2)));
		const overlap = (z: number) => {
			const moved = above.translate([0, 0, z]);
			const both = below.intersect(moved);
			const v = both.volume();
			moved.delete();
			both.delete();
			return v;
		};
		// Seated: the feet rest on the lip's top edge, 0.15 mm below the top of the height units.
		expect(overlap(21 - 0.15 + 0.01)).toBeLessThan(0.01);
		// Any lower and they'd have to pass through it.
		expect(overlap(21 - 0.6)).toBeGreaterThan(1);
		below.delete();
		above.delete();
	});

	it('builds solid bins with cutouts, dividers and magnets', () => {
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 4), style: 'solid' as const, magnets: true };
		bin.cutouts = [createCutout(bin, 'rect'), { ...createCutout(bin, 'circle'), x: 15, y: 15, width: 12 }];
		expect(builder.bin(bin).indices.length).toBeGreaterThan(0);

		const divided = { ...createBin({ x: 0, y: 0, w: 3, d: 2 }, 3), dividersX: 2, dividersY: 1 };
		expect(builder.bin(divided).indices.length).toBeGreaterThan(0);
	});

	it('builds dividers where they were moved, with pieces taken out, as one closed piece', () => {
		const volume = (bin: Parameters<typeof builder.bin>[0]) => {
			const mesh = builder.bin(bin);
			expect(tornEdges(mesh)).toBe(0);
			const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
			const v = m.volume();
			m.delete();
			return v;
		};
		const grid = { ...createBin({ x: 0, y: 0, w: 3, d: 3 }, 4), dividersX: 2, dividersY: 2, scoop: 0.5 };
		const all = volume(grid);
		// An L-shaped compartment: a piece out of each of two dividers, meeting at a corner.
		const l = volume({ ...grid, walls: [
			{ axis: 'x', at: 40, from: 0, to: 123.1 },
			{ axis: 'x', at: 80, from: 40, to: 123.1 },
			{ axis: 'y', at: 40, from: 0, to: 80 },
			{ axis: 'y', at: 80, from: 0, to: 123.1 }
		] });
		expect(l).toBeLessThan(all);
		// Moved: the same walls, just elsewhere (the scoops change with the compartments' lengths).
		expect(volume({ ...grid, walls: [...[30, 60].map((at) => ({ axis: 'x' as const, at, from: 0, to: 123.1 })), ...[41.03, 82.07].map((at) => ({ axis: 'y' as const, at, from: 0, to: 123.1 }))], scoop: 0 })).toBeCloseTo(volume({ ...grid, scoop: 0 }), 0);
	});

	it('scoops the front of each compartment of a hollow bin', () => {
		const volume = (bin: Parameters<typeof builder.bin>[0]) => {
			const { positions, indices } = builder.bin(bin);
			const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
			const v = m.volume();
			m.delete();
			return v;
		};
		const bin = createBin({ x: 0, y: 0, w: 1, d: 1 }, 6);
		// Half the 36 mm inside height: an 18 mm quarter-round fill across the 39.1 mm inside,
		// 18² × (1 − π/4) × 39.1 ≈ 2720 mm³ (a little less, trimmed to the pocket's corners).
		const added = volume({ ...bin, scoop: 1 }) - volume(bin);
		expect(added).toBeGreaterThan(2600);
		expect(added).toBeLessThan(2730);
		// A taller bin scoops higher.
		const tall = createBin({ x: 0, y: 0, w: 1, d: 1 }, 9);
		expect(volume({ ...tall, scoop: 1 }) - volume(tall)).toBeGreaterThan(added * 1.5);
		// Two rows: a scoop in each, smaller to fit the shorter compartments.
		const rows = { ...bin, dividersY: 1 };
		expect(volume({ ...rows, scoop: 1 }) - volume(rows)).toBeGreaterThan(added);
		// Half size: half the radius, so a quarter of the fill.
		const half = volume({ ...bin, scoop: 0.5 }) - volume(bin);
		expect(half / (added / 4)).toBeGreaterThan(0.97);
		expect(half / (added / 4)).toBeLessThan(1.03);
		// A low bin's scoop stays below its top.
		const low = { ...createBin({ x: 0, y: 0, w: 1, d: 1 }, 2), scoop: 1 };
		expect(bounds(builder.bin(low)).max[2]).toBeCloseTo(14, 3);
	});
});

describe('traced outline cutouts', () => {
	it('chamfers a traced outline cleanly, at any clearance and turn', { timeout: 20000 }, () => {
		// A wobbly outline, like a traced tool: growing it by a clearance leaves many tiny edges.
		const blob: [number, number][] = [];
		for (let i = 0; i < 240; i++) {
			const t = (i / 240) * 2 * Math.PI;
			const r = 14 + 3 * Math.sin(3 * t) + 1.5 * Math.cos(7 * t) + 0.4 * Math.sin(23 * t);
			blob.push([r * Math.cos(t), r * Math.sin(t)]);
		}
		for (const clearance of [0, 1])
			for (const rotation of [0, 17]) {
				const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 6), style: 'solid' as const };
				bin.cutouts = [{ ...createCutout(bin, 'rect'), shape: 'outline', outline: [blob], clearance, rotation }];
				const mesh = builder.bin(bin);
				expect(tornEdges(mesh)).toBe(0);
				// The chamfer (the top 2 mm, from z 40 to 42) is all slope: no upright fins of plastic
				// left standing in it, and halfway down, one clean ring round the hole (no islands).
				const { positions: p, indices } = mesh;
				let upright = 0;
				for (let t = 0; t < indices.length; t += 3) {
					const v = [0, 1, 2].map((k) => [p[indices[t + k] * 3], p[indices[t + k] * 3 + 1], p[indices[t + k] * 3 + 2]]);
					const zs = v.map((q) => q[2]);
					if (Math.min(...zs) < 39.999 || Math.max(...zs) > 42.001 || Math.max(...zs) - Math.min(...zs) < 0.05) continue;
					const u = [0, 1, 2].map((k) => v[1][k] - v[0][k]);
					const w = [0, 1, 2].map((k) => v[2][k] - v[0][k]);
					const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
					if (Math.abs(n[2]) < 0.2 * Math.hypot(...n)) upright++;
				}
				expect(upright).toBe(0);
				const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: p, triVerts: indices }));
				const rings = (m.slice(41).toPolygons() as [number, number][][]).filter((poly) => poly.every(([x, y]) => Math.abs(x) < 30 && Math.abs(y) < 30));
				expect(rings.length).toBe(1);
				m.delete();
			}
	});

	it('cuts an outline grown by its clearance', () => {
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 4), style: 'solid' as const };
		// An L-shaped "tool", 40 × 30 mm
		const outline: [number, number][][] = [[[0, 0], [40, 0], [40, 10], [10, 10], [10, 30], [0, 30]]];
		bin.cutouts = [createOutlineCutout(bin, outline, 1, 10)];
		const plain = builder.bin({ ...bin, cutouts: [] });
		const cut = builder.bin(bin);
		expect(cut.indices.length).toBeGreaterThan(plain.indices.length);
		// The pocket must not break through the outside of the bin.
		expect(bounds(cut).size[0]).toBeCloseTo(bounds(plain).size[0], 3);
	});

	it('chamfers the top edge of the pocket unless turned off', () => {
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 4), style: 'solid' as const };
		const outline: [number, number][][] = [[[0, 0], [40, 0], [40, 10], [10, 10], [10, 30], [0, 30]]];
		const cutout = createOutlineCutout(bin, outline, 1, 10);
		const top = 28;
		// How far the pocket reaches along x at a height: the widest gap between the bin's
		// vertices there, in the middle of the bin (the pocket's x span is 40 + 2 × 1 mm).
		const span = (mesh: MeshData, z: number) => {
			let lo = Infinity;
			let hi = -Infinity;
			for (let i = 0; i < mesh.positions.length; i += 3) {
				const [x, y, vz] = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
				if (Math.abs(vz - z) < 1e-3 && Math.abs(x) < 30 && Math.abs(y) < 20) [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
			}
			return hi - lo;
		};
		const plain = builder.bin({ ...bin, cutouts: [{ ...cutout, chamfer: false }] });
		const chamfered = builder.bin({ ...bin, cutouts: [cutout] });
		expect(span(plain, top)).toBeCloseTo(42, 1);
		// Grown by the chamfer on each side at the top, and back to the pocket at its foot.
		expect(span(chamfered, top)).toBeCloseTo(42 + 2 * CUTOUT_CHAMFER, 1);
		expect(span(chamfered, top - CUTOUT_CHAMFER)).toBeCloseTo(42, 1);
		// A true slope, not steps: nothing on the pocket's walls between the chamfer's foot and the top.
		const band = [];
		for (let i = 0; i < chamfered.positions.length; i += 3) {
			const [x, y, z] = [chamfered.positions[i], chamfered.positions[i + 1], chamfered.positions[i + 2]];
			if (z > top - CUTOUT_CHAMFER + 0.01 && z < top - 0.01 && Math.abs(x) < 30 && Math.abs(y) < 20) band.push(z);
		}
		expect(band.length).toBeLessThan(20);
	});

	it('chamfers circles and rectangles too', () => {
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 4), style: 'solid' as const };
		const top = 28;
		const span = (mesh: MeshData, z: number) => {
			let lo = Infinity;
			let hi = -Infinity;
			for (let i = 0; i < mesh.positions.length; i += 3) {
				const [x, y, vz] = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
				if (Math.abs(vz - z) < 1e-3 && Math.abs(x) < 30 && Math.abs(y) < 20) [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
			}
			return hi - lo;
		};
		const circle = { ...createCutout(bin, 'circle'), width: 30 };
		const rect = { ...createCutout(bin, 'rect'), width: 40, height: 20, cornerRadius: 0 };
		for (const [cutout, width] of [[circle, 30], [rect, 40]] as const) {
			const mesh = builder.bin({ ...bin, cutouts: [cutout] });
			expect(span(mesh, top)).toBeCloseTo(width + 2 * CUTOUT_CHAMFER, 1);
			expect(span(mesh, top - CUTOUT_CHAMFER)).toBeCloseTo(width, 1);
		}
	});
});

describe('a finger grip', () => {
	const solidOf = ({ positions, indices }: MeshData) =>
		new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
	const bin = { ...createBin({ x: 0, y: 0, w: 3, d: 2 }, 4), style: 'solid' as const };
	// A 60 × 16 pocket lying along the bin, 10 deep, its grip across its middle.
	const tool = { ...createCutout(bin, 'rect'), width: 60, height: 16, depth: 10, chamfer: false };
	const gripped = { ...tool, grip: { x: 0, y: 0 } };

	it('widens the pocket across the tool, both sides, down to the pocket’s floor', () => {
		const plain = builder.bin({ ...bin, cutouts: [tool] });
		const mesh = builder.bin({ ...bin, cutouts: [gripped] });
		expect(tornEdges(mesh)).toBe(0);
		const [a, b] = [solidOf(plain), solidOf(mesh)];
		// Two sides of GRIP.width × GRIP.reach, 10 deep: less their rounded ends, and a little more where they run into the tool.
		const cut = a.volume() - b.volume();
		expect(cut).toBeGreaterThan(2 * GRIP.width * GRIP.reach * 10 * 0.75);
		expect(cut).toBeLessThan(2 * GRIP.width * GRIP.reach * 10 * 1.15);
		a.delete();
		b.delete();
	});

	it('is one outline with the tool, the same either side of it', () => {
		const polys = builder.cutoutOutline(gripped);
		expect(polys).toHaveLength(1);
		const ys = polys[0].map((p) => p[1]);
		expect(Math.max(...ys)).toBeCloseTo(8 + GRIP.reach, 1);
		expect(Math.min(...ys)).toBeCloseTo(-(8 + GRIP.reach), 1);
		// The tool's own ends are where they were.
		expect(Math.max(...polys[0].map((p) => p[0]))).toBeCloseTo(30, 1);
	});
});

describe('baseplate geometry', () => {
	it('fills the drawer at the size typed', () => {
		const b = bounds(builder.baseplate({ width: 200, depth: 150, height: 50 }));
		expect(b.size[0]).toBeCloseTo(200, 1);
		expect(b.size[1]).toBeCloseTo(150, 1);
	});
});

describe('a baseplate with magnets', () => {
	// One cell, with a millimetre of plate round it: its centre is at (22, -22).
	const drawer = { width: 44, depth: 44, height: 60, magnets: true };
	const solidOf = ({ positions, indices }: MeshData) =>
		new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
	/** How much of a 2 mm post from z0 to z1, `dx` and `dy` from the cell's centre, is plastic. */
	const filled = (plate: MeshData, dx: number, dy: number, z0: number, z1: number) => {
		const p = solidOf(plate);
		const post = wasm.Manifold.cylinder(z1 - z0, 1, 1, 24).translate([22 + dx, -22 + dy, z0]);
		const v = p.intersect(post).volume() / post.volume();
		post.delete();
		p.delete();
		return v;
	};

	it('gets a floor that holds a magnet under each corner of the cell, open between them', () => {
		const plate = builder.baseplate(drawer);
		const plain = builder.baseplate({ ...drawer, magnets: false });
		expect(tornEdges(plate)).toBe(0);
		expect(bounds(plate).size[2]).toBeCloseTo(bounds(plain).size[2] + MAGNET.floor);
		for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
			// The hole, from the floor's top down, and the skin left under it.
			expect(filled(plate, sx * MAGNET.offset, sy * MAGNET.offset, MAGNET.floor - MAGNET.depth + 0.05, MAGNET.floor)).toBeLessThan(0.01);
			expect(filled(plate, sx * MAGNET.offset, sy * MAGNET.offset, 0, MAGNET.floor - MAGNET.depth - 0.05)).toBeGreaterThan(0.99);
			// The pad round it, for the bin's foot.
			expect(filled(plate, sx * 16.5, sy * 16.5, 0, MAGNET.floor)).toBeGreaterThan(0.99);
		}
		// Open in the middle, and along the cell's walls between the pads.
		expect(filled(plate, 0, 0, 0, MAGNET.floor)).toBeLessThan(0.01);
		expect(filled(plate, 16, 0, 0, MAGNET.floor)).toBeLessThan(0.01);
		expect(filled(plate, 0, 16, 0, MAGNET.floor)).toBeLessThan(0.01);
	});

	it('seats a bin on that floor, its magnets over the plate’s', () => {
		const plate = solidOf(builder.baseplate(drawer));
		const bin = solidOf(builder.bin({ ...createBin({ x: 0, y: 0, w: 1, d: 1 }, 3), magnets: true }));
		const at = (z: number) => {
			const placed = bin.translate([22, -22, z]);
			const v = plate.intersect(placed).volume();
			placed.delete();
			return v;
		};
		expect(at(MAGNET.floor)).toBeLessThan(0.01);
		expect(at(MAGNET.floor - 0.5)).toBeGreaterThan(1);
		bin.delete();
		plate.delete();
	});

	it('is cut into pieces whole, floor and all', async () => {
		const { splitBaseplate } = await import('../gridfinity/split');
		const wide = { width: 300, depth: 300, height: 60, magnets: true };
		const pieces = splitBaseplate(wide, 246, 246);
		for (const m of builder.baseplatePieces(wide, pieces)) {
			expect(bounds(m).min[2]).toBeCloseTo(0);
			expect(bounds(m).size[2]).toBeCloseTo(bounds(builder.baseplate(drawer)).size[2]);
		}
	});
});

describe('rounded bins and the baseplate', () => {
	const drawer = { width: 128, depth: 86, height: 60 };
	const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), style: 'solid' as const };
	const solidOf = ({ positions, indices }: MeshData) =>
		new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
	// How much of a bin, centred on its 2×2 cells (1 mm in from the drawer's corner), is inside the plate.
	const overlap = (b: ReturnType<typeof createBuilder>, plate: MeshData, cornerRadius: number) => {
		const p = solidOf(plate);
		const placed = solidOf(b.bin({ ...bin, cornerRadius })).translate([1 + 42, -(1 + 42), 0]);
		const v = p.intersect(placed).volume();
		placed.delete();
		p.delete();
		return v;
	};

	it('keeps standard feet under a rounded bin, so it fits a standard baseplate', async () => {
		const { bodyCornerRadius } = await import('../gridfinity/layout');
		const r = bodyCornerRadius(bin, 'rounded');
		expect(overlap(builder, builder.baseplate(drawer), r)).toBeLessThan(0.01);
	});

	it('flaring instead covers the feet: the flare reaches as far as they do', async () => {
		const flarer = createBuilder(wasm, { roundedBase: 'flare' });
		const { bodyCornerRadius } = await import('../gridfinity/layout');
		const r = bodyCornerRadius(bin, 'rounded');
		expect(overlap(flarer, flarer.baseplate(drawer), r)).toBeLessThan(0.01);
		const mesh = flarer.bin({ ...bin, cornerRadius: r });
		let feet = 0;
		let flare = 0;
		for (let i = 0; i < mesh.positions.length; i += 3) {
			const reach = Math.abs(mesh.positions[i]) + Math.abs(mesh.positions[i + 1]);
			const z = mesh.positions[i + 2];
			if (z <= 4.75 + 1e-3) feet = Math.max(feet, reach);
			else if (z < 6) flare = Math.max(flare, reach);
		}
		expect(flare).toBeGreaterThanOrEqual(feet - 0.05);
	});

	it('trimming instead shapes the baseplate to the bin, so a standard bin no longer fits', async () => {
		const trimmer = createBuilder(wasm, { roundedBase: 'trim' });
		const r = 20;
		const spots = [{ x: 0, y: 0, w: 2, d: 2, r }];
		const plate = trimmer.baseplate(drawer, spots);
		expect(overlap(trimmer, plate, r)).toBeLessThan(0.01);
		expect(overlap(trimmer, plate, BIN_RADIUS)).toBeGreaterThan(1);
	});
});

describe('bin labels', () => {
	const load = (file: string) => parse(readFileSync(new URL(`./fonts/${file}`, import.meta.url)).buffer);
	const fonts = [load('Geist-SemiBold.ttf'), load('NotoSans-SemiBold.ttf')];
	const volume = (b: ReturnType<typeof createBuilder>, bin: Parameters<typeof b.bin>[0]) => {
		const { positions, indices } = b.bin(bin);
		const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
		const v = m.volume();
		m.delete();
		return v;
	};

	it('engraves the name into a solid bin, and leaves it off without a font', () => {
		const withFont = createBuilder(wasm, { fonts });
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 1 }, 3), style: 'solid' as const };
		const plain = volume(withFont, bin);
		const named = volume(withFont, { ...bin, label: 'M3 SCREWS' });
		expect(named).toBeLessThan(plain - 5);
		expect(volume(builder, { ...bin, label: 'M3 SCREWS' })).toBeCloseTo(plain, 3);
	});

	it('draws characters the main font lacks from the fallback (α in α7iv)', async () => {
		const { textOutline } = await import('./text');
		expect(textOutline(fonts.slice(0, 1), 'α7iv', 5).missing).toEqual(['α']);
		const both = textOutline(fonts, 'α7iv', 5);
		expect(both.missing).toEqual([]);
		expect(both.width).toBeGreaterThan(textOutline(fonts, '7iv', 5).width);
	});

	it("engraves a pocket's name in its floor, reading along it, and colours it when asked", () => {
		const withFont = createBuilder(wasm, { fonts });
		const bin = { ...createBin({ x: 0, y: 0, w: 3, d: 3 }, 4), style: 'solid' as const };
		// A tall pocket, front to back, 20 mm deep: its floor is 20 mm under the top.
		const pocket = { ...createCutout(bin, 'rect'), x: 63, y: 63, width: 24, height: 100, cornerRadius: 12, depth: 20 };
		const plain = volume(withFont, { ...bin, cutouts: [pocket] });
		const named = { ...bin, cutouts: [{ ...pocket, label: 'FILTER ND8' }] };
		expect(volume(withFont, named)).toBeLessThan(plain - 3);
		// Nothing to print in a second filament until it's coloured; then the letters, up the pocket.
		expect(withFont.binLabel(named).indices.length).toBe(0);
		const letters = bounds(withFont.binLabel({ ...bin, cutouts: [{ ...pocket, label: 'FILTER ND8', twoColourLabel: true }] }));
		const top = 4 * 7;
		expect(letters.max[2]).toBeCloseTo(top - 20, 3);
		expect(letters.min[2]).toBeCloseTo(top - 20.6, 3);
		expect(letters.size[1]).toBeGreaterThan(letters.size[0] * 3);
		// A hollow bin doesn't cut its cutouts, nor their names.
		const hollow = { ...createBin({ x: 0, y: 0, w: 3, d: 3 }, 4), cutouts: [{ ...pocket, label: 'FILTER ND8' }] };
		expect(volume(withFont, hollow)).toBeCloseTo(volume(withFont, { ...hollow, cutouts: [pocket] }), 3);
	});

	it('makes the label part fill its engraving, flush with the top', () => {
		const withFont = createBuilder(wasm, { fonts });
		const solid = { ...createBin({ x: 0, y: 0, w: 2, d: 1 }, 3), style: 'solid' as const, label: 'M3 SCREWS', icon: 'nut' };
		const cut = bounds(withFont.binLabel(solid));
		expect(cut.min[2]).toBeCloseTo(20.4, 3);
		expect(cut.max[2]).toBeCloseTo(21, 3);
	});

	it('engraves the label where it was put, kept on the top; a hollow bin’s along its shelf', () => {
		const withFont = createBuilder(wasm, { fonts });
		const mid = (b: ReturnType<typeof bounds>) => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
		const solid = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), style: 'solid' as const, label: 'M3' };
		const [x0, y0] = mid(bounds(withFont.binLabel(solid)));
		expect(x0).toBeCloseTo(0, 0);
		// 30 mm right of the middle and 20 towards the front (y is up the bin, from the back on the canvas).
		const [x1, y1] = mid(bounds(withFont.binLabel({ ...solid, labelAt: { x: 42 + 30, y: 42 + 20 } })));
		expect(x1 - x0).toBeCloseTo(30, 1);
		expect(y1).toBeCloseTo(-20, 0);
		// Pushed past the edge, it stops on the flat top.
		const far = bounds(withFont.binLabel({ ...solid, labelAt: { x: 500, y: 500 } }));
		expect(far.max[0]).toBeLessThan(42 - 0.25);
		expect(far.min[1]).toBeGreaterThan(-42 + 0.25);
		// A hollow bin's slides along its shelf, but stays on it.
		const hollow = { ...createBin({ x: 0, y: 0, w: 2, d: 2 }, 3), label: 'M3' };
		const [hx, hy] = mid(bounds(withFont.binLabel(hollow)));
		const [mx, my] = mid(bounds(withFont.binLabel({ ...hollow, labelAt: { x: 42 - 20, y: 60 } })));
		expect(mx - hx).toBeCloseTo(-20, 1);
		expect(my).toBeCloseTo(hy, 3);
	});

	it('engraves an icon beside the name, or on its own', () => {
		const icon = 'nut';
		const withFont = createBuilder(wasm, { fonts });
		const bin = { ...createBin({ x: 0, y: 0, w: 2, d: 1 }, 3), style: 'solid' as const };
		const named = volume(withFont, { ...bin, label: 'TOOLS' });
		expect(volume(withFont, { ...bin, label: 'TOOLS', icon })).toBeLessThan(named - 3);
		expect(volume(withFont, { ...bin, icon })).toBeLessThan(volume(withFont, bin) - 3);
		// An icon Binto doesn't have (from an older layout) is left off.
		expect(volume(withFont, { ...bin, icon: 'hardware' })).toBeCloseTo(volume(withFont, bin), 3);
		// The icon fills in like the letters do.
		expect(withFont.binLabel({ ...bin, icon }).indices.length).toBeGreaterThan(0);
	});

	it('leaves a blank label flat for tape, with nothing to print in a second colour', () => {
		const withFont = createBuilder(wasm, { fonts });
		const solid = { ...createBin({ x: 0, y: 0, w: 2, d: 1 }, 3), style: 'solid' as const, label: 'M3 SCREWS' };
		// Nothing cut: no name, and no recess.
		expect(volume(withFont, { ...solid, blankLabel: true })).toBeCloseTo(volume(withFont, { ...solid, label: undefined }), 3);
		expect(withFont.binLabel({ ...solid, blankLabel: true }).indices.length).toBe(0);
		// A hollow bin gets a nameplate for it even without a name, or fonts.
		const hollow = createBin({ x: 0, y: 0, w: 2, d: 1 }, 3);
		expect(volume(builder, { ...hollow, blankLabel: true })).toBeGreaterThan(volume(builder, hollow) + 100);
	});

	it('keeps the label shelf clean with any dividers: one watertight solid, nothing sealed in, nothing outside', () => {
		const withFont = createBuilder(wasm, { fonts });
		for (const [w, d] of [[1, 1], [2, 1], [2, 2]])
			for (const dividersX of [0, 2])
				for (const dividersY of [0, 1, 2])
					for (const [blankLabel, lip, cornerRadius] of [[false, false, undefined], [true, false, 8], [false, true, undefined]] as const) {
						const bin = { ...createBin({ x: 0, y: 0, w, d }, 3), dividersX, dividersY, label: 'M3 Nuts', icon: 'nut', blankLabel, lip, cornerRadius, scoop: 1 };
						const mesh = withFont.bin(bin);
						const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
						expect(m.status()).toBe('NoError');
						// One piece with no holes through it, and no hollow sealed inside (that'd be a second piece).
						expect(m.genus()).toBe(0);
						m.delete();
						expect(tornEdges(mesh)).toBe(0);
						// No stray lines across the top (the preview outlines what's there).
						expect(strayLines(mesh, lip ? 20.4 : 21)).toBe(0);
						const b = bounds(mesh);
						expect(b.size[0]).toBeCloseTo(w * 42 - 0.5, 1);
						expect(b.size[1]).toBeCloseTo(d * 42 - 0.5, 1);
					}
	});

	it("keeps a hollow bin's label shelf one size, blank, named or with an icon", () => {
		const withFont = createBuilder(wasm, { fonts });
		const meshVolume = ({ positions, indices }: MeshData) => {
			if (!indices.length) return 0;
			const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }));
			const v = m.volume();
			m.delete();
			return v;
		};
		// The bin with its letters filled back in: the shelf, whatever's on it.
		const filled = (bin: Parameters<typeof withFont.bin>[0]) => meshVolume(withFont.bin(bin)) + meshVolume(withFont.binLabel(bin));
		const bin = createBin({ x: 0, y: 0, w: 2, d: 2 }, 3);
		const blank = filled({ ...bin, blankLabel: true });
		for (const label of [{ label: 'NUTS' }, { icon: 'nut' }, { label: 'NUTS', icon: 'nut' }, { label: 'A VERY LONG NAME FOR A BIN', icon: 'nut' }])
			expect(filled({ ...bin, ...label })).toBeCloseTo(blank, 0);
	});

	it('gives a hollow bin a nameplate to carry its name', () => {
		const withFont = createBuilder(wasm, { fonts });
		const bin = createBin({ x: 0, y: 0, w: 2, d: 2 }, 3);
		expect(volume(withFont, { ...bin, label: 'NUTS' })).toBeGreaterThan(volume(withFont, bin) + 50);
		// The nameplate stays inside the bin.
		const b = bounds(withFont.bin({ ...bin, label: 'A VERY LONG NAME FOR A BIN' }));
		expect(b.size[0]).toBeCloseTo(83.5, 1);
	});
});

describe('fit test plates', () => {
	it('builds one labelled plate per clearance, with the hole growing', () => {
		const bin = createBin({ x: 0, y: 0, w: 2, d: 2 }, 3);
		const outline: [number, number][][] = [[[0, 0], [40, 0], [40, 10], [10, 10], [10, 30], [0, 30]]];
		const cutout = createOutlineCutout(bin, outline, 1, 10);
		const plates = builder.fitTest(cutout, [0.5, 0.75, 1]);
		expect(plates).toHaveLength(3);

		const sizes = plates.map((p) => bounds(p).size);
		for (const s of sizes) {
			expect(s[0]).toBeCloseTo(sizes[0][0], 3); // same plate size for all
			expect(s[2]).toBeCloseTo(1.2 + 0.6, 2); // plate plus raised label
		}
		// 40 × 30 outline + 2 × 1 mm largest clearance + 2 × 5 mm margin (+ 9 mm label strip on y).
		expect(sizes[0][0]).toBeCloseTo(52, 1);
		expect(sizes[0][1]).toBeCloseTo(51, 1);
	});
});

describe('baseplate test', () => {
	it('cuts strips across and up the side where the plate is cut, each with its size', async () => {
		const { splitBaseplate, testStrips } = await import('../gridfinity/split');
		const drawer = { width: 313, depth: 400, height: 60 };
		const pieces = splitBaseplate(drawer, 246, 246);
		const strips = testStrips(pieces, 10);
		// Two pieces across and two deep: two strips each way, meeting where the pieces do.
		// The front one starts where the side one ends, so the two lie flat as an L.
		expect(strips.across.map((s) => [s.x0, s.x1])).toEqual([[10, pieces[0].x1], [pieces[0].x1, 313]]);
		expect(strips.along.map((s) => [s.y0, s.y1])).toEqual([[0, pieces[0].y1], [pieces[0].y1, 400]]);
		const meshes = builder.baseplateTest(drawer, strips);
		const rects = [...strips.across, ...strips.along];
		expect(meshes).toHaveLength(4);
		meshes.forEach((m, i) => {
			const b = bounds(m);
			// Every strip lies lengthwise along y, 10 mm wide, so they pack side by side.
			const length = i < 2 ? rects[i].x1 - rects[i].x0 : rects[i].y1 - rects[i].y0;
			expect(b.size[0]).toBeCloseTo(10, 1);
			expect(b.size[1]).toBeCloseTo(length, 1);
			// Each carries the size it tests, raised, so sizes printed together can be told apart.
			expect(b.size[2]).toBeCloseTo(1.6 + 0.6, 2);
		});
	});
});

describe('baseplate pieces', () => {
	it('cuts the baseplate into centred pieces of the right size', async () => {
		const { splitBaseplate } = await import('../gridfinity/split');
		const drawer = { width: 300, depth: 520.7, height: 60 };
		const pieces = splitBaseplate(drawer, 246, 246);
		const meshes = builder.baseplatePieces(drawer, pieces);
		expect(meshes).toHaveLength(pieces.length);
		meshes.forEach((m, i) => {
			const b = bounds(m);
			expect(b.size[0]).toBeCloseTo(pieces[i].x1 - pieces[i].x0, 1);
			expect(b.size[1]).toBeCloseTo(pieces[i].y1 - pieces[i].y0, 1);
			expect(b.min[2]).toBeCloseTo(0);
			expect(b.min[0] + b.max[0]).toBeCloseTo(0, 1);
		});
	});
});

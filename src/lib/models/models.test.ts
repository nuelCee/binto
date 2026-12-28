import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { toStl } from '../export/files';
import { createBuilder, type MeshData } from '../geometry/build';
import { createBin } from '../gridfinity/factory';
import { cellsCovered } from '../gridfinity/layout';
import { binHolder, PEG_BIN } from '../pegboard/bin';
import { createPegboardBuilder } from '../pegboard/build';
import { hangerHolder, HANGER } from '../pegboard/hanger';
import { holderHooks } from '../pegboard/joined';
import { rackHolder, TOOL_RACK } from '../pegboard/rack';
import type { Holder } from '../pegboard/types';
import { importedHolder } from './holder';
import { createModelReader } from './read';
import { readStep, stepToStl } from './step';
import { modelName, parseStl } from './stl';
import { after, AS_IT_IS, EVERY_WAY, QUARTER, turnMesh, undone } from './turn';

let wasm: Awaited<ReturnType<typeof Module>>;
let reader: ReturnType<typeof createModelReader>;
beforeAll(async () => {
	wasm = await Module();
	wasm.setup();
	reader = createModelReader(wasm);
});

const text = (s: string) => new TextEncoder().encode(s);
const TETRA = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]];
const FACES = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
const asText = (scale = 1) =>
	`solid tetra\n${FACES.map((f) => `facet normal 0 0 0\n outer loop\n${f.map((i) => `  vertex ${TETRA[i].map((v) => (v * scale).toExponential(6)).join(' ')}`).join('\n')}\n endloop\nendfacet`).join('\n')}\nendsolid tetra\n`;

const slot = { col: 0, row: 0 };
const pieceMesh = (pieces: { ok: boolean; mesh?: MeshData }[]) => pieces[0].mesh!;

describe('reading an STL', () => {
	it('joins the corners of a text one', () => {
		const mesh = parseStl(text(asText()));
		expect(mesh.positions.length / 3).toBe(4);
		expect(mesh.indices.length / 3).toBe(4);
	});

	it('reads a binary one, though its header says "solid"', () => {
		const bytes = toStl(parseStl(text(asText())));
		bytes.set(text('solid exported by something'));
		const mesh = parseStl(bytes);
		expect(mesh.positions.length / 3).toBe(4);
		expect(mesh.indices.length / 3).toBe(4);
	});

	it('turns away anything else, and one with nothing in it', () => {
		expect(() => parseStl(text('PK not a model'))).toThrow(/isn’t an STL/);
		expect(() => parseStl(toStl(parseStl(text(asText()))).slice(0, 200))).toThrow(/isn’t an STL/);
		expect(() => parseStl(text('solid empty\nendsolid empty'))).toThrow(/no model/);
		expect(() => parseStl(text(asText().replace('1.000000e+1', 'nan')))).toThrow(/isn’t an STL/);
	});
});

describe('turning', () => {
	it('names a model from its file, without what model sites put round the name', () => {
		expect(modelName('obj_1_skadis battery.stl_1.stl')).toBe('Skadis battery');
		expect(modelName('obj_1_skadis glasses holder v10.stl')).toBe('Skadis glasses holder v10');
		expect(modelName('obj_1_Body1.stl')).toBe('Body1');
		expect(modelName('pen_cup.STL')).toBe('Pen cup');
		expect(modelName('dewalt_charger-Body002.step')).toBe('Dewalt charger-Body002');
		expect(modelName('.stl')).toBe('Import');
	});

	it('reads a STEP file as triangles, and as the STL that is kept', async () => {
		const { default: occtimportjs } = await import('occt-import-js');
		const occt = await occtimportjs();
		// The reader's own sample: a cube. (Binto's users' files stay out of the repo.)
		const cube = new Uint8Array(readFileSync('node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp'));
		const mesh = parseStl(stepToStl(occt, cube));
		// Its faces joined at their edges: eight corners, twelve triangles.
		expect(mesh.positions.length / 3).toBe(8);
		expect(mesh.indices.length / 3).toBe(12);
		const read = reader.read(mesh, 'holder');
		expect(read.size[0]).toBeCloseTo(read.size[1], 3);
		expect(read.size[0]).toBeGreaterThan(1);
		expect(() => readStep(occt, text('not a step file'))).toThrow();
	});

	it('has 24 ways round, each undone by its opposite', () => {
		expect(EVERY_WAY).toHaveLength(24);
		for (const way of EVERY_WAY) expect(after(undone(way), way)).toEqual(AS_IT_IS);
	});
});

describe('an imported bin', () => {
	it('takes the cells a standard bin of its size does, wherever the file has it', () => {
		const built = createBuilder(wasm).bin({ ...createBin({ x: 0, y: 0, w: 2, d: 3 }, 6), dividersX: 1 });
		const away = { ...built, positions: built.positions.map((v, i) => v + [120, -40, 7][i % 3]) };
		const file = parseStl(toStl(away));
		const read = reader.read(file, 'bin');
		expect(cellsCovered(read.size[0], read.size[1])).toEqual({ w: 2, d: 3 });
		expect(read.turned).toBeUndefined();
		// Its walls and the divider down its middle, light enough to keep.
		expect(read.plan!.length).toBeGreaterThan(0);
		expect(read.plan!.flat().length).toBeLessThan(900);

		const { positions } = reader.mesh(file, 'bin');
		const z = positions.filter((_, i) => i % 3 === 2);
		const x = positions.filter((_, i) => i % 3 === 0);
		expect(z.reduce((a, b) => Math.min(a, b))).toBeCloseTo(0, 3);
		expect(x.reduce((a, b) => Math.min(a, b)) + x.reduce((a, b) => Math.max(a, b))).toBeCloseTo(0, 3);
	});

	it('covers more cells when it sticks out of them', () => {
		expect(cellsCovered(41.5, 83.5)).toEqual({ w: 1, d: 2 });
		expect(cellsCovered(43, 20)).toEqual({ w: 2, d: 1 });
	});
});

describe('an imported holder', () => {
	const kinds: [string, () => { holder: Holder; mesh: MeshData }][] = [
		['bin', () => ({ holder: binHolder(PEG_BIN.start, 'h', slot), mesh: pieceMesh(createPegboardBuilder(wasm).pegBin(PEG_BIN.start)) })],
		['rack', () => ({ holder: rackHolder(TOOL_RACK.start, 'h', slot), mesh: pieceMesh(createPegboardBuilder(wasm).toolRack(TOOL_RACK.start)) })],
		['hook', () => ({ holder: hangerHolder(HANGER.start, 'h', slot), mesh: pieceMesh(createPegboardBuilder(wasm).hanger(HANGER.start)) })]
	];

	for (const [name, make] of kinds)
		it(`finds the way a ${name} hangs, and its hooks, however the file has it turned`, () => {
			const { holder, mesh } = make();
			const real = holderHooks(holder);
			const xs = Array.from(mesh.positions).filter((_, i) => i % 3 === 0);
			const zs = Array.from(mesh.positions).filter((_, i) => i % 3 === 2);
			const [cx, z0] = [(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...zs)];
			for (const way of [EVERY_WAY[0], EVERY_WAY[5], EVERY_WAY[13], EVERY_WAY[22]]) {
				const read = reader.read(turnMesh(mesh, way), 'holder');
				// (A hook's the same upside down.)
				if (name !== 'hook') expect(after(read.turned ?? AS_IT_IS, way)).toEqual(AS_IT_IS);
				const upright = reader.read(mesh, 'holder', AS_IT_IS);
				read.size.forEach((v, i) => expect(v).toBeCloseTo(upright.size[i], 2));
				expect(read.hooks!.length).toBe(upright.hooks!.length);
				// Its hooks first, then any pegs that go in slots lower down.
				real.forEach(([hx, hz], i) => {
					const [x, z] = read.hooks![i];
					expect(Math.abs(x - (hx - cx))).toBeLessThan(0.3);
					expect(Math.abs(z - (hz - z0))).toBeLessThan(0.8);
				});
				const hung = importedHolder({ id: 'm', name }, read, 'h', slot);
				expect(holderHooks(hung)).toEqual(read.hooks);
				expect(hung.hook).toEqual(read.hooks![0]);
				expect(hung.front.length).toBeGreaterThan(0);
			}
		});

	it('puts recesses for separate hooks at the back, and hangs by them', () => {
		// A box on its side to the board, two recesses 40 apart in its left face, taller things in front.
		const { Manifold } = wasm;
		const box = Manifold.cube([20, 56, 54]);
		const recess = (y: number) => Manifold.cube([4, 4.5, 36]).translate([0, y, 9.5]);
		const shape = box.subtract(recess(5.75)).subtract(recess(45.75)).subtract(Manifold.cube([10, 40, 50]).translate([10, 8, 4]));
		const mesh = shape.getMesh();
		const file = { positions: mesh.vertProperties as Float32Array, indices: mesh.triVerts };
		const read = reader.read(file, 'holder');
		expect(read.size.map(Math.round)).toEqual([56, 20, 54]);
		expect(read.hooks!.map((h) => h.map((v) => Math.round(v * 10) / 10))).toEqual([[-20, 40.5], [20, 40.5]]);
	});

	it('hangs by holes for separate pegs, as many slots as there are holes, however it is rolled', () => {
		// A plate with an arm out of its front, and two square holes through it 40 apart, for clips that come as their own STLs.
		const { Manifold } = wasm;
		const of = (m: InstanceType<typeof Manifold>) => {
			const mesh = m.getMesh();
			return { positions: mesh.vertProperties as Float32Array, indices: mesh.triVerts };
		};
		const hole = (z: number) => Manifold.cube([5, 5, 5]).translate([0, 40, z]);
		const plate = Manifold.cube([5, 60, 70]).add(Manifold.cube([50, 8, 70]).translate([5, 26, 0]));
		const file = of(plate.subtract(hole(12.5)).subtract(hole(52.5)));
		const read = reader.read(file, 'holder');
		const round = (hooks: number[][]) => hooks.map((h) => h.map((v) => Math.round(v * 10) / 10));
		// One over the other as the file has it: two slots in one column.
		expect(read.size.map(Math.round)).toEqual([60, 55, 70]);
		expect(round(read.hooks!)).toEqual([[12.5, 52.5], [12.5, 12.5]]);
		// Rolled a quarter turn, side by side: two slots in one row.
		const rolled = reader.read(file, 'holder', after(QUARTER.board, read.turned ?? AS_IT_IS));
		expect(rolled.size.map(Math.round)).toEqual([70, 55, 60]);
		expect(rolled.hooks!.length).toBe(2);
		expect(Math.abs(rolled.hooks![1][0] - rolled.hooks![0][0])).toBeCloseTo(40, 1);
		expect(rolled.hooks![1][1]).toBeCloseTo(rolled.hooks![0][1], 1);

		// Marks cut a little way into a back aren't holes for pegs: it hangs by the middle of its top.
		const mark = (z: number) => Manifold.cube([0.8, 5, 5]).translate([0, 40, z]);
		const marked = reader.read(of(plate.subtract(mark(12.5)).subtract(mark(52.5))), 'holder');
		expect(marked.hooks!.length).toBe(1);
	});

	it('puts the biggest flat side to the board when there’s nothing else to go by, stood up if it lies on it', () => {
		const { Manifold } = wasm;
		const of = (m: InstanceType<typeof Manifold>) => {
			const mesh = m.getMesh();
			return { positions: mesh.vertProperties as Float32Array, indices: mesh.triVerts };
		};
		expect(reader.read(of(Manifold.cube([10, 80, 60])), 'holder').size.map(Math.round)).toEqual([80, 10, 60]);
		expect(reader.read(of(Manifold.cube([90, 60, 4])), 'holder').size.map(Math.round)).toEqual([90, 4, 60]);
	});

	it('hangs one with no hooks by the middle of its top', () => {
		const read = reader.read(parseStl(text(asText(3))), 'holder');
		expect(read.hooks).toEqual([[0, 15]]);
	});
});

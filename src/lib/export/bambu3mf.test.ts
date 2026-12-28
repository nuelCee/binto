import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { MeshData } from '../geometry/build';
import { bambu3mf } from './bambu3mf';
import { EARS } from './ears';
import { A1, bedOf, binSettings, FAN_OFF_LAYERS, PART_SETTINGS, projectSettings, WEB_AREA } from './printers';

/** A 10 × 20 × 5 mm box, off-centre, so placing it by its centre shows. */
function box(): MeshData {
	const [x0, y0, z0, x1, y1, z1] = [100, 100, 3, 110, 120, 8];
	const positions = new Float32Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
	const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
	return { positions, indices };
}

const read = (file: Uint8Array) => {
	const files = unzipSync(file);
	return { files, model: strFromU8(files['3D/3dmodel.model']), settings: strFromU8(files['Metadata/model_settings.config']) };
};

describe('Bambu projects written in the browser', () => {
	const plates = [
		{ name: 'Baseplate 1', parts: [{ name: 'baseplate-1', mesh: box(), x: 60, y: 70 }] },
		{ name: 'Bins', parts: [{ name: 'bin-a', mesh: box(), x: 30, y: 40 }, { name: 'bin-b', mesh: box(), x: 90, y: 40 }] }
	];

	it('says Bambu Studio made it, and lists each plate with its parts', () => {
		const { model, settings } = read(bambu3mf(plates, { w: 256, d: 256 }));
		expect(model).toMatch(/<metadata name="Application">BambuStudio-/);
		expect(settings.match(/<plate>/g)).toHaveLength(2);
		expect(settings).toContain('<metadata key="plater_name" value="Baseplate 1"/>');
		expect(settings).toContain('<metadata key="plater_name" value="Bins"/>');
		expect(settings).toContain('<metadata key="name" value="bin-b"/>');
	});

	it('places parts by their centres, each plate a bed and a fifth along', () => {
		const { model } = read(bambu3mf(plates, { w: 256, d: 256 }));
		const items = [...model.matchAll(/<item objectid="(\d+)" transform="1 0 0 0 1 0 0 0 1 ([-\d.]+) ([-\d.]+) 0"/g)].map((m) => [+m[2], +m[3]]);
		// Two plates: side by side, the second 307.2 mm along.
		expect(items).toEqual([
			[60, 70],
			[307.2 + 30, 40],
			[307.2 + 90, 40]
		]);
		// The box's own vertices are centred on its footprint and stand on z = 0.
		const xs = [...model.matchAll(/<vertex x="([-\d.]+)"/g)].slice(0, 8).map((m) => +m[1]);
		expect(Math.min(...xs)).toBeCloseTo(-5);
		expect(Math.max(...xs)).toBeCloseTo(5);
		expect(model).toContain('z="0"');
	});

	it("makes a bin and its label's letters one object, the letters in filament 2, moved together", () => {
		// Letters 0.6 mm deep in the box's top, off its centre.
		const letters: MeshData = { positions: box().positions.map((v, i) => (i % 3 === 2 ? (v === 3 ? 7.4 : 8) : i % 3 === 0 ? v + 2 : v)), indices: box().indices };
		const { model, settings } = read(bambu3mf([{ name: 'Bins', parts: [{ name: 'M3 bin', mesh: box(), x: 30, y: 40, inlay: letters }] }], { w: 256, d: 256 }));
		expect(model).toMatch(/<object id="3" type="model"><components><component objectid="1"\/><component objectid="2"\/><\/components><\/object>/);
		expect(model).toContain('<item objectid="3" transform="1 0 0 0 1 0 0 0 1 30 40 0" printable="1"/>');
		expect(settings).toContain('<part id="2" subtype="normal_part"><metadata key="name" value="Label"/><metadata key="extruder" value="2"/></part>');
		expect(settings).toContain('<metadata key="object_id" value="3"/>');
		// The letters keep their place on the bin: moved as the bin is, not centred on their own.
		const zs = (id: number) => [...model.split(`<object id="${id}"`)[1].split('</object>')[0].matchAll(/z="([-\d.]+)"/g)].map((m) => +m[1]);
		const xs = (id: number) => [...model.split(`<object id="${id}"`)[1].split('</object>')[0].matchAll(/x="([-\d.]+)"/g)].map((m) => +m[1]);
		expect(Math.min(...zs(2))).toBeCloseTo(4.4);
		expect(Math.max(...zs(2))).toBeCloseTo(5);
		expect(Math.min(...xs(2))).toBeCloseTo(-3);
	});

	it('sets a part’s own walls and infill on its object, over the process', () => {
		const settings = { wall_loops: '3', sparse_infill_density: '15%' };
		const { settings: config } = read(bambu3mf([{ name: 'Bins', parts: [{ name: 'bin-a', mesh: box(), x: 30, y: 40, settings }, { name: 'plate', mesh: box(), x: 90, y: 40 }] }], { w: 256, d: 256 }));
		const [first, second] = config.split('<object id=').slice(1);
		expect(first).toContain('<metadata key="wall_loops" value="3"/><metadata key="sparse_infill_density" value="15%"/><part');
		expect(second).not.toContain('wall_loops');
	});

	it('puts brim ears at the outer corners of a part whose brim is painted, by its place in the build', () => {
		const ears = { ...PART_SETTINGS, brim_type: EARS.brim };
		const { files } = read(bambu3mf([{ name: 'Bins', parts: [{ name: 'bin-a', mesh: box(), x: 30, y: 40 }, { name: 'bin-b', mesh: box(), x: 90, y: 40, settings: ears }] }], { w: 256, d: 256 }));
		const [version, line] = strFromU8(files['Metadata/brim_ear_points.txt']).trim().split('\n');
		expect(version).toBe('brim_points_format_version=1');
		// The second item; its four corners about its middle, half its 5 mm height down, as Bambu Studio frames it.
		const [id, points] = line.split('|');
		expect(id).toBe('object_id=2');
		const values = points.split(' ').map(Number);
		const corners = [0, 1, 2, 3].map((i) => values.slice(i * 5, i * 5 + 5));
		expect(corners).toEqual([
			[-5, -10, -2.51, EARS.radius, -1],
			[5, -10, -2.51, EARS.radius, -1],
			[5, 10, -2.51, EARS.radius, -1],
			[-5, 10, -2.51, EARS.radius, -1]
		]);
		expect(read(bambu3mf(plates, { w: 256, d: 256 })).files['Metadata/brim_ear_points.txt']).toBeUndefined();
	});

	it('gives long bins brim ears, and every print the fan off for its first layers', () => {
		expect(binSettings(1, 2).brim_type).toBeUndefined();
		expect(binSettings(3, 1).brim_type).toBe(EARS.brim);
		expect(binSettings(2, 4)).toEqual({ ...PART_SETTINGS, brim_type: EARS.brim });
		expect(JSON.parse(projectSettings(A1, 2)).close_fan_the_first_x_layers).toEqual([String(FAN_OFF_LAYERS), String(FAN_OFF_LAYERS)]);
	});

	it('loads a second filament for labels, when asked', () => {
		const config = JSON.parse(projectSettings(A1, 2));
		expect(config.filament_settings_id).toEqual(['Bambu PLA Basic @BBL A1', 'Bambu PLA Basic @BBL A1']);
		expect(config.filament_colour).toHaveLength(2);
	});

	it('carries the printer settings only when given them', () => {
		expect(read(bambu3mf(plates, { w: 256, d: 256 })).files['Metadata/project_settings.config']).toBeUndefined();
		const withSettings = read(bambu3mf(plates, { w: 256, d: 256 }, { settings: projectSettings(A1) }));
		const config = JSON.parse(strFromU8(withSettings.files['Metadata/project_settings.config']));
		expect(config.printer_settings_id).toBe('Bambu Lab A1 0.4 nozzle');
		expect(config.filament_settings_id).toEqual(['Bambu PLA Basic @BBL A1']);
	});
});

describe('the website’s printer', () => {
	it('lays plates out on a whole 256 mm bed, for any 256 mm Bambu printer', () => {
		expect(WEB_AREA).toEqual({ w: 256, d: 256 });
		expect(bedOf(WEB_AREA)).toEqual({ w: 256, d: 256 });
		const config = JSON.parse(projectSettings(A1));
		expect(config.printable_area).toEqual(['0x0', '256x0', '256x256', '0x256']);
		expect(config.printer_model).toBe('Bambu Lab A1');
	});
});

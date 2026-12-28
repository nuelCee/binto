import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir, platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import type { Plugin } from 'vite';
import { earPoints, earPointsFile, EARS } from '../src/lib/export/ears.ts';
import { FAN_OFF_LAYERS } from '../src/lib/export/printers.ts';
import { fileType, fromOwnPage, openFile, OUT_DIR, readBody, send, stampedName } from './open-in-slicer.ts';

/**
 * "Print drawer": open a drawer's parts in Bambu Studio as a project with several
 * plates (baseplate pieces, bins).
 *
 * Bambu Studio only loads plates from a 3MF that carries a full printer setup;
 * otherwise it warns "invalid config" and drops them. Rather than imitate its
 * format, we ask Bambu Studio's own command line to build the project, using the
 * printer, process and filaments currently selected in the app, so opening it
 * doesn't change anyone's settings.
 *
 *   GET  /api/printer        the selected printer and its bed size
 *   POST /api/print-project  a ZIP of parts/*.stl + manifest.json (plates and positions)
 */

const PRINTER_ROUTE = '/api/printer';
const PROJECT_ROUTE = '/api/print-project';
const BAMBU_DIR = join(homedir(), 'Library', 'Application Support', 'BambuStudio');
const BAMBU_CLI = '/Applications/BambuStudio.app/Contents/MacOS/BambuStudio';
const CLI_TIMEOUT_MS = 180_000;

type Profile = Record<string, unknown>;
type Kind = 'machine' | 'process' | 'filament';

interface Manifest {
	/**
	 * `label`: a bin's letters, in the bin's own frame, to join it as a part in filament 2.
	 * `settings`: the part's own Bambu Studio settings (walls, infill), over the selected process.
	 */
	plates: {
		name: string;
		parts: { file: string; x: number; y: number; label?: string; settings?: Record<string, string> }[];
		tower?: { x: number; y: number };
	}[];
}

class SetupError extends Error {}

/** Bambu Studio's settings file: JSON, sometimes followed by a checksum line. */
async function readAppConfig() {
	const text = await readFile(join(BAMBU_DIR, 'BambuStudio.conf'), 'utf8');
	const conf = JSON.parse(text.slice(0, text.lastIndexOf('}') + 1));
	const presets = conf.presets ?? {};
	if (!presets.machine || !presets.process || !Array.isArray(presets.filaments)) {
		throw new SetupError('Bambu Studio has no printer selected yet. Open it once and pick your printer.');
	}
	return {
		machine: presets.machine as string,
		process: presets.process as string,
		filaments: presets.filaments as string[],
		colors: String(presets.filament_colors ?? '').split(',').filter(Boolean)
	};
}

/** Where every system and user profile lives, by name. */
async function profileIndex(): Promise<Map<string, string>> {
	const index = new Map<string, string>();
	const system = join(BAMBU_DIR, 'system');
	for (const file of await readdir(system).catch(() => [] as string[])) {
		if (!file.endsWith('.json')) continue;
		const vendor = file.slice(0, -5);
		const list = JSON.parse(await readFile(join(system, file), 'utf8'));
		for (const key of ['machine_model_list', 'machine_list', 'process_list', 'filament_list']) {
			for (const e of list[key] ?? []) index.set(e.name, join(system, vendor, e.sub_path));
		}
	}
	// User presets override system ones with the same name.
	const users = join(BAMBU_DIR, 'user');
	for (const id of await readdir(users).catch(() => [] as string[])) {
		for (const kind of ['machine', 'process', 'filament'] as Kind[]) {
			const dir = join(users, id, kind);
			for (const file of await readdir(dir).catch(() => [] as string[])) {
				if (file.endsWith('.json')) index.set(file.slice(0, -5), join(dir, file));
			}
		}
	}
	return index;
}

/** A profile with everything it inherits filled in, as Bambu Studio sees it when selected. */
async function resolveProfile(name: string, index: Map<string, string>, depth = 0): Promise<Profile> {
	const path = index.get(name);
	if (!path || depth > 20) throw new SetupError(`Couldn't find the Bambu Studio profile "${name}".`);
	const own = JSON.parse(await readFile(path, 'utf8')) as Profile;
	const parent = typeof own.inherits === 'string' && own.inherits ? await resolveProfile(own.inherits, index, depth + 1) : {};
	const merged: Profile = { ...parent, ...own, name };
	delete merged.inherits;
	return merged;
}

async function currentSetup() {
	if (platform() !== 'darwin' || !existsSync(BAMBU_CLI)) {
		throw new SetupError('Bambu Studio was not found in Applications.');
	}
	const conf = await readAppConfig();
	const index = await profileIndex();
	const machine = await resolveProfile(conf.machine, index);
	const process = await resolveProfile(conf.process, index);
	const filaments = await Promise.all(
		conf.filaments.map(async (name, i) => {
			const f = await resolveProfile(name, index);
			// Keep the colours loaded in the AMS.
			if (conf.colors[i]) f.filament_colour = [conf.colors[i]];
			return f;
		})
	);
	return { conf, machine, process, filaments };
}

/** A second filament like the first, in black (white, if the first is dark), for labels. */
function secondFilament(first: Profile): Profile {
	const hex = String((first.filament_colour as string[] | undefined)?.[0] ?? '#FFFFFF').replace('#', '');
	const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
	return { ...first, filament_colour: [0.299 * r + 0.587 * g + 0.114 * b > 128 ? '#000000' : '#FFFFFF'] };
}

/** Print area from a profile's `printable_area` corners, e.g. ["0x0", "256x0", "256x256", "0x256"]. */
function bedSize(machine: Profile) {
	const corners = ((machine.printable_area as string[]) ?? []).map((c) => c.split('x').map(Number));
	if (!corners.length) return { w: 256, d: 256 };
	const xs = corners.map((c) => c[0]);
	const ys = corners.map((c) => c[1]);
	return { w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys) };
}

/**
 * Where parts may go: the bed, less the strip beside a corner it keeps clear at its front left
 * (`bed_exclude_area`: the P1 and X1 wipe the nozzle there). As src/lib/export/printers.ts.
 */
function printArea(machine: Profile) {
	const { w, d } = bedSize(machine);
	const keep = ((machine.bed_exclude_area as string[]) ?? []).map((c) => c.split('x').map(Number));
	if (!keep.length || Math.min(...keep.map((c) => c[0])) > 0) return { w, d };
	const kw = Math.max(...keep.map((c) => c[0]));
	return { w: w - kw, d, x0: kw, y0: 0 };
}

function run(cmd: string, args: string[], cwd: string): Promise<void> {
	return new Promise((resolve, reject) =>
		execFile(cmd, args, { cwd, timeout: CLI_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (err, _out, stderr) => {
			if (err) reject(new Error(stderr.split('\n').filter((l) => /error/i.test(l)).at(-1) ?? err.message));
			else resolve();
		})
	);
}

async function handlePrinter(res: ServerResponse) {
	try {
		const { conf, machine } = await currentSetup();
		send(res, 200, { printer: conf.machine, process: conf.process, bed: printArea(machine) });
	} catch (err) {
		send(res, err instanceof SetupError ? 501 : 500, { error: err instanceof Error ? err.message : String(err) });
	}
}

/** A request the server can't use (bad ZIP or manifest). */
class BadRequest extends Error {}

/**
 * Build a Bambu Studio project from a ZIP of parts/*.stl + manifest.json, using the
 * printer setup selected in Bambu Studio. Returns where it was saved.
 */
export async function buildProject(zip: Uint8Array, name: string | null) {
	const setup = await currentSetup();

	let files: Record<string, Uint8Array>;
	let manifest: Manifest;
	try {
		files = unzipSync(zip);
		manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
	} catch {
		throw new BadRequest('Expected a ZIP with manifest.json');
	}
	const parts = Object.keys(files).filter((f) => f !== 'manifest.json');
	if (!parts.every((f) => /^parts\/[a-z0-9-]+\.stl$/.test(f) && fileType(files[f]) === 'stl')) {
		throw new BadRequest('Parts must be binary STL files in parts/');
	}
	if (!manifest.plates?.length || manifest.plates.some((p) => !p.parts.every((part) => files[`parts/${part.file}`] && (!part.label || files[`parts/${part.label}`])))) {
		throw new BadRequest('The manifest names a part that is missing');
	}

	const out = join(OUT_DIR, `${stampedName(name)}.3mf`);
	const work = await mkdtemp(join(tmpdir(), 'binto-'));
	try {
		await mkdir(join(work, 'parts'));
		for (const f of parts) await writeFile(join(work, f), files[f]);
		const profile = async (file: string, p: Profile) => (await writeFile(join(work, file), JSON.stringify(p)), join(work, file));
		// Each plate's prime tower (Bambu Studio keeps one spot per plate), where any print in two filaments.
		const towers = manifest.plates.some((p) => p.tower)
			? {
					wipe_tower_x: manifest.plates.map((p) => String(p.tower?.x ?? 15)),
					wipe_tower_y: manifest.plates.map((p) => String(p.tower?.y ?? printArea(setup.machine).d - 60))
				}
			: {};
		const settings = [await profile('machine.json', setup.machine), await profile('process.json', { ...setup.process, ...towers })];
		// Labels in a second filament need a second one loaded: the AMS's second, or the first again in black.
		const twoColour = manifest.plates.some((p) => p.parts.some((part) => part.label));
		const chosen = twoColour && setup.filaments.length < 2 ? [...setup.filaments, secondFilament(setup.filaments[0])] : setup.filaments;
		// The part cooling fan off for the first layers (at least FAN_OFF_LAYERS), so corners stay down.
		const loaded = chosen.map((f) => ({
			...f,
			close_fan_the_first_x_layers: ((f.close_fan_the_first_x_layers as string[] | undefined) ?? ['1']).map((n) => String(Math.max(Number(n) || 0, FAN_OFF_LAYERS)))
		}));
		const filaments = await Promise.all(loaded.map((f, i) => profile(`filament-${i + 1}.json`, f)));

		// Each part is listed on its own: copies of one object would be offset from the first copy.
		// A bin's letters share its number, so Bambu Studio joins them into one object, in filament 2.
		let joined = 0;
		const object = (file: string, x: number, y: number, filament: number, group?: number, settings?: Record<string, string>) => ({
			path: join(work, 'parts', file),
			count: 1,
			filaments: [filament],
			...(group && { assemble_index: [group] }),
			...(settings && { print_params: settings }),
			pos_x: [x],
			pos_y: [y],
			pos_z: [0]
		});
		const assemble = {
			plates: manifest.plates.map((plate) => ({
				plate_name: plate.name,
				need_arrange: false,
				objects: plate.parts.flatMap((part) => {
					if (!part.label) return [object(part.file, part.x, part.y, 1, undefined, part.settings)];
					const n = ++joined;
					return [object(part.file, part.x, part.y, 1, n, part.settings), object(part.label, part.x, part.y, 2, n)];
				})
			}))
		};
		await writeFile(join(work, 'assemble.json'), JSON.stringify(assemble));
		await mkdir(OUT_DIR, { recursive: true });
		await run(
			BAMBU_CLI,
			[
				'--load-settings', settings.join(';'),
				'--load-filaments', filaments.join(';'),
				'--load-assemble-list', join(work, 'assemble.json'),
				'--export-3mf', out
			],
			work
		).catch((err) => {
			throw new Error(`Bambu Studio couldn't build the project: ${err.message}`);
		});
		if (!existsSync(out)) throw new Error('Bambu Studio did not write the project');
		await addEars(out, manifest, files);
		return { path: out, plates: manifest.plates.length, printer: setup.conf.machine };
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}

/** The vertices of a binary STL, as a mesh's positions (its triangles aren't needed). */
function stlPositions(stl: Uint8Array): Float32Array {
	const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
	const count = view.getUint32(80, true);
	const positions = new Float32Array(count * 9);
	for (let t = 0; t < count; t++) for (let k = 0; k < 9; k++) positions[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
	return positions;
}

/**
 * Put brim ears on the parts whose brim is painted for them, in the project Bambu Studio's
 * command line wrote (it can't be given them). Its objects are the manifest's parts in order, a
 * bin's letters joined into its bin.
 */
async function addEars(path: string, manifest: Manifest, files: Record<string, Uint8Array>) {
	const parts = manifest.plates.flatMap((p) => p.parts);
	const ears = parts.flatMap((part, i) =>
		part.settings?.brim_type === EARS.brim ? [{ index: i + 1, points: earPoints({ positions: stlPositions(files[`parts/${part.file}`]), indices: new Uint32Array() }) }] : []
	);
	if (!ears.length) return;
	const project = unzipSync(new Uint8Array(await readFile(path)));
	project['Metadata/brim_ear_points.txt'] = new TextEncoder().encode(earPointsFile(ears));
	await writeFile(path, zipSync(project, { level: 6 }));
}

async function handleProject(req: IncomingMessage, res: ServerResponse) {
	if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
	if (!fromOwnPage(req)) return send(res, 403, { error: 'Requests must come from the Binto page' });
	try {
		const url = new URL(req.url ?? '', 'http://localhost');
		const project = await buildProject(await readBody(req), url.searchParams.get('name'));
		await openFile(project.path);
		send(res, 200, { ok: true, ...project });
	} catch (err) {
		const status = err instanceof SetupError ? 501 : err instanceof BadRequest ? 400 : 500;
		send(res, status, { error: err instanceof Error ? err.message : String(err) });
	}
}

export function bambuProject(): Plugin {
	const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
		const path = req.url?.split('?')[0];
		if (path === PRINTER_ROUTE) handlePrinter(res);
		else if (path === PROJECT_ROUTE) handleProject(req, res).catch((err) => send(res, 500, { error: String(err) }));
		else next();
	};
	return {
		name: 'binto:bambu-project',
		configureServer: (server) => void server.middlewares.use(middleware),
		configurePreviewServer: (server) => void server.middlewares.use(middleware)
	};
}

import { formatClearance } from '../geometry/build';
import { binShape, labelShape, buildBaseplate, buildBaseplatePieces, buildBaseplateTest, buildBin, buildBinLabel, buildFitTest, holdModel, modelFile } from '../geometry/client';
import { binBases, bodyHeight, computeGrid, isWholeUnits, labelInlaid, plateFloor, roundedSpots } from '../gridfinity/layout';
import { BASEPLATE_TEST, BIN_CLEARANCE, GRID } from '../gridfinity/spec';
import { splitBaseplate, testStrips } from '../gridfinity/split';
import type { Bin, CornerStyle, Cutout, Drawer, DrawerLayout, Project } from '../gridfinity/types';
import { strToU8, zipSync } from 'fflate';
import { savePhoto } from '../state/photos';
import { AS_IT_IS, turnMesh, undone } from '../models/turn';
import { bintoName, isZip, packBinto, photoIds, unpackBinto, type PhotoFile } from './binto';
import type { MeshData } from '../geometry/build';
import { holderKind } from '../pegboard/bin';
import { holderPieces } from '../pegboard/holder-meshes';
import { labelColoured, type Holder } from '../pegboard/types';
import { arrangeOnBed, standOnBed } from './arrange';
import type { BambuPlate } from './bambu3mf';
import { bedOf, binSettings, PART_SETTINGS, type PartSettings, type PrintArea } from './printers';
import { filamentGrams } from './filament';
import { packPlates, PLATE_GAP, type PlatePart } from './plates';
import { download, mergeMeshes, to3mf, toStl, type NamedMesh } from './files';

/** An imported model's name, as a file's. */
const modelName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'import';

export const binName = (bin: Bin) =>
	bin.model ? modelName(bin.model.name) : `bin-${bin.w}x${bin.d}x${isWholeUnits(bin) ? `${Math.round(bin.heightUnits)}u` : `${bodyHeight(bin)}mm`}${bin.style === 'solid' ? '-solid' : ''}`;

export async function exportBinStl(bin: Bin, corners: CornerStyle | undefined) {
	download(toStl(await buildBin(bin, corners)), `${binName(bin)}.stl`, 'model/stl');
}

export async function exportBaseplateStl(layout: DrawerLayout) {
	const { width, depth } = layout.drawer;
	download(toStl(await buildBaseplate(layout.drawer, roundedSpots(layout.bins, layout.corners))), `baseplate-${width}x${depth}.stl`, 'model/stl');
}

/** A drawer's bins and baseplate, placed as they sit in the drawer, shifted along by `dx` mm. */
async function layoutParts(layout: DrawerLayout, dx = 0, prefix = ''): Promise<NamedMesh[]> {
	const grid = computeGrid(layout.drawer);
	// Stacked bins go where they stand.
	const bases = binBases(layout.bins);
	const parts: NamedMesh[] = await Promise.all(
		layout.bins.map(async (bin) => ({
			name: prefix + binName(bin),
			mesh: await buildBin(bin, layout.corners),
			offset: [dx + grid.offsetX + (bin.x + bin.w / 2) * GRID, -(grid.offsetY + (bin.y + bin.d / 2) * GRID), plateFloor(layout.drawer) + (bases.get(bin.id) ?? 0)] as [
				number,
				number,
				number
			]
		}))
	);
	parts.unshift({ name: `${prefix}baseplate`, mesh: await buildBaseplate(layout.drawer, roundedSpots(layout.bins, layout.corners)), offset: [dx, 0, 0] });
	return parts;
}

/** Every bin (and the baseplate) as separate objects, placed as they sit in the drawer. */
export async function exportLayout3mf(layout: DrawerLayout, name = 'gridfinity-layout') {
	download(to3mf(await layoutParts(layout)), `${name}.3mf`, 'model/3mf');
}

/** A pegboard to print: the holders hung on it. */
export interface BoardPrint {
	name: string;
	holders: Holder[];
}

/**
 * Every printed piece of these boards' holders, standing as it hangs (that's how they print),
 * its footprint centred on the origin. Pieces that can't be built are counted, and left out.
 */
/**
 * A single hook turned to print on the end of its peg (it hangs lying along its axis): its
 * tile's face flat on the bed, the stem and the twist lock rising from it.
 */
function onItsEnd({ positions, indices }: MeshData): MeshData {
	const p = new Float32Array(positions.length);
	// A quarter turn about X: out from the board (−Y) becomes down.
	for (let i = 0; i < p.length; i += 3) [p[i], p[i + 1], p[i + 2]] = [positions[i], -positions[i + 2], positions[i + 1]];
	return { positions: p, indices };
}

/**
 * A rack turned over to print: the top of its bar flat on the bed, and its hooks' tabs with it
 * (their undersides can't print as it hangs), needing no supports.
 */
function turnedOver({ positions, indices }: MeshData): MeshData {
	const p = new Float32Array(positions.length);
	// A half turn about X.
	for (let i = 0; i < p.length; i += 3) [p[i], p[i + 1], p[i + 2]] = [positions[i], -positions[i + 1], -positions[i + 2]];
	return { positions: p, indices };
}

/** A holder's piece turned the way it prints: a hook on its end, a rack turned over, an imported one as its file has it, the rest as they hang. */
const asPrinted = (holder: Holder, mesh: MeshData) => (holder.model ? turnMesh(mesh, undone(holder.model.turned ?? AS_IT_IS)) : holder.hanger ? onItsEnd(mesh) : holder.rack ? turnedOver(mesh) : mesh);

/** Whether a holder needs supports as it prints: one shaped round a tool (its hooks' tips), a hook (its tongue), and a bin (its clip's teeth, or its hooks' tabs). An imported one is its maker's to say. */
export const needsSupports = (holder: Holder) => !holder.rack && !holder.model;

/** How a holder prints: as PART_SETTINGS has it, but an imported one as the process does, like any model opened in the slicer. */
export const holderSettings = (holder: Holder) => (holder.model ? undefined : PART_SETTINGS);

/**
 * Holders' pieces, each stood on the bed; a pegboard bin whose label prints in two colours brings
 * its letters along. `supports`: whether a piece prints as it hangs, its hooks needing holding up.
 */
async function holderParts(boards: BoardPrint[]) {
	const parts: { name: string; mesh: MeshData; w: number; d: number; inlay?: MeshData; supports: boolean; settings?: PartSettings }[] = [];
	let failed = 0;
	for (const board of boards) {
		for (const [h, holder] of board.holders.entries()) {
			const pieces = await holderPieces(holder);
			for (const [i, piece] of pieces.entries()) {
				if (!piece.ok) {
					failed++;
					continue;
				}
				const name = `${boards.length > 1 ? `${board.name} · ` : ''}${holderKind(holder).toLowerCase()}-${h + 1}${pieces.length > 1 ? `-piece-${i + 1}` : ''}`;
				if (labelColoured(holder) && piece.label?.indices.length) {
					const { with: inlay, ...stood } = standOnBed(piece.mesh, piece.label);
					parts.push({ name, ...stood, inlay, supports: needsSupports(holder), settings: holderSettings(holder) });
				} else parts.push({ name, ...standOnBed(asPrinted(holder, piece.mesh)), supports: needsSupports(holder), settings: holderSettings(holder) });
			}
		}
	}
	return { parts, failed };
}

/** One holder's pieces, laid out on the bed side by side, each turned the way it prints. Throws if none can be built. */
export async function holderOnBed(holder: Holder, name: string): Promise<MeshData> {
	const { parts } = await holderParts([{ name, holders: [holder] }]);
	if (!parts.length) throw new Error(`${name} can’t be built as it is. Open it and check its pieces.`);
	return mergeMeshes(arrangeOnBed(parts));
}

/** One pegboard bin, rack or holder as an STL, its pieces side by side. */
export async function exportHolderStl(holder: Holder, name: string) {
	download(toStl(await holderOnBed(holder, name)), `${name}.stl`, 'model/stl');
}

/** Grams of PLA to print these drawers (every bin and baseplate) and holders (see filament.ts). */
export async function drawersFilament(drawers: DrawerLayout[], boards: BoardPrint[] = []): Promise<number> {
	const meshes = await Promise.all(
		drawers.flatMap((layout) => [
			buildBaseplate(layout.drawer, roundedSpots(layout.bins, layout.corners)),
			...layout.bins.map((bin) => buildBin(bin, layout.corners))
		])
	);
	meshes.push(...(await holderParts(boards)).parts.map((p) => p.mesh));
	return meshes.reduce((g, mesh) => g + filamentGrams(mesh), 0);
}

/** Save every drawer on the canvas, and the photos its tools were traced from, to a .binto file. */
export async function downloadBinto(project: Project) {
	const photos = new Map<string, PhotoFile>();
	for (const id of photoIds(project)) {
		// A photo the browser has lost (or can't read) is left out; the layout still saves.
		try {
			const photo = await modelFile(id);
			if (photo) photos.set(id, { bytes: new Uint8Array(await photo.arrayBuffer()), type: photo.type });
		} catch {
			// Skipped.
		}
	}
	download(packBinto(project, photos), bintoName(project));
}

/**
 * The layout in a file "Open…" was given: a .binto, whose photos go back into this
 * browser's storage, or an older .json save. Throws if it can't be read.
 */
export async function readLayoutFile(file: File): Promise<unknown> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!isZip(bytes)) return JSON.parse(new TextDecoder().decode(bytes));
	const { layout, photos } = unpackBinto(bytes);
	for (const [id, { bytes, type }] of photos) {
		const blob = new Blob([bytes as BlobPart], { type });
		// A model is what prints: where it can't be kept (a private window), it stays while the page is open.
		if (!(await savePhoto(id, blob)) && type === 'model/stl') holdModel(id, blob);
	}
	return layout;
}

/** A traced tool's fit-test plates, side by side as one mesh. */
export async function fitTestOnBed(cutout: Cutout, clearances: number[]): Promise<MeshData> {
	const meshes = await buildFitTest(cutout, clearances);
	return mergeMeshes(arrangeOnBed(meshes.map((mesh, i) => ({ name: `fit-${formatClearance(clearances[i])}`, mesh }))));
}

/**
 * What a print project's parts are made of: meshes by key, which bin each shape is, their names,
 * labels' letters, and how each bin prints (see binSettings).
 */
interface PartFiles {
	files: Map<string, MeshData>;
	keys: Map<string, string>;
	names: Map<string, string>;
	inlays: Map<string, string>;
	settings: Map<string, PartSettings>;
}

/**
 * Bins as parts for plates, identical ones sharing one mesh. A bin whose label prints in two
 * colours brings its letters along, as a part of their own for the second filament.
 */
async function binPlateParts(bins: Bin[], corners: CornerStyle | undefined, { files, keys, names, inlays, settings }: PartFiles): Promise<PlatePart[]> {
	const parts: PlatePart[] = [];
	for (const bin of bins) {
		const twoColour = labelInlaid(bin);
		const shape = JSON.stringify(binShape(bin, corners)) + (twoColour ? ':two-colour' + JSON.stringify(labelShape(bin, corners)) : '');
		let key = keys.get(shape);
		if (!key) {
			key = `bin-${keys.size + 1}`;
			keys.set(shape, key);
			files.set(key, await buildBin(bin, corners));
			names.set(key, binName(bin));
			// An imported one prints as the process has it, like any model opened in the slicer.
			if (!bin.model) settings.set(key, binSettings(bin.w, bin.d));
			if (twoColour) {
				const letters = await buildBinLabel(bin, corners);
				if (letters.indices.length) {
					files.set(`${key}-label`, letters);
					inlays.set(key, `${key}-label`);
				}
			}
		}
		const [w, d] = bin.model?.size ?? [bin.w * GRID - BIN_CLEARANCE, bin.d * GRID - BIN_CLEARANCE];
		parts.push({ key, w, d });
	}
	return parts;
}

/** Bins on their own plates (a bin card's Print, where a label prints in two colours). */
export async function binsProject(bins: Bin[], corners: CornerStyle | undefined, bed: PrintArea): Promise<DrawerProject> {
	const store: PartFiles = { files: new Map(), keys: new Map(), names: new Map(), inlays: new Map(), settings: new Map() };
	const parts = await binPlateParts(bins, corners, store);
	const project = packProject(
		[{ name: 'Bins', parts, tower: parts.some((p) => store.inlays.has(p.key)) }],
		store.files,
		store.names,
		bed,
		store.inlays,
		store.settings
	);
	return { ...project, holders: 0, holdersFailed: 0, supports: false };
}

export interface DrawerProject {
	/** ZIP of parts/*.stl and manifest.json, for the local server (vite-plugins/bambu-project.ts). */
	zip: Uint8Array;
	plates: number;
	/** The same plates as meshes placed on them, and the whole bed they're for: the website writes these into a Bambu 3MF. */
	layout: BambuPlate[];
	bed: { w: number; d: number };
	/** Every part on its own, for opening as one file when plates aren't available. */
	meshes: { name: string; mesh: MeshData }[];
	/** Holder pieces on the plates, and any that couldn't be built (left out). */
	holders: number;
	holdersFailed: number;
	/** Whether any holder piece prints as it hangs, its hooks needing supports. */
	supports: boolean;
}

/**
 * Several drawers in one print project. Each drawer's baseplate pieces and bins get their
 * own plates (named after the drawer when there's more than one), and identical bins share
 * one file, even across drawers. Pegboard holders get plates of their own, each piece
 * standing as it hangs. (The baseplate fit test prints on its own: baseplateTestsProject.)
 */
export async function drawersProject(
	drawers: { layout: DrawerLayout; name: string }[],
	bed: PrintArea,
	boards: BoardPrint[] = []
): Promise<DrawerProject> {
	const files = new Map<string, MeshData>();
	/** Each labelled bin's letters, as a part of their own to print in the second filament. */
	const inlays = new Map<string, string>();
	const groups: { name: string; parts: PlatePart[]; tower?: boolean }[] = [];
	const keys = new Map<string, string>();
	const names = new Map<string, string>();
	const settings = new Map<string, PartSettings>();

	for (const [n, { layout, name }] of drawers.entries()) {
		const label = (group: string) => (drawers.length > 1 ? `${name} · ${group}` : group);
		const plate = drawers.length > 1 ? `drawer-${n + 1}-baseplate` : 'baseplate';

		const pieces = splitBaseplate(layout.drawer, bed.w - 2 * PLATE_GAP, bed.d - 2 * PLATE_GAP);
		const pieceMeshes = await buildBaseplatePieces(layout.drawer, pieces, roundedSpots(layout.bins, layout.corners));
		groups.push({
			name: label('Baseplate'),
			parts: pieces.map((p, i) => {
				const key = `${plate}-${i + 1}`;
				files.set(key, pieceMeshes[i]);
				return { key, w: p.x1 - p.x0, d: p.y1 - p.y0 };
			})
		});

		const binParts = await binPlateParts(layout.bins, layout.corners, { files, keys, names, inlays, settings });
		groups.push({ name: label('Bins'), parts: binParts, tower: binParts.some((p) => inlays.has(p.key)) });
	}

	const holders = await holderParts(boards);
	const holderPlates = holders.parts.map((p, k) => {
		const key = `holder-${k + 1}`;
		files.set(key, p.mesh);
		names.set(key, p.name);
		if (p.settings) settings.set(key, p.settings);
		if (p.inlay) {
			files.set(`${key}-label`, p.inlay);
			inlays.set(key, `${key}-label`);
		}
		return { key, w: p.w, d: p.d };
	});
	groups.push({ name: 'Holders', parts: holderPlates, tower: holderPlates.some((p) => inlays.has(p.key)) });

	return {
		...packProject(groups, files, names, bed, inlays, settings),
		holders: holderPlates.length,
		holdersFailed: holders.failed,
		supports: holders.parts.some((p) => p.supports)
	};
}

/**
 * A drawer's baseplate test at several sizes (see BaseplateFitTest), every size's strips
 * together, on as few plates as they take: one, for most drawers.
 */
export async function baseplateTestsProject(sizes: { width: number; depth: number }[], bed: PrintArea): Promise<DrawerProject> {
	const files = new Map<string, MeshData>();
	const names = new Map<string, string>();
	const parts: PlatePart[] = [];
	for (const size of sizes) parts.push(...(await testParts({ ...size, height: 0 }, bed, files, names)));
	// Set by set, piece by piece, so the plate reads like the drawer: not sorted by length.
	const project = packProject([{ name: 'Baseplate fit test', parts, inOrder: true }], files, names, bed);
	return { ...project, holders: 0, holdersFailed: 0, supports: false };
}

/**
 * A drawer's baseplate test strips, cut where its plate is for this bed, each lying lengthwise:
 * the ones along the front, from the left, then the ones up the side, from the front (counted
 * from the L's corner, as the numbers on them are), each named for Bambu Studio's object list.
 */
async function testParts(drawer: Drawer, bed: PrintArea, files: Map<string, MeshData>, names: Map<string, string>): Promise<PlatePart[]> {
	const strips = testStrips(splitBaseplate(drawer, bed.w - 2 * PLATE_GAP, bed.d - 2 * PLATE_GAP), BASEPLATE_TEST.band);
	const meshes = await buildBaseplateTest(drawer, strips);
	const set = `${drawer.width}x${drawer.depth}`;
	const across = strips.across.map((p, i) => ({ mesh: meshes[i], length: p.x1 - p.x0, name: `Width ${drawer.width} · piece ${i + 1} of ${strips.across.length}` }));
	// Up the side: built from the back, numbered from the front.
	const along = strips.along
		.map((p, j) => ({ mesh: meshes[strips.across.length + j], length: p.y1 - p.y0, name: '' }))
		.reverse()
		.map((s, j, all) => ({ ...s, name: `Depth ${drawer.depth} · piece ${j + 1} of ${all.length}` }));
	return [...across, ...along].map(({ mesh, length, name }, i) => {
		const key = `test-${set}-${i + 1}`;
		files.set(key, mesh);
		names.set(key, name);
		return { key, w: BASEPLATE_TEST.band, d: length, set };
	});
}


/**
 * Parts in groups packed onto plates, as a ZIP of parts/*.stl and manifest.json. They're packed in the print area, then placed on the bed past any kept-clear corner.
 */
function packProject(
	groups: { name: string; parts: PlatePart[]; inOrder?: boolean; tower?: boolean }[],
	files: Map<string, MeshData>,
	names: Map<string, string>,
	area: PrintArea,
	inlays = new Map<string, string>(),
	own = new Map<string, PartSettings>()
) {
	/** How a part prints: as its own settings say, or else as the process has it. */
	const settingsOf = (key: string) => own.get(key);
	const { plates: packed } = packPlates(groups, area);
	const [x0, y0] = [area.x0 ?? 0, area.y0 ?? 0];
	// A prime tower only where something on the plate prints in the second filament.
	const plates = packed.map(({ tower, ...p }) => ({
		...p,
		parts: p.parts.map((part) => ({ ...part, x: part.x + x0, y: part.y + y0 })),
		...(tower && p.parts.some((part) => inlays.has(part.key)) && { tower: { x: tower.x + x0, y: tower.y + y0 } })
	}));
	const manifest = {
		plates: plates.map((p) => ({
			name: p.name,
			parts: p.parts.map(({ key, x, y }) => ({
				file: `${key}.stl`,
				x,
				y,
				...(inlays.has(key) && { label: `${inlays.get(key)}.stl` }),
				...(settingsOf(key) && { settings: settingsOf(key) })
			})),
			...(p.tower && { tower: p.tower })
		}))
	};
	const zipFiles: Record<string, Uint8Array> = { 'manifest.json': strToU8(JSON.stringify(manifest)) };
	for (const [key, mesh] of files) zipFiles[`parts/${key}.stl`] = toStl(mesh);
	return {
		zip: zipSync(zipFiles, { level: 1 }),
		plates: plates.length,
		layout: plates.map((p) => ({
			name: p.name,
			parts: p.parts.map(({ key, x, y }) => ({
				name: names.get(key) ?? key,
				mesh: files.get(key)!,
				x,
				y,
				...(inlays.has(key) && { inlay: files.get(inlays.get(key)!)! }),
				settings: settingsOf(key)
			})),
			...(p.tower && { tower: p.tower })
		})),
		bed: bedOf(area),
		meshes: plates.flatMap((p) => p.parts.map(({ key }) => ({ name: names.get(key) ?? key, mesh: files.get(key)! })))
	};
}

/** All of a drawer's parts as one STL laid out in rows, for when plates aren't available. */
export function mergedStl(meshes: { name: string; mesh: MeshData }[]): Uint8Array {
	return toStl(mergeMeshes(arrangeOnBed(meshes)));
}

import { strToU8, zipSync } from 'fflate';
import type { MeshData } from '../geometry/build';
import { earPoints, earPointsFile, EARS } from './ears';
import { esc } from './files';
import type { PartSettings } from './printers';

/**
 * A Bambu Studio project with plates, written in the browser: what the website hands Bambu
 * Studio to open (see slicer.ts), where running locally asks Bambu Studio's own command line
 * to build it (vite-plugins/bambu-project.ts).
 *
 * Bambu Studio reads plates only from a 3MF it takes for its own: the model says Bambu Studio
 * made it, and Metadata/model_settings.config lists each plate's objects. Its plates sit in a
 * grid, each a bed and a fifth apart; parts are placed on them by their centres. Printer and
 * filament settings (Metadata/project_settings.config) are left out unless given, so opening
 * it keeps whatever printer the person has chosen. A part's own settings (walls, infill) go on its
 * object, over whatever process is chosen; a part whose brim is painted gets ears at its corners
 * (Metadata/brim_ear_points.txt, see earPoints).
 */

export interface BambuPlate {
	name: string;
	/**
	 * Each part's centre on the plate (mm from its front-left corner). `inlay`: a bin's label
	 * letters, in the bin's own frame, made a second part of it that prints in filament 2.
	 */
	parts: { name: string; mesh: MeshData; x: number; y: number; inlay?: MeshData; settings?: PartSettings }[];
	/** Where its prime tower goes (its front-left corner, mm), when it prints in two filaments. */
	tower?: { x: number; y: number };
}

export interface BambuOptions {
	/** The Application the model names. Bambu Studio must see itself there to read the plates. */
	application?: string;
	/** A Bambu project_settings.config (JSON), to carry printer and filament settings. */
	settings?: string;
}

/** The Bambu Studio this is written as; older than any current one, so none warns it's newer. */
const APPLICATION = 'BambuStudio-02.00.00.00';
/** Plates are laid out a bed and a fifth apart (Bambu Studio's own spacing). */
const PLATE_STRIDE = 1.2;

/** How to move a mesh so its footprint is centred on the origin and it stands on Z = 0. */
function standingShift({ positions }: MeshData): number[] {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < positions.length; i += 3) {
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], positions[i + k]);
			max[k] = Math.max(max[k], positions[i + k]);
		}
	}
	return [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]];
}

/** A mesh as 3MF, moved by `shift` (by default, to stand centred on the origin). */
function meshXml(mesh: MeshData, shift = standingShift(mesh)): string {
	const idx = mesh.indices;
	const p = new Float32Array(mesh.positions.length);
	for (let i = 0; i < p.length; i++) p[i] = mesh.positions[i] + shift[i % 3];
	const parts: string[] = ['<mesh><vertices>'];
	for (let i = 0; i < p.length; i += 3) parts.push(`<vertex x="${+p[i].toFixed(4)}" y="${+p[i + 1].toFixed(4)}" z="${+p[i + 2].toFixed(4)}"/>`);
	parts.push('</vertices><triangles>');
	for (let i = 0; i < idx.length; i += 3) parts.push(`<triangle v1="${idx[i]}" v2="${idx[i + 1]}" v3="${idx[i + 2]}"/>`);
	parts.push('</triangles></mesh>');
	return parts.join('');
}

/**
 * The settings with each plate's prime tower placed (Bambu Studio keeps one spot per plate), where
 * any print in two filaments: in the corner kept clear for it, else at the back left.
 */
function withTowers(settings: string, plates: BambuPlate[], bed: { w: number; d: number }): string {
	if (!plates.some((p) => p.tower)) return settings;
	const config = JSON.parse(settings);
	config.wipe_tower_x = plates.map((p) => String(p.tower?.x ?? 15));
	config.wipe_tower_y = plates.map((p) => String(p.tower?.y ?? bed.d - 60));
	return JSON.stringify(config);
}

export function bambu3mf(plates: BambuPlate[], bed: { w: number; d: number }, options: BambuOptions = {}): Uint8Array {
	const cols = Math.ceil(Math.sqrt(plates.length));
	const objects: string[] = [];
	const items: string[] = [];
	const settings: string[] = [];
	const plateSettings: string[] = [];
	const ears: { index: number; points: [number, number, number][] }[] = [];
	let id = 0;
	plates.forEach((plate, n) => {
		const [ox, oy] = [(n % cols) * bed.w * PLATE_STRIDE, -Math.floor(n / cols) * bed.d * PLATE_STRIDE];
		const instances: string[] = [];
		for (const part of plate.parts) {
			const own = Object.entries(part.settings ?? {})
				.map(([key, value]) => `<metadata key="${esc(key)}" value="${esc(value)}"/>`)
				.join('');
			const name = `<metadata key="name" value="${esc(part.name)}"/>`;
			let objectId: number;
			if (part.inlay) {
				// The bin and its letters as two parts of one object, the letters moved with the bin.
				const shift = standingShift(part.mesh);
				const [body, letters] = [++id, ++id];
				objectId = ++id;
				objects.push(`<object id="${body}" type="model">${meshXml(part.mesh, shift)}</object>`);
				objects.push(`<object id="${letters}" type="model">${meshXml(part.inlay, shift)}</object>`);
				objects.push(`<object id="${objectId}" type="model"><components><component objectid="${body}"/><component objectid="${letters}"/></components></object>`);
				settings.push(
					`<object id="${objectId}">${name}<metadata key="extruder" value="1"/>${own}` +
						`<part id="${body}" subtype="normal_part">${name}<metadata key="extruder" value="1"/></part>` +
						`<part id="${letters}" subtype="normal_part"><metadata key="name" value="Label"/><metadata key="extruder" value="2"/></part></object>`
				);
			} else {
				objectId = ++id;
				objects.push(`<object id="${objectId}" type="model">${meshXml(part.mesh)}</object>`);
				settings.push(`<object id="${objectId}">${name}<metadata key="extruder" value="1"/>${own}<part id="${objectId}" subtype="normal_part">${name}</part></object>`);
			}
			items.push(`<item objectid="${objectId}" transform="1 0 0 0 1 0 0 0 1 ${ox + part.x} ${oy + part.y} 0" printable="1"/>`);
			// Bambu Studio numbers its objects as the build lists them.
			if (part.settings?.brim_type === EARS.brim) ears.push({ index: items.length, points: earPoints(part.mesh) });
			instances.push(
				`<model_instance><metadata key="object_id" value="${objectId}"/><metadata key="instance_id" value="0"/><metadata key="identify_id" value="${objectId}"/></model_instance>`
			);
		}
		plateSettings.push(
			`<plate><metadata key="plater_id" value="${n + 1}"/><metadata key="plater_name" value="${esc(plate.name)}"/><metadata key="locked" value="false"/>${instances.join('')}</plate>`
		);
	});

	const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">
<metadata name="Application">${esc(options.application ?? APPLICATION)}</metadata>
<metadata name="BambuStudio:3mfVersion">1</metadata>
<metadata name="Title">Binto</metadata>
<resources>
${objects.join('\n')}
</resources>
<build>${items.join('')}</build>
</model>`;
	const modelSettings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
${settings.join('\n')}
${plateSettings.join('\n')}
</config>`;
	const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="gcode" ContentType="text/x.gcode"/>
</Types>`;
	const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

	return zipSync(
		{
			'[Content_Types].xml': strToU8(contentTypes),
			'_rels/.rels': strToU8(rels),
			'3D/3dmodel.model': strToU8(model),
			'Metadata/model_settings.config': strToU8(modelSettings),
			...(options.settings && { 'Metadata/project_settings.config': strToU8(withTowers(options.settings, plates, bed)) }),
			...(ears.length && { 'Metadata/brim_ear_points.txt': strToU8(earPointsFile(ears)) })
		},
		{ level: 6 }
	);
}

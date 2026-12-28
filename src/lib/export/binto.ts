import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Project } from '../gridfinity/types';

/**
 * A .binto file: a zip holding the layout and the photos its traced tools came from,
 * so a layout opened anywhere can still be re-traced against its photos.
 *
 *   layout.json        the project, as kept in the browser
 *   photos/<id>.<ext>  each photo a cutout or holder refers to (`source.photoId`), as taken
 *   models/<id>.stl    each imported model's file (`model.id`), as it was brought in
 *
 * Rename it to .zip and it opens like any other zip.
 */

export interface PhotoFile {
	bytes: Uint8Array;
	type: string;
}

const LAYOUT = 'layout.json';
const STL = 'model/stl';
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'image/webp': 'webp', [STL]: 'stl' };
const TYPE = Object.fromEntries(Object.entries(EXT).map(([type, ext]) => [ext, type]));
/** Photo ids are made by `uid()`; anything else in a file is ignored. */
const PHOTO = /^(?:photos|models)\/([\w-]+)\.(\w+)$/;

/** Every file the project refers to: photos tools were traced from, and imported models' STLs, all kept together. */
export function photoIds(project: Project): string[] {
	const ids = [
		...project.drawers.flatMap((d) => d.bins.flatMap((b) => [b.model?.id, ...b.cutouts.map((c) => c.source?.photoId)])),
		...(project.pegboards ?? []).flatMap((p) => p.holders.flatMap((h) => [h.model?.id, h.source?.photoId]))
	];
	return [...new Set(ids.filter((id): id is string => !!id))];
}

export function packBinto(project: Project, photos: Map<string, PhotoFile>): Uint8Array {
	const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { [LAYOUT]: strToU8(JSON.stringify(project, null, 2)) };
	// Photos are compressed already: store them as they are, so saving stays quick.
	for (const [id, { bytes, type }] of photos)
		if (type === STL) files[`models/${id}.stl`] = bytes;
		else files[`photos/${id}.${EXT[type] ?? 'jpg'}`] = [bytes, { level: 0 }];
	return zipSync(files, { level: 6 });
}

/** Whether these bytes are a zip (a .binto), rather than an older .json save. */
export const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

/** The layout (still to be checked by the caller) and photos in a .binto file. Throws if it isn't one. */
export function unpackBinto(bytes: Uint8Array): { layout: unknown; photos: Map<string, PhotoFile> } {
	const files = unzipSync(bytes);
	if (!files[LAYOUT]) throw new Error('No layout in this file');
	const photos = new Map<string, PhotoFile>();
	for (const [path, data] of Object.entries(files)) {
		const m = PHOTO.exec(path);
		if (m) photos.set(m[1], { bytes: data, type: TYPE[m[2].toLowerCase()] ?? 'image/jpeg' });
	}
	return { layout: JSON.parse(strFromU8(files[LAYOUT])), photos };
}

/** A file name for the project: its drawer's name, or Binto's when there are several. */
export function bintoName(project: Project): string {
	const name = project.drawers.length === 1 ? project.drawers[0].name : 'Binto drawers';
	return `${name.replace(/[/\\:*?"<>|]+/g, '-').trim() || 'Binto drawers'}.binto`;
}

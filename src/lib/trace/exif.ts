/**
 * Minimal EXIF reader for JPEG and HEIC photos: just the lens focal length, which
 * tells us how far the phone was from the sheet (see parallax.ts). Phones record it
 * as a "35 mm equivalent" (tag 0xA405), which doesn't depend on the sensor size.
 * Stripped photos simply return null.
 */

export interface PhotoExif {
	/** Focal length as a 35 mm-equivalent, e.g. 26 for an iPhone's main camera. */
	focal35: number | null;
}

const EXIF_IFD_POINTER = 0x8769;
const FOCAL_35MM = 0xa405;

export function readExif(bytes: Uint8Array): PhotoExif {
	const none = { focal35: null };
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (isHeif(bytes)) return { focal35: readHeifExif(view) };
	if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return none;

	// Walk JPEG segments to the APP1 "Exif" block.
	let pos = 2;
	while (pos + 4 <= view.byteLength) {
		if (view.getUint8(pos) !== 0xff) return none;
		const marker = view.getUint8(pos + 1);
		const length = view.getUint16(pos + 2);
		if (marker === 0xda) return none; // image data starts: no EXIF
		if (marker === 0xe1 && view.getUint32(pos + 4) === 0x45786966 /* "Exif" */) {
			return { focal35: readTiff(view, pos + 10) };
		}
		pos += 2 + length;
	}
	return none;
}

/** HEIF brands used for HEIC photos (iPhones and others). AVIF is left to the browser. */
const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1']);

const fourcc = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** Whether these bytes are a HEIC/HEIF photo: an ISO media file whose brand is HEIF. */
export function isHeif(bytes: Uint8Array): boolean {
	if (bytes.length < 16 || fourcc(bytes, 4) !== 'ftyp') return false;
	const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
	const brands = [fourcc(bytes, 8)];
	for (let at = 16; at + 4 <= Math.min(size, bytes.length); at += 4) brands.push(fourcc(bytes, at));
	return !brands.some((b) => b === 'avif' || b === 'avis') && brands.some((b) => HEIF_BRANDS.has(b));
}

/**
 * The focal length from a HEIF file's EXIF item. The file is a tree of boxes: `meta`
 * lists its items in `iinf` (one is of type "Exif") and where each one's bytes are in
 * `iloc`. The Exif item starts with the offset of its TIFF header.
 */
function readHeifExif(view: DataView): number | null {
	try {
		const u8 = (o: number) => view.getUint8(o);
		const u16 = (o: number) => view.getUint16(o);
		const u32 = (o: number) => view.getUint32(o);
		const uN = (o: number, n: number) => (n === 0 ? 0 : n === 2 ? u16(o) : n === 4 ? u32(o) : n === 8 ? u32(o) * 2 ** 32 + u32(o + 4) : NaN);
		const type = (o: number) => String.fromCharCode(u8(o + 4), u8(o + 5), u8(o + 6), u8(o + 7));

		/** The child boxes between `from` and `to`, as [type, start of content, end]. */
		function* boxes(from: number, to: number): Generator<[string, number, number]> {
			let at = from;
			while (at + 8 <= to) {
				let size = u32(at);
				let header = 8;
				if (size === 1) [size, header] = [uN(at + 8, 8), 16];
				else if (size === 0) size = to - at;
				if (size < header || at + size > to) return;
				yield [type(at), at + header, at + size];
				at += size;
			}
		}

		const meta = [...boxes(0, view.byteLength)].find(([t]) => t === 'meta');
		if (!meta) return null;
		const children = [...boxes(meta[1] + 4, meta[2])]; // meta is a full box: skip version and flags
		const iinf = children.find(([t]) => t === 'iinf');
		const iloc = children.find(([t]) => t === 'iloc');
		const idat = children.find(([t]) => t === 'idat');
		if (!iinf || !iloc) return null;

		// Find the Exif item's ID.
		let exifId: number | null = null;
		const iinfVersion = u8(iinf[1]);
		for (const [t, start] of boxes(iinf[1] + 4 + (iinfVersion === 0 ? 2 : 4), iinf[2])) {
			const version = u8(start);
			if (t !== 'infe' || version < 2) continue;
			const id = version === 2 ? u16(start + 4) : u32(start + 4);
			const itemType = String.fromCharCode(...[0, 1, 2, 3].map((k) => u8(start + 4 + (version === 2 ? 2 : 4) + 2 + k)));
			if (itemType === 'Exif') exifId = id;
		}
		if (exifId === null) return null;

		// Find where its bytes are.
		let at = iloc[1];
		const version = u8(at);
		at += 4;
		const offsetSize = u8(at) >> 4;
		const lengthSize = u8(at) & 15;
		const baseSize = u8(at + 1) >> 4;
		const indexSize = version === 1 || version === 2 ? u8(at + 1) & 15 : 0;
		at += 2;
		const count = version < 2 ? u16(at) : u32(at);
		at += version < 2 ? 2 : 4;
		for (let i = 0; i < count; i++) {
			const id = version < 2 ? u16(at) : u32(at);
			at += version < 2 ? 2 : 4;
			const method = version === 1 || version === 2 ? u16(at) & 15 : 0;
			if (version === 1 || version === 2) at += 2;
			at += 2; // data reference index
			const base = uN(at, baseSize);
			at += baseSize;
			const extents = u16(at);
			at += 2;
			let first: number | null = null;
			for (let e = 0; e < extents; e++) {
				at += indexSize;
				const offset = uN(at, offsetSize);
				at += offsetSize + lengthSize;
				first ??= base + offset;
			}
			if (id !== exifId || first === null) continue;
			const start = method === 1 && idat ? idat[1] + first : method === 0 ? first : NaN;
			if (!Number.isFinite(start)) return null;
			return readTiff(view, start + 4 + u32(start));
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * A JPEG with an EXIF block recording just the 35 mm-equivalent focal length, so a
 * photo converted from HEIC keeps the lens info the tracer needs.
 */
export function withFocal35(jpeg: Uint8Array, focal35: number | null): Uint8Array {
	if (!focal35 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
	// Big-endian TIFF: IFD0 points to an EXIF IFD holding one tag.
	const tiff = [
		0x4d, 0x4d, 0, 42, 0, 0, 0, 8,
		0, 1, 0x87, 0x69, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0,
		0, 1, 0xa4, 0x05, 0, 3, 0, 0, 0, 1, focal35 >> 8, focal35 & 0xff, 0, 0, 0, 0, 0, 0
	];
	const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
	const len = app1.length + 2;
	const out = new Uint8Array(jpeg.length + 4 + app1.length);
	out.set([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1]);
	out.set(jpeg.subarray(2), 4 + 2 + app1.length);
	return out;
}

/** Reads the 35 mm-equivalent focal length from a TIFF block at `start`. */
function readTiff(view: DataView, start: number): number | null {
	const little = view.getUint16(start) === 0x4949; // "II"
	const u16 = (o: number) => view.getUint16(start + o, little);
	const u32 = (o: number) => view.getUint32(start + o, little);

	/** Value offset of `tag` in the IFD at `ifd`, or null. */
	const find = (ifd: number, tag: number): number | null => {
		if (start + ifd + 2 > view.byteLength) return null;
		const count = u16(ifd);
		for (let i = 0; i < count; i++) {
			const entry = ifd + 2 + i * 12;
			if (start + entry + 12 > view.byteLength) return null;
			if (u16(entry) === tag) return entry + 8;
		}
		return null;
	};

	try {
		const ifd0 = u32(4);
		const pointer = find(ifd0, EXIF_IFD_POINTER);
		if (pointer === null) return null;
		const focal = find(u32(pointer), FOCAL_35MM);
		if (focal === null) return null;
		const value = u16(focal);
		return value > 0 ? value : null;
	} catch {
		return null;
	}
}

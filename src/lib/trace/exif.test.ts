import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isHeif, readExif, withFocal35 } from './exif';

/** A tiny JPEG with an EXIF block holding FocalLengthIn35mmFilm (SHORT) = focal. */
function jpegWithFocal(focal: number, little = true): Uint8Array {
	const tiff: number[] = [];
	const u16 = (v: number) => (little ? tiff.push(v & 0xff, v >> 8) : tiff.push(v >> 8, v & 0xff));
	const u32 = (v: number) =>
		little
			? tiff.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24)
			: tiff.push(v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
	tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]));
	u16(42);
	u32(8); // IFD0 at 8
	// IFD0: one entry, the EXIF IFD pointer
	u16(1);
	u16(0x8769), u16(4), u32(1), u32(26); // EXIF IFD at 8 + 2 + 12 + 4 = 26
	u32(0);
	// EXIF IFD: one entry, FocalLengthIn35mmFilm
	u16(1);
	u16(0xa405), u16(3), u32(1), u16(focal), u16(0);
	u32(0);

	const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
	const len = app1.length + 2;
	return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2]);
}

describe('readExif', () => {
	it('reads the 35 mm-equivalent focal length (little and big endian)', () => {
		expect(readExif(jpegWithFocal(26)).focal35).toBe(26);
		expect(readExif(jpegWithFocal(77, false)).focal35).toBe(77);
	});

	it('returns null for photos without EXIF or non-JPEGs', () => {
		expect(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])).focal35).toBeNull();
		expect(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47])).focal35).toBeNull();
	});
});

describe('HEIC photos', () => {
	// A 64 px photo saved as HEIC by macOS, with FocalLengthIn35mmFilm = 26.
	const heic = new Uint8Array(readFileSync(new URL('./fixtures/tiny-focal26.heic', import.meta.url)));

	it('recognises HEIC files, and not JPEGs', () => {
		expect(isHeif(heic)).toBe(true);
		expect(isHeif(jpegWithFocal(26))).toBe(false);
	});

	it('reads the focal length from the EXIF item', () => {
		expect(readExif(heic).focal35).toBe(26);
	});

	it('stamps the focal length into a converted JPEG', () => {
		const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]);
		const stamped = withFocal35(plain, 24);
		expect(readExif(stamped).focal35).toBe(24);
		expect([...stamped.subarray(-4)]).toEqual([0xff, 0xda, 0, 2]);
		expect(withFocal35(plain, null)).toBe(plain);
	});
});

import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Project } from '../gridfinity/types';
import { bintoName, isZip, packBinto, photoIds, unpackBinto } from './binto';

const project = (names: string[], photo?: string): Project =>
	({
		version: 2,
		drawers: names.map((name, i) => ({
			id: `d${i}`,
			name,
			x: 0,
			y: 0,
			drawer: { width: 200, depth: 200, height: 60 },
			baseplate: true,
			bins: [{ id: `b${i}`, cutouts: photo ? [{ id: 'c', source: { photoId: photo } }, { id: 'c2', source: { photoId: photo } }] : [] }]
		}))
	}) as unknown as Project;

describe('.binto files', () => {
	it('round-trips the layout and its photos', () => {
		const p = project(['Garage'], 'ph1');
		const jpg = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
		const bytes = packBinto(p, new Map([['ph1', { bytes: jpg, type: 'image/jpeg' }]]));
		expect(isZip(bytes)).toBe(true);
		expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['layout.json', 'photos/ph1.jpg']);
		const { layout, photos } = unpackBinto(bytes);
		expect(layout).toEqual(p);
		expect(photos.get('ph1')).toEqual({ bytes: jpg, type: 'image/jpeg' });
	});

	it('lists each photo once', () => {
		expect(photoIds(project(['A', 'B'], 'ph1'))).toEqual(['ph1']);
		expect(photoIds(project(['A']))).toEqual([]);
	});

	it('lists the photos pegboard holders were shaped from too', () => {
		const p = project(['A'], 'ph1');
		const holder = { source: { photoId: 'ph2' } } as NonNullable<typeof p.pegboards>[number]['holders'][number];
		p.pegboards = [{ id: 'b', name: 'Pegboard 1', x: 0, y: 0, width: 560, height: 560, holders: [holder, { ...holder, source: undefined }] }];
		expect(photoIds(p)).toEqual(['ph1', 'ph2']);
	});

	it('carries imported models with it, the drawers’ and the pegboards’', () => {
		const p = project(['A']);
		p.drawers[0].bins[0].model = { id: 'm1', name: 'Tray', size: [41.5, 41.5, 20] };
		const holder = { model: { id: 'm2' } } as NonNullable<typeof p.pegboards>[number]['holders'][number];
		p.pegboards = [{ id: 'b', name: 'Pegboard 1', x: 0, y: 0, width: 560, height: 560, holders: [holder] }];
		expect(photoIds(p)).toEqual(['m1', 'm2']);
		const stl = new Uint8Array(200).fill(7);
		const bytes = packBinto(p, new Map([['m1', { bytes: stl, type: 'model/stl' }]]));
		expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['layout.json', 'models/m1.stl']);
		expect(unpackBinto(bytes).photos.get('m1')).toEqual({ bytes: stl, type: 'model/stl' });
	});

	it('tells an old .json save from a .binto', () => {
		expect(isZip(new TextEncoder().encode('{"version":2}'))).toBe(false);
	});

	it('refuses a zip without a layout', () => {
		expect(() => unpackBinto(packBinto(project(['A']), new Map()).slice(0, 10))).toThrow();
	});

	it('is named after its drawer, or Binto when there are several', () => {
		expect(bintoName(project(['Garage: left']))).toBe('Garage- left.binto');
		expect(bintoName(project(['A', 'B']))).toBe('Binto drawers.binto');
	});
});

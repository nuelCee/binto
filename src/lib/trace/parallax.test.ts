import { describe, expect, it } from 'vitest';
import { cameraPose, toActualSize, toPhotoSize } from './parallax';

describe('parallax correction', () => {
	const cam = { x: 100, y: 100, height: 400 };

	it('shrinks towards the point below the phone by (H - h) / H', () => {
		const [[a, b]] = toActualSize([[[100, 100], [200, 100]]], cam, 100);
		expect(a).toEqual([100, 100]); // directly below the phone: no change
		expect(b[0]).toBeCloseTo(175); // 100 mm out becomes 75 mm
	});

	it('round-trips', () => {
		const polys: [number, number][][] = [[[10, 20], [150, 40], [90, 180]]];
		const back = toPhotoSize(toActualSize(polys, cam, 37), cam, 37);
		back[0].forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(polys[0][i][k])));
	});
});

describe('cameraPose', () => {
	it('recovers a phone held straight above a point on the sheet', () => {
		// Synthetic straight-down camera: 26 mm-equivalent lens, 3000×4000 photo,
		// 300 mm above page point (110, 140). Page mm → pixels: u = cx + f·(x − X)/Z.
		const [w, h] = [3000, 4000];
		const f = (26 / 43.27) * Math.hypot(w, h);
		const [X, Y, Z] = [110, 140, 300];
		const H = [f / Z, 0, w / 2 - (f * X) / Z, 0, f / Z, h / 2 - (f * Y) / Z, 0, 0, 1];
		const pose = cameraPose(H, { width: w, height: h }, 26)!;
		expect(pose.x).toBeCloseTo(X, 3);
		expect(pose.y).toBeCloseTo(Y, 3);
		expect(pose.height).toBeCloseTo(Z, 3);
	});
});

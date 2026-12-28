import type { Vec2 } from './trace';

/**
 * Parallax: tall tools look bigger in a photo.
 *
 * The calibration sheet maps photo pixels onto the paper plane. A point that
 * sits `h` mm above the paper is closer to the lens, so it lands on the paper
 * further out from the spot directly below the phone (the nadir), by a factor
 * of H / (H - h), where H is the phone's height above the sheet. A traced
 * silhouette is made of the tool's outermost edges, which for straight-sided
 * tools are its top edges, so shrinking the outline towards the nadir by
 * (H - h) / H gives its real footprint.
 */

export interface CameraPose {
	/** Point on the sheet directly below the phone (page mm). */
	x: number;
	y: number;
	/** Height of the phone above the sheet (mm). */
	height: number;
}

/** Keep the correction sane if someone enters a height close to the phone's. */
const MAX_RATIO = 0.8;

function scaleAbout(polys: Vec2[][], cam: CameraPose, k: number): Vec2[][] {
	return polys.map((poly) => poly.map(([x, y]) => [cam.x + (x - cam.x) * k, cam.y + (y - cam.y) * k] as Vec2));
}

function factor(cam: CameraPose, toolHeight: number): number {
	const h = Math.min(Math.max(0, toolHeight), cam.height * MAX_RATIO);
	return (cam.height - h) / cam.height;
}

/** Traced silhouette (as seen in the photo) → real footprint on the sheet. */
export function toActualSize(polys: Vec2[][], cam: CameraPose, toolHeight: number): Vec2[][] {
	return scaleAbout(polys, cam, factor(cam, toolHeight));
}

/** Real footprint → where it appears in the photo (inverse of toActualSize). */
export function toPhotoSize(polys: Vec2[][], cam: CameraPose, toolHeight: number): Vec2[][] {
	return scaleAbout(polys, cam, 1 / factor(cam, toolHeight));
}

/** Focal length assumed when a photo doesn't say (35 mm-equivalent). See `cameraPose`. */
export const ASSUMED_FOCAL_35 = 48;

/**
 * Where the phone was, from the page→photo homography and the lens focal length.
 *
 * With a camera matrix K (focal f px, centre of the image), K⁻¹·H = λ[r1 r2 t] for
 * the sheet's plane; the camera centre in page mm is −Rᵀt. The focal length can't
 * be recovered from a straight-down photo, so it comes from the photo's EXIF.
 * Without EXIF we assume a longer lens than most phones use: that puts the phone
 * higher, corrects less, and errs towards a slightly loose pocket rather than one
 * the tool won't fit in.
 */
export function cameraPose(
	pageToPhoto: number[],
	image: { width: number; height: number },
	focal35: number
): CameraPose | null {
	// 35 mm-equivalent focal lengths are defined on the 43.27 mm diagonal of a 36×24 frame.
	const f = (focal35 / 43.27) * Math.hypot(image.width, image.height);
	const [cx, cy] = [image.width / 2, image.height / 2];
	const h = pageToPhoto;
	// K⁻¹ · H, column by column.
	const col = (c: number) => [(h[c] - cx * h[6 + c]) / f, (h[3 + c] - cy * h[6 + c]) / f, h[6 + c]];
	const [m1, m2, m3] = [col(0), col(1), col(2)];
	const norm = (v: number[]) => Math.hypot(v[0], v[1], v[2]);
	let lam = 2 / (norm(m1) + norm(m2));
	if (m3[2] * lam < 0) lam = -lam; // the sheet must be in front of the camera
	const r1 = m1.map((v) => v * lam);
	const r2 = m2.map((v) => v * lam);
	const t = m3.map((v) => v * lam);
	const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
	// C = −Rᵀ t, with R = [r1 r2 r3] as columns.
	const C = [r1, r2, r3].map((r) => -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]));
	const height = Math.abs(C[2]);
	if (!Number.isFinite(height) || height < 50) return null;
	return { x: C[0], y: C[1], height };
}

/**
 * What's copied, as it goes on the system clipboard: so a bin, cutout or holder copied in one
 * Binto tab pastes in any other, in any browser or a private window. Plain JSON, marked as
 * Binto's; anything else on the clipboard isn't taken for a copy.
 */
import type { Bin, Cutout } from '../gridfinity/types';
import { rehungBin } from '../pegboard/bin';
import type { Holder } from '../pegboard/types';

export type Clip = { kind: 'bin'; bin: Bin } | { kind: 'cutout'; cutout: Cutout } | { kind: 'holder'; holder: Holder };

const MARK = 'binto-clip';
const VERSION = 1;

export function encodeClip(clip: Clip): string {
	return JSON.stringify({ [MARK]: VERSION, ...clip });
}

/** A copy read off the clipboard, or null when it isn't one of Binto's (or is from a newer Binto). */
export function decodeClip(text: string): Clip | null {
	if (!text.includes(MARK)) return null;
	let data: Record<string, unknown>;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isObject(data) || data[MARK] !== VERSION) return null;
	if (data.kind === 'bin' && isBin(data.bin)) return { kind: 'bin', bin: data.bin };
	if (data.kind === 'cutout' && isCutout(data.cutout)) return { kind: 'cutout', cutout: data.cutout };
	if (data.kind === 'holder' && isHolder(data.holder)) {
		// As a saved project is opened: a bin is hung again from its size.
		const holder = data.holder.bin ? rehungBin(data.holder) : data.holder;
		return { kind: 'holder', holder };
	}
	return null;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
const isPolys = (v: unknown) => Array.isArray(v) && v.every((p) => Array.isArray(p) && p.every(isVec));
const areNums = (o: Record<string, unknown>, keys: string[]) => keys.every((k) => isNum(o[k]));

function isCutout(v: unknown): v is Cutout {
	if (!isObject(v) || !['rect', 'circle', 'outline'].includes(v.shape as string)) return false;
	if (!areNums(v, ['x', 'y', 'width', 'height', 'depth'])) return false;
	if (v.shape === 'outline' && !isPolys(v.outline)) return false;
	// A smoothed shape's points and how much it's smoothed go together, or not at all.
	if (!(v.shape === 'outline' && isPolys(v.points) && isNum(v.smoothing))) {
		delete v.points;
		delete v.smoothing;
	}
	v.cornerRadius = isNum(v.cornerRadius) ? v.cornerRadius : 0;
	v.rotation = isNum(v.rotation) ? v.rotation : 0;
	if (v.grip !== undefined && !(isObject(v.grip) && areNums(v.grip, ['x', 'y']))) delete v.grip;
	// Where a traced shape came from is only kept whole: it's how its photo is found again.
	if (v.source !== undefined && !(isObject(v.source) && typeof v.source.photoId === 'string' && isVec(v.source.center))) delete v.source;
	return true;
}

/** An imported model: its file stays in the browser it was copied in, and is asked for again. */
function isModel(v: unknown) {
	if (!isObject(v) || typeof v.id !== 'string' || typeof v.name !== 'string') return false;
	const nums = (a: unknown, n: number) => Array.isArray(a) && a.length === n && a.every(isNum);
	return nums(v.size, 3) && (v.turned === undefined || nums(v.turned, 9)) && (v.plan === undefined || isPolys(v.plan)) && (v.hooks === undefined || (Array.isArray(v.hooks) && v.hooks.every(isVec)));
}

function isBin(v: unknown): v is Bin {
	if (!isObject(v) || !['hollow', 'solid'].includes(v.style as string)) return false;
	if (!areNums(v, ['x', 'y', 'w', 'd', 'heightUnits']) || (v.w as number) < 1 || (v.d as number) < 1 || (v.heightUnits as number) <= 0) return false;
	if (!Array.isArray(v.cutouts) || !v.cutouts.every(isCutout)) return false;
	if (v.model !== undefined && !isModel(v.model)) return false;
	v.dividersX = isNum(v.dividersX) ? v.dividersX : 0;
	v.dividersY = isNum(v.dividersY) ? v.dividersY : 0;
	v.magnets = v.magnets === true;
	return true;
}

function isHolder(v: unknown): v is Holder {
	if (!isObject(v) || !isObject(v.slot) || !areNums(v.slot, ['col', 'row']) || !isVec(v.hook)) return false;
	if (!isPolys(v.outline) || !isPolys(v.front)) return false;
	if (v.model !== undefined && !isModel(v.model)) return false;
	if (!Array.isArray(v.boxes) || !v.boxes.every((b) => isObject(b) && areNums(b, ['x0', 'x1', 'z0', 'z1']))) return false;
	return areNums(v, ['clearance', 'thickness', 'plateHeight']);
}

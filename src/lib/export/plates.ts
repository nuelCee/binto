/**
 * Lay parts out on as many print plates as they need. Parts are packed in rows
 * (largest first), each group on its own plates, so baseplate pieces and bins
 * don't share a plate.
 */

export interface PlatePart {
	/** Which mesh this is; several parts may share one. */
	key: string;
	/** Footprint (mm). */
	w: number;
	d: number;
	/** For a group laid out in order: the set it belongs to (a wider gap where a new set starts). */
	set?: string;
}

export interface Plate {
	name: string;
	/** Centre of each part on the plate (mm from the plate's corner). */
	parts: { key: string; x: number; y: number }[];
	/** Where the prime tower goes, when the plate's parts print in two filaments: its front-left corner. */
	tower?: { x: number; y: number };
}

export interface PackResult {
	plates: Plate[];
}

/** Space between parts, and between parts and the plate edge (mm). */
export const PLATE_GAP = 5;
const GAP = PLATE_GAP;

/**
 * A prime tower: what Bambu Studio prints beside parts in two filaments, to change over on. Room
 * for it at its widest (mm; it's often smaller), with its brim, kept clear in a plate's back-left
 * corner, the parts a gap from it.
 */
export const PRIME_TOWER = 35;
const TOWER_CORNER = GAP + PRIME_TOWER + 3 + GAP;

/** The area parts are packed in (mm), and where it starts on the bed, if not at its corner. */
type Bed = { w: number; d: number; x0?: number; y0?: number };

/** Whether a part fits a plate with the gap all round it, as packing places parts. */
const roomy = (part: PlatePart, bed: { w: number; d: number }) => part.w <= bed.w - 2 * GAP && part.d <= bed.d - 2 * GAP;

/**
 * A part too big to pack with the gap all round, on a plate of its own, centred: one that just
 * fits the bed prints as it is, and a bigger one still opens, over the edge, for Bambu Studio to
 * show and you to decide on (scale it, or choose a bigger printer). Nothing is left out.
 */
function alone(name: string, part: PlatePart, bed: Bed, tower: boolean): Plate & { clear: boolean } {
	// Centred on the whole bed, where the area to pack in leaves a strip out (x0, y0: see PrintArea).
	const [x0, y0] = [bed.x0 ?? 0, bed.y0 ?? 0];
	const [x, y] = [(bed.w + x0) / 2 - x0, (bed.d + y0) / 2 - y0];
	const clear = !tower || x - part.w / 2 >= TOWER_CORNER || y + part.d / 2 <= bed.d - TOWER_CORNER;
	return { name, parts: [{ key: part.key, x, y }], clear };
}

type Shelf = { y: number; depth: number; x: number };
type OpenPlate = Plate & { shelves: Shelf[] };

/** Pack one group of parts onto plates of `bed` size; `tower`: keeping a corner clear for a prime tower. */
function packGroup(name: string, parts: PlatePart[], bed: Bed, result: PackResult, tower = false) {
	const plates: (OpenPlate & { clear: boolean })[] = [];
	// Where a row starts: past the tower's corner, if the row reaches back into it (and fits there).
	const corner = tower ? TOWER_CORNER : 0;
	const rowStart = (y: number, part: PlatePart) => (corner && y + part.d > bed.d - corner && corner + part.w <= bed.w - GAP ? corner : GAP);
	const blocks = (x: number, y: number, part: PlatePart) => !!corner && x < corner && y + part.d > bed.d - corner;
	const sorted = [...parts].sort((a, b) => b.d - a.d || b.w - a.w);
	for (const part of sorted) {
		if (!roomy(part, bed)) {
			plates.push({ ...alone(name, part, bed, tower), shelves: [] });
			continue;
		}
		let placed = false;
		for (const plate of plates) {
			if (!plate.shelves.length) continue;
			// Room at the end of an existing row that's deep enough?
			const shelf = plate.shelves.find((s) => part.d <= s.depth && s.x + part.w <= bed.w - GAP);
			if (shelf) {
				plate.parts.push({ key: part.key, x: shelf.x + part.w / 2, y: shelf.y + part.d / 2 });
				shelf.x += part.w + GAP;
				placed = true;
				break;
			}
			// Otherwise a new row below the last one.
			const last = plate.shelves.at(-1)!;
			const y = last.y + last.depth + GAP;
			if (y + part.d <= bed.d - GAP) {
				const x = rowStart(y, part);
				if (blocks(x, y, part)) plate.clear = false;
				plate.shelves.push({ y, depth: part.d, x: x + part.w + GAP });
				plate.parts.push({ key: part.key, x: x + part.w / 2, y: y + part.d / 2 });
				placed = true;
				break;
			}
		}
		if (!placed) {
			const x = rowStart(GAP, part);
			plates.push({
				name,
				parts: [{ key: part.key, x: x + part.w / 2, y: GAP + part.d / 2 }],
				shelves: [{ y: GAP, depth: part.d, x: x + part.w + GAP }],
				clear: !blocks(x, GAP, part)
			});
		}
	}
	plates.forEach((p, i) => {
		const towerAt = tower && p.clear ? { tower: { x: GAP, y: bed.d - GAP - PRIME_TOWER } } : {};
		result.plates.push({ name: plates.length > 1 ? `${name} ${i + 1}` : name, parts: p.parts, ...towerAt });
	});
}

/**
 * Pack a group in the order given, side by side in one row along each plate, top-aligned: for
 * parts that are read together (the baseplate fit test's strips, set by set, piece by piece),
 * not sorted by size. A new set starts after a wider gap.
 */
function packInOrder(name: string, parts: PlatePart[], bed: Bed, result: PackResult) {
	const plates: Plate[] = [];
	let x = Infinity;
	let set: string | undefined;
	for (const part of parts) {
		if (!roomy(part, bed)) {
			plates.push(alone(name, part, bed, false));
			x = Infinity;
			continue;
		}
		const gap = part.set !== set && x !== Infinity ? 3 * GAP : 0;
		set = part.set;
		if (x + gap + part.w > bed.w - GAP) {
			plates.push({ name, parts: [] });
			x = GAP;
		} else x += gap;
		plates.at(-1)!.parts.push({ key: part.key, x: x + part.w / 2, y: GAP + part.d / 2 });
		x += part.w + GAP;
	}
	plates.forEach((p, i) => result.plates.push({ name: plates.length > 1 ? `${name} ${i + 1}` : name, parts: p.parts }));
}

/** `tower`: a group whose plates keep a corner clear for a prime tower (bins with labels in two colours). */
export function packPlates(groups: { name: string; parts: PlatePart[]; inOrder?: boolean; tower?: boolean }[], bed: Bed): PackResult {
	const result: PackResult = { plates: [] };
	for (const g of groups) if (g.parts.length) (g.inOrder ? packInOrder(g.name, g.parts, bed, result) : packGroup(g.name, g.parts, bed, result, g.tower));
	return result;
}

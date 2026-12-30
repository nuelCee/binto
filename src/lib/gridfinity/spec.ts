// Gridfinity dimensions (mm). Based on the community spec by Zack Freedman.

/** Size of one grid cell. */
export const GRID = 42;
/** One vertical height unit. */
export const HEIGHT_UNIT = 7;
/** Bins are 0.5 mm smaller than their grid footprint so they drop in easily. */
export const BIN_CLEARANCE = 0.5;
/** Outer corner radius of a bin. */
export const BIN_RADIUS = 3.75;

/** Bin foot profile, from the bottom up: chamfer, straight, chamfer. */
export const FOOT = {
	bottomChamfer: 0.8,
	straight: 1.8,
	topChamfer: 2.15,
	get height() {
		return this.bottomChamfer + this.straight + this.topChamfer;
	}
};

/** Baseplate pocket profile, from the bottom up: chamfer, straight, chamfer. */
export const BASEPLATE = {
	bottomChamfer: 0.7,
	straight: 1.8,
	topChamfer: 2.15,
	cornerRadius: 4,
	get height() {
		return this.bottomChamfer + this.straight + this.topChamfer;
	}
};

/**
 * The stacking lip on top of a bin's walls, from its inner bottom edge up and out:
 * chamfer, straight, chamfer (Gridfinity Rebuilt's profile). It sits on top of the
 * bin's height units, and the feet of a bin stacked on top seat in it.
 */
export const STACKING_LIP = {
	bottomChamfer: 0.7,
	straight: 1.8,
	topChamfer: 1.9,
	get height() {
		return this.bottomChamfer + this.straight + this.topChamfer;
	},
	/** How far in from the outside of the bin the lip reaches. */
	get depth() {
		return this.bottomChamfer + this.topChamfer;
	},
	/** A small flat on the lip's top edge, so it isn't knife-sharp (Rebuilt rounds it instead). */
	flat: 0.2,
	/**
	 * A stacked bin's feet hang a little below the lip, so dividers and the top of a
	 * solid insert stop this far below it.
	 */
	clearance: 0.6
};

/** The 45° chamfer round the top edge of a solid insert without a stacking lip. */
export const TOP_CHAMFER = 2;
/** The 45° chamfer round a cutout's top edge (on unless turned off), so a tool drops in easily and the edge isn't sharp. */
export const CUTOUT_CHAMFER = 2;
/**
 * Rounded corners grow with the bin, so every size looks equally soft: a quarter of the
 * bin's shorter side (about 10 mm on a 1×1, 21 mm on a 2×2), up to 24 mm. Hollow bins get
 * half that, so the corner compartments stay usable.
 */
export const ROUNDED_CORNER = { ratio: 0.25, max: 24, hollow: 0.5 };

/**
 * How a rounded bin meets its standard feet:
 * - 'flare': the body eases out over its bottom few mm to cover the feet's corners.
 * - 'wedge': nothing done; the feet's corners show as a sliver under the curve.
 * - 'trim': the feet are cut to the curve, and the baseplate cells are shaped to match
 *   (so those cells only take that bin).
 * Flare and wedge keep standard feet and a standard baseplate.
 */
export type RoundedBase = 'flare' | 'wedge' | 'trim';
export const ROUNDED_BASE: RoundedBase = 'wedge';

/**
 * A bin's name, engraved in its top (solid bins) or in a small nameplate on the front wall
 * (hollow bins), centred along the front. Sizes in mm; long names shrink to fit, down to
 * `minCap`. With an AMS the engraving can be filled with a second colour.
 */
export const BIN_LABEL = {
	capHeight: 5,
	minCap: 2.5,
	/** How deep an engraved label is cut, and how high a raised one stands (mm): 3 and 2 layers. */
	depth: 0.6,
	/** On a solid bin, space between the letters and where the flat top starts (inside the top chamfer or lip). */
	margin: 5,
	/**
	 * A hollow bin's label shelf, across the back: space beside and above/below the letters, how
	 * thick the shelf is (it bridges between the side walls, so a little thicker than a wall),
	 * and the radius where its front edge meets the walls and dividers.
	 */
	plate: { side: 3, edge: 2.5, thickness: 1.6, fillet: 3 },
	/** An icon beside the name is this many times the letters' height, with this gap (mm)... */
	iconScale: 1.7,
	iconGap: 1.5,
	/** ...and on its own, this size (mm). */
	iconAlone: 9,
	/**
	 * A blank label: a flat space for 12 mm label-maker tape (Brother, Dymo), with a little
	 * slack round it, as wide as the bin allows up to `maxWidth` (mm).
	 */
	tape: { height: 12, clearance: 0.5, maxWidth: 80 },
	/** Icon lines: this wide on the icons' 24-unit grid, and never thinner than this (mm), so they print. */
	iconStroke: 2,
	iconMinStroke: 0.6
};

/**
 * A scoop: the floor curving up into the front wall of each compartment of a hollow bin, so
 * small parts slide up and out instead of catching in the corner. Its size goes from 0 to 1
 * (as Gridfinity Rebuilt's `scoop`). At full size its radius is a share of the compartment's
 * height, so a taller bin scoops higher (half, as Rebuilt's), and at least `min` (mm) where a
 * low bin has room; but never more than a share of the compartment's length, so a short one
 * keeps some flat floor.
 */
export const SCOOP = { ofHeight: 0.5, min: 12, ofLength: 0.7 };

export const WALL = 1.2;
export const FLOOR = 1.2;
export const DIVIDER = 1.2;

export const MAGNET = {
	diameter: 6.5,
	depth: 2.4,
	/** Offset of each hole from the cell centre, on both axes. */
	offset: 13,
	/**
	 * A baseplate with magnets: the floor under its pockets that holds them (the hole's depth and
	 * a skin under it), which the bins then stand on; and the plastic kept round each hole where
	 * the floor is opened up between them.
	 */
	floor: 3,
	wall: 2
};

/**
 * A finger grip: the pocket widened across a tool, both sides, to pinch it out by. How wide the
 * widening is (a fingertip, and always wider than it is deep), how far past the tool it reaches
 * each side, the most it reaches when it's pulled out to one side, its corners (how far round
 * each goes, and how square: a squircle, between a rounded square and a round end), and how
 * softly it runs into the tool's outline.
 */
export const GRIP = { width: 20, reach: 8, most: 12, corner: 7, squircle: 3, blend: 4 };

/**
 * Gap left between the baseplate and the drawer walls, per side. None: the plate is made at
 * the size typed, and the baseplate test (a quick print) shows whether that's right.
 */
export const DRAWER_CLEARANCE = 0;

/**
 * The baseplate test's strips (mm): wide enough for a size label, and thick enough to lay
 * flat and stay straight end to end.
 */
export const BASEPLATE_TEST = { band: 10, thickness: 1.6 };

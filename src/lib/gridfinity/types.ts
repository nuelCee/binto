import type { ImportedModel } from '../models/types';
import type { PlacedPegboard } from '../pegboard/types';

/** Inner drawer dimensions in mm. */
export interface Drawer {
	width: number;
	depth: number;
	height: number;
	/**
	 * Plain baseplate kept round the grid on every side, at least (mm): the grid fits what's left,
	 * centred as ever. None when not set.
	 */
	padding?: number;
	/**
	 * Magnets: holes for them under every bin, and matching ones in the baseplate, which gets a
	 * floor to hold them (MAGNET.floor) that the bins then stand on. Absent, the bins and plate are plain.
	 */
	magnets?: boolean;
}

export type CutoutShape = 'rect' | 'circle' | 'outline';

export type Vec2 = [number, number];

/**
 * A pocket cut down from the top of a bin.
 * Positions are in mm from the top-left corner of the bin's grid footprint.
 */
export interface Cutout {
	id: string;
	shape: CutoutShape;
	/** Centre of the cutout. */
	x: number;
	y: number;
	/**
	 * For circles, `width` is the diameter and `height` is ignored.
	 * For outlines, they are the outline's bounding box (before clearance).
	 */
	width: number;
	height: number;
	cornerRadius: number;
	depth: number;
	/** Degrees, clockwise as seen from above. */
	rotation: number;
	/** A 45° chamfer round the top edge (see CUTOUT_CHAMFER). On unless set to false. */
	chamfer?: boolean;
	/** Traced shape: polygons in mm, centred on (0, 0), y down. Outline cutouts only. */
	outline?: Vec2[][];
	/**
	 * A smoothed traced shape: how much (up to 1), and the points its line is drawn through, in
	 * the outline's own frame. `outline` holds the smoothed line (see trace/smooth.ts). Absent,
	 * the outline's own points are the ones you edit.
	 */
	smoothing?: number;
	points?: Vec2[][];
	/** Extra space around a traced outline so the tool drops in easily (mm). */
	clearance?: number;
	/** Where a traced outline came from, so it can be edited again. */
	source?: TraceSource;
	/**
	 * A finger grip: the pocket widened across the tool, both sides (see grip.ts). Where it's
	 * placed, in the cutout's own frame (mm from its centre, y down, before its rotation): the
	 * middle to start with.
	 */
	grip?: Grip;
	/** A name engraved in the pocket's floor, so what's missing can be told when it's out. */
	label?: string;
	/** Its name printed in a second filament, set flush into its engraving; absent, just engraved. */
	twoColourLabel?: boolean;
}

export interface Grip {
	x: number;
	y: number;
}

/** A smoothed outline's amount and points (see `Cutout`), handed over with its outline and in the same frame. */
export type Smoothed = Required<Pick<Cutout, 'smoothing' | 'points'>>;

export interface TraceSource {
	/** Key of the original photo in browser storage (IndexedDB). */
	photoId: string;
	/** Outline centre in the photo's page mm; `outline` points are relative to it. */
	center: Vec2;
	paper: 'a4' | 'letter';
	sensitivity: number;
	/**
	 * How the photo was read (see trace/trace.ts `TraceHow`): by the learned tracer, and what the
	 * calibration sheet's printed millimetres were multiplied by to make them true. Absent: by the
	 * tool's edges, at the sheet's own scale, as every tool was traced before. Kept so the photo
	 * reads the same way when it's opened again.
	 */
	tracer?: 'learned';
	scale?: number;
	/** Where the phone was (page mm), and the tool height used to correct parallax. */
	camera?: { x: number; y: number; height: number };
	toolHeight?: number;
}

export type BinStyle = 'hollow' | 'solid';

/**
 * A divider wall in a hollow bin, seen from above: one running front to back (`x`) stands `at`
 * mm from the inside of the left wall, and runs from `from` to `to` mm from the inside of the
 * back wall; one running across (`y`) stands `at` mm from the back, from..to from the left.
 */
export interface DividerWall {
	axis: 'x' | 'y';
	at: number;
	from: number;
	to: number;
}

export interface Bin {
	id: string;
	/** Grid cell of the top-left corner. */
	x: number;
	y: number;
	/** Size in grid cells. */
	w: number;
	d: number;
	/**
	 * Height in 7 mm units, not counting a stacking lip. Whole units by default; a flat bin
	 * (no lip) can have any height, so this can be fractional (30 mm is 30/7 units).
	 */
	heightUnits: number;
	style: BinStyle;
	/** Magnet holes under it: as its drawer has them (see `Drawer.magnets`), kept here for building it. */
	magnets: boolean;
	/** Number of divider walls along each axis (hollow bins only). */
	dividersX: number;
	dividersY: number;
	/**
	 * The dividers laid out by hand, once one has been moved or cut: each wall where it stands
	 * (see walls.ts). When set, these are the dividers, and the counts above follow them.
	 */
	walls?: DividerWall[];
	/** The standard stacking lip on top, so other bins stack on this one. */
	lip?: boolean;
	/**
	 * Hollow bins: how far the floor curves up into each compartment's front wall, so parts
	 * slide out, from 0 (none) to 1 (full), like Gridfinity Rebuilt's `scoop`.
	 */
	scoop?: number;
	/** Name engraved on the bin (in its top, or a nameplate on a hollow bin's back wall). */
	label?: string;
	/**
	 * The label is on but left empty: a flat space for label-maker tape instead of a name and
	 * icon printed in. Any stored name and icon aren't used.
	 */
	blankLabel?: boolean;
	/** Its name and icon printed in a second filament, set flush into their engraving; absent, just engraved. */
	twoColourLabel?: boolean;
	/**
	 * Where its label's middle is, moved from where it starts (centred along the back): in the
	 * bin's own mm, as its cutouts are. A hollow bin's stays on its shelf, so only `x` counts.
	 */
	labelAt?: { x: number; y: number };
	/** The name of one of Binto's icons (binIcons.ts), engraved beside the name or on its own. */
	icon?: string;
	/**
	 * Stacked: the layer it's on, 2 or more, standing on the lipped bins of the layer below
	 * (see layout.ts). Absent for the floor, on the baseplate.
	 */
	layer?: number;
	/**
	 * Outer corner radius of the body (mm). Not stored: it comes from the drawer's corner style
	 * and is filled in when the bin is built (see `binShape`).
	 */
	cornerRadius?: number;
	cutouts: Cutout[];
	/**
	 * Brought in as an STL: the bin is that model, as it is, taking up the cells it covers. It's
	 * kept as a plain solid bin with nothing in it; its height is the model's.
	 */
	model?: ImportedModel;
}

/** One drawer's layout. Also the format of a single-drawer layout file (version 1). */
export interface Layout {
	version: 1;
	drawer: Drawer;
	/** Older files could leave the baseplate out; every drawer has one now. */
	baseplate: boolean;
	bins: Bin[];
	/** Rounded: solid bins without a stacking lip get soft corners, and the baseplate follows. */
	corners?: CornerStyle;
}

export type CornerStyle = 'default' | 'rounded';

/** What building and exporting a drawer needs. */
export type DrawerLayout = Pick<Layout, 'drawer' | 'baseplate' | 'bins' | 'corners'>;

/** A drawer placed on the canvas. */
export interface PlacedDrawer extends DrawerLayout {
	id: string;
	name: string;
	/** Top-left corner on the canvas (mm). */
	x: number;
	y: number;
}

/** Everything on the canvas: any number of drawers, and pegboards. */
export interface Project {
	version: 2;
	drawers: PlacedDrawer[];
	/** IKEA Skådis boards and the holders on them. Absent in files from before there were any. */
	pegboards?: PlacedPegboard[];
}

export interface Rect {
	x: number;
	y: number;
	w: number;
	d: number;
}

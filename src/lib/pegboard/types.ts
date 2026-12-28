import type { Vec2 } from '../gridfinity/types';
import type { ImportedModel } from '../models/types';
import type { PegBin } from './bin';
import type { Hanger } from './hanger';
import type { ToolRack } from './rack';
import type { Box, HolderStyle, LiftOut, Orientation } from './fork';
import type { Slot } from './skadis';

/**
 * An IKEA Skådis board on the canvas, seen from the front, and the holders hung on it.
 * Canvas mm, like drawers: its top-left corner, and its size.
 */
export interface PlacedPegboard {
	id: string;
	name: string;
	x: number;
	y: number;
	/** One of IKEA's sizes (see BOARD_SIZES), mm. */
	width: number;
	height: number;
	holders: Holder[];
}

/**
 * A holder shaped round a tool from a photo: the boxes drawn over the tool, one printed
 * piece each, all hung together on the board. Or a bin (`bin`) or a tool rack (`rack`), sized
 * by hand: then there's no tool, its one box is it seen from the front, and `front` its back.
 */
export interface Holder {
	id: string;
	/** What it's called, as renamed from its card; when not set, it's named by its kind (see holderName). */
	name?: string;
	/**
	 * The slot the first piece's first hook hangs in: across and down from the board's
	 * top-left slot, in 20 mm steps (slots sit on alternate steps, so col + row is even; the
	 * rows between the top one and the next start a step further left, at col −1).
	 */
	slot: Slot;
	/** Where that hook's arm rests, in the holder's own frame (wall mm): the point pinned to `slot`. */
	hook: Vec2;
	/** The tool's outline as it hangs: wall mm, x right, z up. */
	outline: Vec2[][];
	/** The boxes drawn over it, in the same frame: each is a piece, carved round the tool. */
	boxes: Box[];
	/** Gap round the tool, how thick the tool is, and the back plate's height (mm). */
	clearance: number;
	thickness: number;
	plateHeight: number;
	/** How the tool comes out: pulled towards you when not set, or lifted straight up. */
	liftOut?: LiftOut;
	/** Two plain pegs rather than prongs fitted round the tool: then `pegs` are where they are (wall mm). */
	style?: HolderStyle;
	pegs?: Vec2[];
	/** A name and an icon engraved on its back plate, behind the tool (on the first piece with room). */
	label?: string;
	icon?: string;
	/** Its label printed in a second colour, filling its engraving (a bin's says so on the bin). */
	twoColourLabel?: boolean;
	/** Where its label was put: its middle (wall mm); it goes on the face it fits nearest that. */
	labelAt?: Vec2;
	/** How it looks from the front, as last built: each piece's back plate and prongs (wall mm). */
	front: Vec2[][];
	/** The photo it was traced from, and how it was stood up, so it can be shaped again. */
	source?: HolderSource;
	/**
	 * The tool as traced, at real size on the page (mm): its outline, and the first trace it was
	 * framed on. Kept so it can be stood up another way from its card without tracing it again.
	 */
	traced?: { page: Vec2[][]; frame: Vec2[][] };
	/** A bin rather than a holder for a tool: its size. */
	bin?: PegBin;
	/** A rack with a row of holes for tools like screwdrivers: their sizes. */
	rack?: ToolRack;
	/** A model brought in as an STL, hung as it is: `front` is how it looks from the front. */
	model?: ImportedModel;
	/** A single hook: its shape, and how far it reaches out. */
	hanger?: Hanger;
}

export interface HolderSource {
	/** Key of the original photo in browser storage (IndexedDB), as for traced cutouts. */
	photoId: string;
	paper: 'a4' | 'letter';
	sensitivity: number;
	/** How the photo was read, as for traced cutouts (`TraceSource`): absent, by the tool's edges at the sheet's own scale. */
	tracer?: 'learned';
	scale?: number;
	orientation: Orientation;
}

/** Whether a holder's label prints in a second colour. */
export const labelColoured = (h: Pick<Holder, 'bin' | 'twoColourLabel' | 'rack'>) => !!(h.bin ? h.bin.twoColourLabel : !h.rack && h.twoColourLabel);

/** What a holder takes up on its board: its pieces and the tool hanging in them (wall mm). */
export const holderFootprint = (h: Pick<Holder, 'front' | 'outline'>): Vec2[][] => [...h.front, ...h.outline];

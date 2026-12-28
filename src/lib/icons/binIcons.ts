/**
 * Binto's icons for engraving on bins, drawn to print rather than for the screen: a 24-unit
 * grid, lines `BIN_LABEL.iconStroke` units wide with round ends and joins, and at least 1.5
 * units of clear space between lines so the gaps survive the nozzle. Each is an SVG path's `d`,
 * lines only (no fills), y down as in SVG. Things that live in drawers come first; the set
 * grows by request.
 */
export interface BinIconDef {
	name: string;
	title: string;
	d: string;
}

export const BIN_ICONS: BinIconDef[] = [
	// --- Fasteners
	{ name: 'screw', title: 'Screw', d: 'M7 7a5 4 0 0 1 10 0z M12 7v14 M9 13l6-2 M9 17.5l6-2' },
	{ name: 'nut', title: 'Nut', d: 'M3 12l4.5-7.8h9L21 12l-4.5 7.8h-9z M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0' },
	{ name: 'magnet', title: 'Magnet', d: 'M9 3H5v9a7 7 0 0 0 14 0V3h-4v9a3 3 0 0 1-6 0z M5 7h4 M15 7h4' },

	// --- Tools
	{ name: 'drill-bit', title: 'Drill bit', d: 'M10 9V3h4v6 M9 9h6v9l-3 3.5-3-3.5z M9 14l6-3 M9 18l6-3' },
	{ name: 'screwdriver', title: 'Screwdriver', d: 'M9.5 2h5a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M12 5v3 M10 11.5V14h4v-2.5 M12 14v7' },
	{ name: 'wrench', title: 'Wrench', d: 'M6.9 19.9l6.76-6.76A5 5 0 0 0 20.14 6.66L16.9 9.9 14.1 7.1l3.24-3.24A5 5 0 0 0 10.86 10.34L4.1 17.1a2 2 0 0 0 2.8 2.8z' },
	{ name: 'tape', title: 'Tape', d: 'M11 20a8 8 0 1 1 0-16a8 8 0 1 1 0 16h10 M8 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0' },

	// --- Electronics
	{ name: 'plug', title: 'Plug', d: 'M9 3v4 M15 3v4 M6 7h12v4a6 6 0 0 1-12 0z M12 17v4' },
	{ name: 'battery', title: 'Battery', d: 'M8 5h8a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M10 5V3h4v2 M7 15h10' },
	{ name: 'resistor', title: 'Resistor', d: 'M2 12h4l1.5-4 3 8 3-8 3 8 1.5-4h4' },
	{ name: 'bulb', title: 'Bulb', d: 'M9.5 17v-2a6.5 6.5 0 1 1 5 0v2z M10 20.5h4' },
	{ name: 'chip', title: 'Chip', d: 'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M10 2v4 M14 2v4 M10 18v4 M14 18v4 M2 10h4 M2 14h4 M18 10h4 M18 14h4' }
];

const byName = new Map(BIN_ICONS.map((i) => [i.name, i]));

/** The icon with this name, if Binto has it (a layout may name one from an older set). */
export const binIcon = (name: unknown): BinIconDef | undefined => (typeof name === 'string' ? byName.get(name) : undefined);

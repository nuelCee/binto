/**
 * Binto's icons, drawn for the Benchtop look: a 24 px grid, one 1.5 px line with
 * round ends and joins, soft corners, and simple shapes, like markings printed on
 * hardware. Small solid dots (class "dot") are indicators, echoing the signal light.
 * Each entry is the inner markup of a 24 × 24 SVG; the Icon component supplies the
 * stroke style and colour (currentColor).
 */
export const ICONS = {
	// --- General
	more: '<circle class="dot" cx="6" cy="12" r="1.4"/><circle class="dot" cx="12" cy="12" r="1.4"/><circle class="dot" cx="18" cy="12" r="1.4"/>',
	close: '<path d="M7 7l10 10M17 7 7 17"/>',
	privacy: '<path d="M12 3.5 18.5 6v5.5c0 4.2-2.8 7.4-6.5 9-3.7-1.6-6.5-4.8-6.5-9V6z"/>',
	steps: '<circle class="dot" cx="6.5" cy="7" r="1.4"/><circle class="dot" cx="6.5" cy="12" r="1.4"/><circle class="dot" cx="6.5" cy="17" r="1.4"/><path d="M10.5 7h8M10.5 12h8M10.5 17h5"/>',
	info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle class="dot" cx="12" cy="7.9" r="1.1"/>',
	// GitHub's mark, in Binto's line: where the code lives.
	github: '<path d="M9.25 21v-3.4C6.2 17.2 3.75 15.4 3.75 11.3c0-1.4.45-2.6 1.3-3.55C4.7 6.6 4.75 5.3 5.25 4c1.45.05 2.75.7 3.8 1.5 1.9-.5 4-.5 5.9 0C16 4.7 17.3 4.05 18.75 4c.5 1.3.55 2.6.2 3.75.85.95 1.3 2.15 1.3 3.55 0 4.1-2.45 5.9-5.5 6.3V21"/><path d="M9.25 18.9c-2.35.7-3.05-.6-3.65-1.4-.4-.5-.9-.9-1.7-1.1"/>',
	warning: '<path d="M10.3 5a2 2 0 0 1 3.4 0l6.9 12a2 2 0 0 1-1.7 3H5.1a2 2 0 0 1-1.7-3z"/><path d="M12 9.5v4.5"/><circle class="dot" cx="12" cy="16.9" r="1.1"/>',
	external: '<path d="M8.5 15.5 15.5 8.5M10 8.5h5.5V14"/>',
	back: '<path d="M14 6.5 8.5 12l5.5 5.5"/>',
	forward: '<path d="M10 6.5 15.5 12 10 17.5"/>',
	check: '<path d="M5.5 12.5 10 17l8.5-10"/>',
	edit: '<path d="m14.5 5 4.5 4.5L9.5 19H5v-4.5z"/><path d="m12.5 7 4.5 4.5"/>',
	'align-left': '<path d="M4.5 4v16"/><rect x="7.5" y="6.5" width="11" height="4" rx="1.5"/><rect x="7.5" y="13.5" width="7" height="4" rx="1.5"/>',
	'align-centre': '<path d="M12 4v2.5M12 10.5v3M12 17.5V20"/><rect x="6" y="6.5" width="12" height="4" rx="1.5"/><rect x="8" y="13.5" width="8" height="4" rx="1.5"/>',
	'align-right': '<path d="M19.5 4v16"/><rect x="5.5" y="6.5" width="11" height="4" rx="1.5"/><rect x="9.5" y="13.5" width="7" height="4" rx="1.5"/>',
	'align-top': '<path d="M4 4.5h16"/><rect x="6.5" y="7.5" width="4" height="11" rx="1.5"/><rect x="13.5" y="7.5" width="4" height="7" rx="1.5"/>',
	'align-middle': '<path d="M4 12h2.5M10.5 12h3M17.5 12H20"/><rect x="6.5" y="6" width="4" height="12" rx="1.5"/><rect x="13.5" y="8" width="4" height="8" rx="1.5"/>',
	'align-bottom': '<path d="M4 19.5h16"/><rect x="6.5" y="5.5" width="4" height="11" rx="1.5"/><rect x="13.5" y="9.5" width="4" height="7" rx="1.5"/>',
	'gap-across': '<path d="M5 5v14M19 5v14M9.5 12h5"/>',
	'gap-down': '<path d="M5 5h14M5 19h14M12 9.5v5"/>',
	'even-across': '<path d="M4 5v14M20 5v14"/><rect x="7.5" y="8.5" width="2.5" height="7" rx="1"/><rect x="14" y="8.5" width="2.5" height="7" rx="1"/>',
	'even-down': '<path d="M5 4h14M5 20h14"/><rect x="8.5" y="7.5" width="7" height="2.5" rx="1"/><rect x="8.5" y="14" width="7" height="2.5" rx="1"/>',
	tidy: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
	'centre-in': '<rect x="4" y="4" width="16" height="16" rx="2.5"/><rect x="9" y="9" width="6" height="6" rx="1.5"/>',
	plus: '<path d="M12 5.5v13M5.5 12h13"/>',
	minus: '<path d="M5.5 12h13"/>',
	undo: '<path d="M8.5 13.5 4 9l4.5-4.5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
	redo: '<path d="M15.5 13.5 20 9l-4.5-4.5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
	open: '<path d="M3.5 8a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
	save: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 4v4.5h7V4"/><rect x="8" y="13" width="8" height="7" rx="1"/>',
	download: '<path d="M12 4v10.5M7.5 10 12 14.5 16.5 10"/><path d="M5 19.5h14"/>',
	share: '<path d="M12 4v10.5M7.5 8.5 12 4l4.5 4.5"/><path d="M8.5 11H7a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5a2 2 0 0 0-2-2h-1.5"/>',
	duplicate:
		'<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 5.5V5.5A1.5 1.5 0 0 0 14 4H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5"/>',
	trash: '<path d="M4.5 7h15M10 7V5h4v2"/><path d="m6.5 7 .8 11.3a2 2 0 0 0 2 1.7h5.4a2 2 0 0 0 2-1.7L17.5 7"/>',
	rotate: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19.5 4v4h-4"/>',
	frame: '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
	heart: '<path d="M12 19.5s-7.5-4.6-7.5-10A4 4 0 0 1 12 7.2a4 4 0 0 1 7.5 2.3c0 5.4-7.5 10-7.5 10z"/>',
	/** A speech bubble with an idea in it: asking for something new. */
	idea: '<path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.5v-3.5h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/><path d="M12 8v5M9.5 10.5h5"/>',
	camera:
		'<path d="M3.5 9a2 2 0 0 1 2-2h2.3l1.5-2h5.4l1.5 2h2.3a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>',

	// --- Binto things
	/** A model brought in as an STL: a plain block. */
	model: '<path d="M12 3.5 19 7.5v9l-7 4-7-4v-9z"/><path d="m5 7.5 7 4 7-4M12 11.5v9"/>',
	/** Spinning a model round where it stands. */
	spin: '<path d="M12 3.5v4M12 16.5v4"/><path d="M7 9.6c-2.1.6-3.5 1.4-3.5 2.4 0 1.9 3.8 3 8.5 3s8.5-1.1 8.5-3c0-1.3-1.8-2.2-4.5-2.7"/><path d="m18.3 7-2.5 2.2 2.5 2.3"/>',
	/** Tipping a model forward onto its next side. */
	'tip-over': '<rect x="4" y="11" width="9" height="9" rx="2"/><path d="M10 5.5h3.5A5.5 5.5 0 0 1 19 11v3"/><path d="m16 11.5 3 3 3-3"/>',
	/** A 3D printer nozzle over a part on the plate. */
	print: '<path d="M9.5 3.5h5V7l-1.5 2h-2L9.5 7z"/><rect x="7" y="12.5" width="10" height="4.5" rx="1.5"/><path d="M3.5 20h17"/>',
	drawer: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M9.5 12h5"/>',
	/** An IKEA Skådis board, front-on: its slots in staggered rows. */
	pegboard: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8.5 7.5v2M15.5 7.5v2M12 11v2M8.5 14.5v2M15.5 14.5v2"/>',
	trackpad: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><circle class="dot" cx="10" cy="12" r="1.3"/><circle class="dot" cx="14" cy="12" r="1.3"/>',
	mouse: '<rect x="7" y="3.5" width="10" height="17" rx="5"/><path d="M12 3.5v5"/>',
	/** A pegboard tool rack, from above: the board, and its bar with a slot for each tool, open to the front. */
	rack: '<path d="M3 6h18"/><path d="M4.5 6v8.5A1.5 1.5 0 0 0 6 16h.5v-4a2 2 0 0 1 4 0v4h3v-4a2 2 0 0 1 4 0v4h.5a1.5 1.5 0 0 0 1.5-1.5V6"/>',
	/** A single hook, side-on: the board, and the peg standing off it, flaring into its end. */
	hook: '<path d="M4.5 4v16"/><path d="M4.5 8.5H6l2 2h4q3 0 3.5-3.5h3.5v10h-3.5q-.5-3.5-3.5-3.5H8l-2 2H4.5"/>',
	bin: '<path d="M4 8h16"/><path d="M5 8v9.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V8"/><path d="M4 8V6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V8"/>',
	/** A pegboard bin, front-on: open at the top, its sides standing above its lower front. */
	'wall-bin': '<path d="M5 5v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V5"/><path d="M5 10.5h14"/>',
	baseplate:
		'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
	/** A pocket in a bin: the bin outline with the cut shape inside. */
	'cutout-rect': '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><rect class="fill" x="7.5" y="9" width="9" height="6" rx="1.5"/>',
	'cutout-circle': '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle class="fill" cx="12" cy="12" r="4"/>',
	/** A traced outline with its editable points, like a pen tool. */
	trace:
		'<path d="M5 15c0-4.5 3-8.5 7-9.5s7 1.5 7 4.5-3 3.5-5 5-3.5 3.5-6 3.5S5 17.5 5 15z"/><rect class="dot" x="10.5" y="4" width="3" height="3" rx=".6"/><rect class="dot" x="17.5" y="8.5" width="3" height="3" rx=".6"/><rect class="dot" x="3.5" y="13.5" width="3" height="3" rx=".6"/>',
	magnet: '<path d="M6 4.5h4v6.5a2 2 0 0 0 4 0V4.5h4V11a6 6 0 0 1-12 0z"/><path d="M6 8.5h4M14 8.5h4"/>',
	/** Shrink to fit: corner marks closing in on the contents. */
	fit: '<path d="M4 8.5V4h4.5M20 8.5V4h-4.5M4 15.5V20h4.5M20 15.5V20h-4.5"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.5"/>'
} as const;

export type IconName = keyof typeof ICONS;

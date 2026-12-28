import { EARS } from './ears';

/**
 * The printer a project made on the website is laid out for, where Binto can't ask Bambu Studio
 * which one you use (running locally it does: vite-plugins/bambu-project.ts).
 *
 * One layout for every 256 mm Bambu Lab printer (A1, P1P, P1S, P2S, X1, H2S): the A1's whole
 * bed, so baseplates are cut as large as they print. The project names the A1, with its standard
 * 0.20 mm profile and Bambu PLA Basic; anyone with another printer picks theirs in Bambu Studio.
 * The P1 and X1 keep a small corner clear for wiping the nozzle; Bambu Studio says if a part is
 * in it, and moving the part fixes it. (Smaller beds, like the A1 mini's, would need the
 * baseplate cut smaller: not offered yet.)
 */

export interface Printer {
	/** Bambu Studio's printer, its 0.4 mm nozzle preset, and the standard process and filament for it. */
	model: string;
	preset: string;
	process: string;
	filament: string;
	/** The bed (mm), and how tall a print can be. */
	bed: { w: number; d: number };
	height: number;
}

export const A1: Printer = {
	model: 'Bambu Lab A1',
	preset: 'Bambu Lab A1 0.4 nozzle',
	process: '0.20mm Standard @BBL A1',
	filament: 'Bambu PLA Basic @BBL A1',
	bed: { w: 256, d: 256 },
	height: 256
};

/**
 * Where parts may go on a bed (mm): its size less any kept-clear corner, and where that starts.
 * Parts are packed in w × d, then moved along by x0, y0 (both from the bed's front left).
 */
export interface PrintArea {
	w: number;
	d: number;
	x0?: number;
	y0?: number;
}

/** The website's print area: the whole 256 mm bed. */
export const WEB_AREA: PrintArea = { w: A1.bed.w, d: A1.bed.d };

/** The whole bed a print area is part of. */
export const bedOf = (a: PrintArea) => ({ w: a.w + (a.x0 ?? 0), d: a.d + (a.y0 ?? 0) });

/**
 * The few project settings Bambu Studio needs to take a project's plates (without them it
 * loads the parts alone, scattered): the printer, its presets, and its bed. Bambu Studio fills
 * in the rest from those presets.
 */
export function projectSettings(p: Printer, filaments: 1 | 2 = 1): string {
	const corners = (w: number, d: number) => ['0x0', `${w}x0`, `${w}x${d}`, `0x${d}`];
	return JSON.stringify({
		version: '02.00.00.00',
		from: 'project',
		name: 'project_settings',
		printer_model: p.model,
		printer_settings_id: p.preset,
		print_settings_id: p.process,
		// A second filament, for labels printed in another colour: black on the white.
		filament_settings_id: Array(filaments).fill(p.filament),
		filament_colour: ['#FFFFFF', '#000000'].slice(0, filaments),
		// The part cooling fan off for the first layers, so they cool slowly and corners stay down.
		close_fan_the_first_x_layers: Array(filaments).fill(String(FAN_OFF_LAYERS)),
		printer_variant: '0.4',
		nozzle_diameter: ['0.4'],
		printable_area: corners(p.bed.w, p.bed.d),
		printable_height: String(p.height),
		bed_exclude_area: []
	});
}

/** Bambu Studio settings set on a part of its own, over the process it's printed with. */
export type PartSettings = Record<string, string>;

/**
 * How bins and holders print, set on each part so opening it keeps the person's printer and
 * process: three wall loops and 15% grid infill, for parts that feel firm in the hand and aren't
 * see-through. Sliced in Bambu Studio against two loops and 10% adaptive cubic: a 2×1 solid bin
 * 24 → 30 min and 18 → 25 g, a 2×1 hollow one 23 → 24 min and 14.5 → 16 g. Baseplates and fit
 * tests print as the process has them.
 */
export const PART_SETTINGS: PartSettings = { wall_loops: '3', sparse_infill_density: '15%', sparse_infill_pattern: 'grid' };

/** Layers printed with the part cooling fan off (Bambu's PLA has 1). */
export const FAN_OFF_LAYERS = 3;

/**
 * A bin this many grid units long, either way, or longer, prints with brim ears at its corners
 * (see EARS): long walls shrinking as they cool pull its corner feet up off the bed.
 */
export const EARS_FROM = 3;

/** How a bin prints: PART_SETTINGS, and its brim painted for ears when it's long. */
export const binSettings = (w: number, d: number): PartSettings => (Math.max(w, d) >= EARS_FROM ? { ...PART_SETTINGS, brim_type: EARS.brim } : PART_SETTINGS);

import type { Vec2 } from '../gridfinity/types';

/**
 * A model someone brought in as an STL, as a drawer's bin or a pegboard holder. The file itself
 * is kept in browser storage beside the photos (see state/photos.ts), under `id`, and goes along
 * in .binto files; copies of it share the one file. It's used as it is: nothing is cut into it.
 */
export interface ImportedModel {
	id: string;
	/** The file's name, without .stl; a bin is called this, and can be renamed. */
	name: string;
	/** Its size as it stands or hangs: across, front to back, and up (mm). */
	size: [number, number, number];
	/** How it was turned from the way the file has it: a rotation, row by row. Absent: not at all. */
	turned?: Turn;
	/** A bin's walls, seen from above (mm from its middle, y to the front), to draw it by. */
	plan?: Vec2[][];
	/** A holder's hooks: where each rests on its slot's bottom edge (wall mm), the first one's its `hook`. */
	hooks?: Vec2[];
}

/** A quarter-turn rotation as a 3 × 3 matrix, row by row. */
export type Turn = number[];

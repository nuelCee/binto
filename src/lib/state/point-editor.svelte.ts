import type { Vec2 } from '../gridfinity/types';

/** A drag of outline points: the ones grabbed, where each started, and whether anything moved yet. */
export interface PointDrag {
	start: Vec2;
	group: { p: number; i: number; orig: Vec2 }[];
	changed: boolean;
}

/**
 * Editing the points of traced outlines, like a vector edit mode: drag points, click the
 * line to add one, shift-click or box-select several, delete them. Shared by the Gridfinity
 * canvas (see OutlineEdit) and the pegboard page. Points are in whatever space the owner
 * keeps them in; the owner turns pointer positions into that space.
 *
 * Each finished change calls `commit()`, which the owner overrides to save it.
 */
export class PointEditor {
	/** The editable points, one list per outline. */
	points = $state<Vec2[][]>([]);
	/** Selected points, as `p:i` keys (outline, point). */
	selected = $state(new Set<string>());

	/** A finished change: override to save it. */
	commit(): void {}

	movePoint(p: number, i: number, pt: Vec2) {
		this.points[p][i] = pt;
	}

	/** Add a point after `i`, returning its index. */
	insertPoint(p: number, i: number, pt: Vec2): number {
		this.points[p].splice(i + 1, 0, pt);
		return i + 1;
	}

	removePoint(p: number, i: number) {
		if (this.points[p].length <= 3) return;
		this.points[p].splice(i, 1);
		this.selected = new Set();
		this.commit();
	}

	isSelected = (p: number, i: number) => this.selected.has(`${p}:${i}`);

	/** The selected points, as [outline, point] pairs. */
	get selectedPoints(): [number, number][] {
		return [...this.selected].map((k) => k.split(':').map(Number) as [number, number]);
	}

	/**
	 * Delete every selected point, as one change. Each outline keeps at least three
	 * points, so if a selection would take it below that, its first points stay.
	 */
	removeSelected() {
		let removed = false;
		this.points.forEach((poly, p) => {
			const doomed = new Set(this.selectedPoints.filter(([q]) => q === p).map(([, i]) => i));
			if (!doomed.size) return;
			const allowed = Math.max(0, poly.length - 3);
			const drop = new Set([...doomed].sort((a, b) => b - a).slice(0, allowed));
			if (!drop.size) return;
			this.points[p] = poly.filter((_, i) => !drop.has(i));
			removed = true;
		});
		this.selected = new Set();
		if (removed) this.commit();
	}

	/**
	 * Pointer down on a point or on the line (`role` as tagged by PointHandles), at `at`.
	 * Shift-clicking a point adds it to the selection or takes it out, and starts no drag.
	 * Clicking the line adds a point there. Grabbing a selected point moves the whole
	 * selection; any other point moves alone.
	 */
	grab(role: 'outline-point' | 'outline-segment', p: number, i: number, at: Vec2, shift: boolean): PointDrag | null {
		const key = `${p}:${i}`;
		if (role === 'outline-point' && shift) {
			const next = new Set(this.selected);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			this.selected = next;
			return null;
		}
		const inserted = role === 'outline-segment';
		if (inserted) i = this.insertPoint(p, i, at);
		if (inserted || !this.selected.has(key)) this.selected = new Set([`${p}:${i}`]);
		const group = this.selectedPoints.map(([q, j]) => ({ p: q, i: j, orig: this.points[q][j] }));
		return { start: at, group, changed: inserted };
	}

	/** Move a grabbed group so it follows the pointer, now at `at`. */
	dragTo(drag: PointDrag, at: Vec2) {
		const [dx, dy] = [at[0] - drag.start[0], at[1] - drag.start[1]];
		for (const { p, i, orig } of drag.group) this.movePoint(p, i, [orig[0] + dx, orig[1] + dy]);
		drag.changed = true;
	}

	/** Let go of a drag: a change if anything moved. */
	drop(drag: PointDrag) {
		if (drag.changed) this.commit();
	}

	/**
	 * The points inside a box from `a` to `b`, as `p:i` keys. `place` maps a point to the
	 * box's space (the outline may be turned or scaled on screen).
	 */
	pointsInBox(a: Vec2, b: Vec2, place: (pt: Vec2) => Vec2): Set<string> {
		const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
		const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
		const hits = new Set<string>();
		this.points.forEach((poly, p) =>
			poly.forEach((pt, i) => {
				const [x, y] = place(pt);
				if (x >= x0 && x <= x1 && y >= y0 && y <= y1) hits.add(`${p}:${i}`);
			})
		);
		return hits;
	}
}

/** Hit areas for adding points: the straight edge after each point. */
export function straightSegments(points: Vec2[][]): Vec2[][][] {
	return points.map((poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]));
}

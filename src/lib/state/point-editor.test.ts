import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../gridfinity/types';
import { PointEditor, straightSegments } from './point-editor.svelte';

class Counting extends PointEditor {
	commits = 0;
	override commit() {
		this.commits++;
	}
}

function square() {
	const edit = new Counting();
	edit.points = [[[0, 0], [10, 0], [10, 10], [0, 10]]];
	return edit;
}

describe('PointEditor', () => {
	it('drags a grabbed point and commits once on drop', () => {
		const edit = square();
		const drag = edit.grab('outline-point', 0, 1, [10, 0], false)!;
		edit.dragTo(drag, [12, 1]);
		edit.dragTo(drag, [13, 2]);
		edit.drop(drag);
		expect(edit.points[0][1]).toEqual([13, 2]);
		expect(edit.commits).toBe(1);
	});

	it('adds a point where the line is clicked, and drags it', () => {
		const edit = square();
		const drag = edit.grab('outline-segment', 0, 0, [5, 0], false)!;
		expect(edit.points[0]).toHaveLength(5);
		expect(edit.isSelected(0, 1)).toBe(true);
		edit.dragTo(drag, [5, -3]);
		edit.drop(drag);
		expect(edit.points[0][1]).toEqual([5, -3]);
		expect(edit.commits).toBe(1);
	});

	it('moves the whole selection when a selected point is grabbed', () => {
		const edit = square();
		expect(edit.grab('outline-point', 0, 0, [0, 0], true)).toBeNull();
		edit.grab('outline-point', 0, 1, [10, 0], true);
		const drag = edit.grab('outline-point', 0, 1, [10, 0], false)!;
		edit.dragTo(drag, [11, 0]);
		expect(edit.points[0].slice(0, 2)).toEqual([[1, 0], [11, 0]]);
	});

	it('a click without moving is not a change', () => {
		const edit = square();
		edit.drop(edit.grab('outline-point', 0, 2, [10, 10], false)!);
		expect(edit.commits).toBe(0);
	});

	it('deletes selected points but keeps three', () => {
		const edit = square();
		edit.selected = new Set(['0:0', '0:1']);
		edit.removeSelected();
		expect(edit.points[0]).toHaveLength(3);
		expect(edit.commits).toBe(1);
		edit.removePoint(0, 0);
		expect(edit.points[0]).toHaveLength(3);
	});

	it('box-selects through a mapping', () => {
		const edit = square();
		const doubled = ([x, y]: Vec2): Vec2 => [x * 2, y * 2];
		expect([...edit.pointsInBox([15, -1], [25, 25], doubled)].sort()).toEqual(['0:1', '0:2']);
	});

	it('gives each point the edge after it', () => {
		expect(straightSegments([[[0, 0], [1, 0], [1, 1]]])[0][2]).toEqual([[1, 1], [0, 0]]);
	});
});

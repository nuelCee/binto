/**
 * The maths for an odometer-style readout: a number shown on a row of digit wheels that
 * turn continuously. The ones wheel turns with the value; each wheel to its left only turns
 * while the one to its right rolls over from 9 to 0, carrying it along, like a car's
 * odometer. Fractional values leave wheels part-way between digits.
 */

export type Cell =
	/** A digit wheel: `pos` is 0–10 (10 is 0 again, reached by rolling past 9). */
	| { kind: 'wheel'; key: string; pos: number; leading: boolean }
	| { kind: 'mark'; key: string; ch: string };

/** Where wheel `k` (0 = the rightmost) stands for a value of `n` in its smallest units. */
export function wheelPosition(n: number, k: number): number {
	const p = 10 ** k;
	if (k === 0) return n % 10;
	const base = Math.floor(n / p) % 10;
	// The wheels to the right read …999.x: this one is turning with them.
	const carry = Math.max(0, (n % p) - (p - 1));
	return base + carry;
}

/**
 * The wheels (and decimal point or minus sign) that show `value` with `decimals` places.
 * A wheel left of the first digit appears while the value is rolling over into it (99.6 →
 * a 1 coming in); it shows blank at rest.
 */
export function dialCells(value: number, decimals: number): Cell[] {
	const n = Math.abs(value) * 10 ** decimals;
	const whole = Math.floor(n + 1e-9);
	let count = Math.max(decimals + 1, String(whole).length);
	const leading = n > 10 ** count - 1 + 1e-9;
	if (leading) count += 1;
	const cells: Cell[] = [];
	if (value < 0) cells.push({ kind: 'mark', key: 'minus', ch: '−' });
	for (let k = count - 1; k >= 0; k--) {
		cells.push({ kind: 'wheel', key: `w${k}`, pos: wheelPosition(n, k), leading: leading && k === count - 1 });
		if (decimals > 0 && k === decimals) cells.push({ kind: 'mark', key: 'point', ch: '.' });
	}
	return cells;
}

/**
 * The same digit as `target`, as close as possible to where the wheel stands now (`from`),
 * so settling never spins a wheel the long way round: 9.7 settles on 10 (a 0), not back to 0.
 */
export function nearestPosition(target: number, from: number): number {
	const options = [target - 10, target, target + 10].filter((p) => p >= -1 && p <= 11);
	return options.reduce((best, p) => (Math.abs(p - from) < Math.abs(best - from) ? p : best));
}

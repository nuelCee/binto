/**
 * Lengths as people type them, to millimetres, Binto's one unit: "120", "12 cm", "0.5 m",
 * "4.5 in", "4.5\"", "3/4 in", "1 1/2\"", "2 ft", "1' 6\"", "1 ft 6 in", "5'3". A bare number is
 * millimetres; one after feet is inches (5'3 is five foot three). A comma works as the decimal
 * mark too ("12,5 cm"). Null if it isn't a length.
 */
const MM_PER: Record<string, number> = {
	mm: 1,
	millimeter: 1,
	millimeters: 1,
	millimetre: 1,
	millimetres: 1,
	cm: 10,
	centimeter: 10,
	centimeters: 10,
	centimetre: 10,
	centimetres: 10,
	m: 1000,
	meter: 1000,
	meters: 1000,
	metre: 1000,
	metres: 1000,
	in: 25.4,
	inch: 25.4,
	inches: 25.4,
	'"': 25.4,
	ft: 304.8,
	foot: 304.8,
	feet: 304.8,
	"'": 304.8
};

/** A number: a whole and a fraction ("1 1/2", "1-1/2"), a fraction, or a whole or decimal. */
const NUMBER = String.raw`(\d+)[\s-]+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:\.\d+)?|\.\d+)`;
const TERM = new RegExp(String.raw`^\s*(?:${NUMBER})\s*([a-z]+|"|')?\s*`);

export function parseLength(text: string): number | null {
	let s = text
		.trim()
		.toLowerCase()
		.replace(/[″“”]/g, '"')
		.replace(/[′‘’]/g, "'")
		.replace(/''/g, '"');
	// A decimal comma, when there's no point: "12,5" is twelve and a half.
	if (!s.includes('.')) s = s.replace(/(\d),(\d)/g, '$1.$2');
	if (!s) return null;
	let mm = 0;
	let last: string | null = null;
	let terms = 0;
	while (s) {
		const m = TERM.exec(s);
		if (!m || !m[0].trim()) return null;
		const [whole, wTop, wBottom, top, bottom, plain, unit] = m.slice(1);
		let n: number;
		if (whole !== undefined) n = Number(whole) + Number(wTop) / Number(wBottom);
		else if (top !== undefined) n = Number(top) / Number(bottom);
		else n = Number(plain);
		if (!Number.isFinite(n)) return null;
		// No unit: millimetres on its own, inches after feet; anywhere else it's unclear.
		let u = unit;
		if (u === undefined) {
			if (terms === 0 && m[0].length === s.length) u = 'mm';
			else if (last && MM_PER[last] === MM_PER.ft) u = 'in';
			else return null;
		}
		const per = MM_PER[u];
		if (per === undefined) return null;
		mm += n * per;
		last = u;
		terms++;
		s = s.slice(m[0].length);
	}
	return mm;
}

/** A plain number as typed, with a decimal comma allowed. Null if it isn't one. */
export function parseNumber(text: string): number | null {
	const s = text.trim().replace(/^(-?\d*),(\d+)$/, '$1.$2');
	if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
	return Number(s);
}

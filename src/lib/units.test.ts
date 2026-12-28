import { describe, expect, it } from 'vitest';
import { parseLength, parseNumber } from './units';

describe('lengths as typed, to millimetres', () => {
	it('takes a bare number as millimetres', () => {
		expect(parseLength('120')).toBe(120);
		expect(parseLength(' 12.5 ')).toBe(12.5);
		expect(parseLength('.5')).toBe(0.5);
		expect(parseLength('12,5')).toBe(12.5);
	});

	it('converts metric units', () => {
		expect(parseLength('12 cm')).toBe(120);
		expect(parseLength('12cm')).toBe(120);
		expect(parseLength('0.45 m')).toBe(450);
		expect(parseLength('4,5 cm')).toBe(45);
		expect(parseLength('30 millimetres')).toBe(30);
	});

	it('converts inches and feet, with fractions', () => {
		expect(parseLength('1 in')).toBeCloseTo(25.4);
		expect(parseLength('4.5"')).toBeCloseTo(114.3);
		expect(parseLength('3/4 in')).toBeCloseTo(19.05);
		expect(parseLength('1 1/2"')).toBeCloseTo(38.1);
		expect(parseLength('1-1/2 inches')).toBeCloseTo(38.1);
		expect(parseLength('2 ft')).toBeCloseTo(609.6);
		expect(parseLength("2'")).toBeCloseTo(609.6);
		expect(parseLength('2 feet')).toBeCloseTo(609.6);
	});

	it('adds feet and inches together, a bare number after feet being inches', () => {
		expect(parseLength(`1' 6"`)).toBeCloseTo(457.2);
		expect(parseLength('1 ft 6 in')).toBeCloseTo(457.2);
		expect(parseLength("5'3")).toBeCloseTo(1600.2);
		expect(parseLength('1’ 6”')).toBeCloseTo(457.2);
	});

	it('says when it isn’t a length', () => {
		for (const bad of ['', 'abc', '12 kg', '10 cm 5', '1/0x', 'cm']) expect(parseLength(bad)).toBeNull();
	});

	it('reads plain numbers, for fields that aren’t lengths', () => {
		expect(parseNumber('45')).toBe(45);
		expect(parseNumber('-12,5')).toBe(-12.5);
		expect(parseNumber('3 cm')).toBeNull();
	});
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaveFirstHost, ownHost } from './host';

/** Stand on a web address, and note where the page is sent from there. */
function at(hostname: string) {
	const replace = vi.fn();
	vi.stubGlobal('window', {});
	vi.stubGlobal('location', { hostname, pathname: '/', search: '', hash: '', replace });
	return replace;
}

afterEach(() => vi.unstubAllGlobals());

describe("Binto's own addresses", () => {
	it('knows binto.studio, with and without www', async () => {
		at('binto.studio');
		expect(await ownHost()).toBe(true);
		at('www.binto.studio');
		expect(await ownHost()).toBe(true);
	});

	it('leaves a copy hosted elsewhere alone', async () => {
		const replace = at('bins.example.workers.dev');
		expect(await ownHost()).toBe(false);
		await leaveFirstHost();
		expect(replace).not.toHaveBeenCalled();
	});

	it('stays on binto.studio', async () => {
		const replace = at('binto.studio');
		await leaveFirstHost();
		expect(replace).not.toHaveBeenCalled();
	});
});

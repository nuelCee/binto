import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TraceOptions } from './trace';

type Sent = { id?: number; kind: string; file?: Blob; options?: TraceOptions; learned?: boolean };

/** A stand-in for the tracing worker: it keeps what it's sent, and the test answers for it. */
class FakeWorker {
	static made: FakeWorker[] = [];
	sent: Sent[] = [];
	ended = false;
	onmessage: ((e: { data: unknown }) => void) | null = null;
	onerror: (() => void) | null = null;
	constructor() {
		FakeWorker.made.push(this);
	}
	postMessage(message: Sent) {
		this.sent.push(message);
	}
	terminate() {
		this.ended = true;
	}
	/** Answer the nth thing asked: with a trace, or that it failed. */
	answer(n: number, error?: string) {
		const id = this.sent.filter((s) => s.id !== undefined)[n].id;
		this.onmessage?.({ data: error ? { id, ok: false, error, userFacing: true } : { id, ok: true, result: { tracer: 'classic', plain: false, n } } });
	}
	tell(event: object) {
		this.onmessage?.({ data: { event: 'model', ...event } });
	}
}

const COMPUTER = { gpu: {}, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0, deviceMemory: 8 };
const IDLE = 5 * 60_000;

/** The client afresh (it keeps what the worker holds between calls), on a browser like `browser`. */
async function client(browser: object = COMPUTER) {
	vi.stubGlobal('navigator', browser);
	return import('./client');
}
const worker = (n = 0) => FakeWorker.made[n];
const [A, B] = [new Blob(['a']), new Blob(['b'])];

beforeEach(() => {
	vi.resetModules();
	vi.useFakeTimers();
	FakeWorker.made = [];
	vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the photo the worker holds', () => {
	it('is traced again where it is, not opened a second time', async () => {
		const { tracePhoto, retrace, retraceFor } = await client();
		const first = tracePhoto(A, { sensitivity: 1 });
		worker().answer(0);
		await first;
		void retrace({ sensitivity: 1.5 });
		void retraceFor(A, { sensitivity: 2 });
		expect(worker().sent.map((s) => s.kind)).toEqual(['load', 'retrace', 'retrace']);
		expect(worker().sent[0].file).toBe(A);
	});

	it('is opened again for another photo', async () => {
		const { tracePhoto, retraceFor } = await client();
		const first = tracePhoto(A);
		worker().answer(0);
		await first;
		void retraceFor(B, {});
		expect(worker().sent.map((s) => [s.kind, s.file])).toEqual([['load', A], ['load', B]]);
	});

	it("isn't taken for one that failed to trace after it", async () => {
		const { tracePhoto, retrace, retraceFor } = await client();
		const first = tracePhoto(A);
		worker().answer(0);
		await first;
		const second = tracePhoto(B);
		worker().answer(1, 'No sheet found in the photo.');
		await expect(second).rejects.toThrow('No sheet found in the photo.');
		// The worker has B now, or nothing: the last photo that did trace is opened again.
		const again = retrace({});
		expect(worker().sent.at(-1)).toMatchObject({ kind: 'load', file: A });
		worker().answer(2);
		await again;
		void retraceFor(A, {});
		expect(worker().sent.at(-1)).toMatchObject({ kind: 'retrace' });
	});

	it("is opened again when it's asked for by name after another failed", async () => {
		const { tracePhoto, retraceFor } = await client();
		const first = tracePhoto(A);
		worker().answer(0);
		await first;
		const second = tracePhoto(B);
		worker().answer(1, 'No sheet found in the photo.');
		await expect(second).rejects.toThrow();
		void retraceFor(A, {});
		expect(worker().sent.at(-1)).toMatchObject({ kind: 'load', file: A });
	});

	it('is the last one sent, when two are sent at once', async () => {
		const { tracePhoto, retraceFor } = await client();
		const first = tracePhoto(A);
		const second = tracePhoto(B);
		worker().answer(0);
		await first;
		// A's trace is back, but the worker has moved on to B.
		void retraceFor(A, {});
		expect(worker().sent.at(-1)).toMatchObject({ kind: 'load', file: A });
		worker().answer(1);
		await second;
		void retraceFor(A, {});
		expect(worker().sent.at(-1)).toMatchObject({ kind: 'retrace' });
	});
});

describe('letting the worker go', () => {
	it('happens once the model has sat idle, and the next trace opens the photo in a new worker', async () => {
		const { tracePhoto, retrace } = await client();
		const first = tracePhoto(A);
		worker().tell({ state: 'ready' });
		worker().answer(0);
		await first;
		vi.advanceTimersByTime(IDLE - 1000);
		expect(worker().ended).toBe(false);
		vi.advanceTimersByTime(1000);
		expect(worker().ended).toBe(true);

		void retrace({ sensitivity: 1.5 });
		expect(FakeWorker.made).toHaveLength(2);
		expect(worker(1).sent).toMatchObject([{ kind: 'load', file: A, options: { sensitivity: 1.5 } }]);
	});

	it("doesn't happen while a trace is under way, or when no model is loaded", async () => {
		const { tracePhoto } = await client();
		const first = tracePhoto(A);
		worker().tell({ state: 'ready' });
		vi.advanceTimersByTime(2 * IDLE);
		expect(worker().ended).toBe(false);
		worker().tell({ state: 'none' });
		worker().answer(0);
		await first;
		vi.advanceTimersByTime(2 * IDLE);
		expect(worker().ended).toBe(false);
	});

	it('starts counting again with each trace', async () => {
		const { tracePhoto, retrace } = await client();
		const first = tracePhoto(A);
		worker().tell({ state: 'ready' });
		worker().answer(0);
		await first;
		vi.advanceTimersByTime(IDLE - 1000);
		const again = retrace({});
		worker().answer(1);
		await again;
		vi.advanceTimersByTime(IDLE - 1000);
		expect(worker().ended).toBe(false);
		vi.advanceTimersByTime(1000);
		expect(worker().ended).toBe(true);
	});

	it('fails what was waiting when the worker breaks, and starts another for the next photo', async () => {
		const { tracePhoto } = await client();
		const first = tracePhoto(A);
		worker().onerror?.();
		await expect(first).rejects.toThrow('the tracer stopped');
		expect(worker().ended).toBe(true);
		void tracePhoto(A);
		expect(worker(1).sent).toMatchObject([{ kind: 'load', file: A }]);
	});
});

describe('the learned tracer', () => {
	it('is asked for on a computer whose browser offers its graphics card', async () => {
		const { tracePhoto, warmUp } = await client();
		warmUp();
		expect(worker().sent).toEqual([]);
		warmUp(true);
		expect(worker().sent).toEqual([{ kind: 'warm' }]);
		void tracePhoto(A);
		expect(worker().sent.at(-1)).toMatchObject({ kind: 'load', learned: true });
	});

	it.each([
		['no graphics card for pages', { ...COMPUTER, gpu: undefined, noGpu: true }],
		['a phone', { ...COMPUTER, userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 10)' }],
		['an iPad that says it is a Mac', { ...COMPUTER, maxTouchPoints: 5 }],
		['little memory', { ...COMPUTER, deviceMemory: 2 }]
	])("isn't asked for with %s", async (_, browser) => {
		const { noGpu, ...rest } = browser as typeof COMPUTER & { noGpu?: boolean };
		if (noGpu) delete (rest as { gpu?: object }).gpu;
		const { tracePhoto, warmUp } = await client(rest);
		warmUp(true);
		void tracePhoto(A);
		expect(worker().sent).toMatchObject([{ kind: 'load', learned: false }]);
	});

	it("tells how far along the model's download is, and when it's over", async () => {
		const { onModelDownload, warmUp } = await client();
		const heard: (number | null)[] = [];
		onModelDownload((share) => heard.push(share));
		warmUp(true);
		worker().tell({ state: 'loading', progress: { loaded: 18, total: 72 } });
		worker().tell({ state: 'loading', progress: { loaded: 72, total: 72 } });
		worker().tell({ state: 'ready' });
		expect(heard).toEqual([0.25, 1, null]);
	});
});

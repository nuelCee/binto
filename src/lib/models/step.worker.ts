import occtimportjs, { type Occt } from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import { stepToStl } from './step';

/**
 * Turns a STEP file into an STL, off the main thread. The engine that reads it (OpenCascade,
 * LGPL-2.1: its licence is at /licenses) is a few MB, so this worker is only started when
 * someone brings a STEP file in (see step-client.ts), and nothing of it loads before then.
 */
export type StepRequest = { bytes: Uint8Array };
export type StepResponse = { stl: Uint8Array<ArrayBuffer> } | { error: string };

let engine: Promise<Occt> | null = null;

self.onmessage = async ({ data }: MessageEvent<StepRequest>) => {
	try {
		engine ??= occtimportjs({ locateFile: () => wasmUrl });
		const stl = stepToStl(await engine, data.bytes);
		(self as unknown as Worker).postMessage({ stl } satisfies StepResponse, [stl.buffer]);
	} catch (err) {
		(self as unknown as Worker).postMessage({ error: err instanceof Error ? err.message : 'It couldn’t be read.' } satisfies StepResponse);
	}
};

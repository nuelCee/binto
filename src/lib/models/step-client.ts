import type { StepRequest, StepResponse } from './step.worker';

/**
 * A STEP file, as the STL Binto works from. The worker that reads it is started for the file
 * and closed after, taking its engine's memory with it; the browser keeps the engine's download.
 */
export async function stepAsStl(file: File): Promise<File> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	const worker = new Worker(new URL('./step.worker.ts', import.meta.url), { type: 'module' });
	try {
		const done = await new Promise<StepResponse>((resolve, reject) => {
			worker.onmessage = (e: MessageEvent<StepResponse>) => resolve(e.data);
			worker.onerror = () => reject(new Error('The STEP reader didn’t load. Check your connection and try again.'));
			worker.postMessage({ bytes } satisfies StepRequest, [bytes.buffer]);
		});
		if ('error' in done) throw new Error(done.error);
		return new File([done.stl], file.name.replace(/\.(step|stp)$/i, '.stl'), { type: 'model/stl' });
	} finally {
		worker.terminate();
	}
}

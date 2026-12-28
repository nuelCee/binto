import { onModelDownload } from '../trace/client';

/**
 * The learned tracer's model coming down, the first time a photo is traced in this browser
 * (about 80 MB, kept from then on): shown where a photo is being traced, in place of the wait.
 */
class TracerDownload {
	/** How much has come down (0–100), or null when no download is under way. */
	percent = $state<number | null>(null);
}

export const tracerDownload = new TracerDownload();

onModelDownload((share) => (tracerDownload.percent = share === null ? null : Math.min(100, Math.floor(share * 100))));

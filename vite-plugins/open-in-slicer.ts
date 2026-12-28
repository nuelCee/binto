import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * "Open in Bambu Studio" for the local dev/preview server.
 *
 * Bambu Studio's own web links (bambustudio://, bambustudioopen://) only accept
 * files from MakerWorld and other Bambu-owned domains, so a web page can't hand
 * it a file. But when Binto runs on your machine, its server can: the page POSTs
 * an STL (or 3MF) here, we save it to ~/Downloads/Binto and ask the OS to open it in
 * Bambu Studio. A static deployment has no such endpoint, and the page falls
 * back to a normal download.
 */

export const ROUTE = '/api/open-in-slicer';
const MAX_BYTES = 200 * 1024 * 1024;
const BAMBU_MAC_BUNDLE_ID = 'com.bambulab.bambu-studio';
export const OUT_DIR = join(homedir(), 'Downloads', 'Binto');

export function send(res: ServerResponse, status: number, body: object) {
	res.statusCode = status;
	res.setHeader('Content-Type', 'application/json');
	res.end(JSON.stringify(body));
}

export function readBody(req: IncomingMessage): Promise<Uint8Array> {
	return new Promise((resolve, reject) => {
		const chunks: Uint8Array[] = [];
		let size = 0;
		req.on('data', (chunk: Uint8Array) => {
			size += chunk.length;
			if (size > MAX_BYTES) {
				reject(new Error('File too large'));
				req.destroy();
			} else chunks.push(chunk);
		});
		req.on('end', () => {
			const body = new Uint8Array(size);
			let offset = 0;
			for (const c of chunks) (body.set(c, offset), (offset += c.length));
			resolve(body);
		});
		req.on('error', reject);
	});
}

/** 'stl' for a binary STL, '3mf' for a ZIP archive, otherwise null. */
export function fileType(body: Uint8Array): 'stl' | '3mf' | null {
	if (body.length < 84) return null;
	const view = new DataView(body.buffer, body.byteOffset, body.length);
	// A 3MF is a ZIP archive, which starts with "PK\x03\x04".
	if (view.getUint32(0, true) === 0x04034b50) return '3mf';
	// Binary STL: 80-byte header, triangle count, then 50 bytes per triangle.
	if (body.length === 84 + 50 * view.getUint32(80, true)) return 'stl';
	return null;
}

/** Open a file in Bambu Studio (macOS) or the default app for its type (elsewhere). */
export function openFile(path: string): Promise<void> {
	const [cmd, args] =
		platform() === 'darwin'
			? ['open', ['-b', BAMBU_MAC_BUNDLE_ID, path]]
			: platform() === 'win32'
				? ['explorer', [path]]
				: ['xdg-open', [path]];
	return new Promise((resolve, reject) => execFile(cmd, args, (err) => (err ? reject(err) : resolve())));
}

/**
 * Only Binto's own page may call these endpoints; any other site in the browser
 * could otherwise make this machine open files.
 */
export function fromOwnPage(req: IncomingMessage): boolean {
	const origin = req.headers.origin;
	return !!origin && new URL(origin).host === req.headers.host;
}

/** A safe file name from a user-supplied one, plus a timestamp. */
export function stampedName(raw: string | null): string {
	const name = (raw ?? 'binto').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60) || 'binto';
	return `${name}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;
}

async function handle(req: IncomingMessage, res: ServerResponse) {
	if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });

	if (!fromOwnPage(req)) return send(res, 403, { error: 'Requests must come from the Binto page' });

	let body: Uint8Array;
	try {
		body = await readBody(req);
	} catch (err) {
		return send(res, 413, { error: String(err) });
	}
	const ext = fileType(body);
	if (!ext) return send(res, 400, { error: 'Expected an STL or 3MF file' });

	const url = new URL(req.url ?? '', 'http://localhost');
	const path = join(OUT_DIR, `${stampedName(url.searchParams.get('name'))}.${ext}`);

	await mkdir(OUT_DIR, { recursive: true });
	await writeFile(path, body);
	try {
		await openFile(path);
	} catch {
		return send(res, 500, {
			error:
				platform() === 'darwin'
					? 'Bambu Studio could not be opened. Is it installed in Applications?'
					: 'Could not open the file. Is a slicer set as the default app for STL files?',
			path
		});
	}
	send(res, 200, { ok: true, path });
}

export function openInSlicer(): Plugin {
	const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
		if (!req.url?.startsWith(ROUTE)) return next();
		handle(req, res).catch((err) => send(res, 500, { error: String(err) }));
	};
	return {
		name: 'binto:open-in-slicer',
		configureServer: (server) => void server.middlewares.use(middleware),
		configurePreviewServer: (server) => void server.middlewares.use(middleware)
	};
}

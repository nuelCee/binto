/**
 * Binto on Cloudflare: the site is static files (build/), served as they are. This Worker only
 * answers two addresses, so a print can open in Bambu Studio from the website, as MakerWorld's
 * "Open in Bambu Studio" does:
 *
 *   POST /api/print-file?name=…   a 3MF made in the browser, kept for a day; answers its link
 *   GET  /files/<id>/<name>.3mf   that file, for Bambu Studio to download
 *
 * Bambu Studio only opens a file by its web address, so the browser's file has to sit somewhere
 * it can fetch it. Files are kept in R2 and deleted after a day (by the bucket's lifecycle rule,
 * and refused here past that, whichever comes first). The rule isn't made by a deploy; once, run
 *   npx wrangler r2 bucket lifecycle add binto-prints delete-after-a-day "" --expire-days 1
 */

interface Env {
	ASSETS: Fetcher;
	PRINTS: R2Bucket;
	/** How many prints one address may send in a minute (set in wrangler.jsonc). */
	UPLOADS: RateLimit;
}

/** How long a print file is kept (ms), and the largest accepted (bytes). */
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_BYTES = 80 * 1024 * 1024;

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A file name that's safe in a link and on disk: "Drawer 1" → "drawer-1". */
const safeName = (name: string | null) =>
	(name ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
		.slice(0, 60) || 'binto';

/** A random id nobody can guess, so one person's files can't be found from another's. */
function newId() {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function upload(req: Request, env: Env, url: URL): Promise<Response> {
	// Only Binto's own page sends prints here: a browser names the page a POST comes from.
	if (req.headers.get('Origin') !== url.origin) return json({ error: 'Prints are sent from Binto itself.' }, 403);
	// And only a few a minute from one address, so the bucket can't be filled by a script.
	const { success } = await env.UPLOADS.limit({ key: req.headers.get('CF-Connecting-IP') ?? 'unknown' });
	if (!success) return json({ error: 'Too many prints at once. Try again in a minute.' }, 429);

	const length = Number(req.headers.get('Content-Length') ?? 0);
	if (length > MAX_BYTES) return json({ error: 'That print is too big to send.' }, 413);
	const body = new Uint8Array(await req.arrayBuffer());
	if (body.length > MAX_BYTES) return json({ error: 'That print is too big to send.' }, 413);
	// A 3MF is a ZIP: it starts "PK".
	if (body.length < 4 || body[0] !== 0x50 || body[1] !== 0x4b) return json({ error: 'Expected a 3MF file.' }, 400);

	const key = `${newId()}/${safeName(url.searchParams.get('name'))}.3mf`;
	await env.PRINTS.put(key, body, {
		httpMetadata: { contentType: 'model/3mf' },
		customMetadata: { uploaded: String(Date.now()) }
	});
	return json({ url: `${url.origin}/files/${key}` });
}

async function download(key: string, env: Env, head: boolean): Promise<Response> {
	const file = head ? await env.PRINTS.head(key) : await env.PRINTS.get(key);
	const uploaded = Number(file?.customMetadata?.uploaded ?? 0);
	if (!file || Date.now() - uploaded > KEEP_MS) return new Response('This print link has expired.', { status: 404 });
	const name = key.split('/').pop()!;
	const headers = new Headers({
		'Content-Type': 'model/3mf',
		'Content-Length': String(file.size),
		'Content-Disposition': `attachment; filename="${name}"`,
		'Cache-Control': 'private, max-age=3600'
	});
	return new Response(head ? null : (file as R2ObjectBody).body, { headers });
}

export default {
	async fetch(req, env): Promise<Response> {
		const url = new URL(req.url);
		if (url.pathname === '/api/print-file') {
			return req.method === 'POST' ? upload(req, env, url) : json({ error: 'Use POST.' }, 405);
		}
		const file = url.pathname.match(/^\/files\/([0-9a-f]{32}\/[a-z0-9-]+\.3mf)$/);
		if (file && (req.method === 'GET' || req.method === 'HEAD')) return download(file[1], env, req.method === 'HEAD');
		return env.ASSETS.fetch(req);
	}
} satisfies ExportedHandler<Env>;

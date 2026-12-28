#!/usr/bin/env node
/**
 * The learned tracer's files, put where the site serves them: static/tracer/ (git-ignored).
 *
 *   - ONNX Runtime's browser build, copied from node_modules. Its WebAssembly is gzipped here
 *     and unpacked in the browser: at 27 MiB it is over Cloudflare's 25 MiB a file. (Named
 *     .bin so no server unpacks it on the way: the browser always gets the same bytes.)
 *   - The model that finds the tool in a photo, downloaded once from Hugging Face at a pinned
 *     revision, checked against its SHA-256, and cut into parts under that same limit. Its
 *     licences go beside it: they have to travel with the weights.
 *
 * What's fetched, and where it goes, is in src/lib/trace/tracer-files.json (the app reads it too).
 * Runs before `npm run dev` and `npm run build`, and does nothing once the files are there.
 *
 *   node scripts/tracer-files.mjs          stop with an error if a file can't be had
 *   node scripts/tracer-files.mjs --soft   say so and carry on: Binto then traces the first way
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = JSON.parse(readFileSync(join(root, 'src/lib/trace/tracer-files.json'), 'utf8'));
const soft = process.argv.includes('--soft');
const size = (path) => (existsSync(path) ? statSync(path).size : -1);
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

/** Leave only `names` in a folder: everything under static/ ships, and these files are big. */
function only(folder, names) {
	for (const name of readdirSync(folder)) if (!names.includes(name)) rmSync(join(folder, name), { recursive: true, force: true });
}

function runtime() {
	const { package: name, version, dir, module, glue, wasm, wasmBytes, wasmGz } = files.runtime;
	const from = join(root, 'node_modules', name);
	const installed = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')).version;
	if (installed !== version) throw new Error(`${name} is ${installed} in node_modules, but tracer-files.json says ${version}. Make them agree.`);
	const to = join(root, 'static', dir);
	mkdirSync(to, { recursive: true });
	for (const file of [module, glue]) {
		if (size(join(to, file)) !== size(join(from, 'dist', file))) copyFileSync(join(from, 'dist', file), join(to, file));
	}
	if (size(join(from, 'dist', wasm)) !== wasmBytes) throw new Error(`${name}'s ${wasm} isn't the size tracer-files.json says (${wasmBytes} bytes).`);
	if (size(join(to, wasmGz)) <= 0) {
		writeFileSync(join(to, wasmGz), gzipSync(readFileSync(join(from, 'dist', wasm)), { level: 9 }));
		console.log(`tracer: ${wasmGz} (${mb(size(join(to, wasmGz)))})`);
	}
	only(to, [module, glue, wasmGz]);
}

async function download(url, to, expected) {
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok || !res.body) throw new Error(`${url} answered ${res.status}`);
	const chunks = [];
	let got = 0;
	let shown = -1;
	for await (const chunk of res.body) {
		chunks.push(chunk);
		got += chunk.length;
		const percent = expected ? Math.floor((got / expected) * 100) : 0;
		if (expected && process.stdout.isTTY && percent !== shown) process.stdout.write(`\rtracer: downloading the model… ${(shown = percent)}%`);
	}
	if (expected && process.stdout.isTTY) process.stdout.write('\n');
	const bytes = Buffer.concat(chunks);
	writeFileSync(to, bytes);
	return bytes;
}

async function model() {
	const { repo, revision, path, licences, sha256, bytes, dir, file, partBytes } = files.model;
	const to = join(root, 'static', dir);
	mkdirSync(to, { recursive: true });
	const at = (name) => `https://huggingface.co/${repo}/resolve/${revision}/${name}`;
	for (const licence of licences) if (size(join(to, licence)) <= 0) await download(at(licence), join(to, licence));

	const parts = Math.ceil(bytes / partBytes);
	const part = (i) => join(to, `${file}.part${i}`);
	const partSize = (i) => Math.min(partBytes, bytes - i * partBytes);
	const tidy = () => only(to, [...licences, ...Array.from({ length: parts }, (_, i) => `${file}.part${i}`)]);
	if (Array.from({ length: parts }, (_, i) => size(part(i)) === partSize(i)).every(Boolean)) return tidy();

	console.log(`tracer: fetching the model, once (${mb(bytes)}, from huggingface.co/${repo})`);
	const whole = join(to, `${file}.download`);
	const data = await download(at(path), whole, bytes);
	const hash = createHash('sha256').update(data).digest('hex');
	if (data.length !== bytes || hash !== sha256) {
		rmSync(whole, { force: true });
		throw new Error(`The model that came down isn't the one pinned in tracer-files.json (${data.length} bytes, sha256 ${hash}).`);
	}
	for (let i = 0; i < parts; i++) {
		writeFileSync(`${part(i)}.tmp`, data.subarray(i * partBytes, i * partBytes + partSize(i)));
		renameSync(`${part(i)}.tmp`, part(i));
	}
	tidy();
	console.log(`tracer: the model is in static/${dir} (${parts} parts)`);
}

try {
	runtime();
	await model();
	// An earlier version's runtime or model would ship too.
	only(join(root, 'static/tracer'), [files.runtime.dir, files.model.dir].map((dir) => dir.split('/')[1]));
} catch (err) {
	const why = err instanceof Error ? err.message : String(err);
	if (!soft) {
		console.error(`tracer: ${why}\nThe learned tracer's files are missing, so this build would trace the first way only.\nRun it again when you're online.`);
		process.exit(1);
	}
	console.warn(`tracer: ${why}\ntracer: carrying on without the learned tracer's files: Binto traces the first way until they're there.`);
}

/**
 * Decoding HEIC photos (the iPhone's default) where the browser can't: libheif,
 * compiled to WebAssembly. It's about 2 MB, so it's only fetched the first time
 * someone picks a HEIC photo, and only ever runs in the tracing worker.
 */

interface HeifImage {
	get_width(): number;
	get_height(): number;
	is_primary(): boolean;
	display(target: ImageData, done: (result: ImageData | null) => void): void;
	free(): void;
}

interface Libheif {
	HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] };
}

let libheif: Promise<Libheif> | null = null;

function load(): Promise<Libheif> {
	libheif ??= import('libheif-js/libheif-wasm/libheif-bundle.mjs').then(async (m) => (await m.default()) as Libheif);
	libheif.catch(() => (libheif = null));
	return libheif;
}

/** The photo's main image as pixels, turned upright (libheif applies the photo's rotation). */
export async function decodeHeic(bytes: Uint8Array): Promise<ImageData> {
	const lib = await load();
	const images = new lib.HeifDecoder().decode(bytes);
	const image = images.find((i) => i.is_primary()) ?? images[0];
	if (!image) throw new Error('No image in the HEIC file.');
	try {
		const width = image.get_width();
		const height = image.get_height();
		const target = new ImageData(width, height);
		return await new Promise<ImageData>((resolve, reject) =>
			image.display(target, (result) => (result ? resolve(result) : reject(new Error('Could not decode the HEIC image.'))))
		);
	} finally {
		for (const i of images) i.free();
	}
}

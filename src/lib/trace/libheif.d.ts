declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
	/** Starts the WebAssembly module (its binary is inlined in the bundle). */
	const factory: () => unknown;
	export default factory;
}

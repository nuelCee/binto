/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { bambuProject } from './vite-plugins/bambu-project.ts';
import { openInSlicer } from './vite-plugins/open-in-slicer.ts';

export default defineConfig({
	plugins: [
		openInSlicer(),
		bambuProject(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// Fully client-side app: geometry runs in the browser, so we ship static files.
			adapter: adapter()
		})
	],
	// Binto keeps your drawers in the browser, stored per address. Open it at its own
	// address, http://binto.localhost:5173, so it never shares (or loses) storage with another
	// project on localhost. The port is fixed too: moving to another would mean another address
	// and an empty Binto. (*.localhost names need no setup; Vite allows them by default.)
	server: {
		port: process.env.PORT ? Number(process.env.PORT) : 5173,
		strictPort: true
	},
	worker: {
		format: 'es'
	},
	optimizeDeps: {
		// manifold-3d loads its .wasm relative to its own file; pre-bundling breaks that.
		exclude: ['manifold-3d']
	},
	test: {
		include: ['src/**/*.test.ts']
	}
});

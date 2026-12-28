<script lang="ts">
	import { T } from '@threlte/core';
	import { untrack } from 'svelte';
	import type { BufferGeometry, MeshStandardMaterial } from 'three';
	import type { MeshData } from '#lib/geometry/build.ts';
	import { creaseLines, toGeometry } from './toGeometry';

	// Crease lines (shared by identical meshes) give each shape a crisp silhouette.
	const edgeCache = new WeakMap<BufferGeometry, BufferGeometry>();
	function edgesOf(geometry: BufferGeometry) {
		let edges = edgeCache.get(geometry);
		if (!edges) edgeCache.set(geometry, (edges = creaseLines(geometry, 25)));
		return edges;
	}

	interface Props {
		/** Stable string identifying the shape; a new key triggers a rebuild. */
		key: string;
		build: () => Promise<MeshData>;
		position?: [number, number, number];
		/**
		 * The shape's current outer size (mm). While a new mesh is being built, the
		 * previous one is stretched to this size, so the preview keeps up with edits
		 * like resizing instead of showing the old shape in the new spot.
		 */
		size?: [number, number, number];
		/** The size the mesh `build` gives was made for, when that's known and may not be `size`. */
		madeFor?: [number, number, number];
		color: string;
		opacity?: number;
		/** The bin this mesh shows, so a click in the preview can select it. */
		binId?: string;
		/** Or the pegboard holder it's part of. */
		holderId?: string;
		/** Or the drawer it's part of (its baseplate), so a click there selects the drawer. */
		drawerId?: string;
		/**
		 * Draw its sharp edges as fine lines, for a crisp silhouette (the default). Off for soft,
		 * moulded shapes, whose one sharp edge (a rim) would read as a seam.
		 */
		edges?: boolean;
	}

	let { key, build, position = [0, 0, 0], size, madeFor, color, opacity = 1, binId, holderId, drawerId, edges = true }: Props = $props();

	let geometry = $state.raw<BufferGeometry | null>(null);
	let material = $state.raw<MeshStandardMaterial>();
	// three.js only takes up a change to `transparent` once the material is recompiled.
	const faded = $derived(opacity < 1);
	$effect(() => {
		void faded;
		if (material) material.needsUpdate = true;
	});
	/** The size the shown geometry was built for. */
	let builtSize = $state.raw<[number, number, number] | null>(null);

	const scale = $derived<[number, number, number]>(
		size && builtSize ? [size[0] / builtSize[0], size[1] / builtSize[1], size[2] / builtSize[2]] : [1, 1, 1]
	);

	$effect(() => {
		key; // rebuild when the shape changes, debounced so drags and typing stay smooth
		const requestedSize = untrack(() => madeFor ?? size);
		let cancelled = false;
		const t = setTimeout(() => {
			build()
				.then((mesh) => {
					if (cancelled) return;
					geometry = toGeometry(mesh);
					builtSize = requestedSize ?? null;
				})
				.catch((err) => console.error('Geometry build failed', err));
		}, 60);
		return () => {
			cancelled = true;
			clearTimeout(t);
		};
	});
</script>

{#if geometry}
	<!-- Geometries are cached and shared between identical bins, so never dispose them here. -->
	<T.Group {position} {scale}>
		<!-- Faded, it's a ghost: no shadow. -->
		<T.Mesh {geometry} dispose={false} castShadow={!faded} receiveShadow userData.binId={binId} userData.holderId={holderId} userData.drawerId={drawerId}>
			<!-- Matte printed plastic -->
			<T.MeshStandardMaterial bind:ref={material} {color} flatShading roughness={0.85} metalness={0} transparent={faded} {opacity} />
		</T.Mesh>
		{#if edges}
			<T.LineSegments geometry={edgesOf(geometry)} dispose={false}>
				<T.LineBasicMaterial color="#2e2f31" transparent opacity={0.28} />
			</T.LineSegments>
		{/if}
	</T.Group>
{/if}

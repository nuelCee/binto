<script lang="ts">
	import { T } from '@threlte/core';
	import { untrack } from 'svelte';
	import { ExtrudeGeometry, Shape, Vector2 } from 'three';
	import type { MeshData } from '#lib/geometry/build.ts';
	import type { ForkPiece } from '#lib/pegboard/build.ts';
	import { HOUSE_LOOK } from '#lib/pegboard/fork.ts';
	import { holderPieces, holderShapeKey, hungAt } from '#lib/pegboard/holder-meshes.ts';
	import { labelColoured, type Holder } from '#lib/pegboard/types.ts';
	import MeshView from './MeshView.svelte';

	/**
	 * A holder hung on a board in 3D (the board's frame: Z up, its front face at Y = 0, holders
	 * sticking out towards −Y): its printed pieces where they hang, off-white like a drawer's bins (pale
	 * orange under the pointer, orange when selected), and the tool see-through in them.
	 */
	let { holder, boardHeight, selected = false, hovered = false }: { holder: Holder; boardHeight: number; selected?: boolean; hovered?: boolean } = $props();

	// Built in the background; the last pieces stay on screen until newer ones are ready. A bin's
	// are stretched to its size meanwhile, so it follows its handles at once; while it's being
	// dragged, only the size it's left at for a moment is built, so builds don't queue up behind it.
	let made = $state.raw<{ pieces: ForkPiece[]; size?: [number, number, number] }>({ pieces: [] });
	const shape = $derived(holderShapeKey(holder));
	const sizeOf = (h: Holder): [number, number, number] | undefined => h.bin && [h.bin.width, h.bin.depth, h.bin.height];
	let asked = 0;
	let shown = 0;
	$effect(() => {
		void shape;
		const n = ++asked;
		const size = untrack(() => sizeOf(holder));
		const build = () =>
			holderPieces(holder)
				.then((pieces) => {
					if (n < shown) return;
					shown = n;
					made = { pieces, size };
				})
				.catch((err) => console.error('Holder build failed', err));
		// Not tracked: the pieces arriving mustn't ask for them again.
		if (!untrack(() => made.pieces.length) || !size) {
			build();
			return;
		}
		const t = setTimeout(build, 120);
		return () => clearTimeout(t);
	});
	const pieces = $derived(made.pieces);
	const size = $derived(sizeOf(holder));

	// MeshView rebuilds when its key changes: one per mesh.
	const ids = new WeakMap<MeshData, number>();
	let count = 0;
	const keyOf = (mesh: MeshData) => String(ids.get(mesh) ?? (ids.set(mesh, ++count), count));

	const at = $derived(hungAt(holder, boardHeight));
	/** The plate's back sits on the board: everything comes forward by its thickness. */
	const y = -HOUSE_LOOK.plateThickness;

	// The tool, its outline pushed out from the wall by its thickness (along three's own axes).
	const ghost = $derived.by(() => {
		if (!holder.outline.length) return null;
		const shapes = holder.outline.map((poly) => new Shape(poly.map(([x, z]) => new Vector2(x, z))));
		return new ExtrudeGeometry(shapes, { depth: holder.thickness, bevelEnabled: false });
	});
	$effect(() => {
		const g = ghost;
		return () => g?.dispose();
	});
</script>

{#each pieces as piece, i (i)}
	{@const box = holder.boxes[i]}
	{#if piece.ok && box}
		<!-- A bin's stretched to its size, from its middle, bottom and back (the pieces' own origin),
		     until the pieces built for it take over. -->
		<MeshView
			key={keyOf(piece.mesh)}
			build={() => Promise.resolve(piece.mesh)}
			position={[at.x + (box.x0 + box.x1) / 2, y, at.z + box.z0]}
			{size}
			madeFor={made.size}
			color={selected ? '#ff5a1f' : hovered ? '#ffd8c6' : '#fbfaf6'}
			holderId={holder.id}
			edges={false}
		/>
		{#if piece.label && labelColoured(holder)}
			<!-- A bin's label printed in two colours: its letters in the second, filling their engraving, as on a drawer's bins. -->
			{@const label = piece.label}
			<MeshView
				key={keyOf(label)}
				build={() => Promise.resolve(label)}
				position={[at.x + (box.x0 + box.x1) / 2, y, at.z + box.z0]}
				{size}
				madeFor={made.size}
				color="#2e2f31"
				edges={false}
			/>
		{/if}
	{/if}
{/each}

{#if ghost}
	<!-- Turned a quarter: the outline's extrusion then runs out from the wall (−Y). -->
	<T.Mesh geometry={ghost} dispose={false} position={[at.x, y, at.z]} rotation.x={Math.PI / 2}>
		<T.MeshStandardMaterial color="#6a6b68" transparent opacity={0.28} depthWrite={false} />
	</T.Mesh>
{/if}

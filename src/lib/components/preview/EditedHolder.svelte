<script lang="ts">
	import { T } from '@threlte/core';
	import { ExtrudeGeometry, Shape, Vector2 } from 'three';
	import type { MeshData } from '#lib/geometry/build.ts';
	import { HOUSE_LOOK } from '#lib/pegboard/fork.ts';
	import { SKADIS, slotCentre } from '#lib/pegboard/skadis.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import MeshView from './MeshView.svelte';

	/**
	 * The holder being shaped (see holderEdit), on its board in 3D where it'll hang (the board's
	 * frame: Z up, its front face at Y = 0): its pieces as last built, orange as a selected holder
	 * is, and the tool see-through in them.
	 */
	let { boardHeight }: { boardHeight: number } = $props();

	// MeshView rebuilds when its key changes: one per mesh.
	const ids = new WeakMap<MeshData, number>();
	let count = 0;
	const keyOf = (mesh: MeshData) => String(ids.get(mesh) ?? (ids.set(mesh, ++count), count));

	/** Where its own frame (wall mm) lands on the board: its first hook's arm on its slot's bottom edge. */
	const at = $derived.by(() => {
		const hang = holderEdit.hang;
		if (!hang) return null;
		const [sx, sy] = slotCentre(hang.slot);
		return { x: sx - hang.hook[0], z: boardHeight - sy - SKADIS.slotHeight / 2 - hang.hook[1] };
	});
	/** The plate's back sits on the board: everything comes forward by its thickness. */
	const y = -HOUSE_LOOK.plateThickness;

	// The tool, its outline pushed out from the wall by its thickness (along three's own axes).
	const ghost = $derived.by(() => {
		if (!holderEdit.wall.length) return null;
		const shapes = holderEdit.wall.map((poly) => new Shape(poly.map(([x, z]) => new Vector2(x, z))));
		return new ExtrudeGeometry(shapes, { depth: holderEdit.settings.thickness, bevelEnabled: false });
	});
	$effect(() => {
		const g = ghost;
		return () => g?.dispose();
	});
</script>

{#if at}
	<!-- Keyed by place, so a piece's old shape stays on screen until its new one is built. -->
	{#each holderEdit.mounted as piece, i (i)}
		<MeshView
			key={keyOf(piece.mesh)}
			build={() => Promise.resolve(piece.mesh)}
			position={[at.x + (piece.box.x0 + piece.box.x1) / 2, y, at.z + piece.box.z0]}
			color="#ff5a1f"
			edges={false}
		/>
	{/each}
	{#if ghost}
		<!-- Turned a quarter: the outline's extrusion then runs out from the wall (−Y). -->
		<T.Mesh geometry={ghost} dispose={false} position={[at.x, y, at.z]} rotation.x={Math.PI / 2}>
			<T.MeshStandardMaterial color="#6a6b68" transparent opacity={0.28} depthWrite={false} />
		</T.Mesh>
	{/if}
{/if}

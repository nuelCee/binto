<script lang="ts">
	import { T } from '@threlte/core';
	import { OrbitControls } from '@threlte/extras';
	import { ExtrudeGeometry, Shape, Vector2 } from 'three';
	import MeshView from '#lib/components/preview/MeshView.svelte';
	import type { Vec2 } from '#lib/gridfinity/types.ts';
	import type { MeshData } from '#lib/geometry/build.ts';
	import SkadisBoard from './SkadisBoard.svelte';
	import { planBoard } from './skadis';

	interface Props {
		/** The printed pieces, each built in its own frame and placed at `at` (x, z) here (mm). */
		pieces: { mesh: MeshData; at: Vec2 }[];
		/** The tool, see-through, where it will hang: its outline (in this frame) pushed out from the wall. */
		tool: { outline: Vec2[][]; thickness: number } | null;
		plateThickness: number;
		/** Where one hook's arm rests, to line the board's slots up with the hooks. */
		hook: Vec2;
		/** How far across the pieces reach, for the board's size (mm). */
		span: [number, number];
		/** Bumped to put the view back where it started. */
		reframe?: number;
	}

	let { pieces, tool, plateThickness, hook, span, reframe = 0 }: Props = $props();

	// MeshView rebuilds when its key changes: one per mesh.
	const ids = new WeakMap<MeshData, number>();
	let count = 0;
	const keyOf = (mesh: MeshData) => String(ids.get(mesh) ?? (ids.set(mesh, ++count), count));

	// Built along three's own axes: the outline extruded towards +z.
	const ghostGeometry = $derived.by(() => {
		if (!tool?.outline.length) return null;
		const shapes = tool.outline.map((poly) => new Shape(poly.map(([x, z]) => new Vector2(x, z))));
		return new ExtrudeGeometry(shapes, { depth: tool.thickness, bevelEnabled: false });
	});
	$effect(() => {
		const g = ghostGeometry;
		return () => g?.dispose();
	});

	// The board's slots line up with the hooks: each hook's arm sits on a slot's bottom edge.
	const board = $derived(planBoard(hook[0], hook[1], span));
	/** The camera looks at the middle of the pieces, further back the more they spread. */
	const mid = $derived((span[0] + span[1]) / 2);
	const back = $derived(330 + Math.max(0, span[1] - span[0] - 100));
</script>

<!-- Framed on all the pieces; it starts again only when the spread of pieces changes a lot (or on Reframe). -->
{#key `${Math.round(mid / 20)},${Math.round(back / 40)},${reframe}`}
	<T.PerspectiveCamera makeDefault position={[mid + 0.7 * back, 0.45 * back, back]} fov={40} near={1} far={10000}>
		<OrbitControls enableDamping target={[mid, 35, 30]} />
	</T.PerspectiveCamera>
{/key}

<T.HemisphereLight args={['#ffffff', '#6a6b6e', 1.3]} />
<T.DirectionalLight position={[-200, 400, 300]} intensity={2.4} />
<T.DirectionalLight position={[300, 150, -200]} intensity={0.35} />

<!-- The holder is modelled Z up, sticking out towards −Y; three.js is Y up, facing +Z. -->
<T.Group rotation.x={-Math.PI / 2}>
	<!-- Keyed by place, so a piece's old shape stays on screen until its new one is built. -->
	{#each pieces as piece, i (i)}
		<MeshView key={keyOf(piece.mesh)} build={() => Promise.resolve(piece.mesh)} position={[piece.at[0], 0, piece.at[1]]} color="#ff5a1f" />
	{/each}

	{#if ghostGeometry}
		<!-- Turned a quarter: the outline's extrusion then runs out from the wall (−Y). -->
		<T.Mesh geometry={ghostGeometry} dispose={false} rotation.x={Math.PI / 2}>
			<T.MeshStandardMaterial color="#6a6b68" transparent opacity={0.28} depthWrite={false} />
		</T.Mesh>
	{/if}

	<SkadisBoard plan={board} front={plateThickness} />
</T.Group>

<script lang="ts">
	import { T } from '@threlte/core';
	import { ExtrudeGeometry, Path, Shape } from 'three';
	import { BOARD, SKADIS, type BoardPlan } from './skadis';

	/**
	 * An IKEA Skådis board in the holder frame (Z up, holders sticking out towards −Y): a real
	 * panel with its slots cut through, so they show from both sides and hooks pass through
	 * them. Its front face is at Y = front; it runs back from there.
	 */
	interface Props {
		plan: BoardPlan;
		front: number;
		/** Anthracite instead of white. */
		dark?: boolean;
	}

	let { plan, front, dark = false }: Props = $props();

	/**
	 * The panel's outline with its slots as holes, extruded through its thickness with rounded
	 * edges. The rounding grows a shape by `edge` all round, so it's drawn that much smaller
	 * (and the slots that much bigger) to come out true. Drawn with z flipped, so a quarter turn
	 * stands it up the right way round.
	 */
	const geometry = $derived.by(() => {
		const e = BOARD.edge;
		const { width, height, x0, z0 } = plan;
		const r = BOARD.cornerRadius - e;
		const [w, h] = [width - 2 * e, height - 2 * e];
		const outline = new Shape();
		outline.moveTo(e + r, -e);
		outline.lineTo(e + w - r, -e);
		outline.absarc(e + w - r, -e - r, r, Math.PI / 2, 0, true);
		outline.lineTo(e + w, -e - h + r);
		outline.absarc(e + w - r, -e - h + r, r, 0, -Math.PI / 2, true);
		outline.lineTo(e + r, -e - h);
		outline.absarc(e + r, -e - h + r, r, -Math.PI / 2, -Math.PI, true);
		outline.lineTo(e, -e - r);
		outline.absarc(e + r, -e - r, r, Math.PI, Math.PI / 2, true);
		// Each slot: a stadium, its round ends top and bottom.
		const sr = SKADIS.slotWidth / 2 + e;
		const straight = SKADIS.slotHeight - SKADIS.slotWidth;
		for (const [sx, sz] of plan.slots) {
			const [x, y] = [sx - x0, -(sz - z0)];
			const slot = new Path();
			slot.absarc(x, y - straight / 2, sr, Math.PI, 2 * Math.PI, false);
			slot.absarc(x, y + straight / 2, sr, 0, Math.PI, false);
			outline.holes.push(slot);
		}
		return new ExtrudeGeometry(outline, {
			depth: SKADIS.boardThickness - 2 * e,
			bevelEnabled: true,
			bevelThickness: e,
			bevelSize: e,
			bevelSegments: 2,
			curveSegments: 6
		});
	});
	$effect(() => {
		const g = geometry;
		return () => g.dispose();
	});
</script>

<!-- Stood up: the outline's y (flipped z) becomes Z, its extrusion runs back from the front. -->
<T.Mesh {geometry} dispose={false} receiveShadow rotation.x={-Math.PI / 2} position={[plan.x0, front + BOARD.edge, plan.z0]}>
	<!-- Pushed back a hair in depth, so a holder's plate pressed against it never flickers. -->
	<T.MeshStandardMaterial
		color={dark ? '#4a4b4e' : '#f1f0ec'}
		roughness={0.88}
		metalness={0}
		polygonOffset
		polygonOffsetFactor={1}
		polygonOffsetUnits={1}
	/>
</T.Mesh>

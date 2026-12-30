<script lang="ts">
	import { T, useTask, useThrelte } from '@threlte/core';
	import { OrbitControls } from '@threlte/extras';
	import { untrack } from 'svelte';
	import { BoxGeometry, Color, EdgesGeometry, Raycaster, Spherical, Vector2, Vector3, type DirectionalLight, type PerspectiveCamera } from 'three';
	import type { OrbitControls as ThreeOrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
	import { binShape, buildBaseplate, buildBin, buildBinLabel, labelShape } from '#lib/geometry/client.ts';
	import { binHeight, labelInlaid, layerOf, plateFloor, roundedSpots } from '#lib/gridfinity/layout.ts';
	import { BIN_CLEARANCE, GRID } from '#lib/gridfinity/spec.ts';
	import type { Bin } from '#lib/gridfinity/types.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { outlineEdit } from '#lib/state/outline-edit.svelte.ts';
	import { darkMode } from '#lib/state/theme.svelte.ts';
	import MeshView from './MeshView.svelte';
	import { navigation } from '#lib/state/navigation.svelte.ts';
	import { navigate } from './trackpad';

	/** Bumped to glide the camera back to where it starts (the Reframe key). */
	let { reframe = 0 }: { reframe?: number } = $props();

	// Benchtop, stepped so each layer reads against the next: the studio stage, graphite
	// drawer floor, stone baseplate, off-white bins (hollow or solid), and one signal-orange selection.
	// The stage follows the theme (it matches the 2D screen); the parts are the same in both.
	const COLORS = { label: '#2e2f31', hollow: '#fbfaf6', solid: '#fbfaf6', hover: '#ffd8c6', selected: '#ff5a1f', invalid: '#c62e2e', plate: '#7c7d80', plateHover: '#a8776a' };
	const STAGES = {
		light: { backdrop: '#d9d8d4', fine: '#c4c3be', major: '#a9a8a3', floor: '#2b2c2e', walls: '#2e2f31', shadow: 0.18 },
		dark: { backdrop: '#1c1d1f', fine: '#26272a', major: '#323336', floor: '#3a3b3e', walls: '#8e8f8c', shadow: 0.4 }
	};
	const stage = $derived(darkMode.current ? STAGES.dark : STAGES.light);

	const { scene, dom, invalidate, size } = useThrelte();
	$effect(() => {
		scene.background = new Color(stage.backdrop);
	});
	let sun = $state.raw<DirectionalLight>();

	const drawer = $derived(editor.layout.drawer);
	const grid = $derived(editor.grid);
	const invalidIds = $derived(new Set(editor.invalidBins.map((b) => b.id)));
	const span = $derived(Math.max(drawer.width, drawer.depth));
	/** Bins rounder than standard reshape the baseplate cells under them. */
	const rounded = $derived(roundedSpots(editor.layout.bins, editor.layout.corners));
	const plateKey = $derived(JSON.stringify([drawer, rounded]));
	const walls = $derived(new EdgesGeometry(new BoxGeometry(drawer.width, drawer.depth, drawer.height)));

	// --- The camera's home view, and the glide back to it.
	const FOV = 40;
	/**
	 * The home view: from the front and above, looking at the middle of the drawer, as close as
	 * fits all of it (walls and floor) in the view with a little room round it, whatever the
	 * view's shape. Where opening the preview starts, and where Reframe glides back to.
	 */
	const home = $derived.by(() => {
		const aspect = $size.width && $size.height ? $size.width / $size.height : 1;
		const target = new Vector3(drawer.width / 2, drawer.height / 2, drawer.depth / 2);
		// Toward the camera, and the view's sideways and upward directions.
		const back = new Vector3(0, 1.05, 1.1).normalize();
		const right = new Vector3(1, 0, 0);
		const up = new Vector3(0, back.z, -back.y);
		const tanUp = Math.tan((FOV * Math.PI) / 360) * 0.88;
		const tanSide = tanUp * aspect;
		let distance = 0;
		for (const x of [-4, drawer.width + 4])
			for (const y of [-2, drawer.height])
				for (const z of [-4, drawer.depth + 4]) {
					const corner = new Vector3(x, y, z).sub(target);
					const depth = corner.dot(back);
					distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / tanSide, depth + Math.abs(corner.dot(up)) / tanUp);
				}
		return { position: target.clone().addScaledVector(back, distance), target };
	});
	let camera = $state.raw<PerspectiveCamera>();
	let controls = $state.raw<ThreeOrbitControls>();

	// Start in the home view, and go back to it when the drawer changes size (not when the
	// view does: by then it's been moved where it's wanted).
	let placedFor = '';
	$effect(() => {
		const drawerSize = `${drawer.width}×${drawer.depth}×${drawer.height}`;
		if (!camera || !controls || !$size.width || drawerSize === placedFor) return;
		placedFor = drawerSize;
		untrack(() => {
			camera!.position.copy(home.position);
			controls!.target.copy(home.target);
			controls!.update();
			invalidate();
		});
	});
	const FLIGHT_S = 0.9;
	/** The glide under way: where it set off from, where it's going, and how far along (0–1). */
	let flight = $state.raw<{ from: Spherical; to: Spherical; fromTarget: Vector3; toTarget: Vector3; t: number } | null>(null);

	$effect(() => {
		if (!reframe) return;
		untrack(() => {
			if (!camera || !controls) return;
			const toTarget = home.target.clone();
			const from = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
			const to = new Spherical().setFromVector3(home.position.clone().sub(toTarget));
			// Swing round the short way.
			to.theta = from.theta + Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));
			flight = { from, to, fromTarget: controls.target.clone(), toTarget, t: 0 };
		});
	});

	// --- Looking up from under the drawer: its floor fades away and the baseplate turns see-through,
	// so the bins' feet in their pockets and the plate's underside show. `under` eases from 0 (seen
	// from above) to 1 (from below) and back as the camera crosses the floor.
	const BELOW = -2.2;
	let under = $state(0);
	let goingUnder = $state(false);
	$effect(() => {
		if (!camera || !controls) return;
		const cam = camera;
		const check = () => (goingUnder = cam.position.y < BELOW);
		check();
		controls.addEventListener('change', check);
		return () => controls?.removeEventListener('change', check);
	});
	useTask(
		(delta) => {
			const target = goingUnder ? 1 : 0;
			const step = delta / 0.25;
			under = Math.abs(target - under) <= step ? target : under + Math.sign(target - under) * step;
		},
		{ running: () => under !== (goingUnder ? 1 : 0) }
	);

	// Orbiting around the target (rather than a straight line) keeps the camera clear of the drawer.
	const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
	useTask(
		(delta) => {
			if (!flight || !camera || !controls) return;
			const t = Math.min(1, flight.t + delta / FLIGHT_S);
			const k = ease(t);
			const { from, to } = flight;
			const at = new Spherical(
				from.radius + (to.radius - from.radius) * k,
				from.phi + (to.phi - from.phi) * k,
				from.theta + (to.theta - from.theta) * k
			);
			controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
			camera.position.setFromSpherical(at).add(controls.target);
			controls.update();
			flight = t < 1 ? { ...flight, t } : null;
		},
		{ running: () => flight !== null }
	);

	// Fusion 360's trackpad mode on top of the controls: two-finger swipe pans, Shift-swipe orbits, pinch zooms.
	$effect(() => {
		if (!controls) return;
		return navigate(dom, controls, navigation.device);
	});

	// The key light aims at the middle of the drawer and casts soft shadows over all of it.
	$effect(() => {
		if (!sun) return;
		sun.target.position.set(drawer.width / 2, 0, drawer.depth / 2);
		scene.add(sun.target);
		const cam = sun.shadow.camera;
		cam.left = cam.bottom = -span;
		cam.right = cam.top = span;
		cam.near = 1;
		cam.far = span * 5;
		cam.updateProjectionMatrix();
	});

	// Everything below is modelled Z-up in drawer millimetres (origin at the back-left
	// corner, +Y toward the back). The group rotates that into three.js's Y-up world.
	// A stacked bin stands on the tops below it (one with nothing to stand on stays on the floor, in red).
	function binPosition(bin: Bin): [number, number, number] {
		return [grid.offsetX + (bin.x + bin.w / 2) * GRID, -(grid.offsetY + (bin.y + bin.d / 2) * GRID), plateFloor(drawer) + (editor.bases.get(bin.id) ?? 0)];
	}

	/** Layers above the one being edited fade back, so it can be seen; one pointed at comes up a little, to be picked. */
	const binOpacity = (bin: Bin) => (layerOf(bin) > editor.layer ? (bin.id === hovered ? 0.55 : 0.18) : 1);

	function binColor(bin: Bin) {
		if (invalidIds.has(bin.id)) return COLORS.invalid;
		if (bin.id === editor.selectedBinId) return COLORS.selected;
		if (bin.id === hovered) return COLORS.hover;
		return COLORS[bin.style];
	}

	// --- Clicking in the preview, as on the canvas: a bin selects it (on whatever layer it's on,
	// faded or not: that layer becomes the one edited) and opens its card; the drawer itself
	// (its floor or baseplate) selects the drawer; empty space clears the selection. Dragging to
	// orbit does none of these.
	const raycaster = new Raycaster();
	let hovered = $state<string | null>(null);
	/** The drawer itself is pointed at (not a bin in it): its baseplate warms and its walls light up, as a bin does. */
	let hoveredDrawer = $state(false);

	/** What's under the pointer: the nearest bin, or else the drawer, or nothing. */
	function pickAt(e: PointerEvent): { bin: string } | { drawer: string } | null {
		if (!camera) return null;
		const r = dom.getBoundingClientRect();
		const ndc = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
		raycaster.setFromCamera(ndc, camera);
		const hits = raycaster.intersectObjects(scene.children, true).filter((h) => h.object.type === 'Mesh');
		const bin = hits.find((h) => editor.layout.bins.some((b) => b.id === h.object.userData.binId));
		if (bin) return { bin: bin.object.userData.binId };
		const drawer = hits.find((h) => h.object.userData.drawerId);
		return drawer ? { drawer: drawer.object.userData.drawerId } : null;
	}

	$effect(() => {
		let down: { x: number; y: number } | null = null;
		const onpointerdown = (e: PointerEvent) => {
			down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
		};
		const onpointerup = (e: PointerEvent) => {
			if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
			down = null;
			// Editing an outline holds the selection until it's finished from its card (whose Done key pulses).
			if (outlineEdit.active) {
				outlineEdit.nudge++;
				return;
			}
			const picked = pickAt(e);
			if (picked && 'drawer' in picked) editor.selectDrawer(picked.drawer);
			else editor.select(picked?.bin ?? null);
		};
		const onpointermove = (e: PointerEvent) => {
			if (e.buttons) return;
			const picked = outlineEdit.active ? null : pickAt(e);
			const id = picked && 'bin' in picked ? picked.bin : null;
			const onDrawer = !!picked && 'drawer' in picked;
			dom.style.cursor = picked ? 'pointer' : '';
			if (id !== hovered || onDrawer !== hoveredDrawer) {
				hovered = id;
				hoveredDrawer = onDrawer;
				invalidate();
			}
		};
		const onpointerleave = () => {
			hovered = null;
			hoveredDrawer = false;
			dom.style.cursor = '';
		};
		dom.addEventListener('pointerdown', onpointerdown);
		dom.addEventListener('pointerup', onpointerup);
		dom.addEventListener('pointermove', onpointermove);
		dom.addEventListener('pointerleave', onpointerleave);
		return () => {
			dom.removeEventListener('pointerdown', onpointerdown);
			dom.removeEventListener('pointerup', onpointerup);
			dom.removeEventListener('pointermove', onpointermove);
			dom.removeEventListener('pointerleave', onpointerleave);
		};
	});
</script>

<T.PerspectiveCamera bind:ref={camera} makeDefault fov={FOV} near={1} far={10000}>
	<!-- Damping is paused during the glide so leftover spin doesn't fight it; grabbing the view ends the glide. -->
	<OrbitControls bind:ref={controls} enableDamping={!flight} onstart={() => (flight = null)} />
</T.PerspectiveCamera>

<!-- Studio light: a soft sky for fill, one key light that shades tops and sides differently. -->
<T.HemisphereLight args={['#ffffff', '#6a6b6e', 1.3]} />
<T.DirectionalLight
	bind:ref={sun}
	position={[-drawer.width * 0.45, span * 1.5, drawer.depth * 1.05]}
	intensity={2.6}
	castShadow
	shadow.mapSize={[2048, 2048]}
	shadow.bias={-0.0004}
	shadow.normalBias={0.6}
	shadow.radius={6}
/>
<T.DirectionalLight position={[drawer.width, span * 0.6, -drawer.depth * 0.5]} intensity={0.35} />

<!-- Invisible ground that only shows the drawer's soft shadow on the backdrop (put away from below) -->
<T.Mesh rotation.x={-Math.PI / 2} position={[drawer.width / 2, -2.2, drawer.depth / 2]} receiveShadow visible={under < 0.5}>
	<T.PlaneGeometry args={[span * 6, span * 6]} />
	<T.ShadowMaterial opacity={stage.shadow} />
</T.Mesh>
<!-- Cutting-mat grid on the backdrop: fine 10 mm lines with stronger 50 mm lines -->
{#key stage}
	<T.GridHelper
		args={[Math.ceil((span * 4) / 50) * 50, Math.ceil((span * 4) / 50) * 5, stage.fine, stage.fine]}
		position={[drawer.width / 2, -2.15, drawer.depth / 2]}
		visible={under < 0.5}
	/>
	<T.GridHelper
		args={[Math.ceil((span * 4) / 50) * 50, Math.ceil((span * 4) / 50), stage.major, stage.major]}
		position={[drawer.width / 2, -2.1, drawer.depth / 2]}
		visible={under < 0.5}
	/>
{/key}

<T.Group rotation.x={-Math.PI / 2}>
	<!-- Drawer floor and walls. From below, the floor all but fades away. -->
	<T.Mesh position={[drawer.width / 2, -drawer.depth / 2, -1]} receiveShadow userData.drawerId={editor.layout.id}>
		<T.BoxGeometry args={[drawer.width + 8, drawer.depth + 8, 2]} />
		<T.MeshStandardMaterial color={stage.floor} roughness={1} transparent opacity={1 - 0.92 * under} depthWrite={under < 0.5} />
	</T.Mesh>
	<T.LineSegments position={[drawer.width / 2, -drawer.depth / 2, drawer.height / 2]}>
		<T is={walls} />
		<T.LineBasicMaterial color={hoveredDrawer ? COLORS.selected : stage.walls} transparent opacity={hoveredDrawer ? 1 : 0.75} />
	</T.LineSegments>

	<MeshView
		key={plateKey}
		build={() => buildBaseplate($state.snapshot(drawer), rounded)}
		color={hoveredDrawer ? COLORS.plateHover : COLORS.plate}
		opacity={1 - 0.65 * under}
		drawerId={editor.layout.id}
	/>

	{#each editor.layout.bins as bin (bin.id)}
		{@const key = JSON.stringify(binShape(bin, editor.layout.corners))}
		<MeshView
			{key}
			build={() => buildBin($state.snapshot(bin), editor.layout.corners)}
			position={binPosition(bin)}
			size={[bin.w * GRID - BIN_CLEARANCE, bin.d * GRID - BIN_CLEARANCE, binHeight(bin)]}
			color={binColor(bin)}
			opacity={binOpacity(bin)}
			binId={bin.id}
		/>
		{#if labelInlaid(bin)}
			<!-- A label printed in two colours: the name's letters and icon, and coloured pocket names, in the second, filling their engraving. -->
			<MeshView
				key={'label:' + JSON.stringify(labelShape(bin, editor.layout.corners))}
				build={() => buildBinLabel($state.snapshot(bin), editor.layout.corners)}
				position={binPosition(bin)}
				color={COLORS.label}
				opacity={binOpacity(bin)}
			/>
		{/if}
	{/each}
</T.Group>

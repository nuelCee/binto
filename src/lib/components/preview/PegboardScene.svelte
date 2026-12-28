<script lang="ts">
	import { T, useTask, useThrelte } from '@threlte/core';
	import { OrbitControls } from '@threlte/extras';
	import { untrack } from 'svelte';
	import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, LatheGeometry, Raycaster, SRGBColorSpace, Spherical, Vector2, Vector3, type DirectionalLight, type PerspectiveCamera } from 'three';
	import type { OrbitControls as ThreeOrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
	import { BOARD, boardSlots, mountSlots, SCREW_CAP, slotCentre, SKADIS, type BoardPlan } from '#lib/pegboard/skadis.ts';
	import type { PlacedPegboard } from '#lib/pegboard/types.ts';
	import { joinedBoards } from '#lib/pegboard/joined.ts';
	import SkadisBoard from '#lib/pegboard/SkadisBoard.svelte';
	import EditedHolder from './EditedHolder.svelte';
	import HungHolder from './HungHolder.svelte';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import { darkMode } from '#lib/state/theme.svelte.ts';
	import { navigation } from '#lib/state/navigation.svelte.ts';
	import { navigate } from './trackpad';

	/**
	 * The active pegboard in 3D: the board standing as it hangs on the wall with its holders on it,
	 * seen from the front and a little to the side. It hangs on a plain wall in the studio's colours
	 * by its four corner screws, standing off it as a Skådis does on its spacers, so it casts a soft
	 * shadow there, the light coming through its slots. Boards joined to it hang beside it, as one,
	 * with anything hung across them. A holder being shaped shows where it'll hang, in place of
	 * itself as it was, and the view comes in on it.
	 */
	let { board, reframe = 0, selectedHolder = null }: { board: PlacedPegboard; reframe?: number; selectedHolder?: string | null } = $props();

	/**
	 * The board and those joined to it, each placed from the first of them on the canvas (so moving
	 * from one to another keeps the view still): its bottom-left corner, three.js frame (y up).
	 */
	const group = $derived.by(() => {
		const all = editor.project.pegboards ?? [board];
		const ids = new Set(joinedBoards(all, board).map((g) => g.board.id));
		const first = all.find((b) => ids.has(b.id)) ?? board;
		return joinedBoards(all, first).map((g) => ({ board: g.board, x: g.dx, y: first.height - g.dy - g.board.height }));
	});
	/** All of them together: where they reach, and their middle. */
	const extent = $derived.by(() => {
		const [x0, y0] = [Math.min(...group.map((g) => g.x)), Math.min(...group.map((g) => g.y))];
		const [x1, y1] = [Math.max(...group.map((g) => g.x + g.board.width)), Math.max(...group.map((g) => g.y + g.board.height))];
		return { x0, y0, width: x1 - x0, height: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
	});

	// The wall round the board: a step off the backdrop so a white board stands out on it, easing
	// into the backdrop further out, so it has no edge to find. On it, the drawers' cutting-mat grid,
	// in its colours.
	const STAGES = {
		light: { backdrop: '#d9d8d4', wall: '#c8c7c2', shadow: 0.42, fine: '#c4c3be', major: '#a9a8a3' },
		dark: { backdrop: '#1c1d1f', wall: '#2b2c2f', shadow: 0.7, fine: '#26272a', major: '#323336' }
	};
	const stage = $derived(darkMode.current ? STAGES.dark : STAGES.light);
	const { scene, dom, invalidate, size } = useThrelte();
	$effect(() => {
		scene.background = new Color(stage.backdrop);
	});
	const wallLight = $derived.by(() => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 256;
		const g = canvas.getContext('2d')!;
		const fade = g.createRadialGradient(128, 128, 0, 128, 128, 128);
		fade.addColorStop(0, stage.wall);
		fade.addColorStop(0.4, stage.wall);
		fade.addColorStop(1, stage.backdrop);
		g.fillStyle = fade;
		g.fillRect(0, 0, 256, 256);
		const texture = new CanvasTexture(canvas);
		texture.colorSpace = SRGBColorSpace;
		return texture;
	});
	$effect(() => {
		const t = wallLight;
		return () => t.dispose();
	});
	/** How far the board's back stands off the wall on its spacers (mm). */
	const STANDOFF = 15;
	const span = $derived(Math.max(extent.width, extent.height));

	/**
	 * The cutting-mat grid on the wall, lines `step` apart: square to the board's corner (every line
	 * on a whole `step` from it), and shading into the backdrop further out as the wall does, so it
	 * has no edge to find however far out the view goes. Each line in short lengths, each end its
	 * own shade.
	 */
	function wallGrid(step: number, color: string): BufferGeometry {
		const [cx, cy] = [Math.round(extent.cx / 50) * 50, Math.round(extent.cy / 50) * 50];
		const reach = Math.ceil((span * 3) / 50) * 50;
		const [clear, gone] = [span * 0.9, span * 2.6];
		const [ink, paper] = [new Color(color), new Color(stage.backdrop)];
		const shade = (x: number, y: number) => {
			const t = Math.min(1, Math.max(0, (Math.hypot(x - cx, y - cy) - clear) / (gone - clear)));
			return ink.clone().lerp(paper, t * t * (3 - 2 * t));
		};
		const LENGTHS = 24;
		const [positions, colors]: number[][] = [[], []];
		for (let v = -reach; v <= reach; v += step) {
			for (let i = 0; i < LENGTHS; i++) {
				const [a, b] = [-reach + (2 * reach * i) / LENGTHS, -reach + (2 * reach * (i + 1)) / LENGTHS];
				for (const [x0, y0, x1, y1] of [
					[cx + v, cy + a, cx + v, cy + b],
					[cx + a, cy + v, cx + b, cy + v]
				]) {
					const [s0, s1] = [shade(x0, y0), shade(x1, y1)];
					positions.push(x0, y0, 0, x1, y1, 0);
					colors.push(s0.r, s0.g, s0.b, s1.r, s1.g, s1.b);
				}
			}
		}
		const g = new BufferGeometry();
		g.setAttribute('position', new Float32BufferAttribute(positions, 3));
		g.setAttribute('color', new Float32BufferAttribute(colors, 3));
		return g;
	}
	/** Fine 10 mm lines and stronger 50 mm ones, as on the drawers' backdrop. */
	const grids = $derived([wallGrid(10, stage.fine), wallGrid(50, stage.major)]);
	$effect(() => {
		const gs = grids;
		return () => gs.forEach((g) => g.dispose());
	});

	// The board's shadow on the wall, painted rather than shadow-mapped so it's smooth at any size:
	// its outline with the slots cut out, thrown down and to the right by the key light across the
	// gap, softly, over a wider, fainter shade all round where little light gets behind it.
	const SHADOW = { margin: 90, blur: 12, ambient: 40 };
	function shadowOf(board: PlacedPegboard) {
		const { margin } = SHADOW;
		const px = Math.min(1.5, 1600 / (Math.max(board.width, board.height) + 2 * margin));
		const [w, h] = [board.width + 2 * margin, board.height + 2 * margin];
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(w * px);
		canvas.height = Math.round(h * px);
		const g = canvas.getContext('2d')!;
		// The board drawn off the canvas, so only its shadow lands on it.
		const away = canvas.width * 2;
		const shape = new Path2D();
		shape.roundRect(margin * px - away, margin * px, board.width * px, board.height * px, BOARD.cornerRadius * px);
		for (const slot of boardSlots(board.width, board.height)) {
			const [x, y] = slotCentre(slot);
			const [sw, sh] = [SKADIS.slotWidth, SKADIS.slotHeight];
			shape.roundRect((margin + x - sw / 2) * px - away, (margin + y - sh / 2) * px, sw * px, sh * px, (sw / 2) * px);
		}
		const drop = STANDOFF / SUN.z;
		const cast = (blur: number, dx: number, dy: number, alpha: number) => {
			g.shadowColor = `rgb(0 0 0 / ${alpha})`;
			g.shadowBlur = blur * px;
			g.shadowOffsetX = away + dx * px;
			g.shadowOffsetY = dy * px;
			g.fill(shape, 'evenodd');
		};
		cast(SHADOW.ambient, 0, 4, 0.5);
		cast(SHADOW.blur, -SUN.x * drop, SUN.y * drop, 0.6);
		const texture = new CanvasTexture(canvas);
		texture.colorSpace = SRGBColorSpace;
		return { texture, w, h };
	}
	/** Each board's shadow, made again only for a board that's new or a new size. */
	let shadowsBy = new Map<string, { key: string; shadow: ReturnType<typeof shadowOf> }>();
	const shadows = $derived.by(() => {
		const next = new Map<string, { key: string; shadow: ReturnType<typeof shadowOf> }>();
		for (const { board: b } of group) {
			const key = `${b.width}×${b.height}`;
			const had = untrack(() => shadowsBy.get(b.id));
			next.set(b.id, had?.key === key ? had : { key, shadow: shadowOf(b) });
		}
		return next;
	});
	$effect(() => {
		const now = shadows;
		const kept = new Set([...now.values()].map((v) => v.shadow.texture));
		for (const v of untrack(() => shadowsBy).values()) if (!kept.has(v.shadow.texture)) v.shadow.texture.dispose();
		shadowsBy = now;
	});

	/**
	 * The wall screws' caps, white like the board: a round puck over the top of each corner slot, the
	 * rest of the slot showing below it, with a rounded front edge and the screw slot upright in its
	 * face (three.js frame: y up, the board's face at z = 0).
	 */
	const CAP = { ...SCREW_CAP, depth: 6, round: 1.6, color: '#f6f5f1', groove: '#a9a8a3' };
	const screwsOf = (board: PlacedPegboard) =>
		mountSlots(board.width, board.height).map((slot) => {
			const [x, y] = slotCentre(slot);
			return [x, board.height - y + CAP.rise] as const;
		});
	/** The puck's profile turned round its axis: flat face, rounded edge, straight side back to the board. */
	const capShape = (() => {
		const { radius: r, depth: d, round: f } = CAP;
		const edge = Array.from({ length: 7 }, (_, i) => {
			const a = (i / 6) * (Math.PI / 2);
			return new Vector2(r - f + f * Math.sin(a), d - f + f * Math.cos(a));
		});
		// From the board out, so its faces point outwards.
		return new LatheGeometry([new Vector2(r, 0), ...edge.reverse(), new Vector2(0, d)], 40);
	})();

	// The key light, from high on the left in front, aims at the middle of the board; its shadow
	// covers the board and the wall round it.
	let sun = $state.raw<DirectionalLight>();
	const SUN = new Vector3(-300, 600, 500).normalize();
	$effect(() => {
		if (!sun) return;
		sun.position.set(extent.cx, extent.cy, 0).addScaledVector(SUN, span * 2);
		sun.target.position.set(extent.cx, extent.cy, 0);
		scene.add(sun.target);
		const cam = sun.shadow.camera;
		cam.left = cam.bottom = -span * 0.8;
		cam.right = cam.top = span * 0.8;
		cam.near = 1;
		cam.far = span * 4;
		cam.updateProjectionMatrix();
		invalidate();
	});

	// A board in the holder frame (Z up, sticking out towards −Y): its bottom-left at the origin.
	const planOf = (board: PlacedPegboard): BoardPlan => ({
		x0: 0,
		z0: 0,
		width: board.width,
		height: board.height,
		slots: boardSlots(board.width, board.height).map((s) => {
			const [x, y] = slotCentre(s);
			return [x, board.height - y];
		})
	});

	// The home view: a gentle three-quarter look, from a little to the right, as you'd see a board
	// on the wall walking up to it. Level with where it aims, so the board's sides stay upright, and
	// through a longer lens, so its far side doesn't shrink away. Back far enough to see all of it
	// with room to spare whatever the view's shape, and aimed a touch high so the board sits below
	// the nameplate.
	const FOV = 26;
	const TURN = (14 * Math.PI) / 180;
	const RISE = 0;
	const ROOM = 1.6;
	const home = $derived.by(() => {
		const aspect = $size.width && $size.height ? $size.width / $size.height : 1;
		const tan = Math.tan((FOV * Math.PI) / 360);
		const distance = ROOM * Math.max(extent.height / (2 * tan), extent.width / (2 * tan * aspect));
		const target = new Vector3(extent.cx, extent.y0 + extent.height * 0.56, 0);
		const position = target.clone().add(new Vector3(Math.sin(TURN) * Math.cos(RISE), Math.sin(RISE), Math.cos(TURN) * Math.cos(RISE)).multiplyScalar(distance));
		return { position, target };
	});

	let camera = $state.raw<PerspectiveCamera>();
	let controls = $state.raw<ThreeOrbitControls>();

	// The camera's depth range follows how far it is from what it looks at. A fixed near plane of
	// 1 mm leaves too little depth precision a couple of metres off for surfaces a hair apart (the
	// wall and the board's shadow on it), so they take turns in front and flicker in blocks.
	$effect(() => {
		const [cam, ctl] = [camera, controls];
		if (!cam || !ctl) return;
		const fit = () => {
			const d = cam.position.distanceTo(ctl.target);
			const [near, far] = [Math.max(1, d / 100), d * 10 + span * 4];
			if (near === cam.near && far === cam.far) return;
			[cam.near, cam.far] = [near, far];
			cam.updateProjectionMatrix();
		};
		fit();
		ctl.addEventListener('change', fit);
		return () => ctl.removeEventListener('change', fit);
	});

	// Start in the home view, and go back to it for another board or a new size (not when the
	// view changes shape: by then it's been moved where it's wanted).
	let placedFor = '';
	$effect(() => {
		const key = group.map((g) => `${g.board.id}:${g.board.width}×${g.board.height}@${g.x},${g.y}`).join(' ');
		if (!camera || !controls || !$size.width || key === placedFor) return;
		placedFor = key;
		untrack(() => {
			camera!.position.copy(home.position);
			controls!.target.copy(home.target);
			controls!.update();
			invalidate();
		});
	});

	// Reframe glides back home, swinging round the board as the drawers' view does.
	const FLIGHT_S = 0.9;
	/** The glide under way: where it set off from, where it's going, and how far along (0–1). */
	let flight = $state.raw<{ from: Spherical; to: Spherical; fromTarget: Vector3; toTarget: Vector3; t: number } | null>(null);
	/** Glide the view to look at `toTarget` from `toPosition`. */
	function fly(toTarget: Vector3, toPosition: Vector3) {
		if (!camera || !controls) return;
		const from = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
		const to = new Spherical().setFromVector3(toPosition.clone().sub(toTarget));
		// Swing round the short way.
		to.theta = from.theta + Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));
		flight = { from, to, fromTarget: controls.target.clone(), toTarget, t: 0 };
		// The view draws only when asked to: this starts the glide.
		invalidate();
	}
	$effect(() => {
		if (!reframe) return;
		untrack(() => fly(home.target.clone(), home.position.clone()));
	});

	// A holder starting to be shaped: the view comes in on it, from the side it's looking from now,
	// till it fills about half the view's height. Never further back than it is.
	let shapingFramed: unknown = null;
	$effect(() => {
		const at = holderEdit.active ? holderEdit.at : null;
		const on = group.find((g) => g.board.id === holderEdit.boardId);
		if (!at) shapingFramed = null;
		if (!at || !on || at === shapingFramed || !camera || !controls) return;
		shapingFramed = at;
		untrack(() => {
			const { w, h } = holderEdit.size;
			// Board mm (y down) to the view's frame (y up): the tool's middle, a little out from the board.
			const target = new Vector3(on.x + at[0] + w / 2, on.y + on.board.height - at[1] + h / 2, 30);
			const reach = Math.max(h, w / Math.max($size.width / Math.max($size.height, 1), 0.2), 80);
			const from = camera!.position.clone().sub(controls!.target);
			const distance = Math.min(from.length(), reach / Math.tan((FOV * Math.PI) / 360));
			fly(target, target.clone().add(from.setLength(distance)));
		});
	});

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
	// --- Clicking in the preview, as on the drawers: a holder or bin selects it (and opens its card,
	// as on the canvas); anywhere else goes back to the board's own card. Dragging to orbit does neither.
	const raycaster = new Raycaster();
	let hovered = $state<string | null>(null);

	function holderAt(e: PointerEvent): string | null {
		if (!camera) return null;
		const r = dom.getBoundingClientRect();
		const ndc = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
		raycaster.setFromCamera(ndc, camera);
		const hit = raycaster.intersectObjects(scene.children, true).find((h) => h.object.type === 'Mesh' && h.object.userData.holderId);
		return hit?.object.userData.holderId ?? null;
	}

	$effect(() => {
		let down: { x: number; y: number } | null = null;
		const onpointerdown = (e: PointerEvent) => {
			down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
		};
		const onpointerup = (e: PointerEvent) => {
			if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
			down = null;
			// A holder being shaped keeps the selection: Done or Close ends that first.
			if (holderEdit.active) return;
			const id = holderAt(e);
			// On whichever of the boards it hangs from.
			const on = id ? group.find((g) => g.board.holders.some((h) => h.id === id))?.board : null;
			if (id && on) editor.selectHolder(on.id, id);
			else editor.selectPegboard(board.id);
		};
		const onpointermove = (e: PointerEvent) => {
			if (e.buttons) return;
			const id = holderEdit.active ? null : holderAt(e);
			if (id !== hovered) {
				hovered = id;
				dom.style.cursor = id ? 'pointer' : '';
				invalidate();
			}
		};
		const onpointerleave = () => {
			hovered = null;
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
			dom.style.cursor = '';
		};
	});

	// Fusion 360's trackpad mode, as on the drawers: two-finger swipe pans, Shift-swipe orbits, pinch zooms.
	$effect(() => {
		if (!controls) return;
		return navigate(dom, controls, navigation.device);
	});
</script>

<!-- Its near and far planes follow the view's distance (see above). -->
<T.PerspectiveCamera bind:ref={camera} makeDefault fov={FOV} near={1} far={20000}>
	<!-- Damping is paused during the glide so leftover spin doesn't fight it; grabbing the view ends the glide. -->
	<OrbitControls bind:ref={controls} enableDamping={!flight} onstart={() => (flight = null)} />
</T.PerspectiveCamera>

<T.HemisphereLight args={['#ffffff', '#6a6b6e', 1.3]} />
<T.DirectionalLight
	bind:ref={sun}
	intensity={3.2}
	castShadow
	shadow.mapSize={[1024, 1024]}
	shadow.bias={-0.0004}
	shadow.normalBias={0.6}
	shadow.radius={10}
/>
<T.DirectionalLight position={[400, 200, -300]} intensity={0.35} />

<!-- The wall, unlit so it keeps its colours, and just in front of it the board's shadow. -->
<T.Mesh position={[extent.cx, extent.cy, -(SKADIS.boardThickness + STANDOFF)]}>
	<T.PlaneGeometry args={[span * 3, span * 3]} />
	<!-- Its colours as they are, as the backdrop's are, so where it fades into it there's no edge. -->
	<T.MeshBasicMaterial map={wallLight} toneMapped={false} />
</T.Mesh>
<!-- The cutting-mat grid on the wall (see wallGrid), the 50 mm lines over the 10 mm ones, behind
     the board's shadow, which falls on it. Its colours as they are, as the backdrop's are. -->
{#each grids as geometry, i (i)}
	<T.LineSegments {geometry} dispose={false} position={[0, 0, -(SKADIS.boardThickness + STANDOFF) + 0.4 + 0.2 * i]}>
		<T.LineBasicMaterial vertexColors toneMapped={false} />
	</T.LineSegments>
{/each}
<!-- Each board where it hangs, beside those joined to it. -->
{#each group as g (g.board.id)}
	{@const b = g.board}
	{@const shadow = shadows.get(b.id)?.shadow ?? shadowOf(b)}
	<T.Group position={[g.x, g.y, 0]}>
	<!-- Off the wall, and drawn as if nearer still, so the two never fight over which is in front. -->
	<T.Mesh position={[b.width / 2, b.height / 2, -(SKADIS.boardThickness + STANDOFF) + 2]}>
		<T.PlaneGeometry args={[shadow.w, shadow.h]} />
		<T.MeshBasicMaterial
			map={shadow.texture}
			transparent
			opacity={stage.shadow}
			depthWrite={false}
			polygonOffset
			polygonOffsetFactor={-2}
			polygonOffsetUnits={-2}
		/>
	</T.Mesh>

	<!-- The screws holding it to the wall: a white cap at each corner, its screw slot upright in its face. -->
	{#each screwsOf(b) as [x, y], i (i)}
		<T.Group position={[x, y, 0]}>
			<!-- Turned to face out of the board. -->
			<T.Mesh geometry={capShape} dispose={false} rotation.x={Math.PI / 2}>
				<T.MeshStandardMaterial color={CAP.color} roughness={0.55} />
			</T.Mesh>
			<!-- The screw slot: a dark capsule laid flat on the face. Drawn in front of the face whatever
			     the distance (sunk into it, it only showed through when zoomed out, where depth is coarse). -->
			<T.Mesh position={[0, 0, CAP.depth]} scale={[1, 1, 0.15]}>
				<T.CapsuleGeometry args={[0.7, 7, 4, 12]} />
				<T.MeshStandardMaterial color={CAP.groove} roughness={0.8} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
			</T.Mesh>
		</T.Group>
	{/each}

	<!-- Modelled Z up, sticking out towards −Y; three.js is Y up, facing +Z. -->
	<T.Group rotation.x={-Math.PI / 2}>
		<SkadisBoard plan={planOf(b)} front={0} />
		{#each b.holders as holder (holder.id)}
			<!-- One being shaped shows as it's shaped instead, once that's built. -->
			{#if !(holderEdit.active && holderEdit.holderId === holder.id && holderEdit.hang)}
				<HungHolder {holder} boardHeight={b.height} selected={holder.id === selectedHolder} hovered={holder.id === hovered} />
			{/if}
		{/each}
		{#if holderEdit.active && holderEdit.boardId === b.id}<EditedHolder boardHeight={b.height} />{/if}
	</T.Group>
	</T.Group>
{/each}

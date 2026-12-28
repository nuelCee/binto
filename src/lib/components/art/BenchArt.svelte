<script lang="ts" module>
	import { packPlates } from '#lib/export/plates.ts';
	import { WEB_AREA, bedOf } from '#lib/export/printers.ts';
	import { BASEPLATE, BIN_CLEARANCE, BIN_RADIUS, FLOOR, FOOT, GRID, HEIGHT_UNIT, STACKING_LIP } from '#lib/gridfinity/spec.ts';
	import type { TipArt } from '#lib/state/tips.svelte.ts';
	import { BITS, BLANK, HEADS, INK, MARK, MARKS, PAGE, POCKET, POCKET_DEEP, RULER, TOOL, TOOL_THICK, cells } from './things.ts';
	import { ALONG, UP, at, grid, inset, inside, level, n, outline, sides, xy, type P, type Plot, type Scene } from './view.ts';

	/** The photo guide's three drawings; the toolbar tips' are TipArt. */
	export type PhotoTip = 'sheet' | 'shoot' | 'trace';

	/** The drawing's size: in the photo guide, and in a tip. */
	const GUIDE: P = [232, 176];
	const TIP: P = [238, 112];

	const CORNERS: P[] = [
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1]
	];
	/** A corner bracket at each corner of a rectangle, about its middle: half its size, the brackets' arms, and how round they turn. */
	const brackets = (hw: number, hh: number, arm: number, r: number) =>
		CORNERS.map(([sx, sy]) => {
			const [x, y] = [sx * hw, sy * hh];
			return `M${x - sx * arm} ${y}H${x - sx * r}Q${x} ${y} ${x} ${y - sy * r}V${y - sy * arm}`;
		}).join('');
	/** Where the bench's grid lines up with an edge at this mm. */
	const snap = (edge: number) => ((edge % GRID) + GRID) % GRID;
	/** The corners of a plot, at each of these heights (mm). */
	const corners = ({ x = 0, y = 0, hw, hh }: Plot, ...heights: number[]) => heights.flatMap((z) => CORNERS.map(([sx, sy]) => [x + sx * hw, y + sy * hh, z] as const));
	/**
	 * A scene for a tip that takes in these points of the bench (mm: along, towards you, up): as
	 * big as they fit, in the middle of the room left once this much is kept clear round them.
	 */
	function taking(points: (readonly [number, number, number])[], { side = 14, top = 10, bottom = 10 } = {}): Scene {
		const drawn = points.map(([x, y, z]) => at({ k: 1, o: [0, 0] }, x, y, z));
		const [x0, x1, y0, y1] = [0, 1].flatMap((i) => [Math.min(...drawn.map((p) => p[i])), Math.max(...drawn.map((p) => p[i]))]);
		const [w, h] = TIP;
		const k = Math.min((w - 2 * side) / (x1 - x0), (h - top - bottom) / (y1 - y0));
		return { k, o: [w / 2 - (k * (x0 + x1)) / 2, (h + top - bottom) / 2 - (k * (y0 + y1)) / 2] };
	}

	/* ——— Bins and baseplates, as Gridfinity sizes them. ——— */

	/** A bin in a drawer: the cell its back left corner is in, its size in cells, and its height in units. `tool`: solid, the tool's pocket in its top. */
	interface Bin {
		cell: P;
		size: P;
		units: number;
		tool?: boolean;
	}
	/** A bin where it stands: its body's plot on the bench. */
	interface Standing extends Omit<Bin, 'cell'> {
		plot: Plot;
	}
	/** A drawer on the bench: its middle (mm), its size in cells, and its bins, the furthest from here first. */
	interface Drawer {
		x: number;
		y: number;
		size: P;
		bins: Bin[];
	}

	const body = (size: P, x: number, y: number): Plot => ({ x, y, hw: (size[0] * GRID - BIN_CLEARANCE) / 2, hh: (size[1] * GRID - BIN_CLEARANCE) / 2, r: BIN_RADIUS });
	/** A drawer's bins where they sit in it. */
	const seated = (d: Drawer): Standing[] =>
		d.bins.map((b) => ({ ...b, plot: body(b.size, d.x + (b.cell[0] + (b.size[0] - d.size[0]) / 2) * GRID, d.y + (b.cell[1] + (b.size[1] - d.size[1]) / 2) * GRID) }));
	/** The feet under a bin, one a cell, the furthest first: stepped in from its body as the foot's top chamfer steps them. */
	const feet = ({ plot, size }: Standing): Plot[] =>
		Array.from({ length: size[0] * size[1] }, (_, i) => ({
			x: (plot.x ?? 0) + ((i % size[0]) - (size[0] - 1) / 2) * GRID,
			y: (plot.y ?? 0) + (Math.floor(i / size[0]) - (size[1] - 1) / 2) * GRID,
			hw: (GRID - BIN_CLEARANCE) / 2 - FOOT.topChamfer,
			hh: (GRID - BIN_CLEARANCE) / 2 - FOOT.topChamfer,
			r: BIN_RADIUS - FOOT.topChamfer
		}));

	/**
	 * A baseplate, its middle at x, y: its plot, the pocket of each cell not under a bin (where
	 * it opens at the top, and at the floor it slopes in to), the corner posts left between the
	 * pockets, and the ridges between them (both as paths on its top's level).
	 */
	function baseplate({ x, y, size, bins = [] }: { x: number; y: number; size: P; bins?: Bin[] }) {
		const plot: Plot = { x, y, hw: (size[0] * GRID) / 2, hh: (size[1] * GRID) / 2, r: 1 };
		const [x0, y0] = [x - plot.hw, y - plot.hh];
		const cell = (i: number, j: number): Plot => ({ x: x0 + (i + 0.5) * GRID, y: y0 + (j + 0.5) * GRID, hw: GRID / 2, hh: GRID / 2, r: BASEPLATE.cornerRadius });
		const all = Array.from({ length: size[0] * size[1] }, (_, c) => [c % size[0], Math.floor(c / size[0])] as const);
		const under = (i: number, j: number) => bins.some((b) => i >= b.cell[0] && i < b.cell[0] + b.size[0] && j >= b.cell[1] && j < b.cell[1] + b.size[1]);
		let ridges = '';
		for (let i = 1; i < size[0]; i++) ridges += `M${x0 + i * GRID} ${y0}v${2 * plot.hh}`;
		for (let j = 1; j < size[1]; j++) ridges += `M${x0} ${y0 + j * GRID}h${2 * plot.hw}`;
		return {
			plot,
			pockets: all.filter(([i, j]) => !under(i, j)).map(([i, j]) => ({ rim: cell(i, j), floor: inset(cell(i, j), BASEPLATE.topChamfer + BASEPLATE.bottomChamfer) })),
			posts: outline(plot) + all.map(([i, j]) => outline(cell(i, j))).join(''),
			ridges
		};
	}
	type Baseplate = ReturnType<typeof baseplate>;

	/** The space a drawer takes, as Binto's preview shows it: the corner behind its bins, and the rest of its edges, in front of them. */
	function space(v: Scene, { hw, hh, x = 0, y = 0 }: Plot, h: number) {
		const [far, right, near, left] = CORNERS.map(([sx, sy]) => (z: number) => xy(at(v, x + sx * hw, y + sy * hh, z)));
		return {
			behind: `M${far(0)}L${far(h)}`,
			front: `M${far(h)}L${right(h)}L${near(h)}L${left(h)}ZM${left(0)}L${left(h)}M${near(0)}L${near(h)}M${right(0)}L${right(h)}`
		};
	}

	/* ——— The photo guide: the sheet on the bench, the same in its first two drawings, and the phone held over it. ——— */

	const DESK: Scene = { k: 0.44, o: [116, 117] };
	/** The sheet's own mm (from its top left) on the bench. */
	const SHEET = `${level(DESK)} translate(${-PAGE[0] / 2} ${-PAGE[1] / 2})`;
	/** The phone, its screen up: half its size, and how high it's held (nearer than it would be, to fit the drawing). */
	const PHONE = { hw: 35.75, hh: 73.5, r: 11, thick: 8, z: 245 };
	/** What the camera takes in on the bench: a 3:4 frame with the whole sheet inside it. */
	const SHOT: P = [114, 152];
	/** The camera's view, down to the frame's two corners that edge it from here. */
	const SIGHT = [CORNERS[1], CORNERS[3]].map(([sx, sy]) => `M${xy(at(DESK, 0, 0, PHONE.z))}L${xy(at(DESK, sx * SHOT[0], sy * SHOT[1]))}`).join('');
	/** Straight down from the phone's middle to the tool. */
	const PLUMB = `M${xy(at(DESK, 0, 0, PHONE.z))}L${xy(at(DESK, 0, 0, TOOL_THICK))}`;
	const FRAME = brackets(SHOT[0], SHOT[1], 26, 7);
	/** The picture on the phone: the shot, fitted to its screen's width. */
	const PICTURE = (PHONE.hw - 3) / SHOT[0];
	/** The zoom to set, in a ring like the camera's own key, on a line from the phone. */
	const ZOOM = { c: [178, 33] as P, r: 10.5, from: at(DESK, PHONE.hw, -18, PHONE.z + PHONE.thick) };

	/* The first drawing's loupe on a corner marker, and the marker at the size it's drawn in it. */
	const SPOT = at(DESK, MARKS[3][0] + MARK / 2 - PAGE[0] / 2, MARKS[3][1] + MARK / 2 - PAGE[1] / 2);
	const LENS = { c: [SPOT[0] + 1, 47] as P, r: 31, spot: 8.5, mark: 28 };
	/** The marker's top left in the loupe, with room under it for its size. */
	const SEEN: P = [LENS.c[0] - LENS.mark / 2, LENS.c[1] - LENS.mark / 2 - 7];
	/** The two lines from the ring round the marker up to the loupe, touching both. */
	const LEADER = (() => {
		const [dx, dy] = [LENS.c[0] - SPOT[0], LENS.c[1] - SPOT[1]];
		const [dir, open] = [Math.atan2(dy, dx), Math.acos((LENS.spot - LENS.r) / Math.hypot(dx, dy))];
		return [-1, 1]
			.map((side) => {
				const a = dir + side * open;
				return `M${xy([SPOT[0] + LENS.spot * Math.cos(a), SPOT[1] + LENS.spot * Math.sin(a)])}L${xy([LENS.c[0] + LENS.r * Math.cos(a), LENS.c[1] + LENS.r * Math.sin(a)])}`;
			})
			.join('');
	})();

	/* The third drawing, closer in: a solid 4 × 1 bin, three units tall, on its grid, and the tool over its pocket. */
	const CLOSE: Scene = { k: 1.08, o: [116, 121] };
	const KEPT: Standing = { plot: body([4, 1], 0, 0), size: [4, 1], units: 3, tool: true };
	const LIFT = KEPT.units * HEIGHT_UNIT + 56;
	/** Straight down from the middle of each of its heads: onto the tongue left standing in the jaw, and into the ring's end of the pocket. */
	const DROPS = HEADS.map((x, i) => `M${xy(at(CLOSE, x, 0, LIFT))}L${xy(at(CLOSE, x, 0, KEPT.units * HEIGHT_UNIT - i * POCKET_DEEP))}`).join('');

	/* ——— The toolbar's tips: the same bench from further off, and one drawer through all three. ——— */

	/** The drawer they're about: five cells by four, its front row still to fill. The bin from the photo guide is in it. */
	const BINS: Bin[] = [
		{ cell: [0, 0], size: [2, 2], units: 6 },
		{ cell: [2, 0], size: [3, 2], units: 4 },
		{ cell: [0, 2], size: [4, 1], units: 3, tool: true },
		{ cell: [4, 2], size: [1, 1], units: 4 }
	];
	const SIZE: P = [5, 4];
	/** How tall a drawer's space is (mm). */
	const SPACE = 60;

	/* Download: the drawer and the photos its pocket was traced from, and one bracket along the front of them all: its file. */
	const SAVED: Drawer = { x: -76, y: -10, size: SIZE, bins: BINS };
	/** The photos, printed with a white edge: the one underneath first. */
	const PRINTS: Plot[] = [
		{ x: 128, y: -20, hw: 55, hh: 71.67, r: 2 },
		{ x: 106, y: -2, hw: 55, hh: 71.67, r: 2 }
	];
	const PRINT_EDGE = 5;
	const FILE = { x0: -193, x1: 193, y: 96, arm: 30, r: 8 };
	const TRAY = `M${FILE.x0} ${FILE.y - FILE.arm}V${FILE.y - FILE.r}Q${FILE.x0} ${FILE.y} ${FILE.x0 + FILE.r} ${FILE.y}H${FILE.x1 - FILE.r}Q${FILE.x1} ${FILE.y} ${FILE.x1} ${FILE.y - FILE.r}V${FILE.y - FILE.arm}`;
	const SAVE = taking([...corners(baseplate(SAVED).plot, 0, SPACE), ...PRINTS.flatMap((print) => corners(print, 0)), [FILE.x0, FILE.y, 0], [FILE.x1, FILE.y, 0]]);
	const NAMED = at(SAVE, (FILE.x0 + FILE.x1) / 2, FILE.y);

	/* Fit: three drawers a cell apart, their backs in line, and the view's frame round them all, as on the key. */
	const ROW: Drawer[] = [
		{ x: -189, y: 0, size: SIZE, bins: BINS },
		{
			x: 21,
			y: -21,
			size: [3, 3],
			bins: [
				{ cell: [0, 0], size: [2, 2], units: 5 },
				{ cell: [2, 0], size: [1, 2], units: 4 },
				{ cell: [0, 2], size: [3, 1], units: 3 }
			]
		},
		{
			x: 210,
			y: -42,
			size: [4, 2],
			bins: [
				{ cell: [0, 0], size: [2, 2], units: 4 },
				{ cell: [2, 0], size: [2, 1], units: 3 }
			]
		}
	];
	const VIEW = { inset: 9, arm: 13, r: 4.5 };

	const AROUND = brackets(TIP[0] / 2 - VIEW.inset, TIP[1] / 2 - VIEW.inset, VIEW.arm, VIEW.r);
	const FIT = taking(
		ROW.flatMap((d) => corners(baseplate(d).plot, 0, SPACE)),
		{ side: 22, top: 13, bottom: 13 }
	);

	/*
	 * Print: the drawer's baseplate and its bins on two plates, where Binto's own packing puts
	 * them and under the names it gives them, seen from behind the printer so the rows start at the back.
	 */
	const BED = { ...bedOf(WEB_AREA), thick: 3, apart: 30 };
	const PLATES = packPlates(
		[
			{ name: 'Baseplate', parts: [{ key: 'baseplate', w: SIZE[0] * GRID, d: SIZE[1] * GRID }] },
			{ name: 'Bins', parts: BINS.map((b, i) => ({ key: `${i}`, w: b.size[0] * GRID - BIN_CLEARANCE, d: b.size[1] * GRID - BIN_CLEARANCE })) }
		],
		WEB_AREA
	).plates.map((plate, i, all) => {
		const x = (i - (all.length - 1) / 2) * (BED.w + BED.apart);
		return {
			name: plate.name.toUpperCase(),
			plot: { x, y: 0, hw: BED.w / 2, hh: BED.d / 2, r: 4 } satisfies Plot,
			parts: plate.parts.map((part) => ({ key: part.key, x: x + BED.w / 2 - part.x, y: part.y - BED.d / 2 }))
		};
	});
	/** The baseplate on its plate, and the bins on theirs: the furthest first. */
	const PLATED = PLATES.flatMap((plate) => plate.parts.filter((part) => part.key === 'baseplate').map((part) => baseplate({ ...part, size: SIZE })));
	const STOOD: Standing[] = PLATES.flatMap((plate) => plate.parts.filter((part) => part.key !== 'baseplate').map((part) => ({ ...BINS[+part.key], plot: body(BINS[+part.key].size, part.x, part.y) }))).sort(
		(a, b) => (a.plot.y ?? 0) - a.plot.hh - ((b.plot.y ?? 0) - b.plot.hh) || (a.plot.x ?? 0) - (b.plot.x ?? 0)
	);
	/** A plate's name in the drawing: how wide a letter of it is, and how far under the plate's front edge it hangs. */
	const NAME = { letter: 4.9, under: 9.5 };
	const PRINT = taking(
		PLATES.flatMap((plate) => corners(plate.plot, 0)),
		{ top: 9, bottom: 19 }
	);
	/** Each plate's name, under the middle of its front edge: low enough to clear the edge where it comes down to the name's end. */
	const NAMES = PLATES.map(({ name, plot }) => {
		const [x, y] = at(PRINT, plot.x, plot.y + plot.hh);
		return { name, x, y: y + (name.length * NAME.letter * ALONG) / 2 + NAME.under };
	});
</script>

<script lang="ts">
	/**
	 * Binto's drawings: one bench in one view, drawn to size and lit flat, the way Binto's own
	 * screens are. Lines and flat tones only, and one orange signal each: what the drawing is about.
	 *
	 * The photo guide's three: the calibration sheet and a loupe on a corner square; the phone held
	 * over it, taking in the whole sheet; the bin that comes of it, the tool over its pocket.
	 * The toolbar tips' three, about one drawer: it and its photos as one file; every drawer in
	 * the view's frame; its baseplate and bins laid out on plates.
	 */
	let { art }: { art: PhotoTip | TipArt } = $props();

	const [W, H] = $derived(art === 'download' || art === 'fit' || art === 'print' ? TIP : GUIDE);
</script>

<!-- A rounded slab standing between two heights: its sides (its end a tone darker), then its top. -->
{#snippet slab(v: Scene, s: Plot, z0: number, z1: number)}
	{@const side = sides(v, s, z0, z1)}
	<path class="wall" d={side.front} />
	<path class="wall end" d={side.end} />
	<path class="edges line" d={side.edges} />
	<path class="top line" d={outline(s)} transform={level(v, z1)} />
{/snippet}

<!-- A bin standing on `z` (on its feet, where they show): hollow down to its floor, or solid with the tool's pocket in its top. -->
{#snippet bin(v: Scene, b: Standing, z: number, onFeet = false)}
	{@const [under, top] = [z + FOOT.height, z + b.units * HEIGHT_UNIT]}
	{@const side = sides(v, b.plot, under, top)}
	{@const here = `translate(${n(b.plot.x ?? 0)} ${n(b.plot.y ?? 0)})`}
	<g class="bin">
		{#if onFeet}
			<g class="feet">
				{#each feet(b) as foot, i (i)}{@render slab(v, foot, z, under)}{/each}
			</g>
		{/if}
		<!-- What's sunk into it first; its sides and top, drawn after, cover where the floor runs under them. -->
		{#if b.tool}
			<path class="sunk" d={POCKET} transform="{level(v, top)} {here}" />
			<path class="floor line" d={POCKET} transform="{level(v, top - POCKET_DEEP)} {here}" />
		{:else}
			{@const rim = inset(b.plot, STACKING_LIP.depth)}
			{@const well = inside(v, rim, top, rim, under + FLOOR)}
			<path class="in" d={well.back} />
			<path class="in end" d={well.left} />
			<path class="floor" d={outline(rim)} transform={level(v, under + FLOOR)} />
			<path class="edges line" d={well.corner} />
		{/if}
		<path class="wall" d={side.front} />
		<path class="wall end" d={side.end} />
		<path class="edges line" d={side.edges} />
		{#if b.tool}
			<path class="top line" fill-rule="evenodd" d="{outline({ ...b.plot, x: 0, y: 0 })}{POCKET}" transform="{level(v, top)} {here}" />
		{:else}
			<path class="top" fill-rule="evenodd" d="{outline(b.plot)}{outline(inset(b.plot, STACKING_LIP.depth))}" transform={level(v, top)} />
			<path class="edges line" d={outline(b.plot)} transform={level(v, top)} />
		{/if}
	</g>
{/snippet}

<!-- A baseplate standing on `z`: a frame of open pockets, each sloping in to whatever it stands on. -->
{#snippet base(v: Scene, b: Baseplate, z: number)}
	{@const top = z + BASEPLATE.height}
	{@const side = sides(v, b.plot, z, top)}
	<g class="base">
		<path class="wall" d={side.front} />
		<path class="wall end" d={side.end} />
		{#each b.pockets as pocket, i (i)}
			{@const slope = inside(v, pocket.rim, top, pocket.floor, z)}
			<path class="in" d={slope.back} />
			<path class="in end" d={slope.left} />
		{/each}
		<path class="top" fill-rule="evenodd" d={b.posts} transform={level(v, top)} />
		<path class="edges line" d="{outline(b.plot)}{b.ridges}" transform={level(v, top)} />
		<path class="edges line" d={side.edges} />
	</g>
{/snippet}

<!-- A drawer: its floor, its baseplate, its bins, and the space it takes. -->
{#snippet drawer(v: Scene, d: Drawer)}
	{@const plate = baseplate(d)}
	{@const cage = space(v, plate.plot, SPACE)}
	<path class="space" d={cage.behind} />
	<path class="ground" d={outline(plate.plot)} transform={level(v)} />
	{@render base(v, plate, 0)}
	{#each seated(d) as b, i (i)}{@render bin(v, b, 0)}{/each}
	<path class="space" d={cage.front} />
{/snippet}

<!-- The tool, its top `z` up: its thickness stacked a step at a time, then its face. -->
{#snippet tool(v: Scene, z: number)}
	{#each Array.from({ length: Math.max(1, Math.round(TOOL_THICK * UP * v.k)) }, (_, i) => i) as step (step)}
		<path class="steel edge" class:line={step === 0} d={TOOL} transform={level(v, z - TOOL_THICK + step / (UP * v.k))} />
	{/each}
	<path class="steel line" d={TOOL} transform={level(v, z)} />
{/snippet}

<!-- The bench: its grid, fading out towards the screen's edges. -->
{#snippet bench(v: Scene, x0: number, y0: number)}
	<defs>
		<radialGradient id="ba-fade-{art}" cx="0.5" cy="0.62" r="0.62">
			<stop offset="0.35" stop-color="#fff" />
			<stop offset="1" stop-color="#fff" stop-opacity="0" />
		</radialGradient>
		<mask id="ba-bench-{art}" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
			<rect width={W} height={H} fill="url(#ba-fade-{art})" />
		</mask>
	</defs>
	<g mask="url(#ba-bench-{art})"><path class="grid" d={grid(snap(x0), snap(y0), 14)} transform={level(v)} /></g>
{/snippet}

<!-- The sheet lying on the bench. -->
{#snippet sheet()}
	<g transform={SHEET}>
		<rect class="paper line" width={PAGE[0]} height={PAGE[1]} />
		<path class="ink" d={INK} />
		<path class="blank" d={BLANK} />
		<path class="print heading" d="M{PAGE[0] / 2 - 30} 19h60" />
		<path class="print" d="M{PAGE[0] / 2 - 40} 26h80M{PAGE[0] / 2 - 32} 31.5h64{RULER}" />
	</g>
{/snippet}

<!-- What the camera took: the whole sheet with the tool on it, at the shot's own size about its middle. -->
{#snippet shot()}
	<rect class="shot" x={-SHOT[0]} y={-SHOT[1]} width={2 * SHOT[0]} height={2 * SHOT[1]} />
	<g transform="translate({-PAGE[0] / 2} {-PAGE[1] / 2})">
		<rect class="paper" width={PAGE[0]} height={PAGE[1]} />
		<path class="ink" d={INK} />
	</g>
	<path class="steel" d={TOOL} />
{/snippet}

<svg viewBox="0 0 {W} {H}" aria-hidden="true">
	{#if art === 'sheet'}
		<!-- The sheet, and a closer look at one corner square: 25 mm across when it's printed true. -->
		{@render bench(DESK, 0, 0)}
		{@render sheet()}
		<circle class="callout" cx={n(SPOT[0])} cy={n(SPOT[1])} r={LENS.spot} />
		<path class="callout" d={LEADER} />
		<clipPath id="ba-lens"><circle cx={n(LENS.c[0])} cy={LENS.c[1]} r={LENS.r} /></clipPath>
		<g clip-path="url(#ba-lens)">
			<circle class="paper" cx={n(LENS.c[0])} cy={LENS.c[1]} r={LENS.r} />
			<rect class="ink" x={n(SEEN[0])} y={n(SEEN[1])} width={LENS.mark} height={LENS.mark} />
			<path class="blank" d={cells(BITS[3], SEEN[0], SEEN[1], LENS.mark)} />
			<path
				class="measure"
				d="M{n(SEEN[0])} {n(SEEN[1] + LENS.mark + 7)}h{LENS.mark}M{n(SEEN[0])} {n(SEEN[1] + LENS.mark + 4)}v6M{n(SEEN[0] + LENS.mark)} {n(SEEN[1] + LENS.mark + 4)}v6"
			/>
			<text class="size" x={n(LENS.c[0])} y={n(SEEN[1] + LENS.mark + 19.5)}>25 mm</text>
		</g>
		<circle class="callout lens" cx={n(LENS.c[0])} cy={LENS.c[1]} r={LENS.r} />
	{:else if art === 'shoot'}
		<!-- The tool on the sheet, and the phone level over its middle: the whole sheet in the shot. -->
		{@render bench(DESK, 0, 0)}
		{@render sheet()}
		{@render tool(DESK, TOOL_THICK)}
		<path class="signal" d={FRAME} transform={level(DESK)} />
		<path class="drop" d={PLUMB} />
		<path class="sight" d={SIGHT} />
		<g class="phone">
			{@render slab(DESK, PHONE, PHONE.z, PHONE.z + PHONE.thick)}
			<!-- Its screen: the shot as the camera shows it. -->
			<g transform={level(DESK, PHONE.z + PHONE.thick)}>
				<rect class="glass" x={3 - PHONE.hw} y={3 - PHONE.hh} width={2 * PHONE.hw - 6} height={2 * PHONE.hh - 6} rx={PHONE.r - 3} />
				<g transform="scale({PICTURE.toFixed(4)})">{@render shot()}</g>
			</g>
		</g>
		<path class="callout" d="M{xy(ZOOM.from)}L{n(ZOOM.c[0] - ZOOM.r)} {ZOOM.c[1]}" />
		<circle class="callout lens" cx={ZOOM.c[0]} cy={ZOOM.c[1]} r={ZOOM.r} />
		<text class="size zoom" x={ZOOM.c[0]} y={ZOOM.c[1] + 3.2}>2×</text>
	{:else if art === 'trace'}
		<!-- What comes of it: a bin with the tool's own outline cut into it. -->
		{@render bench(CLOSE, 0, GRID / 2)}
		{@render bin(CLOSE, KEPT, 0, true)}
		<path class="signal" d={POCKET} transform={level(CLOSE, KEPT.units * HEIGHT_UNIT)} />
		<path class="drop" d={DROPS} />
		{@render tool(CLOSE, LIFT + TOOL_THICK)}
	{:else if art === 'download'}
		<!-- The drawer and its tool photos, and the one file that takes them all in. -->
		{@render bench(SAVE, SAVED.x - (SIZE[0] * GRID) / 2, SAVED.y - (SIZE[1] * GRID) / 2)}
		{@render drawer(SAVE, SAVED)}
		{#each PRINTS as print, i (i)}
			<g transform="{level(SAVE)} translate({print.x} {print.y})">
				<rect class="paper line" x={-print.hw} y={-print.hh} width={2 * print.hw} height={2 * print.hh} rx={print.r} />
				<g transform="scale({((print.hw - PRINT_EDGE) / SHOT[0]).toFixed(4)})">{@render shot()}</g>
			</g>
		{/each}
		<path class="signal" d={TRAY} transform={level(SAVE)} />
		<text class="size" x={n(NAMED[0])} y={n(NAMED[1] + 11)}>.binto</text>
	{:else if art === 'fit'}
		<!-- Every drawer, inside the view's frame. -->
		{@render bench(FIT, 0, 0)}
		{#each ROW as d, i (i)}{@render drawer(FIT, d)}{/each}
		<path class="signal" d={AROUND} transform="translate({TIP[0] / 2} {TIP[1] / 2})" />
	{:else}
		<!-- The drawer's parts on their plates, each plate under its name. -->
		{@render bench(PRINT, 0, 0)}
		{#each PLATES as plate, i (i)}
			<g class="bed">{@render slab(PRINT, plate.plot, 0, BED.thick)}</g>
		{/each}
		{#each PLATED as plate, i (i)}{@render base(PRINT, plate, BED.thick)}{/each}
		{#each STOOD as b, i (i)}{@render bin(PRINT, b, BED.thick, true)}{/each}
		{#each NAMES as plate (plate.name)}
			<text class="size name" x={n(plate.x)} y={n(plate.y)}>{plate.name}</text>
		{/each}
	{/if}
</svg>

<style>
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	/* One fine line for every edge, the same width however the scene is scaled. */
	.line {
		stroke: rgb(0 0 0 / 0.42);
		stroke-width: 0.75;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
	.edges {
		fill: none;
	}
	.grid {
		fill: none;
		stroke: var(--screen-text);
		stroke-opacity: 0.1;
		stroke-width: 0.75;
		vector-effect: non-scaling-stroke;
	}

	/* The sheet: white paper, black squares, and its printing as fine lines. */
	.paper {
		fill: #f6f5f1;
	}
	.ink {
		fill: #1b1c1e;
	}
	.blank {
		fill: #f6f5f1;
	}
	.print {
		fill: none;
		stroke: rgb(0 0 0 / 0.4);
		stroke-width: 0.6;
		vector-effect: non-scaling-stroke;
	}
	.print.heading {
		stroke: rgb(0 0 0 / 0.75);
		stroke-width: 1.1;
	}

	/* The tool: flat steel, darker down its edge. */
	.steel {
		fill: #b3b4b1;
		fill-rule: evenodd;
	}
	.steel.edge {
		fill: #6c6d6a;
		stroke: #6c6d6a;
		stroke-width: 0.75;
		vector-effect: non-scaling-stroke;
	}
	.steel.edge.line {
		stroke: rgb(0 0 0 / 0.5);
	}

	/* A bin: the shell plastic of the 3D preview, a tone darker for each face turned from the light. */
	.bin .top {
		fill: #f1f0ec;
	}
	.bin .wall {
		fill: #cfcdc8;
	}
	.bin .wall.end {
		fill: #b7b5b0;
	}
	/* Inside it, in its own shade. */
	.bin .in {
		fill: #c3c1bc;
	}
	.bin .in.end,
	.bin .sunk {
		fill: #a9a7a2;
	}
	.bin .floor {
		fill: #d9d7d2;
	}
	/* Its feet, in the shade under it. */
	.bin .feet .wall {
		fill: #a3a19c;
	}
	.bin .feet .wall.end {
		fill: #8d8b86;
	}

	/* A baseplate, the grey of the preview's, over a drawer's dark floor; the space the drawer takes, as the preview outlines it. */
	.base .top {
		fill: #9b9c9f;
	}
	.base .in {
		fill: #8b8c8f;
	}
	.base .in.end {
		fill: #747578;
	}
	.base .wall {
		fill: #66676a;
	}
	.base .wall.end {
		fill: #58595c;
	}
	.ground {
		fill: #2c2d2f;
	}
	.space {
		fill: none;
		stroke: var(--screen-muted);
		stroke-width: 0.75;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}

	/* The phone: a graphite slab with a lit rail, its glass darker still. A print plate is a sheet of the same, a tone up. */
	.phone .top,
	.bed .top {
		fill: #2c2d2f;
		stroke: rgb(255 255 255 / 0.28);
	}
	.bed .top {
		fill: #38393c;
	}
	.phone .wall,
	.bed .wall {
		fill: #8b8c8f;
	}
	.phone .wall.end,
	.bed .wall.end {
		fill: #6e6f72;
	}
	.glass {
		fill: #0e0f10;
	}
	.shot {
		fill: #3b3c3f;
	}

	/* What each drawing is about, in the signal orange. */
	.signal {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
	.sight {
		fill: none;
		stroke: var(--accent);
		stroke-width: 0.9;
		stroke-dasharray: 2.5 2.5;
	}
	.measure {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.1;
	}
	.size {
		font-family: var(--font-mono);
		font-size: 8.5px;
		font-weight: 600;
		text-anchor: middle;
		fill: var(--accent);
	}
	.size.zoom {
		font-size: 9.5px;
	}
	.size.name {
		font-size: 7.5px;
		letter-spacing: 0.06em;
	}

	/* Printed on the screen, like its own labels. */
	.callout {
		fill: none;
		stroke: var(--screen-muted);
		stroke-width: 0.9;
	}
	.callout.lens {
		stroke: var(--screen-text);
		stroke-width: 1.1;
	}
	.drop {
		fill: none;
		stroke: var(--screen-muted);
		stroke-width: 0.9;
		stroke-dasharray: 2 2.5;
	}
</style>

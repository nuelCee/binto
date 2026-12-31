# Binto: Gridfinity generator

Plan your drawers and pegboards, trace your tools from a photo, and print the bins, baseplates and holders that fit them. Lay out [Gridfinity](https://gridfinity.xyz) bins on each drawer's grid, hang bins and holders on IKEA Skådis boards, and send it all to your slicer. Everything runs in the browser.

## Features

### Drawers

- **Drawer to grid:** enter a drawer's inside size; Binto fits the 42 mm cells, centres the grid, and works out the tallest bin that fits.
- **Many drawers on one canvas:** each with its own baseplate and bins. Drag them around, rename one by double-clicking its name, and type a new size by double-clicking it.
- **Bins:** drag across empty cells to draw one; drag to move, pull an edge to resize. Fill the empty space in one go. Height in 7 mm units, hollow or solid, dividers, a scoop at the front, magnet holes, and a stacking lip, so bins can stand on bins in layers.
- **Labels:** a name and an icon engraved along the back, or a flat space for label-maker tape.
- **Cutouts:** rectangles and circles cut down from the top of a solid bin, or a tool traced from a photo.
- **Baseplate:** fills the whole drawer floor, so the leftover margins are absorbed, and is cut into pieces that fit your printer's bed.

### Tracing tools

- Lay a tool on the Binto calibration sheet (A4 or US Letter, in `static/calibration/`), or on any plain Letter or A4 sheet, and take a photo from above. Binto straightens the photo from the sheet's markers (or the plain sheet's own corners), finds the tool's outline, and corrects its size for how high the tool stands.
- The tool is found by a small learned model that runs in the browser, on the graphics card: it tells the tool from its shadow, and follows it past the sheet's marks and off the paper, so a tool bigger than the sheet still traces. Where a browser can't run it (no WebGPU, or a phone or tablet), the tool is found by its edges instead, inside the sheet's marks.
- The scale is checked against the paper itself: a calibration sheet printed "fit to page" (a few percent small) is corrected.
- Edit the outline point by point against the photo, or simplify it to a few straight sides and corners.
- Print a fit test: thin plates at a few clearances, to find the one your tool drops into.
- JPEG, PNG and HEIC photos. Photos stay in the browser, and go along in `.binto` files.

### Pegboards

- **IKEA Skådis boards** (36, 56 or 76 cm wide) on the same canvas as the drawers. Rename one by double-clicking its name.
- **Bins:** sized by hand, with scooped or sloped sides, and a name and icon engraved across the front.
- **Tool racks:** a row of holes sized to each tool's shaft.
- **Holders from a photo:** trace a tool, stand it the way it should hang, and draw a box over each part it should rest on. Each box becomes a piece, carved round the tool so it lifts straight out.
- Drag anything on a board and it snaps to the slots. Anything off the board or over another holder shows red.
- **Print a hook test** from the board's menu to check the fit on your board first.

### Printing

- **Print panel:** tick the drawers and pegboards to print. It says what each one prints and roughly how much filament it takes.
- **Open in Bambu Studio:** every part, laid out on as many plates as it needs for the printer selected in Bambu Studio. This needs Binto running locally (`npm run dev` or `npm run preview`) on a Mac with Bambu Studio installed; otherwise everything comes as one file to arrange in your slicer.
- **Download 3MF:** for any slicer.
- Holders print standing, as they hang: turn on supports (build plate only) for their hooks.

### The rest

- **Getting started:** a short checklist on the canvas: size a drawer, draw a bin, trace a tool, print.
- **Files:** autosaves in the browser; download a `.binto` file (the layout and its tool photos, a zip underneath) and open it anywhere, or drop it on the canvas.
- **Undo and redo** for everything, and a 3D preview of the drawer or pegboard you're working on.

### Shortcuts

| Key | Action |
| --- | --- |
| D / P | Add a drawer / a pegboard |
| ⌘Z / ⇧⌘Z | Undo / redo |
| ⌘C / ⌘V / ⌘D | Copy / paste / duplicate the selected bin or cutout |
| Arrow keys | Move the selected bin one cell, or the selected cutout 1 mm (Shift: 5 mm) |
| Delete | Delete what's selected |
| Esc | Clear the selection |
| ⌘S / ⌘O | Download / open a `.binto` file |
| ⇧1 or ⌘0 | Fit everything in view |
| ⌘+ / ⌘− | Zoom in / out |

## Stack

- **SvelteKit 3 + Svelte 5** (runes), built as a static site with `adapter-static`
- **manifold-3d** (WASM) for solid geometry, in Web Workers
- **OpenCV.js** for tracing photos, **ONNX Runtime Web** (WebGPU) with **BiRefNet-V2 lite** to find the tool in them, and **libheif** for HEIC
- **Threlte / three.js** for the 3D preview
- **opentype.js** for engraved labels, **fflate** for `.binto` and 3MF files
- **Vitest** for tests

## Layout

```
src/lib/
  gridfinity/   spec constants, types, layout math (pure, unit tested)
  geometry/     bin, baseplate and label builders, worker, cached client
  pegboard/     Skådis boards, pegboard bins, tool racks and holders, their worker
  trace/        photo tracing: finding the sheet, the learned and the edge tracer, size correction
  export/       STL/3MF writers, print plates, .binto files, slicer hand-off
  state/        editor store: project, selection, undo/redo, autosave, editing modes
  components/   canvas, cards, print panel, 3D preview
vite-plugins/   local helpers that open files and projects in Bambu Studio
```

## Development

Requires Node 20.19+, 22.12+ or 24+ (see `.nvmrc`).

```sh
nvm use
npm install
npm run dev      # start the dev server
npm test         # unit tests, including real geometry builds
npm run check    # type check
npm run build    # static site in build/
```

`npm run dev` and `npm run build` first run `scripts/tracer-files.mjs`, which puts the learned tracer's files in `static/tracer/` (git-ignored): ONNX Runtime's browser build from `node_modules`, and the model ([BiRefNet-V2 lite](https://huggingface.co/ZhengPeng7/BiRefNet-V2_lite-DIS5K), 72 MB, downloaded once from Hugging Face at a pinned revision and checked against its hash; its licences, MIT and Meta's DINOv3 License, go beside it). The site serves them itself, so a photo never leaves the browser. What's fetched is listed in `src/lib/trace/tracer-files.json`.

## Hosting your own copy

The site is static files plus one small Cloudflare Worker (`worker/index.ts`, set up in `wrangler.jsonc`) that keeps a print file for a day so Bambu Studio can open it. It needs an R2 bucket named `binto-prints`, and a rule on it that deletes files after a day:

```sh
npx wrangler r2 bucket lifecycle add binto-prints delete-after-a-day "" --expire-days 1
```

Usage counts are only sent from Binto's own addresses (see `src/lib/analytics.ts`), so a copy hosted elsewhere sends nothing.

## Licence

Copyright © 2026 Emmanuel Nwosu.

Binto's code is free software under the [GNU Affero General Public License, version 3](LICENSE). You can use, change and share it, and host your own copy. If you share a changed copy, or run one as a website for others, you have to publish your changes under the same licence.

That licence covers Binto's own code. The fonts, the libraries and the tracing model keep their own licences: see `src/lib/geometry/fonts/`, `static/licenses/`, and the model's licences that are downloaded beside it.

Binto is a hobby project. I build it in my spare time, for my own workshop first, and I share it hoping it's useful in yours. Bug reports and ideas are welcome, and I'll help when I can, though a reply may take a while.

Binto is an independent project. It is not affiliated with or endorsed by IKEA, Bambu Lab or Gridfinity, and their names are used only to say what Binto works with.

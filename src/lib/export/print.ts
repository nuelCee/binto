import { labelInlaid } from '../gridfinity/layout';
import type { Bin, CornerStyle, Cutout, DrawerLayout } from '../gridfinity/types';
import type { MeshData } from '../geometry/build';
import { track } from '../analytics';
import { toast } from '../state/toast.svelte';
import { labelColoured, type Holder } from '../pegboard/types';
import { baseplateTestsProject, binName, binsProject, drawersProject, exportBinStl, fitTestOnBed, holderOnBed, holderSettings, mergedStl, needsSupports, type BoardPrint, type DrawerProject } from './actions';
import { bambu3mf } from './bambu3mf';
import { download, toStl } from './files';
import { A1, bedOf, projectSettings, WEB_AREA, type PartSettings, type PrintArea } from './printers';
import { localPrinter, openFromWeb, sendProject, sendToSlicer, TooManyPrints } from './slicer';

/**
 * Printing: everything goes to Bambu Studio, two ways.
 *
 * - Running locally, with Bambu Studio on the Mac: the local server builds the project with the
 *   printer selected there and opens it (vite-plugins).
 * - On the website: Binto writes the project itself, laid out for any 256 mm Bambu printer
 *   (printers.ts), keeps it a day where Bambu Studio can fetch it, and opens it there by link,
 *   as MakerWorld does (worker/index.ts). Where that can't be done, the file downloads instead.
 */

/** Shorten /Users/name/... to ~/... for display. */
const tidy = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~');

const fail = (err: unknown) => toast.show(err instanceof Error ? err.message : String(err), 'error', 10000);

/** Where a print goes: the local server (with the bed of the printer Bambu Studio has), or the website's own project. */
type Target = { local: boolean; area: PrintArea };

async function target(): Promise<Target> {
	const local = await localPrinter();
	return local ? { local: true, area: local.area } : { local: false, area: WEB_AREA };
}

/** A project for Bambu Studio, its plates named, for the website's printer (two filaments if labels take the second). */
const webProject = (project: DrawerProject) =>
	bambu3mf(project.layout, project.bed, { settings: projectSettings(A1, project.layout.some((p) => p.parts.some((part) => part.inlay)) ? 2 : 1) });

/** Where a print was sent from, for counting: the toolbar's Print, a drawer's card, a bin's… */
type From = 'toolbar' | 'drawer' | 'pegboard' | 'bin' | 'holder' | 'fit test' | 'baseplate fit test';

/** On the website: open a project in Bambu Studio by link, or download it where that can't be done. */
async function openOnWeb(file: Uint8Array, name: string, from: From, add = '') {
	const fileName = `${name}.3mf`;
	const later = () => (download(file, fileName, 'model/3mf'), track('print_downloaded_instead', { from }));
	let sent: boolean;
	try {
		sent = await openFromWeb(file, name);
	} catch (err) {
		if (!(err instanceof TooManyPrints)) throw err;
		// Past the website's limit: say so, and hand the file over all the same, so nobody waits.
		download(file, fileName, 'model/3mf');
		track('print_sent', { from, result: 'downloaded at the limit' });
		toast.show(`Too many prints sent at once, so ${fileName} was downloaded instead. Open it in Bambu Studio to print.${add}`, 'warning', 12000);
		return;
	}
	if (sent) {
		track('print_sent', { from, result: 'bambu link' });
		toast.show(`Opening in Bambu Studio. When it asks, choose Yes to open the file.${add}`, 'info', 12000, { label: 'Download instead', run: later });
	} else {
		download(file, fileName, 'model/3mf');
		track('print_sent', { from, result: 'downloaded' });
		toast.show(`Downloaded ${fileName}. Open it in Bambu Studio to print.${add}`, 'info', add ? 10000 : undefined);
	}
}

/** Open one part (a mesh already laid out) in Bambu Studio, and tell what happened; `settings`: its own, on the website's project. */
async function printOne(make: () => Promise<MeshData>, name: string, from: From, add = '', settings?: PartSettings) {
	try {
		const [where, mesh] = await Promise.all([target(), make()]);
		if (!where.local) {
			const { w, d, x0 = 0, y0 = 0 } = where.area;
			const plate = { name, parts: [{ name, mesh, x: x0 + w / 2, y: y0 + d / 2, settings }] };
			return await openOnWeb(bambu3mf([plate], bedOf(where.area), { settings: projectSettings(A1) }), name, from, add);
		}
		const result = await sendToSlicer(toStl(mesh), name);
		track('print_sent', { from, result: result.opened ? 'local' : 'downloaded' });
		if (result.opened) toast.show(`Opened in Bambu Studio. Saved as ${tidy(result.path)}.${add}`, 'info', add ? 10000 : undefined);
		else toast.show(`Downloaded ${result.filename}. Open it in Bambu Studio to print.${add}`, 'info', add ? 10000 : undefined);
	} catch (err) {
		fail(err);
	}
}

/**
 * Open bins in Bambu Studio, as a project on a plate: each its own part, printing as binSettings
 * has it (long ones with brim ears), a label in two colours with its letters in filament 2.
 */
export async function printBins(bins: Bin[], name: string, corners: CornerStyle | undefined) {
	try {
		const where = await target();
		await sendPlates(await binsProject(bins, corners, where.area), name, where, 'bin');
	} catch (err) {
		fail(err);
	}
}

/** Open fit-test plates for a traced tool in Bambu Studio. */
export const printFitTest = (cutout: Cutout, clearances: number[]) => printOne(() => fitTestOnBed(cutout, clearances), 'binto-fit-test', 'fit test');

/** A holder shaped round a tool prints standing, as it hangs: the hook tips behind its plate need holding up. So does a hook's face, off the bed on its line. */
const SUPPORTS = ' Turn on supports (build plate only) for the hooks and clips.';

/**
 * Open one pegboard bin, rack or holder in Bambu Studio: as one part, or, for a bin whose label
 * prints in two colours, as a project with the letters in filament 2.
 */
export async function printHolder(holder: Holder, name: string) {
	// A bin without a clip and a rack (turned over) need none.
	if (!labelColoured(holder)) return printOne(() => holderOnBed(holder, name), name, 'holder', needsSupports(holder) ? SUPPORTS : '', holderSettings(holder));
	try {
		const where = await target();
		await sendPlates(await drawersProject([], where.area, [{ name, holders: [holder] }]), name, where, 'holder');
	} catch (err) {
		fail(err);
	}
}

/**
 * Print a whole drawer: its baseplate (cut into bed-sized pieces) and all its bins,
 * opened in Bambu Studio on as many plates as they need. Where plates aren't
 * possible, everything opens (or downloads) as one file instead.
 */
export const printDrawer = (layout: DrawerLayout, name: string) => printDrawers([{ layout, name }], name, [], 'drawer');

/** Print everything on a pegboard, on as many plates as it needs (as the Print panel does for one board). */
export const printPegboard = (board: BoardPrint, name: string) => printDrawers([], name, [board], 'pegboard');

/** A drawer's baseplate test at several sizes, every size's strips on one plate (see BaseplateFitTest). */
export async function printBaseplateTests(sizes: { width: number; depth: number }[], name: string) {
	try {
		const where = await target();
		await sendPlates(await baseplateTestsProject(sizes, where.area), `${name}-baseplate-test`, where, 'baseplate fit test');
	} catch (err) {
		fail(err);
	}
}

/** Print several drawers (and pegboards' holders) together, in one Bambu Studio project. */
export async function printDrawers(drawers: { layout: DrawerLayout; name: string }[], name: string, boards: BoardPrint[] = [], from: From = 'toolbar') {
	try {
		const where = await target();
		const project = await drawersProject(drawers, where.area, boards);
		if (!project.plates) {
			toast.show(drawers.length === 1 && !boards.length ? 'Nothing to print in this drawer yet.' : 'Nothing to print here yet.');
			return;
		}
		await sendPlates(project, name, where, from);
	} catch (err) {
		fail(err);
	}
}

/** The same drawers and holders as a Bambu project on its plates, downloaded to open in any slicer that reads them. */
export async function downloadDrawers(drawers: { layout: DrawerLayout; name: string }[], name: string, boards: BoardPrint[] = []) {
	try {
		const project = await drawersProject(drawers, (await target()).area, boards);
		if (!project.plates) return toast.show('Nothing to print here yet.');
		download(webProject(project), `${name}.3mf`, 'model/3mf');
		track('3mf_downloaded', { plates: project.plates });
	} catch (err) {
		fail(err);
	}
}

/** Whether a bin downloads as a project, not an STL: its label's letters print in a second colour. */
export const binDownloadsAs3mf = (bin: Bin) => labelInlaid(bin);

/**
 * Download a bin: an STL, or where its label is coloured (see binDownloadsAs3mf), a 3MF with
 * its letters, as it prints: joined to the bin in filament 2.
 */
export async function downloadBin(bin: Bin, corners: CornerStyle | undefined) {
	try {
		if (!binDownloadsAs3mf(bin)) return await exportBinStl(bin, corners);
		const project = await binsProject([bin], corners, (await target()).area);
		download(webProject(project), `${binName(bin)}.3mf`, 'model/3mf');
		track('3mf_downloaded', { plates: project.plates });
	} catch (err) {
		fail(err);
	}
}

/** What was left out of a project, and anything to know about printing it, as words for the message. */
function notes(project: DrawerProject) {
	return (
		(project.holdersFailed
			? ` ${project.holdersFailed} holder piece${project.holdersFailed === 1 ? '' : 's'} couldn’t be built and ${project.holdersFailed === 1 ? 'was' : 'were'} left out.`
			: '') +
		(project.supports ? SUPPORTS : '')
	);
}

/** Open a print project on its plates in Bambu Studio, or as one file where plates aren't possible. */
async function sendPlates(project: DrawerProject, name: string, where: Target, from: From) {
	const left = notes(project);
	if (!where.local) return openOnWeb(webProject(project), name, from, left);
	const result = await sendProject(project.zip, name);
	track('print_sent', { from, result: result.opened ? 'local' : 'downloaded' });
	if (result.opened) {
		const plates = `${project.plates} plate${project.plates === 1 ? '' : 's'}`;
		toast.show(`Opened in Bambu Studio on ${plates}. Saved as ${tidy(result.path)}.${left}`, 'info', left ? 10000 : undefined);
		return;
	}
	const single = await sendToSlicer(mergedStl(project.meshes), name);
	const opened = single.opened ? `Opened as one file in Bambu Studio` : `Downloaded ${single.filename}`;
	toast.show(`${result.reason} ${opened}; use Arrange there to spread it over plates.${left}`, 'info', 10000);
}

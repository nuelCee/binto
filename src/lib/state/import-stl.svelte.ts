import { holdModel, modelFile, readModel } from '../geometry/client';
import { uid } from '../gridfinity/factory';
import type { Bin } from '../gridfinity/types';
import { isStep } from '../models/step';
import { stepAsStl } from '../models/step-client';
import { MAX_STL_BYTES, modelName } from '../models/stl';
import { after, AS_IT_IS } from '../models/turn';
import type { ImportedModel, Turn } from '../models/types';
import type { Holder } from '../pegboard/types';
import { editor } from './editor.svelte';
import { savePhoto } from './photos';
import { toast } from './toast.svelte';

/**
 * Bringing in an STL as a holder on a pegboard. The file is kept in this browser beside the tool
 * photos, and the model is used as it is; it can only be turned. A STEP file is taken too: it's
 * turned into an STL first (see models/step-client.ts), and that is what's kept.
 *
 * Drawers don't take STLs for now: nothing here offers it, though a bin can still hold a model
 * (see ImportedBinCard). Opening it up again wants a check that the model has a Gridfinity base.
 */
class StlImport {
	/** Reading a file, or turning a model. */
	busy = $state(false);

	/** Ask for an STL, and hang it on a board. */
	pick(boardId: string) {
		choose((file) => this.add(file, boardId));
	}

	/** Ask for the STL of a model whose file isn't in this browser. */
	pickAgain(model: ImportedModel, use: 'bin' | 'holder') {
		choose((file) => this.addAgain(model, use, file));
	}

	/** Hang an STL on a board: the one given, or (dropped on the canvas) the one being worked on, or the only one there is. */
	async add(file: File, boardId?: string) {
		const boards = editor.project.pegboards ?? [];
		const board = boardId ?? (editor.focus === 'pegboard' ? editor.pegboard?.id : undefined) ?? (boards.length === 1 ? boards[0].id : undefined);
		if (!board) return say(boards.length ? 'STLs go on a pegboard. Select the one it’s for, then add it again.' : 'STLs go on a pegboard. Add one first.');
		await this.#run(file.name, async () => {
			const stl = await asStl(file);
			const read = await readModel(stl, 'holder');
			editor.addImportedHolder(board, { id: await keep(stl), name: modelName(file.name), size: read.size }, read);
		});
	}

	async turnBin(bin: Bin, by: Turn) {
		const { model } = bin;
		if (model) await this.#turn(model, 'bin', by, (read) => say(editor.turnImportedBin(bin.id, read)));
	}

	async turnHolder(holder: Holder, by: Turn) {
		const { model } = holder;
		if (model) await this.#turn(model, 'holder', by, (read) => editor.turnImportedHolder(holder, read));
	}

	async #turn(model: ImportedModel, use: 'bin' | 'holder', by: Turn, apply: (read: Awaited<ReturnType<typeof readModel>>) => void) {
		await this.#run(model.name, async () => {
			const file = await modelFile(model.id);
			if (file) apply(await readModel(file, use, after(by, model.turned ?? AS_IT_IS)));
		});
	}

	/** A model whose file isn't in this browser (pasted from another): the same STL, added again. */
	async addAgain(model: ImportedModel, use: 'bin' | 'holder', file: File) {
		await this.#run(file.name, async () => {
			const stl = await asStl(file);
			const { size } = await readModel(stl, use, [...(model.turned ?? AS_IT_IS)]);
			if (size.some((v, i) => Math.abs(v - model.size[i]) > 0.1)) return say(`${file.name} is a different model.`);
			editor.replaceModel(model.id, await keep(stl));
		});
	}

	async #run(name: string, task: () => Promise<void>) {
		if (this.busy) return;
		this.busy = true;
		try {
			await task();
		} catch (err) {
			toast.show(`Couldn’t use ${name}. ${err instanceof Error ? err.message : String(err)}`, 'error');
		} finally {
			this.busy = false;
		}
	}
}

function choose(then: (file: File) => void) {
	const input = document.createElement('input');
	input.type = 'file';
	input.accept = '.stl,.step,.stp,model/stl';
	input.onchange = () => input.files?.[0] && then(input.files[0]);
	input.click();
}

const say = (problem: string | null) => void (problem && toast.show(problem, 'warning'));

/** A file that can be hung on a pegboard: an STL, or a STEP file. */
export const isModel = (file: File) => /\.stl$/i.test(file.name) || isStep(file.name);

/** The file checked for size, as an STL: itself, or (a STEP file) turned into one. */
const asStl = async (file: File): Promise<File> => (isStep(file.name) ? stepAsStl(checked(file)) : checked(file));

function checked(file: File): File {
	if (file.size > MAX_STL_BYTES) throw new Error(`It’s over ${MAX_STL_BYTES / 1024 / 1024} MB.`);
	return file;
}

/** Keep a file in this browser; where that can't be done, for as long as the page is open. */
async function keep(file: File): Promise<string> {
	const id = uid();
	const stl = new Blob([file], { type: 'model/stl' });
	if (!(await savePhoto(id, stl))) {
		holdModel(id, stl);
		toast.show('This browser won’t keep the STL: download your layout before you close Binto.', 'warning');
	}
	return id;
}

export const stlImport = new StlImport();

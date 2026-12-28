<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { binName } from '#lib/export/actions.ts';
	import { downloadBin, printBins } from '#lib/export/print.ts';
	import type { Bin } from '#lib/gridfinity/types.ts';
	import type { ImportedModel } from '#lib/models/types.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { stlImport } from '#lib/state/import-stl.svelte.ts';
	import Card from './Card.svelte';
	import ModelControls from './ModelControls.svelte';

	/** A bin brought in as an STL: it's used as it is, so all there is to do is turn it and print it. */
	let { bin, model }: { bin: Bin; model: ImportedModel } = $props();

	let busy = $state<'print' | 'stl' | null>(null);
	async function run(what: 'print' | 'stl') {
		busy = what;
		try {
			const plain = $state.snapshot(bin);
			if (what === 'print') await printBins([plain], binName(plain), editor.layout.corners);
			else await downloadBin(plain, editor.layout.corners);
		} finally {
			busy = null;
		}
	}
</script>

<Card title={model.name} onrename={(name) => editor.renameImportedBin(bin.id, name)}>
	{#snippet menu()}
		<button disabled={busy !== null} onclick={() => run('stl')}><Icon name="download" />Download STL</button>
		<button onclick={() => editor.duplicateBin(bin.id)}><Icon name="duplicate" />Duplicate bin</button>
		<hr />
		<button class="danger" onclick={() => editor.removeBin(bin.id)}><Icon name="trash" />Delete bin</button>
	{/snippet}

	<ModelControls {model} use="bin" turn={(by) => stlImport.turnBin(bin, by)} />

	<button class="primary" disabled={busy !== null} onclick={() => run('print')}>
		<Icon name="print" />{busy === 'print' ? 'Opening…' : 'Print bin'}
	</button>
</Card>

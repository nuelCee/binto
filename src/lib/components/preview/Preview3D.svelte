<script lang="ts">
	import { Canvas } from '@threlte/core';
	import { PCFShadowMap } from 'three';
	import Icon from '#lib/icons/Icon.svelte';
	import { tip } from '#lib/state/tips.svelte.ts';
	import { editor } from '#lib/state/editor.svelte.ts';
	import { holderEdit } from '#lib/state/holder-edit.svelte.ts';
	import { navigation } from '#lib/state/navigation.svelte.ts';
	import PegboardScene from './PegboardScene.svelte';
	import Scene from './Scene.svelte';

	const drawer = $derived(editor.layout);
	/**
	 * The pegboard being worked on, when it (rather than a drawer) has the focus; or the one a
	 * holder is being shaped on: it's shaped there, on its board, with everything else hung on it.
	 */
	const board = $derived((holderEdit.active ? editor.pegboardById(holderEdit.boardId ?? '') : null) ?? (editor.focus === 'pegboard' ? editor.pegboard : null));
	let reframe = $state(0);
</script>

<div class="preview">
	<!-- PCF with a blur radius gives the soft contact shadows of a studio render. -->
	<Canvas shadows={PCFShadowMap}>
		{#if board}
			<PegboardScene {board} {reframe} selectedHolder={holderEdit.active ? holderEdit.holderId : editor.selectedHolderId} />
		{:else}
			<Scene {reframe} />
		{/if}
	</Canvas>
	<!-- Which drawer or pegboard this is, printed in the corner like a nameplate on the bench. -->
	<div class="nameplate" aria-live="polite">
		{#if holderEdit.active}
			{@const n = holderEdit.mounted.length}
			<span class="name">{holderEdit.holderId ? 'Holder' : 'New holder'}</span>
			<span class="specs">
				<span class="led" aria-hidden="true"></span>
				Preview · {n}
				{n === 1 ? 'piece' : 'pieces'} · {holderEdit.hookCount}
				{holderEdit.hookCount === 1 ? 'hook' : 'hooks'}
			</span>
		{:else if board}
			<span class="name">{board.name}</span>
			<span class="specs">
				<span class="led" aria-hidden="true"></span>
				Preview · IKEA Skådis {board.width / 10} × {board.height / 10} cm
			</span>
		{:else}
			<span class="name">{drawer.name}</span>
			<span class="specs">
				<span class="led" aria-hidden="true"></span>
				Preview · {drawer.drawer.width} × {drawer.drawer.depth} × {drawer.drawer.height} mm
			</span>
		{/if}
	</div>
	<div class="view-keys">
		<!-- How the view is steered: trackpad or mouse, as in Fusion's preferences. -->
		<div class="pointing" role="radiogroup" aria-label="Steer the view with">
			<button
				role="radio"
				aria-checked={navigation.device === 'trackpad'}
				aria-label="Trackpad"
				use:tip={() => ({ title: 'Trackpad', body: 'Swipe to pan, ⇧ swipe to orbit, pinch to zoom.' })}
				onclick={() => navigation.use('trackpad')}
			>
				<Icon name="trackpad" />
			</button>
			<button
				role="radio"
				aria-checked={navigation.device === 'mouse'}
				aria-label="Mouse"
				use:tip={() => ({ title: 'Mouse', body: 'Drag to orbit, right- or middle-drag to pan, scroll to zoom.' })}
				onclick={() => navigation.use('mouse')}
			>
				<Icon name="mouse" />
			</button>
		</div>
		<button class="reframe" onclick={() => reframe++} title="Put the view back where it started">
			<Icon name="frame" />Reframe
		</button>
	</div>
</div>

<style>
	.preview {
		position: absolute;
		inset: 0;
	}
	.nameplate {
		position: absolute;
		z-index: 1;
		top: 18px;
		left: 24px;
		display: grid;
		gap: 4px;
		/* Clear of the keys in the other corner. */
		max-width: calc(100% - 260px);
		pointer-events: none;
		color: var(--stage-ink);
	}
	.view-keys {
		position: absolute;
		z-index: 2;
		top: 18px;
		right: 18px;
		display: flex;
		align-items: center;
		gap: 8px;
	}
	/* Two joined keys, like the canvas toolbar's; the chosen one sits pressed in. */
	.pointing {
		display: flex;
		gap: 1px;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: var(--key-seam);
		overflow: hidden;
		box-shadow: 0 2px 6px rgb(0 0 0 / 0.18);
	}
	.pointing button {
		width: 34px;
		min-height: 32px;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		color: var(--screen-muted);
	}
	.pointing button:hover {
		background: linear-gradient(var(--key-hover-top), var(--key-hover-bottom));
		color: var(--screen-text);
	}
	.pointing button[aria-checked='true'] {
		transform: none;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.25);
		color: var(--accent);
	}
	/* A single key, like the canvas toolbar's. */
	.reframe {
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			0 2px 6px rgb(0 0 0 / 0.18);
		color: var(--screen-text);
		font-size: 13px;
	}
	.reframe:hover:not(:disabled) {
		border-color: var(--key-seam);
		background: linear-gradient(var(--key-hover-top), var(--key-hover-bottom));
	}
	.reframe:active:not(:disabled) {
		transform: none;
		background: var(--key-pressed);
		box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.25);
	}
	.specs {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-family: var(--font-mono);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--stage-muted);
	}
	.led {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
	}
	.name {
		overflow: hidden;
		font-size: 40px;
		font-weight: 300;
		letter-spacing: -0.03em;
		line-height: 1.05;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

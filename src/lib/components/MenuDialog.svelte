<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import type { Snippet } from 'svelte';

	/**
	 * A panel opened from the app menu (About, Privacy): modal, moulded like the toolbar, its
	 * title on the left and a close key on the right. Escape, the close key or a click outside
	 * puts it away.
	 */
	let {
		open = $bindable(false),
		labelledby,
		title,
		children,
		unasked = false
	}: {
		open?: boolean;
		labelledby: string;
		title: Snippet;
		children: Snippet;
		/**
		 * It opens by itself, not from a key someone pressed: focus rests on the panel, not on the
		 * close key, which would otherwise light up as if it had been tabbed to.
		 */
		unasked?: boolean;
	} = $props();

	let dialog: HTMLDialogElement;

	$effect(() => {
		if (open && !dialog.open) dialog.showModal();
		else if (!open && dialog.open) dialog.close();
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	class="menu-dialog"
	aria-labelledby={labelledby}
	onclose={() => (open = false)}
	onclick={(e) => {
		// A click on the backdrop (the dialog itself, outside the panel) closes it.
		if (e.target === dialog) dialog.close();
	}}
>
	<!-- svelte-ignore a11y_autofocus, a11y_no_noninteractive_tabindex -->
	<div class="panel" tabindex={unasked ? -1 : undefined} autofocus={unasked}>
		<header>
			{@render title()}
			<button class="close" onclick={() => dialog.close()} aria-label="Close"><Icon name="close" /></button>
		</header>
		{@render children()}
	</div>
</dialog>

<style>
	.menu-dialog {
		width: min(480px, calc(100vw - 32px));
		max-height: calc(100dvh - 32px);
		padding: 0;
		border: 0;
		background: none;
		color: var(--text);
		overflow: visible;
	}
	.menu-dialog::backdrop {
		background: rgb(0 0 0 / 0.45);
		backdrop-filter: blur(2px);
	}
	.menu-dialog[open] {
		animation: rise 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.98);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.menu-dialog[open] {
			animation: none;
		}
	}
	/* Moulded like the toolbar: a light top edge, a soft drop. */
	.panel:focus {
		outline: none;
	}
	.panel {
		display: grid;
		gap: 16px;
		max-height: calc(100dvh - 32px);
		overflow-y: auto;
		padding: 26px 28px;
		border: 1px solid var(--strip-edge);
		border-radius: var(--radius-panel);
		background: linear-gradient(var(--strip-top), var(--strip-bottom));
		box-shadow:
			inset 0 1px 0 var(--strip-light),
			var(--shadow-float);
	}
	/* The title, with anything after it (the version) and the close key on the right. */
	header {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 14px;
	}
	header > :global(:first-child) {
		margin-right: auto;
	}
	.close {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		padding: 0;
		border: 1px solid var(--key-seam);
		border-radius: 10px;
		background: linear-gradient(var(--key-top), var(--key-bottom));
		box-shadow: inset 0 1px 0 var(--strip-light);
		color: var(--text);
	}
	.close:hover {
		background: linear-gradient(var(--key-hover-top), var(--key-hover-bottom));
	}
	/* What's in the panel: plain text, and the menu's rule between groups. */
	.panel :global(p) {
		margin: 0;
		font-size: 14px;
		line-height: 1.6;
		color: var(--text-muted);
	}
	.panel :global(hr) {
		width: 100%;
		margin: 2px 0;
		border: 0;
		border-top: 1px solid var(--border);
	}
</style>

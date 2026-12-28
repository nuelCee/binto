<script lang="ts">
	import Icon from '#lib/icons/Icon.svelte';
	import { toast } from '#lib/state/toast.svelte.ts';

	/**
	 * Messages, over the canvas just above its toolbar where your eyes already are:
	 * an inverted panel (light on the dark screen, dark on the light one) with a
	 * status lamp. "Can't do that" messages give a small nudge as they arrive.
	 */
</script>

{#if toast.current}
	{#key toast.current.n}
		<div
			class="toast {toast.current.kind}"
			role={toast.current.kind === 'info' ? 'status' : 'alert'}
		>
			<span class="lamp" aria-hidden="true"></span>
			<span class="text">{toast.current.text}</span>
			{#if toast.current.action}
				{@const action = toast.current.action}
				<button class="action" onclick={() => (action.run(), toast.dismiss())}>{action.label}</button>
			{/if}
			<button onclick={() => toast.dismiss()} aria-label="Dismiss"><Icon name="close" /></button>
		</div>
	{/key}
{/if}

<style>
	.toast {
		position: absolute;
		left: 50%;
		bottom: 84px;
		z-index: 6;
		display: flex;
		align-items: center;
		gap: 12px;
		width: max-content;
		max-width: min(520px, calc(100% - 32px));
		padding: 10px 8px 10px 16px;
		border-radius: 14px;
		background: var(--toast);
		color: var(--toast-text);
		box-shadow: var(--shadow-float);
		font-size: 14px;
		font-weight: 500;
		line-height: 1.45;
		transform: translateX(-50%);
		animation: rise 180ms ease-out;
	}
	.toast.warning,
	.toast.error {
		animation:
			rise 180ms ease-out,
			nudge 360ms 180ms ease-in-out;
	}
	/* A signal lamp: orange for news, glowing; red for errors. */
	.lamp {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 8px var(--accent);
	}
	.error .lamp {
		background: var(--danger);
		box-shadow: 0 0 8px var(--danger);
	}
	button {
		flex: none;
		min-height: 28px;
		padding: 0 8px;
		border: 0;
		background: none;
		box-shadow: none;
		color: var(--toast-muted);
	}
	button:hover {
		background: none;
		color: var(--toast-text);
	}
	/* What to do about it: in the message's own ink, underlined like a link. */
	.action {
		color: var(--toast-text);
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
		white-space: nowrap;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translate(-50%, 8px);
		}
	}
	@keyframes nudge {
		25% {
			transform: translate(calc(-50% - 5px), 0);
		}
		50% {
			transform: translate(calc(-50% + 4px), 0);
		}
		75% {
			transform: translate(calc(-50% - 2px), 0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.toast,
		.toast.warning,
		.toast.error {
			animation: none;
		}
	}
</style>

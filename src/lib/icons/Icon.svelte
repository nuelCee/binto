<script lang="ts">
	import { ICONS, type IconName } from './icons';

	/** One of Binto's icons (see icons.ts), in the current text colour. Decorative: label the button instead. */
	let { name, size = 16 }: { name: IconName; size?: number } = $props();
</script>

<svg
	class="icon"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.5"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
>
	<!-- Static markup from icons.ts, never user input. -->
	{@html ICONS[name]}
</svg>

<style>
	.icon {
		flex: none;
		display: block;
	}
	.icon :global(.dot) {
		fill: currentColor;
		stroke: none;
	}
	.icon :global(.fill) {
		fill: currentColor;
		fill-opacity: 0.2;
	}
</style>

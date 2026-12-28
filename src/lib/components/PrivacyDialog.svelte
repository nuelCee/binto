<script lang="ts">
	import MenuDialog from './MenuDialog.svelte';

	/** Privacy, from the app menu: where your things are kept, and what Binto counts (see analytics.ts). */
	let { open = $bindable(false) }: { open?: boolean } = $props();
</script>

<MenuDialog bind:open labelledby="privacy-title">
	{#snippet title()}
		<h2 id="privacy-title">Privacy</h2>
	{/snippet}

	<p>
		Your drawers, pegboards and tool photos stay in this browser. Nothing you make is sent anywhere, except a print you open in
		Bambu Studio: that file is kept for a day so Bambu Studio can fetch it, then deleted.
	</p>
	<p>
		Binto counts anonymous usage, like bins made and prints sent, to learn what to improve. No cookies, no recordings, nothing
		personal.
	</p>
</MenuDialog>

<style>
	h2 {
		margin: 0;
		font-size: 22px;
		font-weight: 500;
		letter-spacing: -0.01em;
	}
</style>

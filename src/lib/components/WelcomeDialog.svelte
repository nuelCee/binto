<script lang="ts">
	import clip from '#lib/assets/welcome.mp4';
	import photo from '#lib/assets/welcome.jpg';
	import { about } from '#lib/state/about.svelte.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';
	import { MediaQuery } from 'svelte/reactivity';
	import MenuDialog from './MenuDialog.svelte';

	/**
	 * A first visit's welcome: what Binto is, and Get started, which begins the guide (`onstart`
	 * lets the canvas bring the drawer up close for it). Closed any other way, there's no guide
	 * for now: it's in the app menu.
	 * Someone who arrives at binto.studio/about reads About first: the welcome waits behind it.
	 */
	let { onstart }: { onstart?: () => void } = $props();
	const open = $derived(onboarding.welcome && !about.open);

	/** Reduced motion: the photo stays still. */
	const still = new MediaQuery('prefers-reduced-motion: reduce');

	/**
	 * The clip, fetched whole and played from memory: Safari only plays a video from a server that
	 * sends it in parts. Until it's here, or if it never is, the photo (its first frame) stands in.
	 */
	let playing = $state<string>();
	$effect(() => {
		if (!open || still.current) return;
		const stop = new AbortController();
		let url: string | undefined;
		fetch(clip, { signal: stop.signal })
			.then((res) => (res.ok ? res.blob() : Promise.reject(new Error(res.statusText))))
			.then((file) => {
				if (!stop.signal.aborted) playing = url = URL.createObjectURL(file);
			})
			.catch(() => {});
		return () => {
			stop.abort();
			playing = undefined;
			if (url) URL.revokeObjectURL(url);
		};
	});
</script>

<MenuDialog bind:open={() => open, (on) => !on && !about.open && onboarding.dismiss()} labelledby="welcome-title" unasked>
	{#snippet title()}
		<h2 id="welcome-title">Welcome to Binto</h2>
	{/snippet}

	<!-- What Binto makes, filmed: a real drawer, and a bin going into its place. Fetched only when the welcome shows. -->
	<div class="art" role="img" aria-label="A hand setting an orange bin into a drawer of printed bins and tools">
		{#if open}
			<video
				src={playing}
				poster={photo}
				autoplay
				loop
				muted
				playsinline
				disablepictureinpicture
			></video>
		{/if}
	</div>
	<p>
		Binto plans the inside of a drawer. Draw bins that fit it exactly, cut pockets in the shape of your tools from a photo, and
		open it all in Bambu Studio, ready to 3D print.
	</p>
	<p>It makes holders for an IKEA Skådis pegboard too.</p>
	<button
		class="primary"
		onclick={() => {
			onboarding.start();
			onstart?.();
		}}
	>
		Get started
	</button>
</MenuDialog>

<style>
	h2 {
		margin: 0;
		font-size: 20px;
		font-weight: 500;
		letter-spacing: -0.01em;
	}
	.art {
		aspect-ratio: 424 / 272;
		border-radius: 12px;
		overflow: hidden;
		background: var(--screen);
	}
	video {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.primary {
		justify-self: start;
		min-height: 40px;
		padding-inline: 20px;
	}
</style>

<script lang="ts">
	// The title, icons, link-preview tags and fonts are in src/app.html, so they're in the
	// static page before any script runs.
	import '../app.css';

	let { children } = $props();
</script>

{@render children()}

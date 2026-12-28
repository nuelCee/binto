import type { PostHog } from 'posthog-js';

/**
 * Anonymous usage counts, so we can see how Binto is used: what gets made (drawers, bins,
 * cutouts, holders), and how far people get (traced a tool, sent a print, saved). Sent to
 * PostHog, only from the website: never while Binto runs on your own machine.
 *
 * Nothing personal goes: no cookies (a random id in this browser's storage tells a returning
 * visitor from a new one), no recordings, no clicks or text captured on their own, only the
 * events named here. PostHog loads after the page is up, so it never slows it.
 */

/** The PostHog project, and where it lives. A project key is public: it can only send events. */
const KEY = 'phc_tYjEazkcefAUHZX6FqmpSbZpchhRutSMfC6eMJrBQUos';
const HOST = 'https://us.i.posthog.com';

type Props = Record<string, string | number | boolean>;

/**
 * Binto's own web addresses, as SHA-256 hashes of the host name. A copy of Binto hosted anywhere
 * else sends nothing: put your own PostHog key and your host's hash here to count its use.
 */
const OWN_HOSTS = [
	'fa10979c948ea5316b22d3ac371a4103412516359dbfa1230e604b7c6acfdcf1',
	'7acb53439725d470efbb9d45be6dbc4206e94dc8d921553c225b563cfe1388b8',
	'40cd925ef39bdbbe43a4c234859e53aacc4e7d7542480c63385f7a39434a4b71'
];

async function ownHost(): Promise<boolean> {
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(location.hostname));
	return OWN_HOSTS.includes(Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''));
}

/** Running locally (dev server, a local preview): nothing is sent. */
const local = () => /^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$/.test(location.hostname);

let client: Promise<PostHog | null> | null = null;

function load(): Promise<PostHog | null> {
	client ??= (async () => {
		if (!KEY || typeof window === 'undefined' || local() || !(await ownHost())) return null;
		const { default: posthog } = await import('posthog-js');
		posthog.init(KEY, {
			api_host: HOST,
			// A random id kept in this browser's storage, never a cookie.
			persistence: 'localStorage',
			person_profiles: 'identified_only',
			// Only the events named in the app: nothing gathered on its own, whatever the project's settings say.
			autocapture: false,
			enable_heatmaps: false,
			capture_heatmaps: false,
			capture_dead_clicks: false,
			capture_performance: false,
			capture_exceptions: false,
			capture_pageview: true,
			capture_pageleave: false,
			disable_session_recording: true,
			disable_surveys: true
		});
		return posthog;
	})().catch(() => null);
	return client;
}

/** Start counting once the page has settled (a visit counts from here). */
export function startAnalytics() {
	if (typeof window === 'undefined') return;
	const go = () => void load();
	if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 4000 });
	else setTimeout(go, 2000);
}

/** Count something someone did. */
export function track(event: string, props?: Props) {
	if (typeof window === 'undefined' || !KEY || local()) return;
	void load().then((posthog) => posthog?.capture(event, props));
}

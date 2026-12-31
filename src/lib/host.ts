/**
 * Binto's own web addresses, as SHA-256 hashes of the host name, so a copy of Binto hosted
 * anywhere else is left alone: it isn't counted, and it isn't sent anywhere.
 */
const HOME = 'https://binto.studio';
const OWN_HOSTS = [
	'fa10979c948ea5316b22d3ac371a4103412516359dbfa1230e604b7c6acfdcf1',
	'7acb53439725d470efbb9d45be6dbc4206e94dc8d921553c225b563cfe1388b8'
];
/** The address Binto first went out on, before binto.studio. */
const FIRST_HOST = '40cd925ef39bdbbe43a4c234859e53aacc4e7d7542480c63385f7a39434a4b71';

async function hostHash(): Promise<string> {
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(location.hostname));
	return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Whether this page is on one of Binto's own addresses. */
export async function ownHost(): Promise<boolean> {
	return OWN_HOSTS.includes(await hostHash());
}

/** Anyone who opens Binto's first address is sent on to binto.studio, so there is one Binto to find. */
export async function leaveFirstHost() {
	if (typeof window === 'undefined') return;
	if ((await hostHash().catch(() => '')) !== FIRST_HOST) return;
	location.replace(HOME + location.pathname + location.search + location.hash);
}

import type { Handle } from '@sveltejs/kit/hooks';
import { ABOUT, HOME } from '#lib/head.ts';

/**
 * The page renders in the browser only, so what a search or a link preview reads is the static
 * page (src/app.html), which names Binto's front page. binto.studio/about is the same app with
 * the About window open: its static page gets its own title, description and address here, when
 * the site is built.
 */
export const handle: Handle = ({ event, resolve }) => {
	if (event.url.pathname.replace(/\/$/, '') !== '/about') return resolve(event);
	return resolve(event, {
		transformPageChunk: ({ html }) =>
			html
				.replace(`<title>${HOME.title}</title>`, `<title>${ABOUT.title}</title>`)
				.replaceAll(`content="${HOME.title}"`, `content="${ABOUT.title}"`)
				.replaceAll(`content="${HOME.description}"`, `content="${ABOUT.description}"`)
				.replace(`rel="canonical" href="${HOME.url}"`, `rel="canonical" href="${ABOUT.url}"`)
				.replace(`property="og:url" content="${HOME.url}"`, `property="og:url" content="${ABOUT.url}"`)
	});
};

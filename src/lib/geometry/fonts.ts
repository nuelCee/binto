import { parse, type Font } from 'opentype.js';
import mainFontUrl from './fonts/Geist-SemiBold.ttf?url';
import fallbackFontUrl from './fonts/NotoSans-SemiBold.ttf?url';

/**
 * Label fonts, for the workers that engrave bins' names: Geist, the app's own, with Noto Sans for
 * what it lacks (Greek, symbols). A font that won't load is left out; with none, names are too.
 */
export const loadLabelFonts = (): Promise<Font[]> =>
	Promise.all(
		[mainFontUrl, fallbackFontUrl].map((url) =>
			fetch(url)
				.then((r) => r.arrayBuffer())
				.then(parse)
				.catch(() => null)
		)
	).then((list) => list.filter((f) => f !== null));

/**
 * The Binto wordmark as stroke paths (WORDMARK_VIEWBOX): one thick line with round ends,
 * drawn like a toolpath, and the signal dot on the i (WORDMARK_DOT). The letters are one
 * path, so translucent engraving ink doesn't darken where strokes overlap (the b's stem and
 * bowl, the n's stem and arch). They're spaced for even space to the eye, not equal gaps: the
 * round b and o and the open-sided t sit closer than the straight i and n.
 */
export const WORDMARK =
	'M14 10V71M14 71a30 30 0 1 0 60 0a30 30 0 1 0-60 0M105 41V101M142 41V101M142 71A30 30 0 0 1 202 71V101' +
	'M241 14V83A18 18 0 0 0 259 101H265M225 41H263M287 71a30 30 0 1 0 60 0a30 30 0 1 0-60 0';

export const WORDMARK_VIEWBOX = '0 0 361 112';

/** The signal dot on the i. */
export const WORDMARK_DOT = { cx: 105, cy: 12, r: 10 };

/** Just the b, for a narrow space (viewBox 0 0 118 112 keeps the dot). */
export const WORDMARK_B = 'M14 10V71M14 71a30 30 0 1 0 60 0a30 30 0 1 0-60 0';

/** What sets how wide text is: copied onto the hidden copy that measures it. */
const FONT = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariantNumeric', 'fontFeatureSettings', 'letterSpacing', 'wordSpacing'] as const;

/**
 * Sizes a text input to what's typed in it, like the label it replaces, instead of a fixed
 * width: it grows and shrinks as you type, up to its CSS `max-width` (then it scrolls as
 * usual). An attachment: `<input {@attach hugText} />`.
 * Measured with a hidden copy of the text in the input's font (a canvas can't follow
 * settings like tabular numbers).
 */
export function hugText(input: HTMLInputElement) {
	const copy = document.createElement('span');
	copy.setAttribute('aria-hidden', 'true');
	Object.assign(copy.style, { position: 'fixed', top: '0', left: '0', visibility: 'hidden', whiteSpace: 'pre', pointerEvents: 'none' });
	document.body.append(copy);
	const size = () => {
		const style = getComputedStyle(input);
		for (const p of FONT) copy.style[p] = style[p];
		copy.textContent = input.value || input.placeholder || ' ';
		const sides = ['Left', 'Right'] as const;
		const frame =
			style.boxSizing === 'border-box'
				? sides.reduce((sum, s) => sum + parseFloat(style[`padding${s}`]) + parseFloat(style[`border${s}Width`]), 0)
				: 0;
		// A couple of px more, so the caret at the end has room and nothing scrolls.
		input.style.width = `${Math.ceil(copy.getBoundingClientRect().width + frame + 2)}px`;
	};
	size();
	// The font may still be loading when the input appears.
	document.fonts?.ready.then(size);
	input.addEventListener('input', size);
	return () => {
		input.removeEventListener('input', size);
		copy.remove();
	};
}

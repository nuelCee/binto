export type ToastKind = 'info' | 'warning' | 'error';

/** Something to do about a message, as a button beside it: "Download instead". */
export interface ToastAction {
	label: string;
	run: () => void;
}

/** A single transient message, shown over the canvas just above its toolbar. */
class Toast {
	current = $state<{ text: string; kind: ToastKind; n: number; action?: ToastAction } | null>(null);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#n = 0;

	show(text: string, kind: ToastKind = 'info', ms = 7000, action?: ToastAction) {
		clearTimeout(this.#timer);
		// A new number each time, so the same message again still catches the eye.
		this.current = { text, kind, n: ++this.#n, action };
		this.#timer = setTimeout(() => (this.current = null), ms);
	}

	dismiss() {
		clearTimeout(this.#timer);
		this.current = null;
	}
}

export const toast = new Toast();

import { MediaQuery } from 'svelte/reactivity';

/** The system's dark mode, for things CSS can't reach (the 3D scene's colours). */
export const darkMode = new MediaQuery('(prefers-color-scheme: dark)', false);

import type { InjectionKey, Ref } from 'vue';

/**
 * How far the board is zoomed, for what a part shows on itself to stay
 * readable when zoomed out: a pin's trouble and its tag.
 */
export const ZOOM: InjectionKey<Ref<number>> = Symbol('zoom');

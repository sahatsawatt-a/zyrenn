import { useLocalStorage } from '@vueuse/core';

/**
 * Whether parts pushed past what they survive break on the bench, as real
 * ones do -- an LED burnt out, a pin dead, kept until each is replaced -- or
 * are only warned about: on unless whoever is looking turns it off, which
 * this browser remembers.
 */
export const partsBreak = useLocalStorage('circuits.parts-break', true);

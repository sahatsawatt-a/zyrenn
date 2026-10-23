import { shallowRef } from 'vue';
import type { SymbolDef } from '@/features/boards/circuit/symbols';

// The pictures of parts drawn as they look, decoded once for the canvas by
// part and value (a resistor's bands change with its value). `artTick` moves
// on as each finishes decoding, so whatever draws one draws it again.

const images = new Map<string, HTMLImageElement>();

export const artTick = shallowRef(0);

/** The SVG a part is drawn from, as an address an <img> or Konva can load. */
export const artUrl = (symbol: SymbolDef, value: string): string =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(symbol.art!(value))}`;

/** The part's picture, once it has decoded; undefined until then. */
export const artImage = (
    symbol: SymbolDef,
    value: string,
): HTMLImageElement | undefined => {
    if (!symbol.art || typeof window === 'undefined') {
        return undefined;
    }

    const key = `${symbol.id}|${value}`;
    let image = images.get(key);

    if (!image) {
        image = new window.Image();
        image.onload = () => artTick.value++;
        image.src = artUrl(symbol, value);
        images.set(key, image);
    }

    return image.complete && image.naturalWidth ? image : undefined;
};

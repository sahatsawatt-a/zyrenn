import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { PIN_TEXT_SIZE } from '@/features/boards/circuit/symbols';
import { artOf } from './edits';

const escaped = (text: string) =>
    text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A symbol drawn on its own, as an SVG, for the 2D store: a breadboard part
 * as it looks (its drawing, for its usual value); any other as the board
 * draws it -- its lines, a chip's pin names -- with a dot on each pin.
 */
export const symbolPicture = (
    symbol: SymbolDef,
    value = symbol.value ?? '',
): string => {
    const { width, height } = symbol;
    const pad = 8;
    const box = `${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`;

    if (symbol.real && symbol.art) {
        return artOf(symbol, value)
            .replace(
                /viewBox="[^"]*"/,
                `viewBox="${box}" preserveAspectRatio="xMidYMid meet"`,
            )
            .replace(/ width="[^"]*" height="[^"]*"/, '');
    }

    const words = (symbol.texts ?? [])
        .map(
            (text) =>
                `<text x="${text.x}" y="${text.y}" font-size="${PIN_TEXT_SIZE}" text-anchor="${text.align === 'right' ? 'end' : 'start'}" dominant-baseline="middle" fill="currentColor">${escaped(text.text)}</text>`,
        )
        .join('');
    const pins = symbol.pins
        .map(
            (pin) =>
                `<circle cx="${pin.x}" cy="${pin.y}" r="3" fill="#2563eb"/>`,
        )
        .join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="xMidYMid meet" font-family="Arial, sans-serif"><path d="${symbol.path}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${symbol.mark ? `<path d="${symbol.mark}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : ''}${words}${pins}</svg>`;
};

// The words beside a symbol: its designator and value, placed the right way
// up, a module's pin names inside it, and what a new one says.
import type { Item } from '@/features/boards/model/items';
import { onBoard, quarters, symbolBox, turnSide } from './symbolGeometry';
import { PIN_TEXT_SIZE, isSymbol, symbolOf } from './symbolLibrary';
import type { LabelPlace, SymbolDef } from './symbolLibrary';

/** Names and values are set this big, in board units, with lines this far apart. */
export const LABEL_SIZE = 13;
export const LABEL_LINE = 16;

/**
 * What is written beside a symbol: its designator on the first line and its
 * value after it. A ground, a rail or a terminal has one name, the net's.
 */
export const wordsOf = (
    item: Pick<Item, 'symbol' | 'text'>,
): { name: string; value: string } => {
    const [first = '', ...rest] = item.text.split('\n');

    return symbolOf(item.symbol)?.prefix
        ? { name: first.trim(), value: rest.join(' ').trim() }
        : { name: item.text.replace(/\s+/g, ' ').trim(), value: '' };
};

export const withWords = (name: string, value: string): string =>
    value.trim() ? `${name.trim()}\n${value.trim()}` : name.trim();

export type SymbolLabel = {
    text: string;
    x: number;
    y: number;
    align: 'left' | 'center' | 'right';
    baseline: 'top' | 'middle' | 'bottom';
    // The designator, set a little heavier than the value under it
    name: boolean;
    // Smaller than a name or a value: a module's pin names
    size?: number;
    // Something worked out about the part, not written on it: its current
    note?: boolean;
};

/**
 * A symbol's words, placed on the board beside it and always the right way
 * up: over and under a part lying flat, to one side of a part stood on end,
 * on whichever side has no pin for a wire to run through them.
 */
export const symbolLabels = (
    item: Item,
    // Lines to add under its own: what was worked out about it
    notes: string[] = [],
): SymbolLabel[] => {
    const symbol = symbolOf(item.symbol);

    if (!symbol || symbol.labels === 'none') {
        return [];
    }

    const { name, value } = wordsOf(item);
    const lines = [
        { text: name, name: true },
        { text: value, name: false },
        ...notes.map((text) => ({ text, name: false, note: true })),
    ].filter((line) => line.text);

    if (!lines.length) {
        return [];
    }

    const box = symbolBox(item);
    const inset =
        symbol.inset *
        Math.min(item.width / symbol.width, item.height / symbol.height);
    const gap = 4;
    const across = box.x + box.width / 2;
    const down = box.y + box.height / 2;
    const upright = quarters(item.rotation) % 2 === 1;

    const where: LabelPlace =
        symbol.labels === 'split'
            ? upright
                ? 'right'
                : 'split'
            : turnSide(symbol.labels, item.rotation);

    // Its name over it, and the rest under it
    if (where === 'split' && lines.length >= 2) {
        return [
            {
                ...lines[0],
                x: across,
                y: box.y + inset - gap,
                align: 'center',
                baseline: 'bottom',
            },
            ...lines.slice(1).map((line, index): SymbolLabel => ({
                ...line,
                x: across,
                y: box.y + box.height - inset + gap + index * LABEL_LINE,
                align: 'center',
                baseline: 'top',
            })),
        ];
    }

    if (where === 'top' || where === 'split') {
        return lines.map((line, index) => ({
            ...line,
            x: across,
            y: box.y + inset - gap - (lines.length - 1 - index) * LABEL_LINE,
            align: 'center',
            baseline: 'bottom',
        }));
    }

    if (where === 'bottom') {
        return lines.map((line, index) => ({
            ...line,
            x: across,
            y: box.y + box.height - inset + gap + index * LABEL_LINE,
            align: 'center',
            baseline: 'top',
        }));
    }

    return lines.map((line, index) => ({
        ...line,
        x:
            where === 'right'
                ? box.x + box.width - inset + gap + 2
                : box.x + inset - gap - 2,
        y: down + (index - (lines.length - 1) / 2) * LABEL_LINE,
        align: where === 'right' ? 'left' : 'right',
        baseline: 'middle',
    }));
};

/**
 * A module's pin names, where they are on the board: inside the box, each by
 * its pin, and the right way up when the module is turned round.
 */
export const pinTexts = (item: Item): SymbolLabel[] => {
    const symbol = symbolOf(item.symbol);

    if (!symbol?.texts) {
        return [];
    }

    const across = item.width / symbol.width;
    const down = item.height / symbol.height;
    const turns = quarters(item.rotation);

    return symbol.texts.map((text) => ({
        text: text.text,
        ...onBoard(item, text.x * across, text.y * down),
        align:
            turns % 2 === 1
                ? 'center'
                : (turns === 2) === (text.align === 'left')
                  ? 'right'
                  : 'left',
        baseline: 'middle',
        name: false,
        size: PIN_TEXT_SIZE,
    }));
};

/** How wide a label comes out, near enough to keep parts out of its way. */
export const labelWidth = (text: string) => text.length * LABEL_SIZE * 0.6;

/** The box a label covers on the board. */
export const labelBounds = (label: SymbolLabel) => {
    const width = labelWidth(label.text);

    return {
        x:
            label.align === 'left'
                ? label.x
                : label.align === 'right'
                  ? label.x - width
                  : label.x - width / 2,
        y:
            label.baseline === 'top'
                ? label.y
                : label.baseline === 'bottom'
                  ? label.y - LABEL_LINE
                  : label.y - LABEL_LINE / 2,
        width,
        height: LABEL_LINE,
    };
};

/** The next designator free on a board: R3 where R1 and R2 are taken. */
export const nextDesignator = (
    items: Pick<Item, 'kind' | 'symbol' | 'text'>[],
    prefix: string,
): string => {
    let highest = 0;

    for (const item of items) {
        if (!isSymbol(item)) {
            continue;
        }

        const number = wordsOf(item).name.match(
            new RegExp(`^${prefix}(\\d+)$`, 'i'),
        );

        if (number) {
            highest = Math.max(highest, Number(number[1]));
        }
    }

    return `${prefix}${highest + 1}`;
};

/** The first of these names nothing on the board goes by yet. */
const unused = (
    items: Pick<Item, 'kind' | 'symbol' | 'text'>[],
    names: string[],
): string | undefined => {
    const taken = new Set(
        items.filter(isSymbol).map((item) => wordsOf(item).name.toUpperCase()),
    );

    return names.find((name) => !taken.has(name));
};

/** What a new symbol says before anything is typed on it. */
export const firstWords = (
    symbol: SymbolDef,
    items: Pick<Item, 'kind' | 'symbol' | 'text'>[],
): string => {
    if (symbol.prefix) {
        // A module says which board or sensor it is, as its value
        return withWords(
            nextDesignator(items, symbol.prefix),
            symbol.module ? symbol.hint : (symbol.value ?? ''),
        );
    }

    switch (symbol.role) {
        case 'ground':
        case 'junction':
            return '';
        // The inputs of a logic circuit are A, B, C..., its outputs Y, Z...
        case 'input':
            return (
                unused(items, 'ABCDEFGHIJKLMNOP'.split('')) ??
                nextDesignator(items, 'IN')
            );
        case 'output':
            return (
                unused(items, 'YZWXQRST'.split('')) ??
                nextDesignator(items, 'OUT')
            );
        default:
            return symbol.hint;
    }
};

/**
 * A value as it is written on a drawing. A bare number on a part that has a
 * unit is that many of it -- "10k" on a resistor is 10 kΩ, "4k7" is 4.7 kΩ,
 * "100n" on a capacitor 100 nF -- and anything else is left as it was typed.
 */
export const writtenValue = (symbol: SymbolDef, value: string): string => {
    const typed = value.trim();

    if (!symbol.unit || !typed) {
        return typed;
    }

    // The unit may be typed as well, in either case: "9V", "100nF"
    const unit = symbol.unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const split = typed.match(/^(\d+)([pnuµmkMGR])(\d+)$/);
    const plain = typed.match(
        new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*([pnuµmkMG]?)(?:${unit})?$`, 'i'),
    );
    const number = split ? `${split[1]}.${split[3]}` : plain?.[1];
    const scale = split ? split[2] : plain?.[2];

    if (number === undefined || scale === undefined) {
        return typed;
    }

    return `${number} ${scale === 'u' ? 'µ' : scale === 'R' ? '' : scale}${symbol.unit}`;
};

/**
 * Whether a part's value is chosen from its list, fixed as it comes, or
 * typed: a part drawn as it looks is never typed into, a drawn one is.
 */
export const valueKind = (
    symbol: SymbolDef,
): 'chosen' | 'fixed' | 'typed' | null =>
    !symbol.prefix
        ? null
        : symbol.real
          ? symbol.choices?.length
              ? 'chosen'
              : symbol.value
                ? 'fixed'
                : null
          : 'typed';

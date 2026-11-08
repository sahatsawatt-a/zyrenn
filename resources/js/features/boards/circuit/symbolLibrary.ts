// What each symbol a circuit is drawn with is: its drawing, its pins and the
// names it goes by. One list (symbols.json) is read by the canvas, by the
// drawing a note makes from text, and by the server (App\Support\Board\
// Symbols), so a part is the same part everywhere; boards and chips are made
// up from their lists of pins.
import type { Item, Side } from '@/features/boards/model/items';
import { BREADBOARD_PARTS } from '@/features/circuits/catalogue';
import library from './symbols.json';

/** Where a symbol's name and value are written, as it is drawn unturned. */
export type LabelPlace = 'split' | 'top' | 'right' | 'bottom' | 'left' | 'none';

export type PinDef = {
    name: string;
    x: number;
    y: number;
    // The way a wire leaves it; a junction's one pin has none, and is left
    // by whichever way the wire is going
    side: Side | null;
    aliases?: string[];
};

export type SymbolDef = {
    id: string;
    label: string;
    group: string;
    // The letters its designator starts with: R for R1. None for a ground, a
    // rail or a terminal, whose words are the name of the net they are on
    prefix: string;
    prefixes?: string[];
    aliases: string[];
    role?:
        | 'ground'
        | 'power'
        | 'terminal'
        | 'label'
        | 'junction'
        // The ends of a logic circuit: set by hand, ticking, or lit by it
        | 'input'
        | 'clock'
        | 'output'
        // Holes joined in strips: the wiring of a circuit, not a part of it
        | 'breadboard';
    // What it does when the board is run (circuit/logic.ts): a gate works
    // its output out from its inputs, an input is whatever it was set to
    logic?: string;
    // The part of it filled in while it is on: an input's box, a lamp
    lit?: string;
    // The parts lit one by one: a display's segments, by the pin that lights each
    segments?: Record<string, string>;
    // Drawn one way while it is off and another while on: a switch's knob
    states?: { off: string; on: string };
    // A board or a chip: a box with a named pin down each side, made from a
    // list of the names rather than drawn by hand
    module?: boolean;
    // Words that are part of the drawing: a module's pin names
    texts?: { text: string; x: number; y: number; align: 'left' | 'right' }[];
    // Stood upright with its + on top when a circuit is laid out from text
    source?: boolean;
    // What a bare number is a number of: "10k" on a resistor is 10 kΩ
    unit?: string;
    hint: string;
    width: number;
    height: number;
    // How far inside its box the drawing stops, on the side its words are on
    inset: number;
    labels: LabelPlace;
    path: string;
    // Letters inside it -- a motor's M, a meter's V -- drawn the right way
    // up however the part is turned, about the middle of its box
    mark?: string;
    // The parts drawn solid: an arrowhead, a junction's dot
    fill?: string;
    pins: PinDef[];
    // A part drawn as it looks (features/circuits/parts.ts), for wiring by hand:
    // a picture of it from its value, filling its box, in place of `path`
    real?: boolean;
    art?: (value: string) => string;
    // Its colour at a glance: what it is filled with in a list's small picture
    tint?: string;
    // Pins joined inside it: a breadboard's strips, a board's grounds
    buses?: string[][];
    // What a new one says it is: 220 on a resistor, red on an LED
    value?: string;
    // The values a part drawn as it looks comes in, chosen from rather than
    // typed: a resistor's kit values, an LED's colours. One with a value and
    // none to choose keeps the one it comes with: a 9 V battery's
    choices?: string[];
    // How it is worked out when the board is run (features/circuits/simulate.ts)
    sim?:
        | 'resistor'
        | 'led'
        | 'lamp'
        | 'motor'
        | 'battery'
        | 'button'
        | 'switch'
        | 'driver'
        | 'servo'
        | 'pir'
        | 'ldr'
        | 'ultrasonic'
        | 'dht'
        | 'soil'
        | 'relay'
        | 'irline'
        | 'pot'
        | 'npn'
        | 'diode'
        | 'capacitor'
        | 'arduino'
        | 'ac'
        | 'inductor';
};

/** Pins sit on this grid, so wires between parts lined up on it run straight. */
export const GRID: number = library.grid;

// ------------------------------------------------------------------ Modules

/** A board or a chip as the library lists it: its pins by name, by side. */
type ModuleSpec = {
    id: string;
    label: string;
    group?: string;
    logic?: string;
    prefix: string;
    aliases: string[];
    hint: string;
    left: string[];
    right: string[];
};

/** Pin names inside a module are set this big, in board units. */
export const PIN_TEXT_SIZE = 10;

/** Other names a pin answers to: GPIO4 is also D4, IO4, GP4 and 4. */
const alsoCalled = (name: string): string[] => {
    const numbered = name.match(/^(?:GPIO|GP|IO|D)(\d+)$/i);

    return numbered
        ? ['gpio', 'gp', 'io', 'd', '']
              .map((letters) => `${letters}${numbered[1]}`)
              .filter((other) => other !== name.toLowerCase())
        : [];
};

/**
 * The drawing of a module: a box as tall as its longer side needs, a lead
 * for every pin 20 apart down each side, and each pin's name inside by it.
 * The server draws up the same box (App\Support\Board\Symbols::module).
 */
const moduleDef = (spec: ModuleSpec): SymbolDef => {
    const grid = library.grid;
    const rows = Math.max(spec.left.length, spec.right.length, 1);
    const longest = (names: string[]) =>
        Math.max(0, ...names.map((name) => name.length));
    const body =
        Math.ceil(
            Math.max(
                80,
                (longest(spec.left) + longest(spec.right)) * 6.2 + 28,
            ) / grid,
        ) * grid;
    const from = spec.left.length ? grid : 0;
    const to = from + body;
    const width = to + (spec.right.length ? grid : 0);
    const height = (rows + 1) * grid;
    const row = (index: number) => (index + 1) * grid;

    return {
        id: spec.id,
        label: spec.label,
        group: spec.group ?? 'IoT modules',
        logic: spec.logic,
        prefix: spec.prefix,
        aliases: spec.aliases,
        hint: spec.hint,
        module: true,
        width,
        height,
        inset: 0,
        labels: 'top',
        path: [
            `M${from},0 H${to} V${height} H${from} Z`,
            ...spec.left.map((_, index) => `M0,${row(index)} H${from}`),
            ...spec.right.map((_, index) => `M${to},${row(index)} H${width}`),
        ].join(' '),
        texts: [
            ...spec.left.map((text, index) => ({
                text,
                x: from + 5,
                y: row(index),
                align: 'left' as const,
            })),
            ...spec.right.map((text, index) => ({
                text,
                x: to - 5,
                y: row(index),
                align: 'right' as const,
            })),
        ],
        pins: [
            ...spec.left.map((name, index) => ({
                name,
                x: 0,
                y: row(index),
                side: 'left' as const,
                aliases: alsoCalled(name),
            })),
            ...spec.right.map((name, index) => ({
                name,
                x: width,
                y: row(index),
                side: 'right' as const,
                aliases: alsoCalled(name),
            })),
        ],
    };
};

/** The symbols drawn by hand, and the modules made from their pin lists. */
const DRAWN = library.symbols as unknown as SymbolDef[];

export const SYMBOLS: SymbolDef[] = [
    ...DRAWN,
    ...(library.modules as ModuleSpec[]).map(moduleDef),
    ...BREADBOARD_PARTS,
];

const byId = new Map(SYMBOLS.map((symbol) => [symbol.id, symbol]));

/** A pin's name as a module keeps it: letters, digits, "_", "+" and "-". */
const pinName = (name: string) =>
    name
        .trim()
        .replace(/[^A-Za-z0-9_+-]+/g, '_')
        .slice(0, 12);

/**
 * The id of a chip with pins of your own: "chip:VCC,GND|OUT" has VCC and GND
 * down its left and OUT on its right. The id is all there is to it, so an
 * item that names one carries its own pins wherever it goes.
 */
export const chipId = (left: string[], right: string[] = []): string => {
    const seen = new Set<string>();
    // One pin of each name, whichever side it is first met on
    const tidy = (names: string[]) => {
        const kept: string[] = [];

        for (const name of names.map(pinName)) {
            if (name && !seen.has(name.toLowerCase()) && kept.length < 40) {
                seen.add(name.toLowerCase());
                kept.push(name);
            }
        }

        return kept;
    };
    const sides = [tidy(left), tidy(right)];

    return `chip:${sides[0].join(',')}${sides[1].length ? `|${sides[1].join(',')}` : ''}`;
};

/** A module's pins as they are typed: "VCC, GND | OUT". */
export const pinList = (symbol: SymbolDef): string => {
    const names = (side: Side) =>
        symbol.pins
            .filter((pin) => pin.side === side)
            .map((pin) => pin.name)
            .join(', ');

    return names('right')
        ? `${names('left')} | ${names('right')}`
        : names('left');
};

/** The chip those typed pins make: its id, for an item to name. */
export const chipFrom = (typed: string): string => {
    const [left = '', right = ''] = typed.split('|');
    const names = (side: string) => side.split(/[,\s]+/).filter(Boolean);

    return chipId(names(left), names(right));
};

// Chips of one's own are drawn up as they are met, and kept
const chips = new Map<string, SymbolDef>();

export const symbolOf = (
    id: string | null | undefined,
): SymbolDef | undefined => {
    const known = byId.get(id ?? '');

    if (known || !id?.startsWith('chip:')) {
        return known;
    }

    let chip = chips.get(id);

    if (!chip) {
        const [left = '', right = ''] = id.slice(5).split('|');
        const names = (side: string) => side.split(',').filter(Boolean);

        chip = moduleDef({
            id,
            label: 'Chip',
            prefix: 'U',
            aliases: [],
            hint: 'IC',
            left: names(left),
            right: names(right),
        });

        if (chips.size > 500) {
            chips.clear();
        }

        chips.set(id, chip);
    }

    return chip;
};

/** The library as the shape flyout lists it. */
export const SYMBOL_GROUPS = [...new Set(SYMBOLS.map((symbol) => symbol.group))]
    .map((name) => ({
        name,
        symbols: SYMBOLS.filter((symbol) => symbol.group === name),
    }))
    .filter((group) => group.symbols.length);

/** A symbol by what it is called: its id, or another name it goes by. */
export const findSymbol = (word: string): SymbolDef | undefined => {
    const name = word.trim().toLowerCase();
    const id = name.replace(/[\s-]+/g, '_');

    return (
        byId.get(id) ??
        SYMBOLS.find(
            (symbol) =>
                symbol.aliases.includes(name) ||
                symbol.label.toLowerCase() === name,
        )
    );
};

/** What a designator stands for, by its letters: R7 a resistor, SW1 a switch. */
export const symbolForDesignator = (name: string): SymbolDef | undefined => {
    const letters = name.match(/^[A-Za-z]+/)?.[0].toUpperCase();

    if (!letters) {
        return undefined;
    }

    // The hand-drawn parts first: S1 is a switch before it is a sensor
    return (
        DRAWN.find((symbol) => symbol.prefix === letters) ??
        DRAWN.find((symbol) => symbol.prefixes?.includes(letters)) ??
        SYMBOLS.find((symbol) => symbol.prefix === letters)
    );
};

export const isSymbol = (item: Pick<Item, 'kind'>): boolean =>
    item.kind === 'symbol';

/** A pin by its name on a drawing, or any other it answers to: 1, a, anode. */
export const pinNamed = (
    symbol: SymbolDef,
    name: string,
): PinDef | undefined => {
    const wanted = name.toLowerCase();

    return (
        symbol.pins.find((pin) => pin.name.toLowerCase() === wanted) ??
        symbol.pins.find((pin) => pin.aliases?.includes(wanted))
    );
};

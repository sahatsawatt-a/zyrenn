// Parts drawn as they look, for building a circuit on a breadboard: the
// breadboard itself, an Arduino Uno, battery packs, and the parts that go in
// its holes. Each is a symbol like any other on a board -- its pins joined by
// wires, read into a circuit, worked out -- with a picture of the real thing
// in place of the line drawing, its pins on a 0.1-inch pitch (20 board
// units) so a leg put on a hole is in it.
//
// A breadboard joins its holes in strips of five and along its rails; a part
// joins pins inside it too (an Uno's grounds, a button's legs). Both are
// `buses`. Where a part's leg sits on a hole is worked out from where they
// are (circuit/netlist.ts).
import type { PinDef, SymbolDef } from '@/features/boards/circuit/symbols';
import { bandsOf, ohmsOf } from './bands';

/** 0.1 inch, the pitch of a breadboard's holes and a part's legs. */
export const PITCH = 20;

/** Board units in a millimetre, at that pitch. */
const MM = PITCH / 2.54;

const svg = (width: number, height: number, body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, sans-serif">${body}</svg>`;

/**
 * A pin, and which way a wire leaves it: a jumper is routed like any line on
 * the board -- round what is in its way, apart from the lines beside it --
 * and starts out from the pin this way.
 */
const pin = (
    name: string,
    x: number,
    y: number,
    side: PinDef['side'],
    aliases?: string[],
): PinDef => ({
    name,
    x,
    y,
    side,
    ...(aliases ? { aliases } : {}),
});

type Part = Omit<SymbolDef, 'group' | 'inset' | 'path' | 'real'> &
    Partial<Pick<SymbolDef, 'inset' | 'path'>>;

const part = (spec: Part): SymbolDef => ({
    group: 'Breadboard',
    inset: 0,
    path: '',
    real: true,
    ...spec,
});

// ---------------------------------------------------------------- Breadboard

/**
 * A breadboard of so many columns: two rails along each edge, and between
 * them rows a to e and f to j, each column's five holes joined, with the
 * trench down the middle where a chip sits astride.
 */
const breadboard = (id: string, label: string, columns: number): SymbolDef => {
    const width = (columns + 3) * PITCH;
    const height = 400;
    const x = (column: number) => PITCH * column + PITCH;
    const TOP = ['a', 'b', 'c', 'd', 'e'];
    const BOTTOM = ['f', 'g', 'h', 'i', 'j'];
    const rowY = (row: string) =>
        TOP.includes(row)
            ? 100 + TOP.indexOf(row) * PITCH
            : 220 + BOTTOM.indexOf(row) * PITCH;
    const RAILS = [
        { name: 'tp', y: 20 },
        { name: 'tn', y: 40 },
        { name: 'bn', y: 360 },
        { name: 'bp', y: 380 },
    ];
    // Rail holes come in fives, a gap after each
    const onRail = (column: number) => column % 6 !== 0;
    const pins: PinDef[] = [];
    const buses: string[][] = [];

    for (let column = 1; column <= columns; column++) {
        for (const rows of [TOP, BOTTOM]) {
            buses.push(rows.map((row) => `${row}${column}`));

            for (const row of rows) {
                pins.push(
                    pin(
                        `${row}${column}`,
                        x(column),
                        rowY(row),
                        // A hole is left towards wherever its wire goes
                        null,
                    ),
                );
            }
        }
    }

    for (const rail of RAILS) {
        const names: string[] = [];

        for (let column = 1; column <= columns; column++) {
            if (onRail(column)) {
                names.push(`${rail.name}${column}`);
                pins.push(
                    pin(`${rail.name}${column}`, x(column), rail.y, null),
                );
            }
        }

        buses.push(names);
    }

    const hole = (hx: number, hy: number) =>
        `<rect x="${hx - 3.5}" y="${hy - 3.5}" width="7" height="7" rx="1" fill="#3f3f46"/>`;
    const numbers = Array.from({ length: columns }, (_, at) => at + 1)
        .filter((column) => column === 1 || column % 5 === 0)
        .map(
            (column) =>
                `<text x="${x(column)}" y="84" font-size="9" fill="#9ca3af" text-anchor="middle">${column}</text><text x="${x(column)}" y="324" font-size="9" fill="#9ca3af" text-anchor="middle">${column}</text>`,
        )
        .join('');
    const letters = [...TOP, ...BOTTOM]
        .map(
            (row) =>
                `<text x="20" y="${rowY(row) + 3}" font-size="9" fill="#9ca3af" text-anchor="middle">${row}</text><text x="${width - 20}" y="${rowY(row) + 3}" font-size="9" fill="#9ca3af" text-anchor="middle">${row}</text>`,
        )
        .join('');
    const stripe = (sy: number, colour: string) =>
        `<line x1="${x(1) - 8}" y1="${sy}" x2="${x(columns) + 8}" y2="${sy}" stroke="${colour}" stroke-width="2"/>`;
    const sign = (sy: number, text: string, colour: string) =>
        `<text x="20" y="${sy + 4}" font-size="12" font-weight="700" fill="${colour}" text-anchor="middle">${text}</text><text x="${width - 20}" y="${sy + 4}" font-size="12" font-weight="700" fill="${colour}" text-anchor="middle">${text}</text>`;

    const art = svg(
        width,
        height,
        [
            `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="8" fill="#f4f3ee" stroke="#d6d3c4" stroke-width="2"/>`,
            `<rect x="${x(1) - 10}" y="192" width="${x(columns) - x(1) + 20}" height="16" rx="3" fill="#e5e3d8"/>`,
            stripe(8, '#dc2626'),
            stripe(52, '#2563eb'),
            stripe(348, '#2563eb'),
            stripe(392, '#dc2626'),
            sign(20, '+', '#dc2626'),
            sign(40, '−', '#2563eb'),
            sign(360, '−', '#2563eb'),
            sign(380, '+', '#dc2626'),
            numbers,
            letters,
            ...pins.map((each) => hole(each.x, each.y)),
        ].join(''),
    );

    return part({
        id,
        label,
        prefix: '',
        role: 'breadboard',
        aliases: id === 'bb_half' ? ['breadboard'] : [],
        hint: label,
        width,
        height,
        labels: 'none',
        pins,
        buses,
        art: () => art,
    });
};

// --------------------------------------------------------------- Arduino Uno

// The Uno drawn from Arduino's own board file, its USB socket at the left;
// in board units, 60 in from the left so the socket that overhangs the board
// fits in the box. Its headers then sit on the 0.1-inch pitch, all but the
// one from D8 to SCL, which is off it on the real board too
const UNO_LEFT = 60;
const ux = (mm: number) => UNO_LEFT + (mm + 34.29) * MM;
const uy = (mm: number) => (26.67 - mm) * MM;
const header = (names: string[], centre: number, y: number) =>
    names.map((name, at) => ({
        name,
        x:
            Math.round(
                ux(centre + (at - (names.length - 1) / 2) * 2.54) * 1000,
            ) / 1000,
        y: Math.round(uy(y) * 1000) / 1000,
    }));

const UNO_HEADERS = [
    // Along the top, left to right
    ...header(
        ['SCL', 'SDA', 'AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8'],
        -4.064,
        24.13,
    ),
    ...header(['D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'], 20.32, 24.13),
    // Along the bottom
    ...header(
        ['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN'],
        2.54,
        -24.13,
    ),
    ...header(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'], 22.86, -24.13),
];

const UNO_OUTLINE: [number, number][] = [
    [-34.29, -25.67],
    [-34.214, -26.053],
    [-33.997, -26.377],
    [-33.673, -26.594],
    [-33.29, -26.67],
    [30.75, -26.67],
    [31.133, -26.594],
    [31.457, -26.377],
    [31.674, -26.053],
    [31.75, -25.67],
    [31.75, -24.13],
    [34.29, -21.59],
    [34.29, 11.176],
    [31.75, 13.716],
    [31.75, 25.146],
    [30.226, 26.67],
    [-33.29, 26.67],
    [-33.673, 26.594],
    [-33.997, 26.377],
    [-34.214, 26.053],
    [-34.29, 25.67],
];

const unoAliases = (name: string): string[] => {
    const digital = /^D(\d+)$/.exec(name);

    if (digital) {
        const number = Number(digital[1]);

        return [
            String(number),
            ...(number === 0 ? ['rx'] : number === 1 ? ['tx'] : []),
        ];
    }

    if (name.startsWith('GND')) {
        return name === 'GND1' ? ['gnd'] : [];
    }

    return { '3V3': ['3.3v'], '5V': ['5v', 'vcc'], VIN: ['vin'] }[name] ?? [];
};

const unoArt = (() => {
    const box = (
        cx: number,
        cy: number,
        w: number,
        h: number,
        fill: string,
        extra = '',
    ) =>
        `<rect x="${ux(cx - w / 2)}" y="${uy(cy + h / 2)}" width="${w * MM}" height="${h * MM}" fill="${fill}" ${extra}/>`;
    const outline =
        UNO_OUTLINE.map(
            ([x, y], at) =>
                `${at ? 'L' : 'M'}${ux(x).toFixed(1)},${uy(y).toFixed(1)}`,
        ).join(' ') + ' Z';
    const holes = [
        [31.75, 8.89],
        [31.75, -19.05],
        [-19.05, 24.13],
        [-20.32, -24.13],
    ]
        .map(
            ([x, y]) =>
                `<circle cx="${ux(x)}" cy="${uy(y)}" r="${1.6 * MM}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>`,
        )
        .join('');
    const headers = [
        [-4.064, 24.13, 10],
        [20.32, 24.13, 8],
        [2.54, -24.13, 8],
        [22.86, -24.13, 6],
    ]
        .map(([cx, cy, n]) => box(cx, cy, n * 2.54, 2.54, '#1a1a1a', 'rx="2"'))
        .join('');
    const sockets = UNO_HEADERS.map(
        (each) =>
            `<rect x="${each.x - 4}" y="${each.y - 4}" width="8" height="8" fill="#000"/>`,
    ).join('');
    // Each pin's name printed by its socket, inside the board
    const names = UNO_HEADERS.filter((each) => each.name !== 'NC')
        .map((each) => {
            const top = each.y < 100;
            const text = each.name
                .replace(/^GND\d$/, 'GND')
                .replace(/^D(\d+)$/, '$1');

            return `<text x="${each.x}" y="${top ? each.y + 18 : each.y - 12}" font-size="8" fill="#ffffff" text-anchor="middle" transform="rotate(-90 ${each.x} ${top ? each.y + 18 : each.y - 12})" dominant-baseline="middle">${text}</text>`;
        })
        .join('');
    const led = (x: number, y: number, label: string, colour: string) =>
        box(x, y, 2.1, 1.35, colour) +
        `<text x="${ux(x) + 14}" y="${uy(y) + 3}" font-size="8" fill="#ffffff">${label}</text>`;

    return svg(
        600,
        420,
        [
            `<path d="${outline}" fill="#038683" stroke="#02575a" stroke-width="2"/>`,
            holes,
            box(
                -32.755,
                11.43,
                15.75,
                11.8,
                '#c9c9c9',
                'rx="2" stroke="#9ca3af"',
            ),
            box(-29.35, -18.872, 13.487, 8.992, '#1f1f1f', 'rx="2"'),
            box(12.065, -10.287, 37.6, 10.2, '#2d2b2b', 'rx="2"'),
            box(12.065, -10.287, 35.2, 7.4, '#3f4049', 'rx="1"'),
            box(-14.351, 8.001, 5, 5, '#62656d'),
            box(-15.367, -0.508, 11.05, 4.65, '#d8d4d1', 'rx="8"'),
            box(-28.065, 22.733, 5.95, 4.4, '#cfd5da', 'rx="2"'),
            `<circle cx="${ux(-28.065)}" cy="${uy(22.733)}" r="${1.3 * MM}" fill="#b91c1c"/>`,
            led(-6.35, 15.494, 'L', '#e1d5b8'),
            led(-6.35, 9.906, 'TX', '#e7d2a6'),
            led(-6.35, 7.62, 'RX', '#efdeb6'),
            led(24.13, 9.906, 'ON', '#e7d19c'),
            `<text x="${ux(4.7)}" y="${uy(6.9)}" font-size="15" font-weight="700" fill="#ffffff" letter-spacing="1">ARDUINO</text>`,
            `<text x="${ux(4.5)}" y="${uy(1.6)}" font-size="16" font-weight="700" fill="#ffffff">UNO</text>`,
            headers,
            sockets,
            names,
        ].join(''),
    );
})();

const uno = part({
    id: 'bb_uno',
    label: 'Arduino Uno',
    prefix: 'U',
    aliases: ['arduino uno', 'uno board'],
    hint: 'Arduino Uno',
    module: true,
    width: 600,
    height: 420,
    labels: 'none',
    // The first pin on the pitch is what the part is snapped by
    pins: [
        ...UNO_HEADERS.filter((each) => each.name === 'D7'),
        ...UNO_HEADERS.filter((each) => each.name !== 'D7'),
    ].map((each) =>
        pin(
            each.name,
            each.x,
            each.y,
            each.y < 210 ? 'top' : 'bottom',
            unoAliases(each.name),
        ),
    ),
    buses: [
        ['GND1', 'GND2', 'GND3'],
        ['SDA', 'A4'],
        ['SCL', 'A5'],
    ],
    sim: 'arduino',
    art: () => unoArt,
});

// ------------------------------------------------------------------ Batteries

/**
 * A battery holder: its cells, and a red and a black lead ending in pins on
 * its left -- towards the breadboard, which a battery is put to the right of.
 */
const batteryPack = (
    id: string,
    label: string,
    cells: number,
    volts: string,
): SymbolDef => {
    const width = 160;
    const height = cells * 40 + 40;
    // Head to tail, as cells in series lie: the first's + to the right,
    // the next's to the left, and so on
    const cell = (at: number) => {
        const y = 20 + at * 40;

        return at % 2 === 0
            ? `<rect x="40" y="${y}" width="100" height="32" rx="6" fill="#d4d4d8" stroke="#71717a"/><rect x="40" y="${y}" width="78" height="32" rx="6" fill="#18181b"/><rect x="140" y="${y + 10}" width="6" height="12" fill="#a1a1aa"/><text x="80" y="${y + 21}" font-size="11" fill="#e4e4e7" text-anchor="middle">AA 1.5V</text><text x="129" y="${y + 22}" font-size="15" font-weight="700" fill="#27272a" text-anchor="middle">+</text><rect x="45" y="${y + 15}" width="8" height="2.5" fill="#e4e4e7"/>`
            : `<rect x="40" y="${y}" width="100" height="32" rx="6" fill="#d4d4d8" stroke="#71717a"/><rect x="62" y="${y}" width="78" height="32" rx="6" fill="#18181b"/><rect x="34" y="${y + 10}" width="6" height="12" fill="#a1a1aa"/><text x="100" y="${y + 21}" font-size="11" fill="#e4e4e7" text-anchor="middle">AA 1.5V</text><text x="51" y="${y + 22}" font-size="15" font-weight="700" fill="#27272a" text-anchor="middle">+</text><rect x="127" y="${y + 15}" width="8" height="2.5" fill="#e4e4e7"/>`;
    };
    const art = svg(
        width,
        height,
        [
            `<rect x="24" y="4" width="132" height="${height - 8}" rx="6" fill="#27272a" stroke="#18181b" stroke-width="2"/>`,
            ...Array.from({ length: cells }, (_, at) => cell(at)),
            // The leads, out of its left side to the two pins
            `<path d="M24,${height - 52} C10,${height - 52} 14,40 0,40" stroke="#dc2626" stroke-width="5" fill="none" stroke-linecap="round"/>`,
            `<path d="M24,${height - 36} C8,${height - 36} 14,60 0,60" stroke="#111111" stroke-width="5" fill="none" stroke-linecap="round"/>`,
            `<text x="94" y="${height - 12}" font-size="12" font-weight="700" fill="#fafafa" text-anchor="middle">${volts}</text>`,
        ].join(''),
    );

    return part({
        id,
        label,
        prefix: 'BT',
        aliases: [],
        hint: `${label}, ${volts}`,
        source: true,
        unit: 'V',
        value: volts,
        width,
        height,
        labels: 'none',
        pins: [
            pin('-', 0, 60, 'left', ['1', 'n']),
            pin('+', 0, 40, 'left', ['2', 'p']),
        ],
        sim: 'battery',
        art: () => art,
    });
};

const nineVolt = (() => {
    const art = svg(
        120,
        200,
        [
            `<rect x="20" y="20" width="96" height="170" rx="6" fill="#1f2937" stroke="#111827" stroke-width="2"/>`,
            `<rect x="20" y="20" width="96" height="40" rx="6" fill="#facc15"/>`,
            `<rect x="38" y="6" width="18" height="16" rx="3" fill="#a1a1aa"/><rect x="76" y="8" width="22" height="14" rx="2" fill="#a1a1aa"/>`,
            `<text x="68" y="120" font-size="26" font-weight="700" fill="#facc15" text-anchor="middle">9V</text>`,
            // Its snaps marked: the small round +, the six-sided −
            `<text x="47" y="44" font-size="18" font-weight="700" fill="#1f2937" text-anchor="middle">+</text>`,
            `<rect x="81" y="36" width="12" height="3" fill="#1f2937"/>`,
            // The clip's leads, off its snaps to the two pins on its left
            `<path d="M47,6 C47,0 20,2 12,20 C6,32 8,40 0,40" stroke="#dc2626" stroke-width="5" fill="none" stroke-linecap="round"/>`,
            `<path d="M87,8 C87,0 36,2 22,30 C14,46 10,60 0,60" stroke="#111111" stroke-width="5" fill="none" stroke-linecap="round"/>`,
        ].join(''),
    );

    return part({
        id: 'bb_battery_9v',
        label: '9 V battery',
        prefix: 'BT',
        aliases: ['9v battery'],
        hint: '9 V battery',
        source: true,
        unit: 'V',
        value: '9V',
        width: 120,
        height: 200,
        labels: 'none',
        pins: [
            pin('-', 0, 60, 'left', ['1', 'n']),
            pin('+', 0, 40, 'left', ['2', 'p']),
        ],
        sim: 'battery',
        art: () => art,
    });
})();

// ------------------------------------------------------------- Small parts

/** A resistor 0.4 inch long, its bands read from its value. */
const resistor = part({
    id: 'bb_resistor',
    label: 'Resistor',
    prefix: 'R',
    aliases: [],
    hint: 'Resistor',
    unit: 'Ω',
    value: '220',
    // The E12 values a kit comes with, 10 Ω to 1 MΩ
    choices: [
        ...[10, 100, 1000, 10000, 100000].flatMap((decade) =>
            [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82].map((base) => {
                const ohms = (base * decade) / 10;

                return ohms < 1000 ? `${ohms}` : `${ohms / 1000}k`;
            }),
        ),
        '1M',
    ],
    width: 80,
    height: 40,
    labels: 'top',
    pins: [pin('1', 0, 20, 'left'), pin('2', 80, 20, 'right')],
    sim: 'resistor',
    art: (value) => {
        const [a, b, c, d] = bandsOf(ohmsOf(value));

        return svg(
            80,
            40,
            [
                `<line x1="0" y1="20" x2="80" y2="20" stroke="#9ca3af" stroke-width="3" stroke-linecap="round"/>`,
                // Its body as it is made: fatter at each end cap than in the
                // middle, the bands read from the end they crowd towards
                `<path d="M24,11 C19,11 17,14 17,20 C17,26 19,29 24,29 C28,29 29,27 32,27 L48,27 C51,27 52,29 56,29 C61,29 63,26 63,20 C63,14 61,11 56,11 C52,11 51,13 48,13 L32,13 C29,13 28,11 24,11 Z" fill="#e8d3a8" stroke="#c4a67a"/>`,
                `<rect x="23" y="11.4" width="3.5" height="17.2" fill="${a}"/>`,
                `<rect x="31" y="13" width="3.5" height="14" fill="${b}"/>`,
                `<rect x="37.5" y="13" width="3.5" height="14" fill="${c}"/>`,
                `<rect x="53.5" y="11.4" width="3.5" height="17.2" fill="${d}"/>`,
                `<path d="M22,14 C26,13 30,15.5 34,15.5 L46,15.5" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.5" stroke-linecap="round"/>`,
            ].join(''),
        );
    },
});

const LED_COLOURS: Record<string, string> = {
    red: '#ef4444',
    green: '#22c55e',
    yellow: '#facc15',
    blue: '#3b82f6',
    white: '#f1f5f9',
    orange: '#f97316',
};

/** The colour an LED is, from its value ("red", "green"...). */
export const ledColour = (value: string): string => {
    const word = Object.keys(LED_COLOURS).find((name) =>
        value.toLowerCase().includes(name),
    );

    return LED_COLOURS[word ?? 'red'];
};

/** An LED seen from above: its dome, a flat on the side of its shorter leg, the cathode. */
const led = part({
    id: 'bb_led',
    label: 'LED',
    prefix: 'D',
    aliases: [],
    hint: 'LED',
    value: 'red',
    choices: Object.keys(LED_COLOURS),
    width: 60,
    height: 60,
    labels: 'top',
    // The longer leg, the anode, on the left
    pins: [
        pin('a', 20, 60, 'bottom', ['1', 'anode', '+']),
        pin('k', 40, 60, 'bottom', ['2', 'cathode', '-']),
    ],
    sim: 'led',
    art: (value) => {
        const colour = ledColour(value);

        // Seen from the side, at its true width: a 5.8 mm rim with a flat
        // by the cathode, a 5 mm body and its dome, of tinted clear epoxy --
        // and through it the lead frame: the anode's post on the left, the
        // cathode's anvil holding the chip in its cup, a wire between
        return svg(
            60,
            60,
            [
                // The legs, and the frame they hold up inside
                `<line x1="20" y1="44" x2="20" y2="60" stroke="#9ca3af" stroke-width="3"/>`,
                `<line x1="40" y1="44" x2="40" y2="60" stroke="#9ca3af" stroke-width="3"/>`,
                `<path d="M18.5,46 L18.5,24 L23,24 L23,28 L21.5,28 L21.5,46 Z" fill="#9ca3af"/>`,
                `<path d="M38.5,46 L38.5,31 L31,31 L31,27 L42,27 L42,46 Z" fill="#9ca3af"/>`,
                `<path d="M30,27 L33,22.5 L40,22.5 L43,27 Z" fill="#d4d4d8"/>`,
                `<rect x="35" y="21" width="3" height="2" fill="${colour}"/>`,
                `<path d="M22,24 Q28,15 36,21" fill="none" stroke="#fbbf24" stroke-width="0.8"/>`,
                // The epoxy: the dome on its body, then the rim, its flat on the right
                `<path d="M10.5,42 L10.5,22 A19.5,19.5 0 0 1 49.5,22 L49.5,42 Z" fill="${colour}" fill-opacity="0.55" stroke="${colour}" stroke-width="1.2"/>`,
                `<path d="M7,42 L50,42 L50,48 L7,48 Z" fill="${colour}" fill-opacity="0.7" stroke="${colour}" stroke-width="1.2"/>`,
                `<line x1="50" y1="42" x2="50" y2="48" stroke="#00000055" stroke-width="1.5"/>`,
                // Light on the dome
                `<path d="M16,20 A14,14 0 0 1 26,9" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="3" stroke-linecap="round"/>`,
            ].join(''),
        );
    },
});

/** A toy DC motor with its two wires to pins at its foot. */
const motor = part({
    id: 'bb_motor',
    label: 'DC motor',
    prefix: 'M',
    aliases: ['toy motor'],
    hint: 'DC motor',
    // What it is to the circuit turning: about so many ohms
    unit: 'Ω',
    value: '15',
    width: 120,
    height: 120,
    labels: 'top',
    pins: [pin('1', 40, 120, 'bottom'), pin('2', 80, 120, 'bottom')],
    sim: 'motor',
    art: () =>
        svg(
            120,
            120,
            [
                `<rect x="14" y="8" width="92" height="72" rx="30" fill="#b9bcc0" stroke="#8f9297" stroke-width="2"/>`,
                `<rect x="14" y="8" width="92" height="12" rx="4" fill="#9ca3af"/>`,
                `<rect x="14" y="68" width="92" height="12" rx="4" fill="#9ca3af"/>`,
                `<circle cx="60" cy="44" r="14" fill="#e5e7eb" stroke="#8f9297"/>`,
                `<circle cx="60" cy="44" r="4" fill="#52525b"/>`,
                `<path d="M40,80 C40,100 40,104 40,120" stroke="#dc2626" stroke-width="4" fill="none"/>`,
                `<path d="M80,80 C80,100 80,104 80,120" stroke="#111111" stroke-width="4" fill="none"/>`,
            ].join(''),
        ),
});

/** A push button whose four legs span the trench: each side's two joined. */
const button = part({
    id: 'bb_button',
    label: 'Push button',
    prefix: 'SW',
    aliases: ['tactile button'],
    hint: 'Push button',
    width: 60,
    height: 40,
    labels: 'top',
    pins: [
        pin('1', 0, 0, 'top'),
        pin('1b', 60, 0, 'top'),
        pin('2', 0, 40, 'bottom'),
        pin('2b', 60, 40, 'bottom'),
    ],
    buses: [
        ['1', '1b'],
        ['2', '2b'],
    ],
    sim: 'button',
    art: () =>
        svg(
            60,
            40,
            [
                // A 6 mm tactile button from above: its black base, the
                // steel plate folded over it, the round plunger through it
                `<rect x="4" y="2" width="52" height="36" rx="3" fill="#27272a"/>`,
                `<rect x="9" y="4" width="42" height="32" rx="1.5" fill="#a1a1aa" stroke="#71717a"/>`,
                ...[
                    [11, 6],
                    [49, 6],
                    [11, 34],
                    [49, 34],
                ].map(
                    ([x, y]) =>
                        `<circle cx="${x}" cy="${y}" r="1.6" fill="#52525b"/>`,
                ),
                `<circle cx="30" cy="20" r="11" fill="#18181b"/>`,
                `<circle cx="30" cy="20" r="8" fill="#27272a"/>`,
                ...[
                    [0, 0],
                    [60, 0],
                    [0, 40],
                    [60, 40],
                ].map(
                    ([x, y]) =>
                        `<circle cx="${x}" cy="${y}" r="3" fill="#a1a1aa"/>`,
                ),
            ].join(''),
        ),
});

/**
 * A slide switch: three legs on the pitch, the middle one joined to the one
 * on the left or, slid over, the one on the right. It stays where it is put:
 * a click slides it (the item's `on`), and the board draws its knob there.
 */
const slideSwitch = part({
    id: 'bb_switch',
    label: 'Slide switch',
    prefix: 'SW',
    aliases: ['slide switch', 'spdt', 'toggle switch'],
    hint: 'Slide switch',
    width: 40,
    height: 40,
    labels: 'top',
    pins: [
        pin('1', 0, 40, 'bottom'),
        pin('c', 20, 40, 'bottom'),
        pin('2', 40, 40, 'bottom'),
    ],
    sim: 'switch',
    art: () =>
        svg(
            40,
            40,
            [
                ...[0, 20, 40].map(
                    (x) =>
                        `<rect x="${x - 1.5}" y="26" width="3" height="14" fill="#a1a1aa"/>`,
                ),
                // An SS12D00 from above: its folded steel case, the slot
                // its black slider runs in
                `<rect x="0" y="4" width="40" height="24" rx="2" fill="#c0c4c8" stroke="#71717a" stroke-width="1.5"/>`,
                `<rect x="2.5" y="6.5" width="35" height="19" rx="1" fill="none" stroke="#e4e4e7" stroke-width="1"/>`,
                `<rect x="5" y="11" width="30" height="10" rx="1.5" fill="#27272a"/>`,
            ].join(''),
        ),
});

/**
 * An L298N motor driver board: an H-bridge for a motor, worked by an Uno's
 * pins. IN1 and IN2 say which way, ENA (its jumper on, or a PWM pin) whether
 * and how fast; the motor's own supply comes in at 12V, beside its ground.
 * It sits beside a breadboard, wired in, as a motor does.
 */
const l298n = part({
    id: 'bb_l298n',
    label: 'L298N motor driver',
    prefix: 'U',
    aliases: ['l298n', 'motor driver', 'h-bridge'],
    hint: 'L298N motor driver',
    width: 200,
    height: 200,
    labels: 'top',
    pins: [
        pin('OUT1', 0, 60, 'left'),
        pin('OUT2', 0, 120, 'left'),
        pin('12V', 40, 200, 'bottom', ['VS', 'VIN']),
        pin('GND', 60, 200, 'bottom'),
        pin('5V', 80, 200, 'bottom'),
        pin('ENA', 120, 200, 'bottom', ['EN', 'ENABLE']),
        pin('IN1', 140, 200, 'bottom'),
        pin('IN2', 160, 200, 'bottom'),
    ],
    sim: 'driver',
    art: () =>
        svg(
            200,
            200,
            [
                `<rect x="10" y="10" width="180" height="170" rx="6" fill="#b91c1c" stroke="#7f1d1d" stroke-width="2"/>`,
                // Its heatsink, and the chip under it
                `<rect x="70" y="18" width="90" height="74" rx="3" fill="#111827"/>`,
                ...[0, 1, 2, 3, 4, 5].map(
                    (at) =>
                        `<rect x="${76 + at * 14}" y="22" width="6" height="66" fill="#374151"/>`,
                ),
                `<text x="115" y="112" font-size="12" font-weight="700" fill="#fef2f2" text-anchor="middle">L298N</text>`,
                // Screw terminals: the motor's on the left, the supply below
                `<rect x="10" y="42" width="26" height="96" rx="2" fill="#1d4ed8"/>`,
                ...[60, 120].map(
                    (y) =>
                        `<circle cx="22" cy="${y}" r="7" fill="#cbd5e1" stroke="#475569"/><line x1="17" y1="${y}" x2="27" y2="${y}" stroke="#475569" stroke-width="2"/><line x1="0" y1="${y}" x2="10" y2="${y}" stroke="#a1a1aa" stroke-width="3"/>`,
                ),
                `<rect x="28" y="150" width="64" height="30" rx="2" fill="#1d4ed8"/>`,
                ...[40, 60, 80].map(
                    (x) =>
                        `<circle cx="${x}" cy="164" r="7" fill="#cbd5e1" stroke="#475569"/><line x1="${x}" y1="180" x2="${x}" y2="200" stroke="#a1a1aa" stroke-width="3"/>`,
                ),
                // The header: ENA, with its jumper, then IN1 and IN2
                `<rect x="108" y="158" width="64" height="22" rx="2" fill="#18181b"/>`,
                ...[120, 140, 160].map(
                    (x) =>
                        `<rect x="${x - 3}" y="164" width="6" height="10" fill="#d4d4d8"/><line x1="${x}" y1="180" x2="${x}" y2="200" stroke="#a1a1aa" stroke-width="3"/>`,
                ),
                ...[
                    ['OUT1', 40, 64],
                    ['OUT2', 40, 124],
                    ['12V', 40, 146],
                    ['GND', 60, 146],
                    ['5V', 80, 146],
                    ['ENA', 120, 152],
                    ['IN1', 140, 152],
                    ['IN2', 160, 152],
                ].map(
                    ([text, x, y]) =>
                        `<text x="${x}" y="${y}" font-size="8" fill="#fef2f2" text-anchor="${Number(x) < 50 && Number(y) < 140 ? 'start' : 'middle'}">${text}</text>`,
                ),
            ].join(''),
        ),
});

/**
 * A hobby servo (an SG90): its arm turned to the angle its signal's pulses
 * say -- 0.544 ms for 0°, 2.4 ms for 180°, as Arduino's Servo library sends
 * them -- on its brown, red and orange leads. It sits beside a breadboard.
 */
const servo = part({
    id: 'bb_servo',
    label: 'Servo',
    prefix: 'M',
    aliases: ['sg90', 'servo motor'],
    hint: 'Servo (SG90)',
    width: 120,
    height: 120,
    labels: 'top',
    pins: [
        pin('GND', 40, 120, 'bottom'),
        pin('VCC', 60, 120, 'bottom', ['5V', '+']),
        pin('SIG', 80, 120, 'bottom', ['PWM', 'S']),
    ],
    sim: 'servo',
    art: () =>
        svg(
            120,
            120,
            [
                ...[
                    [40, '#78350f'],
                    [60, '#dc2626'],
                    [80, '#f97316'],
                ].map(
                    ([x, colour]) =>
                        `<path d="M${x},120 C${x},104 60,100 60,86" stroke="${colour}" stroke-width="4" fill="none"/>`,
                ),
                `<rect x="14" y="30" width="92" height="56" rx="4" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="2"/>`,
                `<rect x="4" y="46" width="112" height="10" rx="2" fill="#1e40af"/>`,
                `<circle cx="40" cy="44" r="13" fill="#e2e8f0" stroke="#94a3b8"/>`,
                `<text x="80" y="74" font-size="11" font-weight="700" fill="#dbeafe" text-anchor="middle">SG90</text>`,
            ].join(''),
        ),
});

/**
 * A PIR motion sensor: its OUT goes high while it sees something move, for
 * an Uno to read. On the bench a click says there is motion, or not.
 */
const pir = part({
    id: 'bb_pir',
    label: 'PIR motion sensor',
    prefix: 'U',
    aliases: ['pir', 'motion sensor', 'hc-sr501'],
    hint: 'PIR motion sensor',
    width: 80,
    height: 100,
    labels: 'top',
    pins: [
        pin('VCC', 20, 100, 'bottom', ['5V', '+']),
        pin('OUT', 40, 100, 'bottom', ['SIG']),
        pin('GND', 60, 100, 'bottom', ['-']),
    ],
    sim: 'pir',
    art: () =>
        svg(
            80,
            100,
            [
                ...[20, 40, 60].map(
                    (x) =>
                        `<line x1="${x}" y1="78" x2="${x}" y2="100" stroke="#a1a1aa" stroke-width="3"/>`,
                ),
                `<rect x="4" y="30" width="72" height="50" rx="3" fill="#166534" stroke="#14532d" stroke-width="1.5"/>`,
                `<path d="M14,36 A26,26 0 0 1 66,36 L66,44 L14,44 Z" fill="#f8fafc" stroke="#cbd5e1"/>`,
                `<path d="M18,30 A22,22 0 0 1 62,30" fill="none" stroke="#e2e8f0" stroke-width="2"/>`,
                `<text x="40" y="66" font-size="9" fill="#dcfce7" text-anchor="middle">PIR</text>`,
            ].join(''),
        ),
});

/**
 * A light sensor (an LDR, a photoresistor): its resistance falls as light
 * falls on it, about 1 MΩ in the dark to 1 kΩ in sunlight. On the bench its
 * light is a slider, as a pot's knob is.
 */
const ldr = part({
    id: 'bb_ldr',
    label: 'Light sensor (LDR)',
    prefix: 'R',
    aliases: ['ldr', 'photoresistor', 'light dependent resistor'],
    hint: 'Light sensor (LDR)',
    width: 40,
    height: 40,
    labels: 'top',
    pins: [pin('1', 0, 20, 'left'), pin('2', 40, 20, 'right')],
    sim: 'ldr',
    art: () =>
        svg(
            40,
            40,
            [
                `<line x1="0" y1="20" x2="40" y2="20" stroke="#9ca3af" stroke-width="3"/>`,
                `<circle cx="20" cy="20" r="13" fill="#f5e6c8" stroke="#b45309" stroke-width="1.5"/>`,
                `<path d="M11,15 L15,15 L15,20 L25,20 L25,25 L29,25" fill="none" stroke="#b91c1c" stroke-width="2"/>`,
            ].join(''),
        ),
});

/** A potentiometer: its knob, and its three legs, the wiper in the middle. */
const potentiometer = part({
    id: 'bb_pot',
    label: 'Potentiometer',
    prefix: 'RV',
    aliases: ['pot', 'knob'],
    hint: 'Potentiometer',
    unit: 'Ω',
    value: '10k',
    choices: ['1k', '5k', '10k', '50k', '100k'],
    width: 80,
    height: 80,
    labels: 'top',
    pins: [
        pin('1', 20, 80, 'bottom'),
        pin('w', 40, 80, 'bottom', ['wiper', '3']),
        pin('2', 60, 80, 'bottom'),
    ],
    sim: 'pot',
    art: () =>
        svg(
            80,
            80,
            [
                // From above: its blue body, the pale shaft under a black
                // knob, the knob's white line pointing where it is turned
                `<rect x="6" y="6" width="68" height="56" rx="6" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="1.5"/>`,
                `<circle cx="40" cy="34" r="24" fill="#e2e8f0"/>`,
                `<circle cx="40" cy="34" r="20" fill="#18181b"/>`,
                ...Array.from({ length: 12 }, (_, n) => {
                    const angle = (n / 12) * 2 * Math.PI;

                    return `<line x1="${(40 + 17 * Math.cos(angle)).toFixed(1)}" y1="${(34 + 17 * Math.sin(angle)).toFixed(1)}" x2="${(40 + 20 * Math.cos(angle)).toFixed(1)}" y2="${(34 + 20 * Math.sin(angle)).toFixed(1)}" stroke="#3f3f46" stroke-width="2"/>`;
                }),
                `<rect x="38.5" y="16" width="3" height="14" rx="1" fill="#f8fafc"/>`,
                ...[20, 40, 60].map(
                    (x) =>
                        `<line x1="${x}" y1="62" x2="${x}" y2="80" stroke="#9ca3af" stroke-width="3"/>`,
                ),
            ].join(''),
        ),
});

/** A small NPN transistor in its black TO-92 case: emitter, base, collector, flat face up. */
const npn = part({
    id: 'bb_npn',
    label: 'NPN transistor (2N2222)',
    prefix: 'Q',
    aliases: ['2n2222'],
    hint: 'NPN transistor',
    value: '2N2222',
    width: 40,
    height: 60,
    labels: 'top',
    pins: [
        pin('e', 0, 60, 'bottom', ['3', 'emitter']),
        pin('b', 20, 60, 'bottom', ['1', 'base']),
        pin('c', 40, 60, 'bottom', ['2', 'collector']),
    ],
    sim: 'npn',
    art: () =>
        svg(
            40,
            60,
            [
                `<path d="M2,36 L2,14 A18,18 0 0 1 38,14 L38,36 Z" fill="#18181b"/>`,
                `<text x="20" y="28" font-size="7" fill="#d4d4d8" text-anchor="middle">2222</text>`,
                ...[0, 20, 40].map(
                    (x) =>
                        `<line x1="${x}" y1="36" x2="${x}" y2="60" stroke="#9ca3af" stroke-width="3"/>`,
                ),
            ].join(''),
        ),
});

/** A TIP120 in its TO-220 case with its metal tab: base, collector, emitter. */
const tip120 = part({
    id: 'bb_tip120',
    label: 'TIP120 transistor',
    prefix: 'Q',
    aliases: ['tip120', 'darlington'],
    hint: 'TIP120 transistor',
    value: 'TIP120',
    width: 40,
    height: 100,
    labels: 'top',
    pins: [
        pin('b', 0, 100, 'bottom', ['1', 'base']),
        pin('c', 20, 100, 'bottom', ['2', 'collector']),
        pin('e', 40, 100, 'bottom', ['3', 'emitter']),
    ],
    sim: 'npn',
    art: () =>
        svg(
            40,
            100,
            [
                `<rect x="0" y="0" width="40" height="30" rx="2" fill="#c0c4c8" stroke="#9ca3af"/>`,
                `<circle cx="20" cy="13" r="5" fill="#f4f3ee"/>`,
                `<rect x="0" y="28" width="40" height="42" fill="#18181b"/>`,
                `<text x="20" y="54" font-size="8" fill="#d4d4d8" text-anchor="middle">TIP120</text>`,
                ...[0, 20, 40].map(
                    (x) =>
                        `<line x1="${x === 0 ? 4 : x === 40 ? 36 : 20}" y1="70" x2="${x}" y2="100" stroke="#9ca3af" stroke-width="3"/>`,
                ),
            ].join(''),
        ),
});

/** A 1N4001: black body, its silver band at the cathode. */
const diode = part({
    id: 'bb_diode',
    label: 'Diode (1N4001)',
    prefix: 'D',
    aliases: ['1n4001'],
    hint: 'Diode',
    value: '1N4001',
    width: 80,
    height: 40,
    labels: 'top',
    pins: [
        pin('a', 0, 20, 'left', ['1', 'anode', '+']),
        pin('k', 80, 20, 'right', ['2', 'cathode', '-']),
    ],
    sim: 'diode',
    art: () =>
        svg(
            80,
            40,
            [
                `<line x1="0" y1="20" x2="80" y2="20" stroke="#9ca3af" stroke-width="3" stroke-linecap="round"/>`,
                `<rect x="22" y="13" width="36" height="14" rx="3" fill="#18181b"/>`,
                `<rect x="50" y="13" width="5" height="14" fill="#d4d4d8"/>`,
            ].join(''),
        ),
});

// Each part's colour at a glance, for the small picture of a circuit in a
// list (App\Support\Dashboard\Previews): the colour most of it is
const TINTS: Record<string, string> = {
    bb_half: '#f1ece1',
    bb_full: '#f1ece1',
    bb_uno: '#00878f',
    bb_battery_2aa: '#27272a',
    bb_battery_4aa: '#27272a',
    bb_battery_9v: '#27272a',
    bb_resistor: '#e8d3a8',
    bb_led: '#ef4444',
    bb_motor: '#a1a1aa',
    bb_button: '#3f3f46',
    bb_switch: '#d4d4d8',
    bb_pot: '#2563eb',
    bb_l298n: '#dc2626',
    bb_servo: '#2563eb',
    bb_pir: '#15803d',
    bb_ldr: '#e8d3a8',
    bb_npn: '#27272a',
    bb_tip120: '#27272a',
    bb_diode: '#27272a',
};

export const BREADBOARD_PARTS: SymbolDef[] = [
    breadboard('bb_half', 'Breadboard (half)', 30),
    breadboard('bb_full', 'Breadboard (full)', 63),
    uno,
    batteryPack('bb_battery_2aa', '2 × AA battery pack', 2, '3V'),
    batteryPack('bb_battery_4aa', '4 × AA battery pack', 4, '6V'),
    nineVolt,
    resistor,
    led,
    motor,
    button,
    slideSwitch,
    potentiometer,
    l298n,
    servo,
    pir,
    ldr,
    npn,
    tip120,
    diode,
].map((each) => ({ ...each, tint: TINTS[each.id] }));

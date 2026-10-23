// A case for a board, written as a design: the board's own size, holes and
// ports from the list below (or a KiCad file, or sizes typed in), turned into
// sizes with sliders and parts -- a shell, posts where the board is screwed
// down (or ledges where it has no holes), a hole for each port chosen, vents,
// and a lid with a lip beside it, to print in one go. What is made is an
// ordinary design: every number can be changed after.
//
// Board measurements are as their makers publish them, to the nearest tenth
// of a millimetre; a port's place is its middle along its edge.

export type Edge = 'left' | 'right' | 'front' | 'back';

export type Port = {
    name: string;
    edge: Edge;
    /** Its middle along the edge, from the board's middle (mm). */
    along: number;
    width: number;
    /** How tall it stands above the board's top. */
    height: number;
};

export type BoardSpec = {
    key: string;
    name: string;
    width: number;
    depth: number;
    /** The board itself, without what is on it. */
    thickness: number;
    /** Screw holes: middle from the board's middle, and their size. */
    holes: { x: number; y: number; diameter: number }[];
    ports: Port[];
    /** The tallest thing on it, above its top. */
    tallest: number;
};

/** Holes given from the board's lower-left corner, as makers draw them. */
const fromCorner = (
    width: number,
    depth: number,
    diameter: number,
    points: [number, number][],
) => points.map(([x, y]) => ({ x: x - width / 2, y: y - depth / 2, diameter }));

export const BOARDS: BoardSpec[] = [
    {
        key: 'esp32-devkit',
        name: 'ESP32 DevKit V1 (30 pins)',
        width: 51.5,
        depth: 28.3,
        thickness: 1.6,
        holes: [],
        ports: [{ name: 'usb', edge: 'left', along: 0, width: 8, height: 3 }],
        tallest: 3.5,
    },
    {
        key: 'esp32-c3-supermini',
        name: 'ESP32-C3 SuperMini',
        width: 22.5,
        depth: 18,
        thickness: 1.2,
        holes: [],
        ports: [{ name: 'usb', edge: 'left', along: 0, width: 9, height: 3.2 }],
        tallest: 3.2,
    },
    {
        key: 'nodemcu',
        name: 'ESP8266 NodeMCU v2',
        width: 48.3,
        depth: 25.8,
        thickness: 1.6,
        holes: fromCorner(48.3, 25.8, 3, [
            [2.6, 2.6],
            [2.6, 23.2],
            [45.7, 2.6],
            [45.7, 23.2],
        ]),
        ports: [{ name: 'usb', edge: 'left', along: 0, width: 8, height: 3 }],
        tallest: 3.5,
    },
    {
        key: 'arduino-uno',
        name: 'Arduino Uno R3',
        width: 68.6,
        depth: 53.3,
        thickness: 1.6,
        holes: fromCorner(68.6, 53.3, 3.2, [
            [14, 2.5],
            [15.3, 50.7],
            [66.1, 7.6],
            [66.1, 35.5],
        ]),
        ports: [
            { name: 'usb', edge: 'left', along: 11.5, width: 12.5, height: 11 },
            {
                name: 'power',
                edge: 'left',
                along: -18.9,
                width: 9.5,
                height: 11,
            },
        ],
        tallest: 11,
    },
    {
        key: 'arduino-nano',
        name: 'Arduino Nano',
        width: 45,
        depth: 18,
        thickness: 1.6,
        holes: [],
        ports: [{ name: 'usb', edge: 'left', along: 0, width: 8, height: 4 }],
        tallest: 4,
    },
    {
        key: 'pi-pico',
        name: 'Raspberry Pi Pico',
        width: 51,
        depth: 21,
        thickness: 1,
        holes: fromCorner(51, 21, 2.1, [
            [2, 4.8],
            [2, 16.2],
            [49, 4.8],
            [49, 16.2],
        ]),
        ports: [{ name: 'usb', edge: 'left', along: 0, width: 8, height: 3 }],
        tallest: 3,
    },
    {
        key: 'pi-4',
        name: 'Raspberry Pi 4 Model B',
        width: 85,
        depth: 56,
        thickness: 1.4,
        holes: fromCorner(85, 56, 2.7, [
            [3.5, 3.5],
            [61.5, 3.5],
            [3.5, 52.5],
            [61.5, 52.5],
        ]),
        ports: [
            {
                name: 'ethernet',
                edge: 'right',
                along: 17.75,
                width: 16,
                height: 13.5,
            },
            { name: 'usb_a', edge: 'right', along: -1, width: 15, height: 16 },
            { name: 'usb_b', edge: 'right', along: -19, width: 15, height: 16 },
            {
                name: 'power',
                edge: 'front',
                along: -31.3,
                width: 9,
                height: 3.5,
            },
            {
                name: 'hdmi0',
                edge: 'front',
                along: -16.5,
                width: 7.5,
                height: 3.5,
            },
            {
                name: 'hdmi1',
                edge: 'front',
                along: -3,
                width: 7.5,
                height: 3.5,
            },
        ],
        tallest: 16,
    },
];

export type EnclosureChoice = {
    board: BoardSpec;
    /** The ports to leave a hole for, by name. */
    ports: string[];
    wall: number;
    clearance: number;
    /** Room above the tallest part. */
    headroom: number;
    vents: boolean;
};

const n = (value: number) => String(Math.round(value * 100) / 100);

/** Where a port's hole goes, and which way it lies, as a part line's tail. */
const portHole = (port: Port) => {
    const across = ['left', 'right'].includes(port.edge);
    const sign = port.edge === 'left' || port.edge === 'front' ? '-' : '';
    const half = across ? 'outer_w / 2' : 'outer_d / 2';
    const at = across
        ? `${sign}${half}, ${n(port.along)}`
        : `${n(port.along)}, ${sign}${half}`;
    const size = across
        ? `wall * 3, ${n(port.width)} + 1`
        : `${n(port.width)} + 1, wall * 3`;

    return `hole box ${size}, ${n(port.height)} + 1 at ${at}, board_top - 0.5`;
};

/** The design's text for a case round the board chosen. */
export function enclosureSource(choice: EnclosureChoice): string {
    const { board } = choice;
    const ports = board.ports.filter((port) =>
        choice.ports.includes(port.name),
    );
    const lines = [
        `// A case for ${board.name}, made by the enclosure maker`,
        `let wall = ${n(choice.wall)} from 1.2 to 4 step 0.2`,
        `let clearance = ${n(choice.clearance)} from 0.2 to 3 step 0.1`,
        `let headroom = ${n(choice.headroom)} from 2 to 30`,
        '// The board',
        `let board_w = ${n(board.width)}`,
        `let board_d = ${n(board.depth)}`,
        `let board_t = ${n(board.thickness)}`,
        `let tallest = ${n(board.tallest)}`,
        '// The case round it',
        'let floor = wall',
        `let standoff = ${board.holes.length ? 5 : 3}`,
        'let board_top = floor + standoff + board_t',
        'let inner_w = board_w + 2 * clearance',
        'let inner_d = board_d + 2 * clearance',
        'let outer_w = inner_w + 2 * wall',
        'let outer_d = inner_d + 2 * wall',
        'let outer_h = board_top + tallest + headroom',
        '',
        'case: box outer_w, outer_d, outer_h round 3',
        'inside: hole box inner_w, inner_d, outer_h at 0, 0, floor',
    ];

    if (board.holes.length) {
        // A post under each screw hole, its own hole for the screw
        board.holes.forEach((hole, i) => {
            lines.push(
                `post${i + 1}: cylinder ${n(hole.diameter + 3.2)}, standoff hole ${n(hole.diameter - 0.4)} at ${n(hole.x)}, ${n(hole.y)}, floor`,
            );
        });
    } else {
        // No holes: two ledges for the board to sit on, along its long sides
        lines.push(
            'ledge: box board_w - 4, 2, standoff at 0, board_d / 2 - 1, floor mirror y',
        );
    }

    for (const port of ports) {
        lines.push(`${port.name}: ${portHole(port)}`);
    }

    lines.push(
        '',
        '// The lid, beside the case: it presses in by its lip',
        'let lid_t = 2',
        'lid: box outer_w, outer_d, lid_t round 3 at outer_w + 10, 0, 0',
        'lip: box inner_w - 0.4, inner_d - 0.4, 3 at outer_w + 10, 0, lid_t',
        'lip_inside: hole box inner_w - 0.4 - 2 * wall, inner_d - 0.4 - 2 * wall, 3 at outer_w + 10, 0, lid_t',
    );

    if (choice.vents) {
        lines.push(
            'vents: hole box 2, inner_d * 0.6, lid_t at outer_w + 10, 0, 0 repeat 5 every 5 along x',
        );
    }

    return `${lines.join('\n')}\n`;
}

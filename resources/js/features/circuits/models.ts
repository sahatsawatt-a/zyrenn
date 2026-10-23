// Each breadboard part as a 3D design (features/designs), to see what it looks
// like in the hand: written as a design is, a part a line, at its real size
// in millimetres, sitting on z = 0 with its legs below. A resistor's bands
// and an LED's colour are its value's, as on the board. The Uno is Arduino's
// own board file, drawn once in ZyrenN's Designs; the motor is the course's.
import { bandsOf, ohmsOf } from './bands';
import motor from './models/motor.design?raw';
import uno from './models/uno.design?raw';
import { ledColour } from './parts';

const PITCH = 2.54;
const LEG = '#c0c4c8';

/** A wire lead: down from a part into the board, a pitch below z = 0. */
const lead = (name: string, x: number, y: number, top: number, d = 0.6) =>
    `${name}: cylinder ${d}, ${top + 6} at ${x}, ${y}, -6 color ${LEG}`;

const breadboard = (columns: number) => {
    const width = PITCH * (columns + 3);
    const middle = (columns + 1) / 2;
    const x = (column: number) => (column - middle) * PITCH;
    const whole = Math.floor(columns / 6);
    const rest = columns % 6;
    const lines = [
        `// A breadboard of ${columns} columns: five holes down each, joined; two rails along each edge`,
        `body: box ${width.toFixed(2)}, 54.6, 8.5 round 1 color #f4f2ec`,
        `trench: hole box ${(width - 6).toFixed(2)}, 2.2, 1.2 at 0, 0, 7.4 color #dedbd2`,
        // Rows a to e and f to j
        ...[1, -1].map(
            (side, at) =>
                `holes_${at ? 'fj' : 'ae'}: hole box 1, 1, 7 at ${x((columns + 1) / 2).toFixed(2)}, ${(side * 7.62).toFixed(2)}, 2 repeat ${columns} every ${PITCH} along x repeat 5 every ${PITCH} along y color #3f3f46`,
        ),
        // The rails: holes in fives, a gap at every sixth column
        ...[1, -1].flatMap((side, at) => [
            ...Array.from(
                { length: 5 },
                (_, hole) =>
                    `rail_${at ? 'bottom' : 'top'}_${hole + 1}: hole box 1, 1, 7 at ${(x(hole + 1) + (whole - 1) * 3 * PITCH).toFixed(2)}, ${(side * 21.59).toFixed(2)}, 2 repeat ${whole} every ${(6 * PITCH).toFixed(2)} along x repeat 2 every ${PITCH} along y color #3f3f46`,
            ),
            ...(rest
                ? [
                      `rail_${at ? 'bottom' : 'top'}_rest: hole box 1, 1, 7 at ${x(whole * 6 + (rest + 1) / 2).toFixed(2)}, ${(side * 21.59).toFixed(2)}, 2 repeat ${rest} every ${PITCH} along x repeat 2 every ${PITCH} along y color #3f3f46`,
                  ]
                : []),
            `stripe_${at ? 'bottom' : 'top'}_plus: box ${(width - 6).toFixed(2)}, 0.5, 0.1 at 0, ${(side * 24.8).toFixed(2)}, 8.5 color #dc2626`,
            `stripe_${at ? 'bottom' : 'top'}_minus: box ${(width - 6).toFixed(2)}, 0.5, 0.1 at 0, ${(side * 18.4).toFixed(2)}, 8.5 color #2563eb`,
        ]),
    ];

    return lines.join('\n');
};

/** An axial part lying across its holes: a resistor, a diode. */
const axial = (
    body: string,
    long: number,
    diameter: number,
    bands: { at: number; colour: string; wide?: number }[],
    span = 4,
) => {
    const half = (span * PITCH) / 2;
    const z = 2.5;

    return [
        `lead_across: cylinder 0.6, ${2 * half} at ${-half}, 0, ${z} turn 0, 90, 0 color ${LEG}`,
        `body: cylinder ${diameter}, ${long} at ${-long / 2}, 0, ${z} turn 0, 90, 0 color ${body}`,
        ...bands.map(
            ({ at, colour, wide = 0.7 }, n) =>
                `band_${n + 1}: cylinder ${diameter + 0.1}, ${wide} at ${at}, 0, ${z} turn 0, 90, 0 color ${colour}`,
        ),
        lead('leg', -half, 0, z),
        lead('leg_2', half, 0, z),
    ].join('\n');
};

const resistor = (value: string) => {
    const [a, b, c, d] = bandsOf(ohmsOf(value || '220'));
    const given = value || '220';
    const read = given.endsWith('Ω') ? given : `${given} Ω`;

    return [
        `// A ${read} resistor, a quarter watt: its bands read ${read}`,
        axial('#e8d3a8', 6.3, 2.4, [
            { at: -2.5, colour: a },
            { at: -1.4, colour: b },
            { at: -0.3, colour: c },
            { at: 1.8, colour: d },
        ]),
    ].join('\n');
};

const led = (value: string) => {
    const colour = ledColour(value || 'red');

    return [
        `// A 5 mm LED, ${value || 'red'}: its long leg (+) on the left, the flat on its rim by the short one`,
        `rim: cylinder 5.8, 1 at 0, 0, 1 color ${colour}`,
        `flat: hole box 2, 6, 1.2 at 3.6, 0, 0.9`,
        `body: cylinder 5, 5 at 0, 0, 2 color ${colour}`,
        `dome: sphere 5 at 0, 0, 4.5 color ${colour}`,
        lead('long_leg', -PITCH / 2, 0, 1, 0.5),
        `short_leg: cylinder 0.5, 5.5 at ${PITCH / 2}, 0, -4.5 color ${LEG}`,
    ].join('\n');
};

const MODELS: Record<string, (value: string) => string> = {
    bb_half: () => breadboard(30),
    bb_full: () => breadboard(63),
    bb_uno: () => uno,
    bb_motor: () => motor,
    bb_resistor: resistor,
    bb_led: led,
    bb_diode: () =>
        [
            '// A 1N4001 diode: its silver stripe at the cathode (k) end',
            axial('#18181b', 5.2, 2.7, [
                { at: 1.6, colour: '#d4d4d8', wide: 0.9 },
            ]),
        ].join('\n'),
    bb_ldr: () =>
        [
            '// A light sensor (an LDR): its track zigzags across the window light falls on',
            'body: cylinder 5.1, 2 at 0, 0, 2 color #f5e6c8',
            'track: box 3, 0.4, 0.1 at 0, -1, 4 repeat 3 every 1 along y color #b91c1c',
            lead('leg', -PITCH, 0, 2, 0.5),
            lead('leg_2', PITCH, 0, 2, 0.5),
        ].join('\n'),
    bb_npn: () =>
        [
            '// A 2N2222 in its TO-92 case: flat face to the front; emitter, base, collector left to right',
            'body: cylinder 4.8, 4.6 at 0, 0, 2 color #18181b',
            'flat: hole box 6, 2, 5 at 0, -2.4, 1.9',
            lead('emitter', -PITCH, 0, 2, 0.45),
            lead('base', 0, 0, 2, 0.45),
            lead('collector', PITCH, 0, 2, 0.45),
        ].join('\n'),
    bb_tip120: () =>
        [
            '// A TIP120 in its TO-220 case: printed face to the front; base, collector, emitter left to right',
            'body: box 10, 4.5, 9 at 0, 0, 2 color #18181b',
            'tab: box 10, 1.3, 6.5 at 0, 1.6, 11 color #c0c4c8',
            'tab_hole: hole cylinder 3.6, 4 at 0, 3, 14.3 turn 90, 0, 0',
            'label: text "TIP120" size 1.6 depth 0.05 at 0, -2.25, 6 turn 90, 0, 0 color #d4d4d8',
            lead('base', -PITCH, 0, 2, 0.8),
            lead('collector', 0, 0, 2, 0.8),
            lead('emitter', PITCH, 0, 2, 0.8),
        ].join('\n'),
    bb_button: () =>
        [
            '// A 6 mm push button: across the gap, its two legs on each side joined inside',
            'body: box 6, 6, 3.5 at 0, 0, 0 color #27272a',
            'plates: box 6.2, 6.2, 0.3 at 0, 0, 3.5 color #a1a1aa',
            'plunger: cylinder 3.5, 1.5 at 0, 0, 3.8 color #3f3f46',
            lead('leg', -3.81, -2.54, 0),
            lead('leg_2', 3.81, -2.54, 0),
            lead('leg_3', -3.81, 2.54, 0),
            lead('leg_4', 3.81, 2.54, 0),
        ].join('\n'),
    bb_switch: () =>
        [
            '// A slide switch: its middle leg joined to one side or, slid over, the other',
            'body: box 8.6, 3.6, 3.6 at 0, 0, 0 color #c0c4c8',
            'knob: box 1.6, 1.6, 2.5 at -1.2, 0, 3.6 color #27272a',
            lead('leg', -PITCH, 0, 0),
            lead('common', 0, 0, 0),
            lead('leg_2', PITCH, 0, 0),
        ].join('\n'),
    bb_pot: () =>
        [
            '// A 10 kΩ potentiometer: its knob turns the wiper (the middle leg) along the track',
            'body: box 9.5, 9.5, 5 round 0.6 at 0, 0, 0 color #1d4ed8',
            'shaft: cylinder 6, 4 at 0, 0, 5 color #e2e8f0',
            'knob: cylinder 8, 6 at 0, 0, 9 sides 24 color #18181b',
            'mark: box 0.8, 3, 0.2 at 0, 2, 15 color #f8fafc',
            lead('leg', -PITCH, -3, 0, 0.8),
            lead('wiper', 0, -3, 0, 0.8),
            lead('leg_2', PITCH, -3, 0, 0.8),
        ].join('\n'),
    bb_battery_2aa: () => batteryPack(2),
    bb_battery_4aa: () => batteryPack(4),
    bb_battery_9v: () =>
        [
            '// A 9 V battery, standing: its snaps on top, the smaller round one its +',
            'body: box 26.5, 17.5, 44 round 2 color #1f2937',
            'top: box 26.5, 17.5, 4.5 round 2 at 0, 0, 44 color #facc15',
            'plus: cylinder 5.8, 3 at -6.35, 0, 48.5 color #d4d4d8',
            'minus: cylinder 7.8, 3 sides 6 at 6.35, 0, 48.5 color #d4d4d8',
            'label: text "9V" size 8 depth 0.1 at 0, -8.75, 22 turn 90, 0, 0 color #facc15',
        ].join('\n'),
    bb_l298n: () =>
        [
            '// An L298N motor driver board: the chip under its heatsink, screw terminals for the motor and the supply',
            'pcb: box 43, 43, 1.6 at 0, 0, 0 color #b91c1c',
            'heatsink: box 23, 15, 3 at 4, 8, 1.6 color #111827',
            'fins: box 1.2, 15, 18 at -6, 8, 4.6 repeat 9 every 2.6 along x color #1f2937',
            'motor_terminal: box 7.5, 10, 9.5 at -17.5, 6, 1.6 repeat 2 every 13 along y color #1d4ed8',
            'supply_terminal: box 15, 7.5, 9.5 at -8, -17.5, 1.6 color #1d4ed8',
            'screws: cylinder 3, 1 at -17.5, 3.5, 11 repeat 2 every 5 along y color #cbd5e1',
            'header: box 15.24, 2.54, 2.5 at 10, -17.5, 1.6 color #18181b',
            'pins: box 0.64, 0.64, 8.5 at 10, -17.5, 1.6 repeat 6 every 2.54 along x color #d4d4d8',
            'label: text "L298N" size 3 depth 0.05 at 4, -6, 1.6 color #fef2f2',
        ].join('\n'),
    bb_servo: () =>
        [
            '// An SG90 micro servo: its ears to screw it down, its arm on the shaft at one end',
            'body: box 22.8, 12.2, 22.7 at 0, 0, 0 color #1d4ed8',
            'ears: box 32.2, 12.2, 2.5 at 0, 0, 15.9 color #1d4ed8',
            'top: box 22.8, 12.2, 4 at 0, 0, 22.7 color #2563eb',
            'boss: cylinder 11.8, 4 at -5.4, 0, 22.7 color #2563eb',
            'shaft: cylinder 4.8, 3 at -5.4, 0, 26.7 color #f8fafc',
            'arm: box 20, 5, 1.6 round 2.4 at -1.4, 0, 29.7 color #f8fafc',
            'label: text "SG90" size 3.2 depth 0.05 at 3, -6.1, 10 turn 90, 0, 0 color #dbeafe',
        ].join('\n'),
    bb_pir: () =>
        [
            '// An HC-SR501 PIR motion sensor: its white lens over the sensor, three pins below',
            'pcb: box 32.3, 24.3, 1.6 at 0, 0, 0 color #166534',
            'lens: sphere 23 at 0, 0, -6 color #f8fafc',
            'cut: hole box 40, 40, 20 at 0, 0, -20',
            'pots: cylinder 5, 3 at -10, -9, 1.6 repeat 2 every 20 along x color #f97316',
            'pins: box 0.64, 0.64, 8 at 0, -11, -6.4 repeat 3 every 2.54 along x color #d4d4d8',
        ].join('\n'),
};

/** A battery holder of so many AA cells side by side, its leads at one end. */
function batteryPack(cells: number) {
    const width = cells * 14.5 + 3;

    return [
        `// A holder of ${cells} AA cells, ${cells * 1.5} V: red lead +, black lead −`,
        `holder: box ${width.toFixed(1)}, 57.5, 3 round 1.5 at 0, 0, 0 color #27272a`,
        `walls: box ${width.toFixed(1)}, 57.5, 13 round 1.5 at 0, 0, 0 color #27272a`,
        `inside: hole box ${(width - 3).toFixed(1)}, 54, 12 at 0, 0, 2 color #18181b`,
        `cell: cylinder 14.2, 50.5 at ${(-(cells - 1) * 7.25).toFixed(2)}, -25.25, 9.5 turn -90, 0, 0 repeat ${cells} every 14.5 along x color #18181b`,
        `cap: cylinder 14.3, 6 at ${(-(cells - 1) * 7.25).toFixed(2)}, 19.25, 9.5 turn -90, 0, 0 repeat ${cells} every 14.5 along x color #d4d4d8`,
        `lead_plus: cylinder 1.4, 20 at ${(width / 2).toFixed(1)}, 24, 4 turn 0, 90, 0 color #dc2626`,
        `lead_minus: cylinder 1.4, 20 at ${(width / 2).toFixed(1)}, 20, 4 turn 0, 90, 0 color #111111`,
    ].join('\n');
}

/** A breadboard part's 3D design as a design's text, for its value; none for a part without one. */
export const modelOf = (symbol: string, value: string): string | null =>
    MODELS[symbol]?.(value) ?? null;

/** As many copies as a full breadboard's holes come to, and some. */
export const MODEL_COPIES = 1200;

/** The parts that have one. */
export const MODELLED = Object.keys(MODELS);

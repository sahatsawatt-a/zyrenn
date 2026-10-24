// Each breadboard part as a 3D design (features/designs), to see what it looks
// like in the hand: written as a design is, a part a line, at its real size
// in millimetres, sitting on z = 0 with its legs below. A resistor's bands
// and an LED's colour are its value's, as on the board. What is the same
// wherever it is used -- the Uno, the motor, an AA cell and its holder -- is
// one of the system's own designs (features/designs/system), used whole.
import { systemDesigns } from '@/features/designs/system';
import { bandsOf, ohmsOf } from './bands';
import { editedModel } from './edits';
import { ledColour } from './parts';

const PITCH = 2.54;
const LEG = '#c0c4c8';

/** A wire lead: down from a part into the board, a pitch below z = 0. */
const lead = (name: string, x: number, y: number, top: number, d = 0.6) =>
    `${name}: cylinder ${d}, ${top + 6} sides 12 at ${x}, ${y}, -6 color ${LEG}`;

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

/**
 * A turned outline, as a revolve's points: how far out at each place along
 * it, from \`from\` to \`to\`, closed onto its middle at both ends.
 */
const turnedOutline = (
    out: (along: number) => number,
    from: number,
    to: number,
    step = 0.1,
) => {
    const points: [number, number][] = [[0, from]];

    for (let along = from; along < to + step / 2; along += step) {
        const at = Math.min(along, to);
        points.push([out(at), at]);
    }

    points.push([0, to]);

    return points
        .map(([x, y]) => `${x.toFixed(3)}, ${y.toFixed(3)}`)
        .join('; ');
};

/** From one size to another, eased in and out over a stretch. */
const eased = (from: number, to: number, t: number) =>
    from +
    (to - from) * (0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))) / 2);

/** A rounded end, a quarter of an ellipse: \`edge\` at its tip, \`full\` once round. */
const roundedEnd = (edge: number, full: number, t: number) =>
    edge +
    (full - edge) * Math.sqrt(1 - (1 - Math.min(1, Math.max(0, t))) ** 2);

/**
 * An axial part lying across its holes -- a resistor, a diode: its body a
 * turned shape, how far out it is at each place along its length; its bands
 * the same shape a whisker proud of it, so they follow its curves.
 */
const axial = (
    body: string,
    long: number,
    out: (along: number) => number,
    bands: { from: number; to: number; colour: string }[],
    span = 4,
) => {
    const half = (span * PITCH) / 2;
    const z = 2.5;
    // Laid along x: a revolve stands up z, turned it lies along +x
    const laid = `sides 40 at ${-long / 2}, 0, ${z} turn 0, 90, 0`;

    return [
        `lead_across: cylinder 0.6, ${2 * half} sides 12 at ${-half}, 0, ${z} turn 0, 90, 0 color ${LEG}`,
        `body: revolve ${turnedOutline(out, 0, long)} ${laid} color ${body}`,
        ...bands.map(
            ({ from, to, colour }, n) =>
                `band_${n + 1}: revolve ${turnedOutline((along) => out(along) + 0.03, from, to, 0.05)} ${laid} color ${colour}`,
        ),
        lead('leg', -half, 0, z),
        lead('leg_2', half, 0, z),
    ].join('\n');
};

/**
 * A quarter-watt resistor's body, 6.3 mm long, from the side: rounded ends
 * swelling to its end caps, easing down to a narrower middle -- its dog-bone.
 */
const resistorBody = (along: number) => {
    const long = 6.3;
    const from = Math.min(along, long - along);

    return from < 0.4
        ? roundedEnd(0.8, 1.25, from / 0.4)
        : from < 1.3
          ? 1.25
          : eased(1.25, 1.07, (from - 1.3) / 0.7);
};

const resistor = (value: string) => {
    const [a, b, c, d] = bandsOf(ohmsOf(value || '220'));
    const given = value || '220';
    const read = given.endsWith('Ω') ? given : `${given} Ω`;

    return [
        `// A ${read} resistor, a quarter watt: its bands read ${read}`,
        axial('#e8d3a8', 6.3, resistorBody, [
            { from: 0.55, to: 1.15, colour: a },
            { from: 2.25, to: 2.75, colour: b },
            { from: 3.05, to: 3.55, colour: c },
            { from: 5.15, to: 5.75, colour: d },
        ]),
    ].join('\n');
};

/** A round outline with a flat cut on its +x side, as a prism's corners. */
const flatted = (radius: number, flatAt: number, sides = 40) =>
    Array.from({ length: sides }, (_, n) => {
        const angle = (n / sides) * 2 * Math.PI;

        return `${Math.min(radius * Math.cos(angle), flatAt).toFixed(3)}, ${(radius * Math.sin(angle)).toFixed(3)}`;
    }).join('; ');

/**
 * A 5 mm LED as its datasheet draws it (T-1¾): a 5.8 mm rim with a flat on
 * the cathode's side, a 5 mm body and dome 8.6 mm tall, of tinted clear
 * epoxy -- and inside it the lead frame: the cathode's anvil holding the
 * chip in its reflector cup, and the anode's post, a gold wire between.
 * The anode's leg is the longer, 27 mm to the cathode's 25.
 */
const led = (value: string) => {
    const colour = ledColour(value || 'red');
    const epoxy = `${colour}a6`;
    const anode = -PITCH / 2;
    const cathode = PITCH / 2;

    return [
        `// A 5 mm LED, ${value || 'red'}: its long leg (+) on the left, the flat on its rim by the short one`,
        '// T-1¾ as datasheets draw it: 5 mm across, a 5.8 mm rim, 8.6 mm tall; legs 0.5 mm square, 2.54 mm apart',
        `anode_leg: box 0.5, 0.5, 31.2 at ${anode}, 0, -27 color ${LEG}`,
        `cathode_leg: box 0.5, 0.5, 28 at ${cathode}, 0, -25 color ${LEG}`,
        `post: box 0.9, 0.5, 0.7 at ${(anode + 0.2).toFixed(2)}, 0, 4.2 color ${LEG}`,
        `anvil: box 2.4, 0.5, 1.6 at ${(cathode - 0.9).toFixed(2)}, 0, 3 color ${LEG}`,
        `cup: cylinder 1.7, 0.6 sides 24 at 0.35, 0, 4.6 color #d4d4d8`,
        `chip: box 0.35, 0.35, 0.2 at 0.35, 0, 5.2 color ${colour}`,
        `wire: cylinder 0.12, 1.2 sides 8 at ${(anode + 0.5).toFixed(2)}, 0, 5.3 turn 0, 90, 0 color #fbbf24`,
        `rim: prism ${flatted(2.9, 2.5)} height 1 color ${epoxy}`,
        // Its body and dome, one turned shape: 5 mm across, straight up
        // to 6.1 mm, then round to its top at 8.6
        `body: revolve ${turnedOutline((up) => (up <= 5.1 ? 2.5 : Math.sqrt(Math.max(0, 2.5 ** 2 - (up - 5.1) ** 2))), 0, 7.6, 0.1)} sides 48 at 0, 0, 1 color ${epoxy}`,
    ].join('\n');
};

const MODELS: Record<string, (value: string) => string> = {
    bb_half: () => breadboard(30),
    bb_full: () => breadboard(63),
    bb_uno: () => whole('arduino_uno'),
    bb_motor: () => whole('dc_motor_130'),
    bb_resistor: resistor,
    bb_led: led,
    bb_diode: () =>
        [
            '// A 1N4001 diode: its silver stripe at the cathode (k) end',
            // DO-41: 5.2 mm long, 2.7 across, its ends rounded
            axial(
                '#18181b',
                5.2,
                (along) =>
                    roundedEnd(1.05, 1.35, Math.min(along, 5.2 - along) / 0.35),
                [{ from: 3.9, to: 4.75, colour: '#d4d4d8' }],
            ),
        ].join('\n'),
    bb_ldr: () =>
        [
            '// A light sensor (an LDR): its track zigzags across the window light falls on',
            '// A GL5528, 5 mm across: a white ceramic disc, two silver comb electrodes and the orange cadmium sulphide track between them',
            'disc: cylinder 5.1, 2 sides 40 at 0, 0, 2 color #f5f0e6',
            // The electrodes, a silver band down each side, their fingers
            // reaching in between the track's turns
            'electrodes: box 0.6, 3.6, 0.1 at 0, 0, 4 repeat 2 every 3.2 along x color #d4d4d8',
            'fingers_left: box 2.3, 0.3, 0.1 at -0.6, 0, 4 repeat 3 every 1.08 along y color #d4d4d8',
            'fingers_right: box 2.3, 0.3, 0.1 at 0.6, 0, 4 repeat 2 every 1.08 along y color #d4d4d8',
            'track: box 2.9, 0.22, 0.12 at 0, 0, 4 repeat 4 every 0.54 along y color #c2410c',
            'coat: cylinder 4.8, 0.3 sides 40 at 0, 0, 4 color #fef3c766',
            lead('leg', -PITCH, 0, 2, 0.5),
            lead('leg_2', PITCH, 0, 2, 0.5),
        ].join('\n'),
    bb_npn: () =>
        [
            '// A 2N2222 in its TO-92 case: flat face to the front; emitter, base, collector left to right',
            'body: cylinder 4.8, 4.6 at 0, 0, 2 color #18181b',
            // The flat face: cut, and black as the rest, with its marking
            'flat: hole box 6, 2, 5 at 0, -2.4, 1.9 color #18181b',
            'label: text "2N2222" size 0.7 depth 0.05 at 0, -1.4, 4 turn 90, 0, 0 color #a1a1aa',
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
            '// An SS12D00: a black base under a folded steel shell, the slot its slider runs in, slid to one end',
            'base: box 8.6, 3.6, 2.4 color #27272a',
            'shell: box 8.6, 3.6, 1 at 0, 0, 2.4 color #c0c4c8',
            'tabs: box 8.6, 0.25, 2 at 0, 0, 1.4 repeat 2 every 3.85 along y color #a1a1aa',
            'slot: hole box 4.4, 1.6, 1.6 at 0, 0, 2 color #18181b',
            'slot_floor: box 4.4, 1.6, 0.2 at 0, 0, 1.8 color #18181b',
            'slider: box 1.4, 1.4, 4.2 at -1.2, 0, 1.8 color #3f3f46',
            'slider_top: box 1.6, 1.6, 0.4 round 0.3 at -1.2, 0, 6 color #3f3f46',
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
            // Its snaps marked on its top: the small round + and the six-sided −
            'plus_mark: text "+" size 4 depth 0.1 at -6.35, -6.6, 48.5 color #1f2937',
            'minus_mark: box 2.6, 0.6, 0.1 at 6.35, -6.6, 48.5 color #1f2937',
            'label: text "9V" size 8 depth 0.1 at 0, -8.75, 22 turn 90, 0, 0 color #facc15',
        ].join('\n'),
    bb_l298n: () =>
        [
            '// An L298N motor driver board: the chip under its heatsink, screw terminals for the motor and the supply',
            "// 43 × 43 mm: the heatsink and its fins, the motor terminals on the left, the supply terminal and the input pins along the front, its capacitors, regulator, 5 V jumper and power light -- each of the system's own parts",
            'pcb: box 43, 43, 1.6 color #b91c1c',
            'heatsink: box 23, 15, 3 at 4, 8, 1.6 color #111827',
            'fins: box 1.2, 15, 18 at 4, 8, 4.6 repeat 9 every 2.6 along x color #1f2937',
            // The motor's terminals face out of the left edge
            'motor_terminals: component system:screw_terminal_2 at -17.2, 6, 1.6 turn 0, 0, -90 repeat 2 every 13 along y',
            'supply_terminal: component system:screw_terminal_3 at -8, -17.2, 1.6',
            'inputs: component system:header_6 at 10, -17.5, 1.6',
            'capacitors: component system:capacitor_8x10 at 9, -7, 1.6 repeat 2 every 10 along x',
            'regulator: component system:dpak at -8, -6, 1.6',
            'jumper_5v: component system:jumper_2 at -14, -10, 1.6',
            'power_led: component system:smd_led at 18.5, 12, 1.6',
            'label: text "L298N" size 3 depth 0.05 at 4, -14, 1.6 color #fef2f2',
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
            // Its lead out of the end, brown (ground), red (+5 V), orange (signal)
            'lead_ground: cylinder 1, 14 sides 12 at 11.4, -1.1, 3 turn 0, 90, 0 color #78350f',
            'lead_power: cylinder 1, 14 sides 12 at 11.4, 0, 3 turn 0, 90, 0 color #dc2626',
            'lead_signal: cylinder 1, 14 sides 12 at 11.4, 1.1, 3 turn 0, 90, 0 color #f97316',
        ].join('\n'),
    bb_pir: () =>
        [
            '// An HC-SR501 PIR motion sensor: its white lens over the sensor, three pins below',
            "// 32.2 × 24.3 mm, as its datasheet draws it: the Fresnel lens on top; under the board the pins, the two knobs (sensitivity, time), the trigger jumper, the BISS0001 chip, its regulator and capacitor -- each of the system's own parts",
            // The lens's dome first, trimmed to stand on its foot: a hole
            // cuts what is above it, and the board isn't yet
            'lens: sphere 23 at 0, 0, -7.3 color #f8fafc',
            'lens_cut: hole box 30, 30, 20 at 0, 0, -15.8',
            'lens_foot: box 23.5, 23.5, 3 round 1 at 0, 0, 1.2 color #f8fafc',
            'pcb: box 32.2, 24.3, 1.2 color #166534',
            'mount_holes: hole cylinder 2.2, 3 at 0, 0, -1 repeat 2 every 29 along x',
            // Underneath, each turned over to hang from the board's underside
            'pins: component system:header_3 at 0, -10.4, 0 turn 180, 0, 0',
            'knobs: component system:trimmer_6mm at 8.6, -6.6, 0 turn 180, 0, 0 repeat 2 every 7.4 along x',
            'trigger_jumper: component system:jumper_3 at -11.5, -6.6, 0 turn 180, 0, 90',
            'chip: component system:soic_16 at -2, 3.5, 0 turn 180, 0, 0',
            'regulator: component system:sot_23 at 6, 8, 0 turn 180, 0, 0',
            'capacitor: component system:capacitor_5x7 at 11.5, 6, 0 turn 180, 0, 0',
        ].join('\n'),
};

/** A system design used whole, saying first what it is. */
function whole(name: string) {
    return [
        `// ${systemDesigns()[`system:${name}`].title}`,
        `${name}: component system:${name}`,
    ].join('\n');
}

/**
 * A battery pack: its holder, and so many AA cells laid in it head to tail,
 * as cells in series are -- each the other way round from the one beside
 * it -- two of the system's designs put together.
 */
function batteryPack(cells: number) {
    const half = cells / 2;
    // The first slot's cell has its + towards the leads, the next its −
    const up = -(cells - 1) * 7.25 + (half - 1) * 14.5;

    return [
        `// A holder of ${cells} AA cells, ${cells * 1.5} V: red lead +, black lead −`,
        `holder: component system:aa_holder_${cells}`,
        // A cell stands on its − end: turned one way it lies + to +y, the
        // other + to -y. A row of copies is centred on where it is put
        `cells: component system:aa_cell at ${up}, -25.25, 9.5 turn -90, 0, 0 repeat ${half} every 29 along x`,
        // Turned end for end, and over about its length, so its + and −
        // face up as the others' do
        `cells_reversed: component system:aa_cell at ${up + 14.5}, 25.25, 9.5 turn 90, 180, 0 repeat ${half} every 29 along x`,
    ].join('\n');
}

/** A breadboard part's 3D design as built here, for its value. */
export const builtModelOf = (symbol: string, value: string): string | null =>
    MODELS[symbol]?.(value) ?? null;

/**
 * A breadboard part's 3D design as a design's text, for its value: as an
 * admin changed it, else as built; none for a part without one.
 */
export const modelOf = (symbol: string, value: string): string | null => {
    const built = builtModelOf(symbol, value);

    return editedModel(symbol, value, built) ?? built;
};

/** As many copies as a full breadboard's holes come to, and some. */
export const MODEL_COPIES = 1200;

/** The parts that have one. */
export const MODELLED = Object.keys(MODELS);

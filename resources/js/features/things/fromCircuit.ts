// A thing's parts read off a Circuits drawing (#168): the board in it (an
// ESP32 or an Uno), and each part wired to its pins as a thing's part -- a
// servo by its signal, a DHT22 by its data, a relay by IN, a pot's wiper as
// an analog sensor -- straight to a pin, or through one resistor (an LED's,
// an HC-SR04 echo's divider). The server checks and keeps them
// (App\Support\Things\ThingParts); the page and the server's Node read them
// the same way, here.
import { readCircuit } from '@/features/boards/circuit/netlist';
import type { Item } from '@/features/boards/model/items';

export type ThingPartGuess = {
    name: string;
    kind: string;
    pins: Record<string, string>;
    settings: Record<string, unknown>;
    // The part on the drawing it was read from: "RV1"
    from: string;
};

export type ThingPartsGuess = {
    board: 'esp32' | 'uno' | null;
    parts: ThingPartGuess[];
    // Parts on the drawing not wired to a board's pin, or of no kind a thing has
    left: string[];
};

const BOARDS: Record<string, 'esp32' | 'uno'> = {
    bb_esp32: 'esp32',
    bb_uno: 'uno',
};

// What each breadboard part is to a thing: its kind, its name to begin
// with, and which of its legs goes to which of the thing's pins
const KINDS: Record<
    string,
    {
        kind: string;
        name: string;
        pins: Record<string, string>;
        settings?: Record<string, unknown>;
    }
> = {
    bb_servo: { kind: 'servo', name: 'servo', pins: { SIG: 'signal' } },
    bb_relay: {
        kind: 'relay',
        name: 'relay',
        pins: { IN: 'signal' },
        settings: { active: 'low' },
    },
    bb_pot: { kind: 'analog', name: 'knob', pins: { w: 'signal' } },
    bb_ldr: {
        kind: 'analog',
        name: 'light',
        pins: { '1': 'signal', '2': 'signal' },
    },
    bb_soil: { kind: 'soil', name: 'soil', pins: { AOUT: 'signal' } },
    bb_dht22: { kind: 'dht22', name: 'dht', pins: { DATA: 'data' } },
    bb_dht22_module: {
        kind: 'dht22',
        name: 'dht',
        pins: { DATA: 'data' },
        settings: { module: true },
    },
    bb_hcsr04: {
        kind: 'hcsr04',
        name: 'distance',
        pins: { TRIG: 'trig', ECHO: 'echo' },
    },
    bb_button: {
        kind: 'button',
        name: 'button',
        pins: { '1': 'signal', '2': 'signal' },
    },
    bb_led: { kind: 'led', name: 'led', pins: { a: 'signal' } },
    bb_pir: { kind: 'input', name: 'pir', pins: { OUT: 'signal' } },
    bb_ir_line: { kind: 'input', name: 'line', pins: { DO: 'signal' } },
    bb_l298n: {
        kind: 'motor',
        name: 'motor',
        pins: { IN1: 'in1', IN2: 'in2', ENA: 'enable' },
    },
};

/** A board's pin as a thing names it: "GPIO4", "D9", "A0". */
const pinName = (board: 'esp32' | 'uno', pin: string) =>
    board === 'uno' ? pin.replace(/^(\d+)$/, 'D$1') : pin;

export function thingPartsOf(items: Item[]): ThingPartsGuess {
    const reading = readCircuit(items);
    const boardRow = reading.parts.find((row) => BOARDS[row.symbol.id]);

    if (!boardRow) {
        return {
            board: null,
            parts: [],
            left: reading.parts.map((row) => row.name),
        };
    }

    const board = BOARDS[boardRow.symbol.id];
    const netOf = (part: string, pin: string) =>
        reading.nets.find((net) =>
            net.pins.some((each) => each.part === part && each.pin === pin),
        );
    // The board's input and output pins on a net: not its supplies or grounds
    const boardPins = (net: ReturnType<typeof netOf>) =>
        (net?.pins ?? [])
            .filter(
                (each) =>
                    each.part === boardRow.name &&
                    !/^(GND\d?|3V3|5V|VIN|EN|RESET|IOREF|AREF|NC)$/.test(
                        each.pin,
                    ),
            )
            .map((each) => pinName(board, each.pin));
    // A board pin on a net, or one resistor away from it
    const reach = (net: ReturnType<typeof netOf>) => {
        const straight = boardPins(net);

        if (straight.length || !net) {
            return { pin: straight[0] ?? null, through: false };
        }

        for (const each of net.pins) {
            const row = reading.parts.find((one) => one.name === each.part);

            if (row?.symbol.sim !== 'resistor') continue;

            const other = row.symbol.pins.find((pin) => pin.name !== each.pin);
            const beyond = other ? boardPins(netOf(row.name, other.name)) : [];

            if (beyond.length) {
                return { pin: beyond[0], through: true };
            }
        }

        return { pin: null, through: false };
    };

    const parts: ThingPartGuess[] = [];
    const left: string[] = [];
    const used = new Map<string, number>();

    for (const row of reading.parts) {
        if (row === boardRow || row.symbol.sim === 'resistor') continue;

        const as = KINDS[row.symbol.id];

        if (!as) {
            // Breadboards and wires aren't parts; anything else is said
            if (row.symbol.role !== 'breadboard') left.push(row.name);
            continue;
        }

        const pins: Record<string, string> = {};
        let divided = false;

        for (const [leg, slot] of Object.entries(as.pins)) {
            if (pins[slot]) continue;

            const { pin, through } = reach(netOf(row.name, leg));

            if (pin) {
                pins[slot] = pin;
                divided ||= slot === 'echo' && through;
            }
        }

        const needed = Object.values(as.pins).filter(
            (slot) => slot !== 'enable',
        );

        if (!needed.every((slot) => pins[slot])) {
            left.push(row.name);
            continue;
        }

        const count = (used.get(as.name) ?? 0) + 1;
        used.set(as.name, count);
        parts.push({
            name: count === 1 ? as.name : `${as.name}_${count}`,
            kind: as.kind,
            pins,
            settings: {
                ...as.settings,
                ...(as.kind === 'hcsr04' ? { echo_divided: divided } : {}),
            },
            from: row.name,
        });
    }

    return { board, parts, left };
}

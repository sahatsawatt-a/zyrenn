// Each part worked out as pieces the solver knows (circuit/solve.ts): a
// resistor, a source, a switch, a diode -- standing for what it does now,
// as its state and how it is taken (settle.ts) say.
import { quantity } from '@/features/boards/circuit/solve';
import { ohmsOf } from '../bands';
import { bulbRating } from '../bulbs';
import { recordOf, variantOf } from '../catalogue';
import { irLine, ldrOhms } from '../world';
import { boardPieces } from './arduino';
import { TRANSISTORS, acOf } from './common';
import type { Taken } from './settle';
import type { BenchState } from './types';
import { whole } from './wiring';
import type { Wiring } from './wiring';

/** The pieces of every part, put on emptied nets. */
export const buildPieces = (
    wiring: Wiring,
    state: BenchState,
    { conducting, driving, jumpered, lampOhms, energised }: Taken,
) => {
    const { reading, nets, pieces, add, netOf, inner } = wiring;

    pieces.length = 0;
    nets.forEach((net) => (net.pins = []));
    // The pins of real parts, put back on their nets: the pieces below
    // take their place

    for (const part of reading.parts) {
        const { name, value, item } = part;
        const on = (pin: string) => netOf(name, pin);

        switch (part.symbol.sim) {
            // Burnt out, each of these passes nothing
            case 'resistor':
                if (whole(part)) {
                    const nudge = state.nudged?.get(item.id);

                    add(
                        name,
                        'resistor',
                        nudge
                            ? String((quantity(value || '220') ?? 220) * nudge)
                            : value || '220',
                        [on('1'), on('2')],
                    );
                }
                break;
            case 'led':
                if (whole(part)) {
                    add(name, 'led', value || 'red', [on('a'), on('k')]);
                }
                break;
            case 'diode':
                if (whole(part)) {
                    add(name, 'diode', '0.7V', [on('a'), on('k')]);
                }
                break;
            // An AC adapter: its volts at this moment, behind its
            // transformer's windings. Not stepping, a cycle's middle: 0 V
            case 'ac': {
                const { volts, hertz } = acOf(value);
                const now =
                    state.time === undefined
                        ? 0
                        : volts *
                          Math.SQRT2 *
                          Math.sin(2 * Math.PI * hertz * state.time);
                const between = inner(`${name}~`);

                add(name, 'vsource', `${now.toFixed(6)}V`, [on('n'), between]);
                add(
                    `${name}_inside`,
                    'resistor',
                    String(
                        quantity(recordOf(part.symbol.id)?.inside ?? '') ?? 1.5,
                    ),
                    [between, on('l')],
                );
                break;
            }
            // An inductor: the wire it is wound of, and then -- steady --
            // nothing more; stepped through time, what lets its current
            // change over the step (step ÷ L, as a capacitor is stepped)
            // beside the current it carried a step ago
            case 'inductor': {
                const henries = quantity(value || '10m') ?? 0.01;
                const between = inner(`${name}~`);

                add(
                    `${name}_wire`,
                    'resistor',
                    String(
                        quantity(variantOf(part.symbol.id, value)?.dcr ?? '') ??
                            1,
                    ),
                    [on('1'), between],
                );

                if (state.step) {
                    add(
                        name,
                        'resistor',
                        String(Math.max(0.001, henries / state.step)),
                        [between, on('2')],
                    );
                    add(
                        `${name}_was`,
                        'isource',
                        `${(state.currents?.get(item.id) ?? 0).toFixed(9)}A`,
                        [between, on('2')],
                    );
                } else {
                    add(name, 'vsource', '0V', [between, on('2')]);
                }

                break;
            }
            // A bulb's filament, as hot as what is across it makes it
            case 'lamp':
                if (whole(part)) {
                    add(
                        name,
                        'resistor',
                        String(lampOhms.get(name) ?? bulbRating(value).ohms),
                        [on('1'), on('2')],
                    );
                }
                break;
            // Once charged, a capacitor passes nothing on DC: what leaks
            // through it is all, enough to read the volts across it.
            // With time going by it is its charge a moment ago, behind
            // what lets that change over the step -- step ÷ C, the way
            // a capacitor is stepped through time (backward Euler)
            case 'capacitor': {
                const [first, second] = part.symbol.pins.map((pin) =>
                    on(pin.name),
                );
                const farads = quantity(value || '100n');

                add(name, 'resistor', '1000000000', [first, second]);

                // Burst, it holds nothing
                if (state.step && farads && whole(part)) {
                    const inside = inner(`${name}~`);
                    const charge = state.charges?.get(item.id) ?? 0;

                    add(`${name}_charge`, 'battery', `${charge.toFixed(6)}V`, [
                        inside,
                        first,
                    ]);
                    add(
                        `${name}_step`,
                        'resistor',
                        String(Math.max(0.001, state.step / farads)),
                        [inside, second],
                    );
                }

                break;
            }
            // Turning, a motor's coil pushes back on what drives it, and
            // it draws its running current: taken as its value in ohms.
            // Starting, nothing pushes back yet: so many times as much
            case 'motor': {
                const ohms = quantity(value || part.symbol.value || '15') ?? 15;
                const start = recordOf(part.symbol.id)?.start ?? 1;

                add(
                    name,
                    'motor',
                    String(state.starting ? ohms / start : ohms),
                    [on('1'), on('2')],
                );
                break;
            }
            // A battery's volts sag across its own resistance as it is
            // asked for more
            case 'battery': {
                const inside = quantity(recordOf(part.symbol.id)?.inside ?? '');

                if (inside) {
                    const between = inner(`${name}~`);

                    add(name, 'battery', value || '3V', [on('-'), between]);
                    add(`${name}_inside`, 'resistor', String(inside), [
                        between,
                        on('+'),
                    ]);
                } else {
                    add(name, 'battery', value || '3V', [on('-'), on('+')]);
                }

                break;
            }
            case 'button':
                add(
                    name,
                    'switch',
                    state.pressed.has(item.id) ? 'closed' : 'open',
                    [on('1'), on('2')],
                );
                break;
            // Its inputs barely draw from the pins that drive them; each
            // output is joined to the motor's supply or to ground, as IN1
            // and IN2 say, or let go while ENA is low
            case 'driver': {
                const ground = on('GND');
                const supply = on('12V');
                const now = driving.get(name)!;

                for (const input of ['IN1', 'IN2', 'ENA']) {
                    add(`${name}_${input}`, 'resistor', '100k', [
                        on(input),
                        ground,
                    ]);
                }

                if (now.en || jumpered(name)) {
                    add(`${name}_out1`, 'resistor', '1.5', [
                        on('OUT1'),
                        now.in1 ? supply : ground,
                    ]);
                    add(`${name}_out2`, 'resistor', '1.5', [
                        on('OUT2'),
                        now.in2 ? supply : ground,
                    ]);
                }

                break;
            }
            // A servo draws a little from its supply and nothing from its
            // signal, which only says where its arm goes
            case 'servo':
                add(`${name}_draw`, 'resistor', '500', [on('VCC'), on('GND')]);
                add(`${name}_sig`, 'resistor', '100k', [on('SIG'), on('GND')]);
                break;
            // A motion sensor's OUT: 5 V while it sees motion (a click on
            // it, or the world outside), else pulled low; it draws a little
            // from its supply
            case 'pir': {
                const motion = state.world?.get(item.id)?.motion;

                add(`${name}_draw`, 'resistor', '50k', [on('VCC'), on('GND')]);

                if (motion === undefined ? item.on : motion >= 0.5) {
                    add(`${name}_out`, 'battery', '5V', [on('GND'), on('OUT')]);
                } else {
                    add(`${name}_out`, 'resistor', '10k', [
                        on('OUT'),
                        on('GND'),
                    ]);
                }

                break;
            }
            // A light sensor: 1 MΩ in the dark down to 1 kΩ in full light,
            // as its slider or the world outside says
            case 'ldr': {
                const light =
                    state.world?.get(item.id)?.light ??
                    state.knobs.get(item.id) ??
                    0.5;

                add(name, 'resistor', `${ldrOhms(light)}`, [on('1'), on('2')]);
                break;
            }
            // A DHT22: what it draws as it measures, and its DATA let go
            // between readings -- it only ever pulls the line down
            case 'dht': {
                const pullUp = quantity(recordOf(part.symbol.id)?.pullUp ?? '');

                add(`${name}_draw`, 'resistor', '3300', [on('VCC'), on('GND')]);
                add(`${name}_data`, 'resistor', '10000000', [
                    on('DATA'),
                    on('GND'),
                ]);

                // A module's board has the pull-up on it
                if (pullUp) {
                    add(`${name}_pull_up`, 'resistor', String(pullUp), [
                        on('VCC'),
                        on('DATA'),
                    ]);
                }

                break;
            }
            // A capacitive soil sensor: what it draws, and its AOUT from its
            // own regulator behind 10 kΩ -- about 2.8 V in dry air down to
            // 1.2 V in water, as its slider says -- while it has a supply
            case 'soil': {
                const wired = (pin: string) =>
                    reading.nets.some((net) =>
                        net.pins.some(
                            (each) => each.part === name && each.pin === pin,
                        ),
                    );
                const wet = Math.min(
                    1,
                    Math.max(0, state.knobs.get(item.id) ?? 0.5),
                );

                add(`${name}_draw`, 'resistor', '680', [on('VCC'), on('GND')]);

                if (wired('VCC') && wired('GND')) {
                    const out = inner(`${name}~out`);

                    add(
                        `${name}_out`,
                        'battery',
                        `${(2.8 - 1.6 * wet).toFixed(3)}V`,
                        [on('GND'), out],
                    );
                    add(`${name}_out_r`, 'resistor', '10000', [
                        out,
                        on('AOUT'),
                    ]);
                }

                break;
            }
            // A relay module that switches on LOW, through an optocoupler:
            // VCC through 1 kΩ and the optocoupler's and its light's LEDs
            // to IN. Pulled in, its coil across VCC and COM joined to NO;
            // let go, COM joined to NC
            case 'relay': {
                const lit = inner(`${name}~in`);
                const pulled = energised.get(name) ?? false;

                add(`${name}_in_r`, 'resistor', '1000', [on('VCC'), lit]);
                add(`${name}_in`, 'diode', '2.9V', [lit, on('IN')]);
                add(`${name}_draw`, 'resistor', '2000', [on('VCC'), on('GND')]);

                if (pulled) {
                    add(`${name}_coil`, 'resistor', '70', [
                        on('VCC'),
                        on('GND'),
                    ]);
                }

                add(`${name}~no`, 'switch', pulled ? 'closed' : 'open', [
                    on('COM'),
                    on('NO'),
                ]);
                add(`${name}~nc`, 'switch', pulled ? 'open' : 'closed', [
                    on('COM'),
                    on('NC'),
                ]);
                break;
            }
            // An HC-SR04: what it draws, its TRIG an input, its ECHO held
            // LOW but while it answers -- timed in the chip's cycles
            // (arduino/ranger.ts), far too quick for this to follow
            case 'ultrasonic':
                add(`${name}_draw`, 'resistor', '330', [on('VCC'), on('GND')]);
                add(`${name}_trig`, 'resistor', '100k', [
                    on('TRIG'),
                    on('GND'),
                ]);
                add(`${name}_echo`, 'resistor', '1k', [on('ECHO'), on('GND')]);
                break;
            // A TCRT5000 line sensor module over a light floor or a dark
            // line (a click on it, or the world outside): its LM393's DO
            // pulled up by 10 kΩ and pulled LOW over a light floor, its AO
            // the phototransistor under 10 kΩ (world.ts irLine)
            case 'irline': {
                const { high, ohms } = irLine(
                    state.world?.get(item.id)?.line ?? (item.on ? 1 : 0),
                );

                add(`${name}_draw`, 'resistor', '250', [on('VCC'), on('GND')]);
                add(`${name}_do_up`, 'resistor', '10k', [on('VCC'), on('DO')]);

                if (!high) {
                    add(`${name}_do`, 'resistor', '50', [on('DO'), on('GND')]);
                }

                add(`${name}_ao_up`, 'resistor', '10k', [on('VCC'), on('AO')]);
                add(`${name}_ao`, 'resistor', String(ohms), [
                    on('AO'),
                    on('GND'),
                ]);
                break;
            }
            // Its middle leg to the left one, or slid over, the right
            case 'switch':
                add(`${name}_left`, 'switch', item.on ? 'open' : 'closed', [
                    on('c'),
                    on('1'),
                ]);
                add(`${name}_right`, 'switch', item.on ? 'closed' : 'open', [
                    on('c'),
                    on('2'),
                ]);
                break;
            case 'pot': {
                const ohms = ohmsOf(value) ?? 10000;
                const turned = Math.min(
                    1,
                    Math.max(0, state.knobs.get(item.id) ?? 0.5),
                );

                add(
                    `${name}_1w`,
                    'resistor',
                    String(Math.max(1, ohms * turned)),
                    [on('1'), on('w')],
                );
                add(
                    `${name}_w2`,
                    'resistor',
                    String(Math.max(1, ohms * (1 - turned))),
                    [on('w'), on('2')],
                );
                break;
            }
            case 'npn': {
                const kind = TRANSISTORS[part.symbol.id] ?? TRANSISTORS.bb_npn;
                const now = conducting.get(name);

                // Failed, as they mostly do, shorted: its collector and
                // emitter joined whatever its base does
                if (!whole(part)) {
                    add(`${name}_ce`, 'resistor', '0.5', [on('c'), on('e')]);
                    break;
                }

                add(`${name}_be`, 'diode', `${kind.drop}V`, [on('b'), on('e')]);

                if (now === 'on') {
                    add(`${name}_ce`, 'resistor', '0.5', [on('c'), on('e')]);
                } else if (typeof now === 'number') {
                    add(`${name}_ce`, 'isource', `${now}`, [on('c'), on('e')]);
                }

                break;
            }
            case 'arduino':
                boardPieces(wiring, state, part);
                break;
        }
    }
};

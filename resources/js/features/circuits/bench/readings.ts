// Each part read as it was solved: what it shows (an LED's glow, a motor's
// speed, a transistor on or off, a servo's angle) and what is wrong with it
// as it runs, said with how to put it right.
import { quantity, written } from '@/features/boards/circuit/solve';
import {
    BULB_BLOWS,
    BULB_DARK,
    BULB_HOT,
    BULB_WARM,
    bulbGlow,
    bulbLife,
    bulbRating,
} from '../bulbs';
import { recordOf } from '../catalogue';
import { advise, lampAdvice, ledAdvice, roundAgain } from './advice';
import { readBoard } from './arduino';
import { LED_FULL, SHORTED, charging, ledMost } from './common';
import type { Run } from './once';
import { whole } from './wiring';

/** Each part's reading, and what is wrong with it as it runs. */
export const readParts = (run: Run) => {
    const {
        state,
        reading,
        parts,
        warnings,
        breaks,
        troubled,
        answer,
        at,
        netOf,
        conducting,
        driving,
        jumpered,
        energised,
        charges,
        currents,
    } = run;

    for (const part of reading.parts) {
        const { name, item } = part;
        const got = answer(name);

        // Broken: what is across it, and what a shorted one lets through;
        // what broke it is said by withBroken
        if (!whole(part)) {
            const [first, second] = part.symbol.pins;
            parts.set(item.id, {
                voltage:
                    first && second
                        ? at(netOf(name, first.name)) -
                          at(netOf(name, second.name))
                        : 0,
                current: Math.abs(answer(`${name}_ce`)?.current ?? 0),
            });
            continue;
        }

        switch (part.symbol.sim) {
            case 'led': {
                const current = got?.current ?? 0;
                const backwards = -(got?.voltage ?? 0);
                // On AC, held to what heats it: its rms over the last cycle
                const heats = state.cycle?.get(name)?.rms ?? current;

                parts.set(item.id, {
                    voltage: got?.voltage ?? 0,
                    current,
                    glow: Math.max(0, Math.min(1, current / LED_FULL)),
                });

                if (heats > ledMost()) {
                    breaks.push({ item: item.id, name, what: 'part' });
                    troubled(item.id, {
                        level: 'danger',
                        tag: `${Math.round(heats * 1000)} mA!`,
                    });
                    warnings.push(
                        `${name} would burn out: about ${Math.round(heats * 1000)} mA flows through it, and an LED takes about 20 mA. A resistor in line with it holds the current back: a bigger one, if it has one already.`,
                    );
                    ledAdvice(run, part, heats);
                } else if (backwards > 5) {
                    // More than 5 V backwards breaks down its junction: on
                    // AC, every other half of each cycle
                    troubled(item.id, { level: 'danger', tag: 'Reverse!' });
                    warnings.push(
                        `${name} has ${written(backwards, 'V')} across it backwards: an LED takes 5 V that way at most.`,
                    );
                    advise(
                        run,
                        part,
                        state.time !== undefined
                            ? `Put a diode (1N4148 or 1N4001) across ${name} the other way round, its stripe to ${name}'s long leg: it carries the other half of each cycle, and ${name} never has more than 0.7 V backwards.`
                            : `Turn ${name} round where it is, so its longer leg (+) goes where its shorter one is.`,
                        state.time !== undefined ? null : roundAgain(run, part),
                    );
                } else if (backwards > 1 && state.time === undefined) {
                    troubled(item.id, { level: 'caution', tag: 'Backwards' });
                    warnings.push(
                        `${name} is in backwards: turn it round, its longer leg to +.`,
                    );
                    advise(
                        run,
                        part,
                        `Turn ${name} round where it is, so its longer leg (+) goes where its shorter one is.`,
                        roundAgain(run, part),
                    );
                }

                break;
            }
            // Lit as hot as it runs; over its volts whiter and shorter-lived,
            // and well over, blown
            case 'lamp': {
                const rating = bulbRating(part.value);
                const voltage = got?.voltage ?? 0;
                // On AC its filament is as hot as its rms volts
                const across = state.warm?.get(name) ?? Math.abs(voltage);
                const over = across / rating.volts;
                const is = written(across, 'V');
                const made = written(rating.volts, 'V');
                const life = bulbLife(rating, across);
                const share =
                    life < 0.01
                        ? 'under 1%'
                        : `about ${Math.round(life * 100)}%`;

                parts.set(item.id, {
                    voltage,
                    current: got?.current ?? 0,
                    glow: state.starting
                        ? 0
                        : Math.min(3, bulbGlow(rating, across)),
                });

                if (state.starting) {
                    break;
                }

                if (over >= BULB_BLOWS) {
                    breaks.push({ item: item.id, name, what: 'part' });
                    troubled(item.id, { level: 'danger', tag: `${is}!` });
                    warnings.push(
                        `${name} would blow: ${is} across it is far more than the ${made} it is made for, and its filament melts through.`,
                    );
                    lampAdvice(run, part, across);
                } else if (over > BULB_WARM) {
                    troubled(item.id, {
                        level: over > BULB_HOT ? 'danger' : 'caution',
                        tag: `${is}!`,
                    });
                    warnings.push(
                        over > BULB_HOT
                            ? `${name} has ${is} across it: far more than the ${made} it is made for. It glows white-hot and soon burns out, lasting ${share} as long as it would.`
                            : `${name} has ${is} across it: more than the ${made} it is made for. It glows whiter and wears out sooner, lasting ${share} as long as it would.`,
                    );
                    lampAdvice(run, part, across);
                } else if (over > 0.05 && over < BULB_DARK) {
                    troubled(item.id, { level: 'caution', tag: 'Too dim' });
                    warnings.push(
                        `${name} gets ${is} of the ${made} it is made for: too little to light it, its filament only warms.`,
                    );
                    lampAdvice(run, part, across);
                }

                break;
            }
            case 'motor': {
                const voltage = got?.voltage ?? 0;
                parts.set(item.id, {
                    voltage,
                    current: got?.current ?? 0,
                    speed: Math.max(-2, Math.min(2, voltage / 3)),
                });
                break;
            }
            case 'npn': {
                const now = conducting.get(name);
                const through = answer(`${name}_ce`);
                parts.set(item.id, {
                    voltage: through?.voltage ?? 0,
                    current: through?.current ?? 0,
                    state:
                        now === 'on'
                            ? 'on'
                            : now === 'off'
                              ? 'off'
                              : 'part way',
                });
                break;
            }
            case 'servo': {
                const supply = answer(`${name}_draw`);
                // The pulse on whichever pin its signal is wired to
                const signal = reading.nets
                    .find((net) =>
                        net.pins.some(
                            (pin) => pin.part === name && pin.pin === 'SIG',
                        ),
                    )
                    ?.pins.map((pin) =>
                        state.pulses?.get(`${pin.part}.${pin.pin}`),
                    )
                    .find((pulse) => pulse !== undefined);
                const powered = Math.abs(supply?.voltage ?? 0) > 4;

                parts.set(item.id, {
                    voltage: supply?.voltage ?? 0,
                    current: Math.abs(supply?.current ?? 0),
                    ...(powered && signal !== undefined
                        ? {
                              angle: Math.round(
                                  Math.min(
                                      180,
                                      Math.max(
                                          0,
                                          ((signal - 0.544) / (2.4 - 0.544)) *
                                              180,
                                      ),
                                  ),
                              ),
                          }
                        : {}),
                });
                break;
            }
            case 'driver': {
                const now = driving.get(name)!;
                const on = now.en || jumpered(name);
                const out = answer(`${name}_out1`);

                parts.set(item.id, {
                    voltage: out?.voltage ?? 0,
                    current: Math.abs(out?.current ?? 0),
                    mode: !on
                        ? 'coasting'
                        : now.in1 === now.in2
                          ? 'brake'
                          : now.in1
                            ? 'forward'
                            : 'backward',
                });
                break;
            }
            case 'inductor': {
                const current =
                    (answer(name)?.current ?? 0) +
                    (answer(`${name}_was`)?.current ?? 0);
                const was = state.currents?.get(item.id) ?? 0;

                parts.set(item.id, {
                    voltage: at(netOf(name, '1')) - at(netOf(name, '2')),
                    current,
                });

                if (state.step) {
                    currents.set(item.id, current);
                    run.settling ||= charging(current, was, state.step);
                }

                break;
            }
            case 'capacitor': {
                const [first, second] = part.symbol.pins.map((pin) =>
                    at(netOf(name, pin.name)),
                );
                const voltage = first - second;
                const was = state.charges?.get(item.id) ?? 0;

                parts.set(item.id, {
                    voltage,
                    current: answer(`${name}_step`)?.current ?? 0,
                });

                if (state.step) {
                    charges.set(item.id, voltage);
                    run.settling ||= charging(voltage, was, state.step);
                }

                // One that has a + leg, the wrong way round
                if (part.symbol.pins[0].name === '+' && voltage < -1) {
                    breaks.push({ item: item.id, name, what: 'part' });
                    troubled(item.id, { level: 'danger', tag: 'Backwards' });
                    warnings.push(
                        `${name} is in backwards: its + leg (the longer) to the higher side, the striped side to ground. The wrong way round it bulges and can burst.`,
                    );
                    advise(
                        run,
                        part,
                        `Turn ${name} round where it is: its + leg to the higher side, the stripe to ground.`,
                        roundAgain(run, part),
                    );
                }

                break;
            }
            case 'battery': {
                const current = Math.abs(got?.current ?? 0);
                // What it holds, at what it is asked for
                const holds = quantity(
                    recordOf(part.symbol.id)?.capacity ?? '',
                );
                parts.set(item.id, {
                    voltage: at(netOf(name, '+')) - at(netOf(name, '-')),
                    current,
                    ...(holds && current > 1e-6
                        ? { lasts: holds / current }
                        : {}),
                });

                if (current > SHORTED) {
                    troubled(item.id, {
                        level: 'danger',
                        tag: `Shorted: ${current.toFixed(1)} A`,
                    });
                    warnings.push(
                        `${name} is shorted: about ${current.toFixed(1)} A flows straight from its + to its −. Find the wire that joins them with nothing in between.`,
                    );
                }

                break;
            }
            // What a sensor module draws, across its supply legs
            case 'dht':
            case 'soil': {
                const draw = answer(`${name}_draw`);

                parts.set(item.id, {
                    voltage: draw?.voltage ?? 0,
                    current: Math.abs(draw?.current ?? 0),
                });
                break;
            }
            // A relay module: its supply, what it draws -- its coil most of
            // all -- and whether it is pulled in
            case 'relay': {
                const drawn = ['_coil', '_in', '_draw'].reduce(
                    (sum, piece) =>
                        sum + Math.abs(answer(`${name}${piece}`)?.current ?? 0),
                    0,
                );

                parts.set(item.id, {
                    voltage: at(netOf(name, 'VCC')) - at(netOf(name, 'GND')),
                    current: drawn,
                    state: energised.get(name) ? 'on' : 'off',
                });
                break;
            }
            // Its two halves either side of the wiper, read as one: the
            // volts from end to end, what goes through it, and its wiper's
            case 'pot': {
                const half = (piece: string) =>
                    Math.abs(answer(`${name}_${piece}`)?.current ?? 0);

                parts.set(item.id, {
                    voltage: at(netOf(name, '1')) - at(netOf(name, '2')),
                    current: Math.max(half('1w'), half('w2')),
                    wiper: at(netOf(name, 'w')),
                });
                break;
            }
            case 'arduino':
                readBoard(run, part);
                break;
            default:
                parts.set(item.id, {
                    voltage: got?.voltage ?? 0,
                    current: got?.current ?? 0,
                });
        }
    }
};

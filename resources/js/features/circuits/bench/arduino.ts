// An Arduino or an ESP32 on the bench: its own supplies and the pins a
// sketch drives, as pieces to solve, and then each wired pin held to what
// a pin gives and takes -- too much asked of it, too many volts on it, an
// input floating or between HIGH and LOW.
import type { Net } from '@/features/boards/circuit/parse';
import { written } from '@/features/boards/circuit/solve';
import { boardOf } from '../boards';
import { said, valueAtLeast } from '../fixes';
import { advise, pinAdvice } from './advice';
import type { Run } from './once';
import type { BenchState } from './types';
import { brokenOf } from './wiring';
import type { Row, Wiring } from './wiring';

/** A board's supply pins and driven pins, as pieces. */
export const boardPieces = (
    { nets, where, add, netOf }: Wiring,
    state: BenchState,
    part: Row,
) => {
    const { name } = part;
    const on = (pin: string) => netOf(name, pin);
    const board = boardOf(part.symbol.id);
    const ground = on(board.ground);
    ground.kind = 'ground';

    // Its own supply, from the USB lead: 5V and 3V3 pins
    // (an ESP32's VIN and 3V3)
    for (const { pin, volts, ohms } of board.supplies) {
        if (where.has(`${name}.${pin}`)) {
            const inside: Net = {
                name: `${name}.${pin}~`,
                named: false,
                kind: 'wire',
                pins: [],
            };
            nets.push(inside);
            add(`${name}_${pin}_supply`, 'vsource', `${volts}V`, [
                ground,
                inside,
            ]);
            add(`${name}_${pin}_out`, 'resistor', String(ohms), [
                inside,
                on(pin),
            ]);
        }
    }

    // Each pin it drives, behind what a real pin sags by --
    // not one that only reads, whatever it is set to
    for (const pin of part.symbol.pins) {
        const drive = state.pins.get(`${name}.${pin.name}`);

        if (
            brokenOf(part).has(pin.name) ||
            drive === undefined ||
            drive === null ||
            board.inputOnly.includes(pin.name) ||
            !where.has(`${name}.${pin.name}`)
        ) {
            continue;
        }

        const inside: Net = {
            name: `${name}.${pin.name}~`,
            named: false,
            kind: 'wire',
            pins: [],
        };
        nets.push(inside);
        // Pulled up, it is held at its logic volts by its
        // weak resistor inside: a button to ground pulls it down
        add(
            `${name}_${pin.name}_drive`,
            'vsource',
            drive === 'pullup' ? `${board.logic}V` : `${drive}V`,
            [ground, inside],
        );
        add(
            `${name}_${pin.name}_pin`,
            'resistor',
            String(drive === 'pullup' ? board.pullUp : board.pinOhms),
            [inside, on(pin.name)],
        );
    }
};

/** What is said of each of a board's wired pins, and of all of them together. */
export const readBoard = (run: Run, part: Row) => {
    const {
        state,
        reading,
        where,
        netOf,
        at,
        answer,
        troubled,
        warnings,
        breaks,
        surges,
        starts,
        pins: arduinoPins,
    } = run;
    const { name, item } = part;
    const board = boardOf(part.symbol.id);
    const amps = (current: number) => `${Math.round(current * 1000)} mA`;

    for (const pin of part.symbol.pins) {
        const key = `${name}.${pin.name}`;

        if (
            !where.has(key) ||
            // Dead: said by withBroken
            brokenOf(part).has(pin.name) ||
            // Wired to something else, not only to its own
            // other name (SDA is A4)
            !reading.nets.some(
                (net) =>
                    net.pins.some(
                        (each) => each.part === name && each.pin === pin.name,
                    ) && net.pins.some((each) => each.part !== name),
            )
        ) {
            continue;
        }

        const set = state.pins.get(key) ?? null;
        // One that only reads drives nothing, whatever it is set to
        const only = board.inputOnly.includes(pin.name);
        const driven = only ? null : set;
        const drive = typeof driven === 'number' ? driven : null;
        const current = Math.abs(
            answer(`${name}_${pin.name}_pin`)?.current ?? 0,
        );

        if (board.power.test(pin.name)) {
            const supply = board.supplies.find((each) => each.pin === pin.name);
            const given = Math.abs(
                answer(`${name}_${pin.name}_out`)?.current ?? 0,
            );

            // USB's: motors starting on it reset the board
            if (supply?.usb && state.starting && given > supply.most) {
                surges.push({
                    item: item.id,
                    name,
                    tag: 'Resets',
                    text: `As ${starts}, for a moment ${name}'s ${pin.name} pin is asked for ${given.toFixed(2)} A: more than the 0.5 A USB gives, so the board may reset each time.`,
                    fix: `Power the motors from a battery pack of their own, its − joined to ${name}'s GND.`,
                });
            } else if (supply?.usb && given > supply.gives) {
                troubled(item.id, {
                    level: 'danger',
                    pin: pin.name,
                    tag: `${given.toFixed(2)} A!`,
                });
                warnings.push(
                    `${name}'s ${pin.name} pin is asked for ${given.toFixed(2)} A: ${supply.said}. Give the motors a battery of their own.`,
                );
                advise(run, part, supply.fix.replace('{name}', name));
            } else if (supply && !supply.usb && given > supply.gives) {
                const danger = given > supply.most;

                troubled(item.id, {
                    level: danger ? 'danger' : 'caution',
                    pin: pin.name,
                    tag: `${amps(given)}${danger ? '!' : ''}`,
                });
                warnings.push(
                    `${name}'s ${pin.name} pin is asked for ${amps(given)}: ${supply.said}${danger ? ', and its regulator overheats' : ''}.`,
                );
                advise(run, part, supply.fix);
            }

            continue;
        }

        const level = at(netOf(name, pin.name));

        arduinoPins.push({
            part: name,
            pin: pin.name,
            volts: drive,
            level,
            current,
        });

        // More than its pins take: a 5 V sensor on a 3.3 V board.
        // Brought down by two resistors, worked out for it
        if (level > board.tolerates + 0.05 && drive === null) {
            troubled(item.id, {
                level: 'danger',
                pin: pin.name,
                tag: `${written(level, 'V')}!`,
            });
            warnings.push(
                `${name} pin ${pin.name} has ${written(level, 'V')} on it: a ${board.logic} V board's pins take ${board.tolerates} V at most, and this harms it.`,
            );
            const top = 10000;
            const bottom = valueAtLeast(
                'bb_resistor',
                (top * board.logic) / Math.max(0.1, level - board.logic),
            );

            advise(
                run,
                part,
                bottom
                    ? `Bring it down with two resistors: ${said(top, 'Ω')} from what drives it to pin ${pin.name}, and ${said(bottom, 'Ω')} from pin ${pin.name} to GND -- about ${written((level * bottom) / (top + bottom), 'V')} then. Or a level shifter.`
                    : `Bring it down with a level shifter between them.`,
            );
        }

        // Set to drive, a pin that only reads: it can't
        if (only && typeof set === 'number') {
            troubled(item.id, {
                level: 'caution',
                pin: pin.name,
                tag: 'Input only',
            });
            warnings.push(
                `${name} pin ${pin.name} only reads: it can't drive anything, so what is on it gets nothing.`,
            );
            advise(
                run,
                part,
                `Drive it from a pin that can: GPIO 4, 5, 13, 16 to 19, 21 to 23, 25 to 27 or 32, 33.`,
            );
        } else if (only && set === 'pullup') {
            troubled(item.id, {
                level: 'caution',
                pin: pin.name,
                tag: 'No pull-up',
            });
            warnings.push(
                `${name} pin ${pin.name} has no pull-up inside: INPUT_PULLUP leaves it floating.`,
            );
            advise(
                run,
                part,
                `Put a 10 kΩ resistor from pin ${pin.name} to 3V3, or use a pin with a pull-up of its own.`,
            );
        }

        // Held HIGH as it starts, a strapping pin stops it starting
        if (
            board.notHighAtStart.includes(pin.name) &&
            drive === null &&
            level > board.high
        ) {
            troubled(item.id, {
                level: 'caution',
                pin: pin.name,
                tag: 'HIGH at start',
            });
            warnings.push(
                `${name} pin ${pin.name} is held HIGH: as the board starts that sets its flash to 1.8 V, and it won't boot.`,
            );
            advise(
                run,
                part,
                `Move what holds it HIGH to another pin, or let it be LOW as the board starts.`,
            );
        }

        // An input with only a button on it: while the button is
        // up nothing holds it, and it reads whatever it picks up.
        // A pin nothing has set yet is one, as on a board just
        // switched on
        if (driven === null) {
            const sims = new Set(
                netOf(name, pin.name).pins.map(
                    (each) =>
                        reading.parts.find((row) => row.name === each.part)
                            ?.symbol.sim,
                ),
            );

            if (
                (sims.has('button') || sims.has('switch')) &&
                !sims.has('resistor') &&
                !sims.has('pot') &&
                set !== 'pullup'
            ) {
                troubled(item.id, {
                    level: 'caution',
                    pin: pin.name,
                    tag: 'Floating',
                });
                warnings.push(
                    `${name} pin ${pin.name} floats while the button is up: nothing holds it high or low, so it reads at random.`,
                );
                advise(
                    run,
                    part,
                    only
                        ? `Put a 10 kΩ resistor from pin ${pin.name} to 3V3, with the button's other side to GND: it reads LOW when pressed. It has no pull-up of its own.`
                        : `In the sketch, pinMode(${board.number(pin.name)}, INPUT_PULLUP), with the button's other side to GND: it reads LOW when pressed. Or put a 10 kΩ resistor from pin ${pin.name} to GND.`,
                );
            }
        }

        // An input reads HIGH from one level and LOW below
        // another: in between, it may read either. Not a pin
        // analogRead reads, where any volts at all are a reading
        if (
            (driven === null || driven === 'pullup') &&
            !board.analog(pin.name) &&
            level > board.low &&
            level < board.high
        ) {
            troubled(item.id, {
                level: 'caution',
                pin: pin.name,
                tag: written(level, 'V'),
            });
            warnings.push(
                `${name} pin ${pin.name} is at ${written(level, 'V')}: an input reads HIGH from ${written(board.high, 'V')} and LOW below ${written(board.low, 'V')}, and in between may read either.`,
            );
            advise(
                run,
                part,
                `Move it clear of the middle: change the resistors that set it (a divider's lower one smaller for LOW, larger for HIGH), or read it with analogRead on ${board.sketch ? 'an A pin' : 'a pin that reads volts'} and compare it in the sketch.`,
            );
        }

        if (current > board.most) {
            breaks.push({ item: item.id, name, what: pin.name });
            troubled(item.id, {
                level: 'danger',
                pin: pin.name,
                tag: `${amps(current)}!`,
            });
            warnings.push(
                `${name} pin ${pin.name} is asked for ${amps(current)}: a pin gives ${amps(board.safe)} safely and ${amps(board.most)} at the most, and would be damaged. It can't give it: its voltage falls away and the board keeps resetting, so what it drives won't run. Drive this through a transistor.`,
            );
            pinAdvice(run, part, pin.name, current);
        } else if (current > board.safe) {
            troubled(item.id, {
                level: 'caution',
                pin: pin.name,
                tag: amps(current),
            });
            warnings.push(
                `${name} pin ${pin.name} gives ${amps(current)}, more than the ${amps(board.safe)} a pin should give for long.`,
            );
            pinAdvice(run, part, pin.name, current);
        }
    }

    // All its pins together: an Uno's chip passes 200 mA at the
    // most through its supply pins, whatever each pin gives --
    // when more than one pin gives it: one alone is said above
    const giving = arduinoPins.filter(
        (each) => each.part === name && each.current > 0.001,
    );
    const together = giving.reduce((all, each) => all + each.current, 0);

    if (board.total && giving.length > 1 && together > board.total[0]) {
        const danger = together > board.total[1];

        troubled(item.id, {
            level: danger ? 'danger' : 'caution',
            tag: `${amps(together)} in all${danger ? '!' : ''}`,
        });
        warnings.push(
            `${name}'s pins give ${amps(together)} together: the chip passes ${amps(board.total[1])} at the most in all${danger ? ', and would be damaged' : `, and runs warm past ${amps(board.total[0])}`}, however little each pin gives.`,
        );
        advise(
            run,
            part,
            `Drive the heaviest through transistors from their own supply, or give the LEDs bigger resistors: 5 mA is bright enough for a light that only says something is on.`,
        );
    }
};

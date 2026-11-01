// What is wired wrong, as it is wired rather than as it runs: a leg joined
// to nothing, a part shorted by the strip it stands in, a button always
// pressed, a motor with no diode, too few volts for a part to run on, and
// a battery whose loop isn't closed.
import { written } from '@/features/boards/circuit/solve';
import { amountOf, recordOf, variantOf } from '../catalogue';
import { asOther, batteriesBy, quarterTurned } from '../fixes';
import { advise, changing } from './advice';
import type { Run } from './once';
import type { Row } from './wiring';

const netWith = ({ reading }: Run, part: string, pin: string) =>
    reading.nets.find((net) =>
        net.pins.some((each) => each.part === part && each.pin === pin),
    );
const alone = (run: Run, part: string, pin: string) =>
    (netWith(run, part, pin)?.pins ?? []).every((each) => each.part === part);

/**
 * A part with one leg joined and another joined to nothing: on a
 * breadboard, a leg one row off -- the commonest slip of all. Said on that
 * leg; a part not wired in at all is still being placed, and isn't.
 */
export const legsJoinedToNothing = (run: Run) => {
    const { reading, troubled, warnings } = run;

    for (const row of reading.parts) {
        const symbol = row.symbol;

        // An Uno, a driver board, a switch's other side and a pot used as a
        // rheostat have legs that are rightly left alone
        if (
            !symbol.real ||
            !symbol.sim ||
            ['arduino', 'driver', 'switch', 'pot'].includes(symbol.sim)
        ) {
            continue;
        }

        // Its legs, those joined inside it (a button's two sides) as one
        const legs = symbol.pins.flatMap((pin) => {
            const bus = symbol.buses?.find((each) => each.includes(pin.name));

            return !bus ? [[pin.name]] : bus[0] === pin.name ? [bus] : [];
        });
        const loose = legs.filter((leg) =>
            leg.every((pin) => alone(run, row.name, pin)),
        );

        if (!loose.length || loose.length === legs.length) {
            continue;
        }

        for (const [leg] of loose) {
            troubled(row.item.id, {
                level: 'caution',
                pin: leg,
                tag: 'Joined to nothing',
            });
            warnings.push(
                `${row.name}'s leg ${leg} is joined to nothing, so nothing flows through ${row.name}. Put it in a row with what it should meet, or wire that row in.`,
            );
        }
    }
};

/** What is wired so it can't work as meant. */
export const wiredSoItCantWork = (run: Run) => {
    const { items, reading, where, netOf, result, troubled, warnings, fixes } =
        run;
    const placed = (row: Row, pin: string) => where.has(`${row.name}.${pin}`);
    // Stood in holes, no wire to it: where it stands is what joins it
    const unwired = (row: Row) =>
        !items.some(
            (item) =>
                item.from?.item === row.item.id ||
                item.to?.item === row.item.id,
        );

    for (const row of reading.parts) {
        const sim = row.symbol.sim ?? '';
        const pins = row.symbol.pins.map((pin) => pin.name);

        // A part the netlist found shorted, no wire to either leg: the strip
        // it stands in joins them, and turned it stands across two
        const shorted = `${row.name} is shorted: both its pins are on one net.`;

        if (pins.length === 2 && warnings.includes(shorted) && unwired(row)) {
            fixes.push({
                item: row.item.id,
                name: row.name,
                problem: shorted,
                fix: `Its legs are both in one strip. Turn ${row.name} a quarter round about its first leg, so its legs sit in two columns.`,
                change:
                    changing(
                        row,
                        `Turn ${row.name} a quarter round`,
                        quarterTurned(row.item),
                    ) ?? undefined,
            });
        }

        // A push button whose two sides share a strip: always pressed
        if (
            sim === 'button' &&
            unwired(row) &&
            placed(row, '1') &&
            placed(row, '2') &&
            netOf(row.name, '1') === netOf(row.name, '2')
        ) {
            troubled(row.item.id, { level: 'caution', tag: 'Always on' });
            warnings.push(
                `${row.name} is always on: its two sides are in one strip, so pressing it changes nothing. Its legs that are joined inside go on one side of the trench, the others on the other.`,
            );
            advise(
                run,
                row,
                `Turn ${row.name} a quarter round, so it sits across the trench.`,
                changing(
                    row,
                    `Turn ${row.name} a quarter round`,
                    quarterTurned(row.item),
                ),
            );
        }

        // A motor switched by a transistor with no diode across it: its coil
        // kicks back when switched off, through the transistor
        if (sim === 'motor') {
            const ends = [netOf(row.name, '1'), netOf(row.name, '2')];
            const switched = reading.parts.some(
                (each) =>
                    each.symbol.sim === 'npn' &&
                    ends.includes(netOf(each.name, 'c')),
            );
            const guarded = reading.parts.some(
                (each) =>
                    each.symbol.sim === 'diode' &&
                    ends.includes(netOf(each.name, 'a')) &&
                    ends.includes(netOf(each.name, 'k')),
            );

            if (switched && !guarded) {
                troubled(row.item.id, { level: 'caution', tag: 'No diode' });
                warnings.push(
                    `${row.name} has no diode across it: when the transistor switches it off, its coil kicks back a spike of volts that can kill the transistor.`,
                );
                advise(
                    run,
                    row,
                    `Put a 1N4001 diode across ${row.name}: its stripe to the + side, its other leg to the side the transistor switches.`,
                );
            }
        }

        // Too few volts to run on: a servo on 3 V
        const needs = amountOf(recordOf(row.symbol.id)?.needs?.voltage);

        if (needs !== null) {
            const given = Math.max(
                0,
                ...[...result.parts]
                    .filter(
                        ([key]) =>
                            key === row.name || key.startsWith(`${row.name}_`),
                    )
                    .map(([, got]) => Math.abs(got.voltage)),
            );

            if (given > 0.3 && given < needs * 0.95) {
                troubled(row.item.id, {
                    level: 'caution',
                    tag: `${written(given, 'V')}`,
                });
                warnings.push(
                    `${row.name} gets only ${written(given, 'V')}: it needs at least ${written(needs, 'V')} to run.`,
                );
                const battery = reading.parts.find(
                    (each) => each.symbol.sim === 'battery',
                );
                const more = battery
                    ? batteriesBy(battery.symbol.id).find(
                          (each) => each.volts >= needs * 1.05,
                      )
                    : undefined;

                if (battery && more) {
                    advise(
                        run,
                        row,
                        `Make ${battery.name} a ${more.type}: ${written(more.volts, 'V')} runs ${row.name}.`,
                        changing(
                            battery,
                            `Make ${battery.name} a ${more.type}`,
                            asOther(battery.item, more.id),
                        ),
                    );
                } else {
                    advise(
                        run,
                        row,
                        `Give ${row.name} a supply of at least ${written(needs, 'V')}.`,
                    );
                }
            }
        }
    }
};

/**
 * A battery with something wired to it and nothing flowing: the loop from
 * its + round to its − isn't closed. Not where something is meant to stop
 * it -- a button let go, a transistor off, an Uno's pin.
 */
export const openBatteryLoops = (run: Run) => {
    const { reading, parts, troubled, warnings } = run;
    const switched = reading.parts.some((row) =>
        ['button', 'npn', 'arduino', 'capacitor'].includes(
            row.symbol.sim ?? '',
        ),
    );

    for (const row of switched ? [] : reading.parts) {
        if (
            row.symbol.sim === 'battery' &&
            (parts.get(row.item.id)?.current ?? 0) < 1e-6 &&
            !alone(run, row.name, '+') &&
            !warnings.some((text) => text.includes('is joined to nothing'))
        ) {
            // An LED that needs as many volts as the battery gives -- a blue one
            // on a 3 V coin cell -- lets nothing through: the loop is whole
            const battery = amountOf(row.value) ?? Infinity;
            const starved = reading.parts.find(
                (each) =>
                    each.symbol.sim === 'led' &&
                    (amountOf(variantOf('bb_led', each.value)?.drop) ?? 0) >=
                        battery - 0.05,
            );

            if (starved) {
                troubled(row.item.id, {
                    level: 'caution',
                    tag: 'Too few volts',
                });
                warnings.push(
                    `Nothing flows from ${row.name}: its ${row.value} is no more than ${starved.name}, a ${starved.value} LED, takes (about ${variantOf('bb_led', starved.value)?.drop?.replace('V', ' V')}) before it lets any through. Give it a battery of more volts.`,
                );
                const drop =
                    amountOf(variantOf('bb_led', starved.value)?.drop) ?? 3;
                const more = batteriesBy(row.symbol.id).find(
                    (each) => each.volts >= drop + 1.2,
                );

                if (more) {
                    advise(
                        run,
                        row,
                        `Use a ${more.type} in its place: ${written(more.volts, 'V')} lights ${starved.name}, with its resistor.`,
                        changing(
                            row,
                            `Make ${row.name} a ${more.type}`,
                            asOther(row.item, more.id),
                        ),
                    );
                }
                continue;
            }

            troubled(row.item.id, { level: 'caution', tag: 'Nothing flows' });
            warnings.push(
                `Nothing flows from ${row.name}: the loop from its + round to its − isn't closed. Follow it round, part to part -- a leg one row off breaks it.`,
            );
        }
    }
};

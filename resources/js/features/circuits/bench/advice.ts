// How to put right what is wrong: a fix for the warning just said, in
// words and, where it is one, as a change to make -- an LED's resistor made
// bigger, a bulb made for its volts, a pin's load driven through a
// transistor, a part turned round.
import { written } from '@/features/boards/circuit/solve';
import type { Item } from '@/features/boards/model/items';
import { boardOf } from '../boards';
import { bulbFor, bulbGlow, bulbRating } from '../bulbs';
import { amountOf, variantOf } from '../catalogue';
import {
    WATTS,
    said,
    short,
    swappedWires,
    turnedRound,
    valueAtLeast,
    withValue,
} from '../fixes';
import type { Change } from '../fixes';
import { LED_FULL } from './common';
import type { Run } from './once';
import { whole } from './wiring';
import type { Row } from './wiring';

/** A fix for the warning just said: in words, and the change it is when it is one. */
export const advise = (
    { fixes, warnings }: Run,
    part: Row,
    fix: string,
    change?: Change | null,
) =>
    fixes.push({
        item: part.item.id,
        name: part.name,
        problem: warnings[warnings.length - 1],
        fix,
        ...(change ? { change } : {}),
    });

export const changing = (
    part: Row,
    label: string,
    patch: Partial<Item> | null,
): Change | null =>
    patch ? { label, edits: [{ item: part.item.id, patch }] } : null;

/** Whether a fix said already changes this part: then another to it would undo it. */
export const changed = ({ fixes }: Run, part: Row) =>
    fixes.some((fix) =>
        fix.change?.edits.some((edit) => edit.item === part.item.id),
    );

/**
 * A part of two legs turned round: by its wires when both legs are wired,
 * where it stands when both are in holes -- not when one is each.
 */
export const roundAgain = ({ items }: Run, part: Row): Change | null => {
    const label = `Turn ${part.name} round`;
    const wires = swappedWires(items, part.item);
    const legs = new Set(
        items.flatMap((item) =>
            [item.from, item.to]
                .filter((end) => end?.item === part.item.id)
                .map((end) => end?.pin),
        ),
    );

    if (legs.size === 0) {
        return changing(part, label, turnedRound(part.item));
    }

    return legs.size === 2 && wires.length ? { label, edits: wires } : null;
};

/** The volts what drives the circuit gives: its biggest battery, or an Uno's 5 V. */
const supply = ({ reading }: Run) =>
    Math.max(
        0,
        ...reading.parts
            .filter((each) => each.symbol.sim === 'battery')
            .map((each) => amountOf(each.value) ?? 0),
        reading.parts.some((each) => each.symbol.sim === 'arduino') ? 5 : 0,
    );

const sharesNet = (
    { netOf }: Run,
    one: Row,
    pinsOfOne: string[],
    other: Row,
    pinsOfOther: string[],
) =>
    pinsOfOne.some((a) =>
        pinsOfOther.some((b) => netOf(one.name, a) === netOf(other.name, b)),
    );

/** A pin asked for too much: what is on it, and how to drive that instead. */
export const pinAdvice = (run: Run, uno: Row, pin: string, current: number) => {
    const { reading, netOf } = run;
    const net = netOf(uno.name, pin);
    const on = reading.parts.filter((each) =>
        each.symbol.pins.some((one) => netOf(each.name, one.name) === net),
    );
    // On the pin, or behind the resistor on it
    const led =
        on.find((each) => each.symbol.sim === 'led') ??
        reading.parts.find(
            (each) =>
                each.symbol.sim === 'led' &&
                on.some(
                    (one) =>
                        one.symbol.sim === 'resistor' &&
                        sharesNet(run, one, ['1', '2'], each, ['a', 'k']),
                ),
        );
    const load = on.find((each) =>
        ['motor', 'servo', 'driver', 'lamp'].includes(each.symbol.sim ?? ''),
    );

    if (load && load.symbol.sim === 'lamp') {
        advise(
            run,
            uno,
            `Drive ${load.name} through a transistor: pin ${pin} to a 1 kΩ resistor to the transistor's base; ${load.name} between + and its collector; its emitter to GND. A bulb draws far more than a pin gives.`,
        );
    } else if (load && load.symbol.sim === 'motor') {
        advise(
            run,
            uno,
            `Drive ${load.name} through a transistor: pin ${pin} to a 1 kΩ resistor to the transistor's base; ${load.name} between + and its collector; its emitter to GND; and a diode across ${load.name}, its stripe to +.`,
        );
    } else if (led) {
        ledAdvice(run, led, current, boardOf(uno.symbol.id).logic);
    }
};

/**
 * An LED let through too much: its resistor made as big as gives about
 * 15 mA, from the volts across it now -- or, with none in line, one to
 * put in, from what drives it.
 */
export const ledAdvice = (
    run: Run,
    led: Row,
    current: number,
    from = supply(run),
) => {
    const { reading, state, where, answer } = run;
    const drop = amountOf(variantOf('bb_led', led.value)?.drop) ?? 1.8;
    const target = LED_FULL;
    const resistor = reading.parts.find(
        (each) =>
            each.symbol.sim === 'resistor' &&
            sharesNet(run, each, ['1', '2'], led, ['a', 'k']) &&
            Math.abs(Math.abs(answer(each.name)?.current ?? 0) - current) <
                current * 0.1,
    );

    if (resistor) {
        // Fed by a pin, the pin's volts sag under so much: what it would
        // drop with the LED's current, from what the pin gives
        const fed = reading.parts
            .filter((each) => each.symbol.sim === 'arduino')
            .flatMap((each) =>
                each.symbol.pins.flatMap((pin) => {
                    const drive = state.pins.get(`${each.name}.${pin.name}`);

                    return typeof drive === 'number' &&
                        where.has(`${each.name}.${pin.name}`) &&
                        sharesNet(run, resistor, ['1', '2'], each, [pin.name])
                        ? [drive - target * boardOf(each.symbol.id).pinOhms]
                        : [];
                }),
            );
        const across = fed.length
            ? Math.max(0, Math.max(...fed) - drop)
            : Math.abs(answer(resistor.name)?.voltage ?? 0);
        const pick = valueAtLeast('bb_resistor', across / target);

        if (pick) {
            const ohms = said(pick, 'Ω');

            advise(
                run,
                led,
                `Make ${resistor.name} ${ohms} in place of ${resistor.value}: about ${Math.round((across / pick) * 1000)} mA then flows through ${led.name}, bright and safe.`,
                changing(
                    resistor,
                    `Make ${resistor.name} ${ohms}`,
                    withValue(resistor.item, short(pick)),
                ),
            );

            return;
        }
    }

    const pick = valueAtLeast('bb_resistor', Math.max(0, from - drop) / target);

    if (pick) {
        advise(
            run,
            led,
            `Put a ${said(pick, 'Ω')} resistor in line with ${led.name}, between it and + (or the pin): about ${Math.round((Math.max(0, from - drop) / pick) * 1000)} mA then flows, bright and safe.`,
        );
    }
};

/**
 * A bulb given too many volts or too few: one made for what it is given;
 * and given too many through a resistor, that resistor made as big as
 * takes the rest.
 */
export const lampAdvice = (run: Run, lamp: Row, across: number) => {
    const { reading, answer } = run;
    const rating = bulbRating(lamp.value);
    const current = Math.abs(answer(lamp.name)?.current ?? 0);
    const resistor =
        across > rating.volts
            ? reading.parts.find(
                  (each) =>
                      each.symbol.sim === 'resistor' &&
                      whole(each) &&
                      sharesNet(run, each, ['1', '2'], lamp, ['1', '2']) &&
                      Math.abs(
                          Math.abs(answer(each.name)?.current ?? 0) - current,
                      ) <
                          current * 0.1,
              )
            : undefined;
    const pick =
        resistor && current
            ? valueAtLeast(
                  'bb_resistor',
                  Math.abs(answer(resistor.name)?.voltage ?? 0) / current +
                      (across - rating.volts) / rating.amps,
              )
            : null;

    if (resistor && pick) {
        const heat = rating.amps ** 2 * pick;
        const watts = WATTS.find(([each]) => each >= heat * 1.5);
        const value =
            watts && watts[0] > 0.25
                ? `${short(pick)} ${watts[1]}`
                : short(pick);
        const ohms = `${said(pick, 'Ω')}${value.includes('W') ? ` ${watts![1].replace('W', ' W')}` : ''}`;

        advise(
            run,
            lamp,
            `Make ${resistor.name} ${ohms} in place of ${resistor.value}: it takes what is over the ${written(rating.volts, 'V')} ${lamp.name} is made for.`,
            changing(
                resistor,
                `Make ${resistor.name} ${ohms}`,
                withValue(resistor.item, value),
            ),
        );
    }

    const better = bulbFor(across);
    const light = better ? bulbGlow(bulbRating(better), across) : 0;

    if (better && bulbRating(better).volts !== rating.volts) {
        advise(
            run,
            lamp,
            light > 0.8
                ? `Use a ${better} bulb in its place: made for ${written(bulbRating(better).volts, 'V')}, it lights fully on the ${written(across, 'V')} it is given.`
                : `Use a ${better} bulb in its place: made for ${written(bulbRating(better).volts, 'V')}, on the ${written(across, 'V')} it is given it glows at about ${Math.round(light * 100)}% of its full light, and lasts.`,
            changing(
                lamp,
                `Make ${lamp.name} a ${better} bulb`,
                withValue(lamp.item, better),
            ),
        );
    }

    // Kept, with a resistor in line taking what is over its volts
    const keep =
        !resistor && across > rating.volts
            ? valueAtLeast('bb_resistor', (across - rating.volts) / rating.amps)
            : null;

    if (keep) {
        const heat = rating.amps ** 2 * keep;
        const watts = WATTS.find(([each]) => each >= heat * 1.5);
        const rated =
            watts && watts[0] > 0.25 ? ` ${watts[1].replace('W', ' W')}` : '';

        advise(
            run,
            lamp,
            `${better ? 'Or keep it, with' : 'Keep it, with'} a ${said(keep, 'Ω')}${rated} resistor in line with it: that takes the ${written(across - rating.volts, 'V')} over what it is made for.`,
        );
    }
};

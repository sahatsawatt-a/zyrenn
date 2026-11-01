// Each part held to what its record says it is rated for (catalogue.ts):
// the amps through it, the watts it turns to heat, the volts across it --
// a caution past its rating, a danger past what it survives, and for a
// moment as motors and bulbs start.
import { written } from '@/features/boards/circuit/solve';
import { amountOf, limitsFor, recordOf } from '../catalogue';
import type { Limits } from '../catalogue';
import { WATTS, asOther, batteriesBy, withValue } from '../fixes';
import { advise, changed, changing, ledAdvice } from './advice';
import { SHORTED, ledMost } from './common';
import type { Run } from './once';
import { whole } from './wiring';

/**
 * Each part held to what its record says it is rated for, read from the
 * pieces it was worked out as (its name, or its name and a piece's). Well
 * past its rating (a tenth: ratings are round numbers) it is a caution;
 * past the most it survives (its peaks), a danger. An LED past its peak and
 * a shorted battery have their own words (readings.ts).
 */
export const heldToRatings = (run: Run) => {
    const {
        state,
        reading,
        result,
        starts,
        surging,
        surges,
        breaks,
        troubled,
        warnings,
    } = run;

    for (const part of reading.parts) {
        const record = recordOf(part.symbol.id);
        // As rated, or as its value says it is: "220 1W"
        const limits = limitsFor(part.symbol.id, part.value);
        // A resistor burns at about four times what it is rated for
        const watts = amountOf(limits?.power);
        const peaks =
            part.symbol.sim === 'resistor' && watts
                ? { ...record?.peaks, power: `${watts * 4}W` }
                : record?.peaks;

        // A bulb is held to its volts above, by its value
        if ((!limits && !peaks) || !whole(part) || part.symbol.sim === 'lamp') {
            continue;
        }

        const pieces = [...result.parts]
            .filter(
                ([key]) => key === part.name || key.startsWith(`${part.name}_`),
            )
            .map(([, got]) => got);
        // On AC, what heats it: its rms current and mean heat over the last
        // cycle; its volts as they peak
        const cycled = state.cycle
            ? [...state.cycle].filter(
                  ([key]) =>
                      key === part.name || key.startsWith(`${part.name}_`),
              )
            : [];
        const measured = cycled.length
            ? {
                  current: Math.max(0, ...cycled.map(([, got]) => got.rms)),
                  power: cycled.reduce((all, [, got]) => all + got.power, 0),
                  voltage: Math.max(
                      0,
                      ...pieces.map((got) => Math.abs(got.voltage)),
                  ),
              }
            : {
                  current: Math.max(
                      0,
                      ...pieces.map((got) => Math.abs(got.current)),
                  ),
                  power: pieces.reduce(
                      (all, got) => all + Math.abs(got.power),
                      0,
                  ),
                  voltage: Math.max(
                      0,
                      ...pieces.map((got) => Math.abs(got.voltage)),
                  ),
              };
        const battery = part.symbol.sim === 'battery';
        const over = (limits: Limits | undefined, room: number) =>
            (['current', 'power', 'voltage'] as const).find((what) => {
                const most = amountOf(limits?.[what]);

                return most !== null && measured[what] > most * room;
            });
        const peak = over(peaks, 1.001);
        const what = peak ?? over(limits, 1.1);

        // Starting: only what is past the most it survives, for a moment
        if (state.starting) {
            if (peak && !['motor', 'battery'].includes(part.symbol.sim ?? '')) {
                const unit = { current: 'A', power: 'W', voltage: 'V' }[peak];
                const is = written(measured[peak], unit);

                surges.push({
                    item: part.item.id,
                    name: part.name,
                    tag: `${is} at start`,
                    text: `As ${starts}, for a moment ${part.name} ${peak === 'current' ? 'carries' : peak === 'power' ? 'turns to heat' : 'has across it'} ${is}: more than the ${written(amountOf(peaks?.[peak]) ?? 0, unit)} it is made to survive. ${surging}`,
                    ...(part.symbol.id === 'bb_npn'
                        ? {
                              fix: `Use a TIP120 (5 A) in its place, minding its legs: base, collector, emitter from the left.`,
                          }
                        : {}),
                });
            }

            continue;
        }

        if (
            !what ||
            (part.symbol.sim === 'led' && measured.current > ledMost()) ||
            (battery && measured.current > SHORTED)
        ) {
            continue;
        }

        // Past what it survives, it breaks: these, of the parts rated so
        if (
            peak &&
            ['resistor', 'diode', 'npn'].includes(part.symbol.sim ?? '')
        ) {
            breaks.push({ item: part.item.id, name: part.name, what: 'part' });
        }

        const unit = { current: 'A', power: 'W', voltage: 'V' }[what];
        const is = written(measured[what], unit);
        const most = (peak ? peaks : limits)?.[what] ?? '';
        const rated = written(amountOf(most) ?? 0, unit);

        troubled(part.item.id, {
            level: peak ? 'danger' : 'caution',
            tag: `${is}!`,
        });
        const advice = () => {
            if (what === 'power' && part.symbol.sim === 'resistor') {
                const watts = WATTS.find(
                    ([each]) => each >= measured.power * 1.5,
                );
                const value = part.value.replace(/\s*\d+(\/\d+)?\s*m?W\b/i, '');

                // Not when a fix before this changes it already: the LED's
                // bigger resistor runs cool
                if (watts && !changed(run, part)) {
                    advise(
                        run,
                        part,
                        `Use a ${watts[1].replace('W', ' W')} resistor of the same value in its place: it turns ${is} to heat and stays cool.`,
                        changing(
                            part,
                            `Make ${part.name} a ${watts[1].replace('W', ' W')} one`,
                            withValue(part.item, `${value} ${watts[1]}`),
                        ),
                    );
                }
            } else if (what === 'current' && battery) {
                const better = batteriesBy(part.symbol.id).find(
                    (each) =>
                        each.amps >= measured.current * 1.1 &&
                        each.volts >= (amountOf(part.value) ?? 0) * 0.99,
                );

                if (better) {
                    advise(
                        run,
                        part,
                        `Use a ${better.type} in its place: it gives up to ${written(better.amps, 'A')}.`,
                        changing(
                            part,
                            `Make ${part.name} a ${better.type}`,
                            asOther(part.item, better.id),
                        ),
                    );
                }
            } else if (what === 'current' && part.symbol.sim === 'led') {
                ledAdvice(run, part, measured.current);
            } else if (what === 'current' && part.symbol.id === 'bb_npn') {
                advise(
                    run,
                    part,
                    `Use a TIP120 (5 A) in its place, minding its legs: base, collector, emitter from the left.`,
                );
            } else if (
                what === 'current' &&
                ['button', 'switch'].includes(part.symbol.sim ?? '')
            ) {
                advise(
                    run,
                    part,
                    `Let ${part.name} switch a transistor, and the transistor switch what draws the current.`,
                );
            } else if (what === 'voltage') {
                advise(
                    run,
                    part,
                    `Give ${part.name} at most ${rated}: a battery of fewer volts, or its own supply.`,
                );
            }
        };
        warnings.push(
            what === 'power'
                ? `${part.name} turns ${is} to heat: more than the ${rated} it is ${peak ? 'made to survive' : 'rated for'}, so it runs hot${peak ? ' and burns' : ''}. A part rated for more, or less current through it, keeps it cool.`
                : what === 'voltage'
                  ? `${part.name} has ${is} across it: more than the ${rated} it is ${peak ? 'made to survive' : 'rated for'}.`
                  : battery
                    ? `${part.name} is asked for ${is}: more than the ${rated} it is ${peak ? 'made to give at all' : 'rated to give steadily'}. Its voltage sags and it runs flat soon.`
                    : `${part.name} carries ${is}: more than the ${rated} it is ${peak ? 'made to survive' : 'rated for'}.`,
        );
        advice();
    }
};

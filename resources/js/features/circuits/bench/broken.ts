// What is broken on the bench, said: each part burnt out, burst, blown or
// shorted, each Arduino pin dead -- with what broke it first, worked out as
// if it were whole, and then the change that puts in a new one.
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import type { Fix } from '../fixes';
import { distinctFixes, troubled } from './common';
import type { Bench, BenchState } from './types';

// What each kind of part does when it breaks, said of it
const BROKE: Record<string, [tag: string, said: (name: string) => string]> = {
    led: [
        'Burnt out',
        (name) =>
            `${name} has burnt out: more current went through it than it can take. It stays dark, passing nothing, until it is replaced.`,
    ],
    diode: [
        'Burnt out',
        (name) =>
            `${name} has burnt out: more current went through it than it can take. It passes nothing until it is replaced.`,
    ],
    resistor: [
        'Burnt out',
        (name) =>
            `${name} has burnt out: it got far hotter than it can take, and broke inside. Nothing goes through it until it is replaced.`,
    ],
    capacitor: [
        'Burst',
        (name) =>
            `${name} has burst: put in backwards, it swelled and split open. It holds nothing until it is replaced.`,
    ],
    lamp: [
        'Blown',
        (name) =>
            `${name} has blown: with far more volts across it than it is made for, its filament melted through. It stays dark, passing nothing, until it is replaced.`,
    ],
    npn: [
        'Shorted',
        (name) =>
            `${name} has failed shorted, as transistors mostly do: its collector and emitter are joined, so what it switches stays on, whatever its base does, until it is replaced.`,
    ],
};

/**
 * What is broken said, each with what broke it -- worked out as if it were
 * whole, so the cause's fix comes first ("Make R1 220 Ω") -- and then the
 * change that puts a new one in.
 */
export const withBroken = (
    items: Item[],
    state: BenchState,
    bench: Bench,
    // How it is worked out whole: as it runs on DC, by cycles on AC
    whole: (items: Item[], state: BenchState) => Bench,
): Bench => {
    const broken = items.filter(
        (item) => item.kind === 'symbol' && item.broken?.length,
    );

    if (!broken.length) {
        return bench;
    }

    const asWhole = whole(
        items.map((item) =>
            item.broken?.length ? { ...item, broken: [] } : item,
        ),
        state,
    );
    const parts = new Map(bench.parts);
    const warnings: string[] = [];
    const fixes: Fix[] = [];

    for (const item of broken) {
        const name = wordsOf(item).name;
        const sim = symbolOf(item.symbol)?.sim ?? '';
        const said = (item.broken ?? []).map((what) =>
            what === 'part'
                ? {
                      tag: BROKE[sim]?.[0] ?? 'Broken',
                      pin: undefined,
                      text:
                          BROKE[sim]?.[1](name) ??
                          `${name} is broken, and does nothing until it is replaced.`,
                  }
                : {
                      tag: 'Dead',
                      pin: what,
                      text: `${name} pin ${what} is dead: it was asked for more than the 40 mA a pin can give, and gave out. It drives and reads nothing now: use another pin, or put in a new board.`,
                  },
        );

        for (const { tag, pin, text } of said) {
            troubled(parts, item.id, {
                level: 'danger',
                tag,
                ...(pin ? { pin } : {}),
            });
            warnings.push(text);
            // What broke it, as it would be whole: its own fixes, and those
            // said of what it was on
            const about = pin ? `${name} pin ${pin} ` : `${name} `;
            const causes = asWhole.fixes.filter(
                (fix) =>
                    !bench.warnings.includes(fix.problem) &&
                    (pin
                        ? fix.problem.startsWith(about)
                        : fix.name === name || fix.problem.startsWith(about)),
            );

            for (const cause of causes) {
                fixes.push({ ...cause, problem: text });
            }

            fixes.push({
                item: item.id,
                name,
                problem: text,
                fix: causes.length
                    ? `Then put in a new ${pin ? 'board' : name}: with what broke it put right, it won't break again.`
                    : `Put in a new ${pin ? 'board' : name}.`,
                change: {
                    label: `Replace ${name}`,
                    edits: [{ item: item.id, patch: { broken: [] } }],
                },
            });
        }
    }

    return {
        ...bench,
        parts,
        warnings: [...warnings, ...bench.warnings],
        fixes: distinctFixes([...fixes, ...bench.fixes]),
    };
};

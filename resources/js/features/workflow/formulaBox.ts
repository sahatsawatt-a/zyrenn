// A workflow's names for the shared formula box (components/formula/FormulaBox):
// what the test data gives -- trigger, input, node("key"), env -- offered as
// it is typed and as chips, and the names it doesn't know. A workflow's data
// is whatever its trigger sent, so a path below a root isn't questioned; only
// a root mistyped (trigeer) or a value it hasn't (env.apii) is pointed out,
// and only when what was meant can be told.
import { formulaNames } from '@/features/workflow/composables/useTestData';
import type { Sample } from '@/features/workflow/composables/useTestData';
import { formulaSpans, namesUsed, slipsFrom } from '@/lib/formulaBox';
import type { BoxOption, Slip, Used } from '@/lib/formulaBox';
import { closestName } from '@/lib/suggest';

/** What a workflow's formula can start from, by name. */
export const ROOTS = ['trigger', 'input', 'env'];

const option = (insert: string, hint = ''): BoxOption => ({
    kind: 'name',
    label: insert,
    insert,
    hint,
});

/** Every name the test data gives, two parts deep, for suggestions. */
export const workflowOptions = (samples: Sample[]): BoxOption[] => [
    ...ROOTS.map((root) => option(root)),
    ...formulaNames(samples).map((name) => option(name)),
];

/** The names a run reached, as chips: what each root or step gave. */
export const workflowChips = (samples: Sample[]): BoxOption[] =>
    samples
        .filter((sample) => sample.reached)
        .map((sample) => ({ ...option(sample.name), kind: 'value' as const }));

/** The values (env) the workflow has, by name. */
const envNames = (samples: Sample[]): string[] => {
    const env = samples.find((sample) => sample.name === 'env')?.value;

    return env && typeof env === 'object' ? Object.keys(env) : [];
};

/** The names used: in a template, only those inside its {{ }}. */
const usedIn = (text: string, template: boolean): Used[] => {
    if (!template) {
        return namesUsed(text, { dotted: true });
    }

    return formulaSpans(text).flatMap((span) =>
        namesUsed(text.slice(span.from, span.to), { dotted: true }).map(
            (one) => ({
                ...one,
                from: one.from + span.from,
                to: one.to + span.from,
            }),
        ),
    );
};

/** A mistyped root, or a value the workflow hasn't, each with what was meant. */
export function workflowSlips(
    text: string,
    samples: Sample[],
    template = false,
): Slip[] {
    const env = envNames(samples);

    return slipsFrom(
        usedIn(text, template),
        (used) => {
            const [root, name] = used.word.split('.');
            const known = ROOTS.includes(root.toLowerCase());

            return (
                known &&
                (root.toLowerCase() !== 'env' ||
                    !name ||
                    !env.length ||
                    env.includes(name))
            );
        },
        (used) => {
            const [root, ...rest] = used.word.split('.');

            if (root.toLowerCase() === 'env') {
                const meant = rest[0] ? closestName(rest[0], env) : null;

                return meant
                    ? {
                          meant: ['env', meant, ...rest.slice(1)].join('.'),
                          insert: ['env', meant, ...rest.slice(1)].join('.'),
                      }
                    : null;
            }

            const meant = closestName(root, ROOTS);

            // Said as the whole name it will become, as a click puts it in
            const whole = meant ? [meant, ...rest].join('.') : null;

            return whole ? { meant: whole, insert: whole } : null;
        },
        // A word with no likely meaning may be the data's own: left alone
        false,
    );
}

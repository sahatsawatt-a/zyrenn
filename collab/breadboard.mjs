// A circuit on a breadboard, for the server, which cannot run the browser's
// TypeScript itself (features/circuits): built from circuit text, read back
// as circuit text, or run on the bench. A question comes in on stdin as
// JSON, one of
//
//     {"op": "build", "text": "R1: 330\n…"}         → {"ok": true, "items": […], "left": […]}
//     {"op": "diagram", "items": […]}               → {"ok": true, "text": "…"}
//     {"op": "bench", "items": […], "pins": {…}}    → {"ok": true, "parts": […], "pins": […], "warnings": […]}
//
// and the answer goes out as one line of JSON, {"ok": false, "error": "…"}
// when it can't be done.
//
//     node --import ./collab/ts-loader.mjs collab/breadboard.mjs < question.json
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import { logicOf } from '@/features/circuits/boards';
import { textOnBreadboard } from '@/features/circuits/fromDiagram';
import { benchAfter, hasBench, runBench } from '@/features/circuits/simulate';
import { diagramText } from '@/features/circuits/toDiagram';
import { thingPartsOf } from '@/features/things/fromCircuit';
import { edited } from '@/features/designs/system/edited';

let input = '';

for await (const chunk of process.stdin) {
    input += chunk;
}

/**
 * The volts a pin is driven at, as asked: "high", "low", "input", "pullup",
 * or volts (a share of what its board gives HIGH is PWM: 5 V on an Uno,
 * 3.3 V on an ESP32).
 */
const driveOf = (asked, high = 5) => {
    if (typeof asked === 'number') {
        return Math.min(high, Math.max(0, asked));
    }

    switch (String(asked).trim().toLowerCase()) {
        case 'high':
            return high;
        case 'low':
            return 0;
        case 'pullup':
        case 'input_pullup':
            return 'pullup';
        default:
            return null;
    }
};

/** Each number in a reading to four figures: what a meter shows, not the solver's last digits. */
const rounded = (reading) =>
    Object.fromEntries(
        Object.entries(reading).map(([key, value]) => [
            key,
            typeof value === 'number'
                ? Number(value.toPrecision(4))
                : Array.isArray(value) &&
                    value.every((each) => typeof each === 'number')
                  ? value.map((each) => Number(each.toPrecision(4)))
                  : value && typeof value === 'object' && !Array.isArray(value)
                    ? rounded(value)
                    : value,
        ]),
    );

const bench = (items, question) => {
    if (!hasBench(items)) {
        return {
            ok: false,
            error: 'There is nothing on it to run: no breadboard parts.',
        };
    }

    // A part asked for by its name ("SW1") or its item's id
    const parts = items.filter((item) => item.kind === 'symbol');
    const idOf = (asked) =>
        parts.find(
            (item) =>
                item.id === asked ||
                wordsOf(item).name.toLowerCase() ===
                    String(asked).toLowerCase(),
        )?.id ?? String(asked);

    // So many seconds after it is switched on, what charges stepped through
    // them; without, as it stands once settled
    const after = Number(question.after);
    const run = (state) =>
        after > 0 ? benchAfter(items, state, after) : runBench(items, state);
    // A pin by any of its names: "U2.4" and "U2.D4" are "U2.GPIO4"
    const pinKey = (key) => {
        const [part, pin = ''] = String(key).split('.');
        const board = items.find(
            (item) => item.kind === 'symbol' && wordsOf(item).name === part,
        );
        const named = symbolOf(board?.symbol)?.pins.find(
            (each) =>
                each.name.toLowerCase() === pin.toLowerCase() ||
                (each.aliases ?? []).some(
                    (alias) => alias.toLowerCase() === pin.toLowerCase(),
                ),
        );

        return `${part}.${named?.name ?? pin}`;
    };
    const ran = run({
        pins: new Map(
            Object.entries(question.pins ?? {}).map(([pin, asked]) => {
                const key = pinKey(pin);

                return [key, driveOf(asked, logicOf(items, key))];
            }),
        ),
        pressed: new Set((question.pressed ?? []).map(idOf)),
        knobs: new Map(
            Object.entries(question.knobs ?? {}).map(([part, turned]) => [
                idOf(part),
                Math.min(1, Math.max(0, Number(turned) || 0)),
            ]),
        ),
    });

    if (!ran.ok) {
        return { ok: false, error: ran.error ?? 'It cannot be worked out.' };
    }

    return {
        ok: true,
        parts: [...ran.parts].map(([id, reading]) => {
            const item = parts.find((each) => each.id === id);

            return {
                id,
                name: item ? wordsOf(item).name : id,
                part: item ? (symbolOf(item.symbol)?.label ?? item.symbol) : '',
                ...rounded(reading),
            };
        }),
        pins: ran.pins.map(rounded),
        warnings: ran.warnings,
        // Pushed past what they survive: the page breaks them
        breaks: (ran.breaks ?? []).map(({ name, what }) => ({
            part: name,
            ...(what === 'part' ? {} : { pin: what }),
        })),
        // What to do about each, and the change it is as update_items would
        // send it: a wire's ends by item and pin
        fixes: ran.fixes.map((fix) => ({
            ...fix,
            change: fix.change && {
                label: fix.change.label,
                edits: fix.change.edits.map(({ item, patch }) => ({
                    item,
                    patch: Object.fromEntries(
                        Object.entries(patch).map(([key, value]) => [
                            key,
                            (key === 'from' || key === 'to') && value
                                ? { item: value.item, pin: value.pin }
                                : value,
                        ]),
                    ),
                })),
            },
        })),
    };
};

const answer = () => {
    const question = JSON.parse(input);

    // What the app's admins changed of the parts -- their ratings and limits --
    // as every page has them (edited.ts), sent with the question
    edited.value = { ...edited.value, data: question.parts ?? {} };

    switch (question.op) {
        case 'build': {
            const built = textOnBreadboard(String(question.text ?? ''));

            return built.error === undefined
                ? { ok: true, items: built.items, left: built.left }
                : { ok: false, error: built.error };
        }
        case 'diagram':
            return { ok: true, text: diagramText(question.items ?? []) };
        case 'bench':
            return bench(question.items ?? [], question);
        // What is wired to its board, as a thing's parts (#168)
        case 'thingParts':
            return { ok: true, ...thingPartsOf(question.items ?? []) };
        default:
            return { ok: false, error: `No such question: ${question.op}.` };
    }
};

let said;

try {
    said = answer();
} catch (error) {
    said = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
    };
}

process.stdout.write(JSON.stringify(said));

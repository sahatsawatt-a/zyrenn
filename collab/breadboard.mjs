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
import { textOnBreadboard } from '@/features/circuits/fromDiagram';
import { hasBench, runBench } from '@/features/circuits/simulate';
import { diagramText } from '@/features/circuits/toDiagram';

let input = '';

for await (const chunk of process.stdin) {
    input += chunk;
}

/** The volts a pin is driven at, as asked: "high", "low", "input", "pullup", or volts (a share of 5 V is PWM). */
const driveOf = (asked) => {
    if (typeof asked === 'number') {
        return Math.min(5, Math.max(0, asked));
    }

    switch (String(asked).trim().toLowerCase()) {
        case 'high':
            return 5;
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
            typeof value === 'number' ? Number(value.toPrecision(4)) : value,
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

    const ran = runBench(items, {
        pins: new Map(
            Object.entries(question.pins ?? {}).map(([pin, asked]) => [
                pin,
                driveOf(asked),
            ]),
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
    };
};

const answer = () => {
    const question = JSON.parse(input);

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

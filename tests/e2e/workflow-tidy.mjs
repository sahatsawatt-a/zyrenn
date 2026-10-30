// A workflow left open saves nothing by itself; Tidy up lays its steps out
// left to right -- a switch's ways stacked in their order, so no lines
// cross -- saved as any move is, with nothing new to publish, and Undo
// puts them back.
import { open, runBoard, SHOTS, steady, tinker, until } from './harness.mjs';

const TITLE = `e2e tidy ${Date.now().toString().slice(-6)}`;
const WAYS = ['opened', 'approved', 'merged'];

// Built anyhow: the ways' steps the wrong way up, scattered
const definition = {
    nodes: [
        {
            id: 'heard',
            key: 'heard',
            type: 'trigger.manual',
            position: { x: 0, y: 0 },
        },
        {
            id: 'which',
            key: 'which',
            type: 'logic.switch',
            position: { x: 700, y: 420 },
            config: { ways: WAYS.map((name) => ({ name, value: 'true' })) },
        },
        ...[...WAYS, 'other'].reverse().map((key, i) => ({
            id: key,
            key,
            type: 'output.log',
            position: { x: 300 + i * 90, y: i * 60 },
            config: { message: key },
        })),
    ],
    edges: [
        { id: 'e0', source: 'heard', sourceHandle: 'out', target: 'which' },
        ...WAYS.map((way) => ({
            id: `e-${way}`,
            source: 'which',
            sourceHandle: way,
            target: way,
        })),
        {
            id: 'e-other',
            source: 'which',
            sourceHandle: 'otherwise',
            target: 'other',
        },
    ],
};

await runBoard(
    '/workflows',
    async ({ page, check, soon, afterwards }) => {
        const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
        const ref = tinker(
            `$w = new App\\Models\\Workflow\\Workflow; $w->ownedBy(${user}, ${user}); $w->title = '${TITLE}'; $w->definition = App\\Support\\Workflow\\Definition::normalize(json_decode('${JSON.stringify(definition)}', true)); $w->save(); $w->freeze('published', ${user}); echo $w->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->delete();`,
            ),
        );
        const kept = () =>
            JSON.parse(
                tinker(
                    `$w = App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first(); echo json_encode(['revision' => $w->revision, 'unpublished' => $w->hasUnpublishedChanges(), 'at' => collect($w->definition['nodes'])->pluck('position', 'key')]);`,
                ),
            );
        const first = kept();

        await open(page, new URL(`/workflows/${ref}`, page.url()).href);
        await page.locator('[data-step="which"]').waitFor();

        // Proving nothing happens: an open editor left alone a while past its save delay
        await page.waitForTimeout(2500);
        check(
            'left open, it saves nothing by itself',
            kept().revision === first.revision,
            `${first.revision} → ${kept().revision}`,
        );

        await page.locator('[data-tidy]').click();
        const tidied = await until(() => {
            const now = kept();

            return now.revision > first.revision ? now : null;
        });
        const { at } = tidied ?? kept();
        check(
            'Tidy up keeps the trigger where it was',
            at.heard.x === 0 && at.heard.y === 0,
            JSON.stringify(at.heard),
        );
        check(
            'a column per step along the way',
            at.which.x > at.heard.x &&
                [...WAYS, 'other'].every(
                    (key) => at[key].x > at.which.x && at[key].x === at.other.x,
                ),
            JSON.stringify(at),
        );

        // As drawn: the taller switch lined up with the trigger by their middles
        const middles = await steady(() =>
            Promise.all(
                ['heard', 'which', ...WAYS, 'other'].map(async (key) => {
                    const box = await page
                        .locator(`[data-step="${key}"]`)
                        .boundingBox();

                    return Math.round(box.y + box.height / 2);
                }),
            ),
        );
        const [heard, which, ...ways] = middles;
        const gaps = ways.slice(1).map((middle, i) => middle - ways[i]);
        check(
            'steps are lined up by their middles: the switch level with its trigger',
            Math.abs(heard - which) <= 1,
            middles.join(', '),
        );
        check(
            "the switch's ways are stacked in their order, evenly, with the switch in the middle",
            gaps.every((gap) => gap > 0 && Math.abs(gap - gaps[0]) <= 1) &&
                Math.abs((ways[0] + ways[3]) / 2 - which) <= 1,
            middles.join(', '),
        );
        await page.screenshot({ path: `${SHOTS}/workflow-tidy.png` });
        check(
            'moving steps is nothing new to publish',
            tidied?.unpublished === false &&
                (await page.locator('[data-publish]').isDisabled()),
        );

        await page.getByRole('button', { name: 'Undo' }).click();
        await soon('Undo puts them back where they were', () => {
            const now = kept().at;

            return Object.keys(first.at).every(
                (key) =>
                    now[key].x === first.at[key].x &&
                    now[key].y === first.at[key].y,
            );
        });
    },
    { canvas: false },
);

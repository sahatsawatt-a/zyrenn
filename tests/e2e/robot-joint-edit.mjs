// A joint changed without its text (#177): in the Robot view, "Change a
// joint" -- folded until opened -- picks the arm's elbow, shows its line as
// it is written, and changes its ends, what moves it and its torque; kept,
// the design's own line is rewritten, the rest of it as it was.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';
import { SAMPLES } from '../../resources/js/features/robots/samples.ts';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const ARM = SAMPLES.find((each) => each.key === 'arm').source;

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );
const lineOf = (source, name) =>
    source.split('\n').find((line) => line.startsWith(`${name}:`)) ?? '';

/** One of a dropdown's choices, picked as a person does: opened, then clicked. */
const choose = async (page, trigger, label) => {
    await trigger.click();
    await page.getByRole('option', { name: label, exact: true }).click();
};

await runBoard(
    '/designs',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const ref = tinker(
            `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => 'Joint edit ${RUN}', 'source' => ${JSON.stringify(ARM)}]); echo $u->designs()->where('title', 'Joint edit ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${new URL(page.url()).origin}/designs/${ref}`);
        await byTest('design-robot-toggle').first().click();
        await byTest('robot-panel').waitFor();

        const edit = byTest('joint-edit');
        await edit.waitFor();
        check(
            'Change a joint is folded until opened',
            !(await byTest('joint-edit-pick').isVisible()),
        );
        await edit.locator('summary').click();
        await choose(page, byTest('joint-edit-pick'), 'elbow (hinge)');
        await soon(
            'picked, the elbow’s line is shown as it is written',
            async () =>
                (await byTest('joint-edit-from').inputValue()) === '-90' &&
                (await byTest('joint-edit-to').inputValue()) === '90' &&
                (await byTest('joint-edit-motor').innerText()) ===
                    'A servo: holds an angle' &&
                (await byTest('joint-edit-by').inputValue()) === 'elbow_servo',
            async () =>
                `${await byTest('joint-edit-from').inputValue()}..${await byTest('joint-edit-to').inputValue()} ${await byTest('joint-edit-motor').innerText()} by ${await byTest('joint-edit-by').inputValue()}`,
        );

        const before = sourceOf(ref);
        await byTest('joint-edit-from').fill('0');
        await byTest('joint-edit-to').fill('135');
        await byTest('joint-edit-torque').fill('2.5');
        await page.screenshot({ path: `${SHOTS}/robot-joint-edit.png` });
        await byTest('joint-edit-keep').click();

        await soon(
            'kept, its own line is rewritten: ends, torque, and still driven by its servo',
            async () => {
                const line = lineOf(sourceOf(ref), 'elbow');

                return (
                    / from 0 to 135 /.test(line) &&
                    / torque 2\.5/.test(line) &&
                    / by elbow_servo/.test(line) &&
                    / on shoulder/.test(line)
                );
            },
            () => lineOf(sourceOf(ref), 'elbow'),
            { timeout: 15000 },
        );
        const after = sourceOf(ref);
        // (a last empty line aside: the text is kept without one)
        const others = (source) =>
            source
                .trimEnd()
                .split('\n')
                .filter((line) => !line.startsWith('elbow:'));
        const changed = others(after).filter(
            (line) => !others(before).includes(line),
        );
        check(
            'and the rest of the design is as it was',
            changed.length === 0 &&
                others(after).length === others(before).length,
            JSON.stringify({
                changed,
                gone: others(before).filter(
                    (line) => !others(after).includes(line),
                ),
            }),
        );

        // Moved by hand: no servo needed, so none is named
        await choose(
            page,
            byTest('joint-edit-motor'),
            'Nothing: moved by hand',
        );
        await byTest('joint-edit-by').fill('');
        await byTest('joint-edit-keep').click();
        await soon(
            'set to be moved by hand, it says so in its line',
            async () => / motor none/.test(lineOf(sourceOf(ref), 'elbow')),
            () => lineOf(sourceOf(ref), 'elbow'),
            { timeout: 15000 },
        );
    },
    { canvas: false },
);

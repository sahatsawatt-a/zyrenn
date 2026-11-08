// An arm moved by its tip (#164): the pick-and-place arm's hand typed to a
// place and the joints following; a place out of reach said so; the orange
// point dragged in the view, the arm after it and the view not turned by
// the drag; what it is then keyed into a move; and an arm with no tip
// given one where it ends. Then on a phone.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';
import { SAMPLES } from '../../resources/js/features/robots/samples.ts';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

const makeDesign = (afterwards, title, source) => {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => ${JSON.stringify(source)}]); echo $u->designs()->where('title', '${title}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );

const sample = (key) => SAMPLES.find((each) => each.key === key).source;

const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

const failed = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const view = byTest('robot-view');
        const joints = async () =>
            JSON.parse((await view.getAttribute('data-joints')) || '{}');
        const tips = async () =>
            JSON.parse((await view.getAttribute('data-tips')) || '{}');
        const typed = async () =>
            Promise.all(
                ['x', 'y', 'z'].map(async (axis) =>
                    Number(await byTest(`robot-tip-${axis}`).inputValue()),
                ),
            );

        // ------------------------------------------- Typed: the hand goes there
        const ref = makeDesign(afterwards, `Tip arm ${RUN}`, sample('gripper'));
        await open(page, `${base}/designs/${ref}`);
        await byTest('design-robot-toggle').first().click();
        await byTest('robot-panel').waitFor();
        await byTest('robot-mode-pose').click();
        await byTest('robot-tip').waitFor();
        await soon(
            'its hand stands where the design has it, at rest: 160 out, 59 up',
            async () => {
                const [x, y, z] = await typed();

                return (
                    Math.abs(x - 160) < 1 &&
                    Math.abs(y) < 1 &&
                    Math.abs(z - 59) < 1
                );
            },
            '',
            { timeout: 20000 },
        );

        for (const [axis, value] of [
            ['x', '100'],
            ['y', '70'],
            ['z', '30'],
        ]) {
            await byTest(`robot-tip-${axis}`).fill(value);
        }
        await byTest('robot-tip-z').press('Enter');
        await soon('typed to 100, 70, 30: it says it gets there', async () =>
            (await byTest('robot-tip-reached').textContent())?.includes(
                'There.',
            ),
        );
        // Left, the three show where the hand is, as it moves
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await soon(
            'and the shoulder, elbow and lift follow, the hand arriving there',
            async () => {
                const [x, y, z] = await typed();
                const at = await joints();

                return (
                    Math.hypot(x - 100, y - 70, z - 30) < 1.5 &&
                    Math.abs(at.shoulder) + Math.abs(at.elbow) > 5 &&
                    at.lift < -20
                );
            },
            '',
            { timeout: 8000 },
        );
        await page.screenshot({ path: `${SHOTS}/robot-tip-typed.png` });

        // ------------------------------------------- Out of reach: said so
        await byTest('robot-tip-x').fill('400');
        await byTest('robot-tip-x').press('Enter');
        await soon('out of reach, it says how near it gets', async () =>
            (await byTest('robot-tip-reached').textContent())?.includes(
                'As near as it gets',
            ),
        );

        // ------------------------------------------- Dragged in the view
        await byTest('robot-reset').click();
        await soon(
            'back at rest',
            async () => Math.abs((await joints()).shoulder ?? 1) < 1,
        );
        const box = await view.boundingBox();
        const before = (await tips()).hand;
        check(
            'its orange point is on the screen',
            Array.isArray(before),
            JSON.stringify(before),
        );
        const camera = await view.getAttribute('data-camera');
        await page.mouse.move(box.x + before[0], box.y + before[1]);
        await page.mouse.down();
        for (let step = 1; step <= 10; step++) {
            await page.mouse.move(
                box.x + before[0] - step * 6,
                box.y + before[1] + step * 3,
            );
        }
        await page.mouse.up();
        await soon(
            'dragged, the arm follows: the shoulder and elbow turn',
            async () => {
                const at = await joints();

                return Math.abs(at.shoulder) > 3 || Math.abs(at.elbow) > 3;
            },
            '',
            { timeout: 8000 },
        );
        await soon(
            'and the point is where it was dropped, near enough',
            async () => {
                const after = (await tips()).hand;

                return (
                    Math.hypot(
                        after[0] - (before[0] - 60),
                        after[1] - (before[1] + 30),
                    ) < 25
                );
            },
        );
        check(
            'the drag was the tip’s: the view itself was not turned',
            !!camera && (await view.getAttribute('data-camera')) === camera,
            camera ?? '',
        );
        await page.screenshot({ path: `${SHOTS}/robot-tip-dragged.png` });

        // ------------------------------------------- Kept as a key
        await byTest('robot-tip-key').click();
        await soon(
            'Key it begins a move from where the arm is now',
            async () =>
                /\n\w+: move shoulder 0s -?\d/.test(sourceOf(ref)) &&
                sourceOf(ref)
                    .split('\n')
                    .filter((line) => /: move /.test(line)).length === 2,
            '',
            { timeout: 10000 },
        );

        // ------------------------------------------- An arm with no tip given one
        const plain = makeDesign(
            afterwards,
            `No tip ${RUN}`,
            sample('arm').replace(/\nhand: tip .*\n/, '\n'),
        );
        await open(page, `${base}/designs/${plain}`);
        await byTest('design-robot-toggle').first().click();
        await byTest('robot-tip-add').click();
        await soon(
            'Add a tip writes one where the arm ends, on its elbow',
            async () =>
                /\ntip: tip at [-\d., ]+ on elbow/.test(sourceOf(plain)),
            sourceOf(plain)
                .split('\n')
                .find((line) => line.startsWith('tip')) ?? '',
            { timeout: 10000 },
        );
        await byTest('robot-tip-x').waitFor();

        // ------------------------------------------- On a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await byTest('robot-tip').scrollIntoViewIfNeeded();
        await soon('on a phone the tip’s three fit the width', async () => {
            const at = await byTest('robot-tip').boundingBox();

            return at && at.x >= 0 && at.x + at.width <= 390;
        });
        await page.screenshot({ path: `${SHOTS}/robot-tip-phone.png` });
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;

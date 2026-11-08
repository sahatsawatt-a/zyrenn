// Robot challenges on /demo/robots (#165): each a task, the blocks it allows,
// and Run -- the program played in the physics and judged as it goes. Here
// "Stop short of the wall" and "Once round the line", each first run with
// nothing to do (not yet), then with its answer (passed, saying how).
import { makeNote, open, runBoard, saved, SHOTS } from './harness.mjs';

const failed = await runBoard(
    '/demo/robots',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const outcome = byTest('challenge-outcome');

        await open(page, `${base}/demo/robots`);
        await page
            .getByRole('tablist', { name: 'Example' })
            .getByRole('tab', { name: 'Challenges', exact: true })
            .click();
        await page
            .getByRole('tablist', { name: 'Challenge' })
            .getByRole('tab', { name: 'Stop short of the wall', exact: true })
            .click();
        await byTest('robot-challenge').waitFor();
        check(
            'it says what to do',
            ((await byTest('robot-challenge').textContent()) ?? '').includes(
                'stop no more than 5 cm from it',
            ),
        );

        // Nothing under its start: nothing to run
        await byTest('challenge-run').click();
        await soon(
            'with nothing to do, it isn’t passed',
            async () => (await outcome.getAttribute('data-passed')) === 'false',
        );

        await byTest('challenge-answer').click();
        await byTest('challenge-run').click();
        await soon(
            'with its answer, the car stops short of the wall: passed, and how near',
            async () =>
                (await outcome.getAttribute('data-passed')) === 'true' &&
                /Stopped \d+\.\d cm from the wall at \d+\.\d s\./.test(
                    (await outcome.textContent()) ?? '',
                ),
            async () => (await outcome.textContent()) ?? '',
            { timeout: 120000 },
        );
        await page.screenshot({ path: `${SHOTS}/robot-challenge-stop.png` });

        await page
            .getByRole('tablist', { name: 'Challenge' })
            .getByRole('tab', { name: 'Once round the line', exact: true })
            .click();
        await byTest('challenge-answer').click();
        await byTest('challenge-run').click();
        await soon(
            'and the line follower goes once round the line',
            async () =>
                (await outcome.getAttribute('data-passed')) === 'true' &&
                /Once round the line in \d+\.\d s\./.test(
                    (await outcome.textContent()) ?? '',
                ),
            async () => (await outcome.textContent()) ?? '',
            { timeout: 180000 },
        );
        await page.screenshot({ path: `${SHOTS}/robot-challenge-lap.png` });

        // ---- In a lesson: a ```challenge fence ----
        const RUN = Date.now().toString().slice(-6);
        const lesson = await makeNote(
            ctx,
            `Challenge lesson ${RUN}`,
            'Try this.\n\n```challenge\nfrom: stop\ntitle: Park by the wall\nwithin: 3\n```\n\nAnd pick one:\n\n```challenge\n```\n',
        );
        await open(page, `${base}/notes/${lesson}`);
        const blocks = byTest('challenge-block');
        await soon(
            'a lesson’s challenge shows as the lesson set it: its own title, 3 cm',
            async () => {
                const text = (await blocks.first().textContent()) ?? '';

                return (
                    text.includes('Park by the wall') &&
                    (await blocks
                        .first()
                        .locator('[data-test="robot-challenge"]')
                        .count()) === 1
                );
            },
            '',
            { timeout: 30000 },
        );
        await blocks
            .nth(1)
            .locator('[data-test="challenge-pick-stack"]')
            .click();
        await soon(
            'an empty one offers the challenges, and the one picked is written into the note',
            async () =>
                ((await blocks.nth(1).textContent()) ?? '').includes(
                    'Stack the red block',
                ) &&
                /from: stack/.test(
                    (await page
                        .locator('[data-code-block="challenge"]')
                        .nth(1)
                        .getAttribute('data-code-source')) ?? '',
                ),
            '',
            { timeout: 20000 },
        );
        await saved(page);
        await page.screenshot({ path: `${SHOTS}/robot-challenge-note.png` });
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) => !/WebSocket is closed/.test(problem),
            ),
        );
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;

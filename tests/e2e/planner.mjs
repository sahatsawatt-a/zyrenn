// The content planner (#198): a post made on a project's month, written
// once, each platform's version checked against what it takes, approved and
// scheduled -- kept, so it is there again when the page is opened -- and made
// a draft again when what it says changes; published now with no workflow
// on, it fails and says what to do. Also the list a phone gets.
import {
    SHOTS,
    deleteProject,
    open,
    runBoard,
    shareProject,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

await runBoard(
    '/dashboard',
    async ({ page, check, soon, afterwards }) => {
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const { project, base } = await shareProject(
            page,
            `Planner ${RUN}`,
            process.env.E2E_MEMBER ?? 'e2e-member@example.com',
            'viewer',
        );
        afterwards(() => deleteProject(page, base, project));
        const planner = `${base}/p/${project}/planner`;

        // Saved: "Saving…" shows from the first key until the server has it
        const settled = () =>
            until(async () => !(await test('planner-saving').isVisible()), {
                timeout: 10000,
            });

        await open(page, planner);
        await test('planner-calendar').waitFor();
        check(
            'an empty month, ready for a post',
            (await test('planner-chip').count()) === 0,
        );
        check(
            'its workflow is made for it, and says which platforms have no account',
            /Publish planned posts/.test(
                await test('planner-publishing').innerText(),
            ) && (await test('planner-publishing-unaccounted').isVisible()),
        );

        // ------------------------------------------------- A post made and written
        await test('planner-new').click();
        await test('planner-post').waitFor();
        check(
            'a new post is a draft',
            (await test('planner-status').innerText()) === 'Draft',
        );
        check(
            'with no agent yet, it says how to have one write the versions',
            await page.getByText('An agent can write them').isVisible(),
        );
        await test('planner-title').fill('Weekend sale');
        await test('planner-text').fill('10% off everything this weekend.');

        // Instagram needs a picture: said on its tab, and it can't be approved
        await test('planner-tab-instagram').click();
        await soon('Instagram says it needs a picture', async () =>
            /needs a picture/.test(
                await test('planner-version-instagram').innerText(),
            ),
        );
        check(
            'and it cannot be approved yet',
            await test('planner-approve').isDisabled(),
        );
        await page.screenshot({ path: `${SHOTS}/planner-instagram.png` });

        // Not to Instagram, then: nothing stands in the way
        await test('planner-on-instagram').click();
        await soon(
            'with Instagram off it can be approved',
            async () => !(await test('planner-approve').isDisabled()),
        );
        await settled();
        await test('planner-approve').click();
        await soon(
            'approved',
            async () =>
                (await test('planner-status').innerText()) === 'Approved',
        );
        await test('planner-schedule').click();
        await soon(
            'and scheduled',
            async () =>
                (await test('planner-status').innerText()) === 'Scheduled',
        );
        await page.screenshot({ path: `${SHOTS}/planner-scheduled.png` });

        // ---------------------------------------------------- Kept, as it was left
        await page.keyboard.press('Escape');
        await open(page, planner);
        await test('planner-calendar').waitFor();
        const chip = test('planner-chip').filter({ hasText: 'Weekend sale' });
        // Made for tomorrow: on next month's page at the turn of a month
        if (!(await chip.count())) {
            await page.getByRole('button', { name: 'The month after' }).click();
        }
        await chip.waitFor();
        await chip.click();
        await test('planner-post').waitFor();
        check(
            'opened again, it is kept: its words, Facebook on, Instagram off, scheduled',
            (await test('planner-text').inputValue()) ===
                '10% off everything this weekend.' &&
                (await test('planner-status').innerText()) === 'Scheduled' &&
                (await test('planner-on-facebook').getAttribute(
                    'aria-checked',
                )) === 'true',
        );

        // Said otherwise after it was approved: to be approved again
        await test('planner-text').fill('15% off everything this weekend.');
        await settled();
        await soon(
            'changed after approval, it is a draft again',
            async () => (await test('planner-status').innerText()) === 'Draft',
        );

        // ------------------- Published now by the project's own workflow, no account
        await test('planner-approve').click();
        await test('planner-publish').waitFor();
        await test('planner-publish').click();
        await soon(
            'its workflow runs it, and with no Facebook account it fails there, saying where to choose one',
            async () =>
                (await test('planner-status').innerText()) === 'Failed' &&
                /No Facebook account is chosen/.test(
                    await test('planner-result-facebook').innerText(),
                ),
            '',
            { timeout: 30000 },
        );
        check(
            'and it can be tried again there',
            await test('planner-again').isVisible(),
        );
        await page.screenshot({ path: `${SHOTS}/planner-failed.png` });
        await page.keyboard.press('Escape');

        // Its workflow, made for it: two steps with a lock, more can be added
        await open(
            page,
            base +
                (await page
                    .locator('[data-test="planner-publishing"] a')
                    .getAttribute('href')),
        );
        await page.locator('[data-step-kept]').first().waitFor();
        check(
            'the workflow it made has its two steps, each with a lock',
            (await page.locator('[data-step-kept]').count()) === 2,
        );
        await page.getByText('Publish the post', { exact: true }).click();
        await page.locator('[data-step-kept-note]').waitFor();
        check(
            'a kept step offers no Remove',
            (await page.locator('[data-remove-step]').count()) === 0,
        );
        await page.keyboard.press('Delete');
        check(
            'and Delete passes it by',
            (await page.locator('[data-step-kept]').count()) === 2,
        );
        await page.screenshot({ path: `${SHOTS}/planner-workflow.png` });
        // Back to the Planner before the window is made a phone's
        await open(page, planner);

        // ------------------------------------------------------- A phone's list
        await page.setViewportSize({ width: 390, height: 800 });
        await open(page, planner);
        await test('planner-agenda').waitFor();
        check(
            'a phone gets the list, the post in it',
            (await test('planner-row').count()) === 1 &&
                /Weekend sale/.test(await test('planner-row').innerText()),
        );
        await page.screenshot({ path: `${SHOTS}/planner-phone.png` });
    },
    { canvas: false },
);

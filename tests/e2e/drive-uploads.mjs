// Many files into the Drive at once go through the upload queue: each its
// own upload, a few at a time, shown in the page's corner with how far it
// has got. One that fails says so and is tried again on its own; more can be
// added while it runs; going to another page leaves it going. Then on a phone.
import { SHOTS, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

/** A little text file, named for this run. */
const file = (name) => ({
    name: `${RUN}-${name}`,
    mimeType: 'text/plain',
    buffer: Buffer.from(`${name} of run ${RUN}\n`.repeat(200)),
});

/** Files given to the Drive's Upload button. */
const choose = async (page, files) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /^upload$/i }).click();
    await (await chooser).setFiles(files);
};

const failedDesk = await runBoard(
    '/drive',
    async (b) => {
        const { page, check, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
        const folder = tinker(
            `echo ${user}->driveFolders()->create(['name' => 'Uploads ${RUN}'])->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFolder::where('ref_id', '${folder}')->first()?->deleteTree(); echo 'ok';`,
            ),
        );

        const queue = page.locator('[data-test="upload-queue"]');
        const rows = queue.locator('[data-test="upload-row"]');
        const statesOf = async () =>
            (
                await rows.evaluateAll((all) =>
                    all.map((row) => row.dataset.state),
                )
            ).join(',');
        const kept = () =>
            Number(
                tinker(
                    `echo App\\Models\\Drive\\DriveFile::whereHas('folder', fn ($q) => $q->where('ref_id', '${folder}'))->count();`,
                ),
            );

        // The first try of "broken" is turned away; "held" waits until let go
        let brokenOnce = true;
        let letGo;
        const held = new Promise((resolve) => (letGo = resolve));
        await page.route('**/drive/files', async (route) => {
            const body = route.request().postDataBuffer()?.toString() ?? '';

            if (body.includes(`${RUN}-broken.txt`) && brokenOnce) {
                brokenOnce = false;

                return route.fulfill({
                    status: 422,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        message: 'no',
                        errors: { 'files.0': ['This file is not allowed.'] },
                    }),
                });
            }

            if (body.includes(`${RUN}-held.txt`)) {
                await held;
            }

            return route.continue();
        });

        await open(page, `${base}/drive?folder=${folder}`);
        await choose(page, [
            file('one.txt'),
            file('two.txt'),
            file('broken.txt'),
            file('three.txt'),
            file('four.txt'),
        ]);
        await queue.waitFor();
        check(
            'five files chosen at once are five uploads in the corner',
            (await rows.count()) === 5,
            `${await rows.count()}`,
        );
        await soon(
            'they land one by one, and the one turned away says why',
            async () => (await statesOf()) === 'done,done,failed,done,done',
            statesOf,
        );
        check(
            'in its own words',
            (await rows
                .nth(2)
                .locator('[data-test="upload-status"]')
                .innerText()) === 'This file is not allowed.',
            await rows
                .nth(2)
                .locator('[data-test="upload-status"]')
                .innerText(),
        );
        await soon(
            'the folder lists the four that landed, without a reload',
            async () =>
                (await page
                    .locator(
                        `[title^="${RUN}-"]:not([data-test="upload-name"])`,
                    )
                    .count()) === 4,
        );

        await rows.nth(2).locator('[data-test="upload-retry"]').click();
        await soon(
            'tried again, it lands on its own',
            async () => (await statesOf()) === 'done,done,done,done,done',
            statesOf,
        );
        check('and the folder has all five', kept() === 5, `${kept()}`);
        await soon(
            'and lists it beside the others',
            async () =>
                (await page
                    .locator(
                        `[title^="${RUN}-"]:not([data-test="upload-name"])`,
                    )
                    .count()) === 5,
        );
        check(
            'with everything in, the heading says so',
            (await queue
                .locator('[data-test="upload-queue-heading"]')
                .innerText()) === '5 files uploaded',
        );
        await queue.locator('[data-test="upload-queue-close"]').click();
        await queue.waitFor({ state: 'detached' });

        // ----------------------------------------- the same file again
        await choose(page, [file('one.txt'), file('six.txt')]);
        const same = page.locator('[data-test="upload-same"]');
        await same.waitFor();
        check(
            'a file already in the folder, same name and size, is asked about first',
            (await same.innerText()).includes(`${RUN}-one.txt`) &&
                !(await same.innerText()).includes(`${RUN}-six.txt`),
            await same.innerText(),
        );
        await page.locator('[data-test="upload-same-keep"]').click();
        await soon(
            'kept both: the new one lands beside it, said to be the same',
            async () =>
                (await statesOf()) === 'done,done' &&
                (
                    await rows
                        .first()
                        .locator('[data-test="upload-status"]')
                        .innerText()
                ).includes(`the same as ${RUN}-one.txt`),
            async () => `${await statesOf()} ${await rows.first().innerText()}`,
        );
        await soon(
            'under a name with a number',
            async () =>
                (await page
                    .locator(
                        `[title="${RUN}-one 2.txt"]:not([data-test="upload-name"])`,
                    )
                    .count()) === 1,
        );
        await queue.locator('[data-test="upload-queue-close"]').click();
        await queue.waitFor({ state: 'detached' });

        await choose(page, [file('two.txt')]);
        await same.waitFor();
        await page.locator('[data-test="upload-same-skip"]').click();
        await same.waitFor({ state: 'detached' });
        check(
            'skipped, it does not go up at all',
            (await queue.count()) === 0 && kept() === 7,
            `${await queue.count()} ${kept()}`,
        );

        // ------------------------------------ more while it runs, and away
        await choose(page, [file('held.txt')]);
        await soon(
            'a file on its way shows how far it has got',
            async () =>
                (await statesOf()) === 'sending' &&
                (
                    await rows
                        .first()
                        .locator('[data-test="upload-status"]')
                        .innerText()
                ).includes('%'),
            statesOf,
        );
        check(
            'and Upload can still be pressed',
            await page.getByRole('button', { name: /^upload$/i }).isEnabled(),
        );
        await choose(page, [file('five.txt')]);
        await soon(
            'one added meanwhile goes up beside it',
            async () => (await statesOf()) === 'sending,done',
            statesOf,
        );
        // Within the app, as a person goes: a page loaded afresh is a tab
        // closed, which drops what is on its way (and asks first)
        await page
            .getByRole('link', { name: 'Notes', exact: true })
            .first()
            .click();
        await page.waitForURL(/\/notes/);
        await queue.waitFor();
        check(
            'on another page the queue is still there',
            (await statesOf()) === 'sending,done',
            await statesOf(),
        );
        letGo();
        await soon(
            'and the held one lands from there',
            async () => (await statesOf()) === 'done,done',
            statesOf,
        );
        check('so the folder has nine', kept() === 9, `${kept()}`);
        // The file turned away on purpose is the page's one error
        b.problems.splice(
            0,
            b.problems.length,
            ...b.problems.filter(
                (problem) =>
                    !/422 \(Unprocessable Entity\).*\/drive\/files/.test(
                        problem,
                    ),
            ),
        );
        await page.screenshot({ path: `${SHOTS}/drive-uploads.png` });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/drive',
    async (b) => {
        const { page, check, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
        const folder = tinker(
            `echo ${user}->driveFolders()->create(['name' => 'Phone uploads ${RUN}'])->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFolder::where('ref_id', '${folder}')->first()?->deleteTree(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/drive?folder=${folder}`);
        await choose(page, [file('phone-a.txt'), file('phone-b.txt')]);
        const queue = page.locator('[data-test="upload-queue"]');
        await soon(
            'on a phone both land',
            async () =>
                (await queue
                    .locator('[data-test="upload-row"][data-state="done"]')
                    .count()) === 2,
        );
        const box = await queue.boundingBox();
        check(
            'and the queue fits across the foot of the screen',
            box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844,
            JSON.stringify(box),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/drive-uploads-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;

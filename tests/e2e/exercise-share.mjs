// An exercise shared to do: switched on from its page, the link opened by
// someone signed out who gives a name, does it and comes back to their best;
// its owner sees them, a guest, among the results; switched off, the link
// is gone. Then on a phone: the questions and each one's options shuffled
// by their own switches.
import {
    SHOTS,
    makeExercise,
    open,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const GUEST = `Guest ${RUN}`;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** Two questions; the first with eight options, A the right one. */
const QUESTIONS = [
    {
        id: 'q-letter',
        kind: 'choice',
        prompt: 'Which comes first?',
        options: LETTERS.map((letter) => ({
            id: `o-${letter.toLowerCase()}`,
            text: letter,
            right: letter === 'A',
        })),
    },
    {
        id: 'q-led',
        kind: 'truefalse',
        prompt: 'An LED wants a resistor in series.',
        answer: true,
    },
];

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Shared ${RUN}`, QUESTIONS);

        // ------------------------------------------------ Switched on
        await open(page, `${base}/exercises/${ref}`);
        await test('exercise-share').click();
        await test('exercise-share-dialog').waitFor();
        await test('exercise-share-switch').click();
        await test('exercise-share-url').waitFor();
        // Given at the public address when there is one; here, this one
        const given = await test('exercise-share-url').inputValue();
        const url = base + new URL(given).pathname;
        check(
            'switched on, it has a link of its own to copy',
            /\/shared\/exercises\/[A-Za-z0-9]{40}$/.test(url),
            url,
        );
        await page.keyboard.press('Escape');
        await test('exercise-share-dialog').waitFor({ state: 'detached' });
        check(
            'and its page says it is shared',
            /Shared/.test(await test('exercise-share').innerText()),
        );

        // ------------------------------------- Done by someone signed out
        const stranger = await page.context().browser().newContext();
        const guest = await stranger.newPage();
        const failures = [];
        guest.on('pageerror', (error) => failures.push(error.message));
        guest.on('response', (response) => {
            if (response.status() >= 400) {
                failures.push(`${response.status()} ${response.url()}`);
            }
        });
        const theirs = (id, within = guest) =>
            within.locator(`[data-test="${id}"]`);

        try {
            await guest.goto(url);
            await theirs('shared-exercise-who').waitFor();
            check(
                'someone signed out is asked who they are, or to sign in',
                (await theirs('shared-exercise-sign-in').count()) === 1 &&
                    (await theirs('exercise-runner').count()) === 0,
            );

            await theirs('shared-exercise-name').fill(GUEST);
            await theirs('shared-exercise-start').click();
            const runner = theirs('exercise-runner');
            await runner.waitFor();
            check(
                'named, they do it as that name',
                (await theirs('shared-exercise-as').innerText()).includes(
                    GUEST,
                ),
            );

            const question = (n) => runner.locator(`[data-question="${n}"]`);
            await question(1)
                .locator('[data-test="exercise-option"]', { hasText: /^A$/ })
                .click();
            await soon('each answer is checked', async () =>
                /Right\./.test(await question(1).innerText()),
            );
            await theirs('exercise-true', question(2)).click();
            await soon(
                'the last answered, it is handed in and passed',
                async () =>
                    (await theirs('exercise-passed', runner).count()) === 1,
                () => theirs('exercise-score', runner).innerText(),
            );
            await guest.screenshot({ path: `${SHOTS}/exercise-shared.png` });

            await guest.reload();
            await theirs('exercise-runner').waitFor();
            check(
                'back again on that browser, they are still themselves, with their best',
                (await theirs('shared-exercise-as').innerText()).includes(
                    GUEST,
                ) &&
                    /Your best: 100%/.test(
                        await theirs('exercise-best').innerText(),
                    ),
                await theirs('exercise-best').innerText(),
            );
            check(
                'nothing failed for them',
                failures.length === 0,
                failures.join('; '),
            );

            // ------------------------------------------ Its owner's results
            await test('tab-results').click();
            const person = test('exercise-result-person').filter({
                hasText: GUEST,
            });
            await person.waitFor();
            check(
                'its owner sees them among the results, as a guest, passed',
                (await test('exercise-result-guest', person).count()) === 1 &&
                    /100%/.test(await person.innerText()),
                await person.innerText(),
            );

            // ------------------------------------------------ Switched off
            await test('exercise-share').click();
            await test('exercise-share-switch').click();
            await test('exercise-share-url').waitFor({ state: 'detached' });
            const gone = await until(async () => {
                const answer = await guest.goto(url);

                return answer?.status() === 404 ? 404 : null;
            });
            check('switched off, the link is gone', gone === 404, `${gone}`);
        } finally {
            await stranger.close();
        }
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Shuffled ${RUN}`, QUESTIONS);
        const settings = () =>
            tinker(
                `$s = App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->rules(); echo json_encode([$s['shuffle'], $s['shuffle_options']]);`,
            );

        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-settings').click();
        await test('exercise-shuffle').click();
        await test('exercise-shuffle-options').click();
        const kept = await until(() => {
            const now = settings();

            return now === '[true,true]' ? now : null;
        });
        check(
            'on a phone, both shuffles are switched on and kept',
            kept === '[true,true]',
            `${kept}`,
        );
        // The page's own width too: the app clips what runs over, so the
        // document alone never says
        const wide = () =>
            page.evaluate(() =>
                Math.max(
                    document.documentElement.scrollWidth,
                    document.querySelector('[data-test="exercise-page"]')
                        ?.scrollWidth ?? 0,
                ),
            );
        check(
            'its settings fit the phone',
            (await wide()) <= 390,
            `${await wide()}`,
        );
        await page.screenshot({ path: `${SHOTS}/exercise-shuffle-phone.png` });

        await test('tab-do').click();
        const runner = test('exercise-runner');
        await runner.waitFor();
        const letters = () =>
            runner
                .locator('[data-test="exercise-question"]', {
                    hasText: 'Which comes first?',
                })
                .locator('[data-test="exercise-option"]')
                .allInnerTexts();
        // The page sends doing it again once the editor has saved
        await soon(
            'and its options come in an order of their own',
            async () => {
                const now = await letters();

                return now.length === 8 && now.join('') !== LETTERS.join('');
            },
            async () => (await letters()).join(''),
        );
        await soon(
            'nothing runs off the side',
            async () => (await wide()) <= 390,
        );
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;

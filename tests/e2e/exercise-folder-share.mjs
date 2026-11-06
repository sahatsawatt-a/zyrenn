// A folder of exercises shared by one link: switched on from the folder, a
// stranger sees what it holds and does them under one name; what is added
// later comes onto the link until its owner says otherwise; switched off, the
// link is gone and an exercise's own link is untouched. Then on a phone.
import {
    SHOTS,
    makeExercise,
    open,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

// The lane's own account (run.mjs gives each lane its own)
const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';

const RUN = Date.now().toString().slice(-6);
const GUEST = `Folder guest ${RUN}`;

const QUESTION = [
    {
        id: 'q-led',
        kind: 'truefalse',
        prompt: 'An LED wants a resistor in series.',
        answer: true,
    },
];

/** A folder of the test account's, with these exercises filed in it. */
function fileIn(ctx, name, refs) {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${EMAIL}')->first();
         $f = (new App\\Models\\Exercise\\ExerciseFolder(['name' => '${name}']))->ownedBy($u, $u); $f->save();
         echo $f->ref_id;`.replace(/\n\s*/g, ' '),
    );
    ctx.afterwards(() =>
        tinker(
            `App\\Models\\Exercise\\ExerciseFolder::where('ref_id', '${ref}')->delete();`,
        ),
    );
    refs.forEach((one) => move(one, ref));

    return ref;
}

const move = (exercise, folder) =>
    tinker(
        `$f = App\\Models\\Exercise\\ExerciseFolder::where('ref_id', '${folder}')->first();
         App\\Models\\Exercise\\Exercise::where('ref_id', '${exercise}')->update(['folder_id' => $f->id]);`.replace(
            /\n\s*/g,
            ' ',
        ),
    );

const tries = (ref) =>
    Number(
        tinker(
            `echo App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->attempts()->count();`,
        ),
    );

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const first = makeExercise(ctx, `First ${RUN}`, QUESTION);
        const second = makeExercise(ctx, `Second ${RUN}`, QUESTION);
        const later = makeExercise(ctx, `Later ${RUN}`, QUESTION);
        const folder = fileIn(ctx, `Course ${RUN}`, [first, second]);

        // ------------------------------------------------ Switched on
        await open(page, `${base}/exercises?folder=${folder}`);
        await test('folder-share').click();
        await test('folder-share-dialog').waitFor();
        await test('folder-share-switch').click();
        await test('folder-share-url').waitFor();
        const given = await test('folder-share-url').inputValue();
        check(
            'switched on, the folder has one link to copy',
            /\/shared\/exercise-folders\/[A-Za-z0-9]{40}$/.test(given),
            given,
        );
        const url = base + new URL(given).pathname;
        check(
            'it follows the folder, unless told otherwise',
            (await test('folder-share-later').getAttribute('data-state')) ===
                'checked',
        );
        await page.keyboard.press('Escape');

        // ------------------------------------------------ A stranger
        const stranger = await page.context().browser().newContext();
        const guest = await stranger.newPage();

        try {
            await guest.goto(url);
            const listed = test('shared-folder-exercise', guest);
            await listed.first().waitFor();
            check(
                'a stranger sees what it holds, in order',
                (await listed.allInnerTexts())
                    .join()
                    .includes(`First ${RUN}`) && (await listed.count()) === 2,
            );

            move(later, folder);
            await guest.reload();
            await listed.first().waitFor();
            check(
                'one added later comes onto the link',
                (await listed.count()) === 3,
            );

            await listed.filter({ hasText: `First ${RUN}` }).click();
            await test('shared-exercise-name', guest).fill(GUEST);
            await test('shared-exercise-start', guest).click();
            await test('exercise-true', guest).click();
            await soon(
                'they do one under the name they give, and it is marked',
                async () =>
                    /Right\./.test(await guest.locator('main').innerText()),
                () => guest.locator('main').innerText(),
            );
            check('and it is kept for the owner', tries(first) === 1);

            await test('shared-exercise-back', guest).click();
            await listed.first().waitFor();
            await listed.filter({ hasText: `Second ${RUN}` }).click();
            await test('shared-exercise-as', guest).waitFor();
            check(
                'back at the folder, the next one needs no name again',
                (await test('shared-exercise-as', guest).innerText()).includes(
                    GUEST,
                ),
            );

            // ------------------------------------------ Holding what it has
            await test('folder-share').click();
            await test('folder-share-later').click();
            await until(
                () =>
                    tinker(
                        `echo App\\Models\\Exercise\\ExerciseFolder::where('ref_id', '${folder}')->value('share_later') ? '' : 'off';`,
                    ) === 'off' || null,
            );
            const another = makeExercise(ctx, `Another ${RUN}`, QUESTION);
            move(another, folder);
            await guest.goto(url);
            await listed.first().waitFor();
            check(
                'told to hold what it has, the next one stays off the link',
                (await listed.count()) === 3,
            );

            // ------------------------------------------------ Switched off
            const own = tinker(
                `$e = App\\Models\\Exercise\\Exercise::where('ref_id', '${first}')->first(); $e->forceFill(['share_token' => Illuminate\\Support\\Str::random(40)])->saveQuietly(); echo $e->share_token;`,
            );
            await test('folder-share-switch').click();
            await test('folder-share-url').waitFor({ state: 'detached' });
            const gone = await until(async () => {
                const answer = await guest.goto(url);

                return answer?.status() === 404 ? 404 : null;
            });
            check('switched off, the link is gone', gone === 404, `${gone}`);
            const still = await guest.goto(`${base}/shared/exercises/${own}`);
            check(
                'an exercise’s own link is untouched',
                still?.status() === 200,
            );
        } finally {
            await stranger.close();
        }

        // Off the folder before it is cleared away: its exercises going tell
        // this page to load again, and the folder would be gone by then
        await open(page, `${base}/exercises`);
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(
            ctx,
            `A long exercise title that has to wrap on a phone ${RUN}`,
            QUESTION,
        );
        const folder = fileIn(ctx, `Phone ${RUN}`, [ref]);

        await open(page, `${base}/exercises?folder=${folder}`);
        await test('folder-share').click();
        await test('folder-share-switch').click();
        await test('folder-share-url').waitFor();
        await page.screenshot({ path: `${SHOTS}/folder-share-dialog.png` });
        const url =
            base +
            new URL(await test('folder-share-url').inputValue()).pathname;

        const stranger = await page
            .context()
            .browser()
            .newContext({
                viewport: { width: 390, height: 844 },
            });
        const guest = await stranger.newPage();

        try {
            await guest.goto(url);
            await test('shared-folder-exercise', guest).first().waitFor();
            await guest.screenshot({ path: `${SHOTS}/folder-share-phone.png` });
            check(
                'on a phone, the page fits its width',
                await guest.evaluate(
                    () =>
                        document.documentElement.scrollWidth <=
                        window.innerWidth,
                ),
            );
        } finally {
            await stranger.close();
        }
    },
    { canvas: false, width: 390, height: 844 },
);

process.exit(failedDesk || failedPhone ? 1 : 0);

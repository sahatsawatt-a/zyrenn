// The services the step palette lists, as each person chooses (#193): the
// rest leave its groups, and a search says how many of theirs match and
// shows them when asked. Kept with the person, so a reload lists the same.
import { open, reopen, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e services ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const kept = () =>
    tinker(`echo json_encode(${user}->fresh()->workflow_services);`).trim();
const forget = () =>
    tinker(`${user}->forceFill(['workflow_services' => null])->save();`);

forget();
const ref = tinker(
    `$u = ${user}; $w = (new App\\Models\\Workflow\\Workflow)->ownedBy($u, $u); $w->title = '${TITLE}'; $w->definition = App\\Support\\Workflow\\Definition::blank(); $w->save(); echo $w->ref_id;`,
);

const failed = await runBoard(
    '/workflows',
    async ({ page, check }) => {
        const base = new URL(page.url()).origin;
        const palette = page.locator('[data-step-palette]');
        const group = (key) => palette.locator(`[data-palette-group="${key}"]`);
        const search = palette.locator('[data-palette-search]');
        const count = palette.locator('[data-services-count]');

        await open(page, `${base}/workflows/${ref}`);
        await group('stripe').waitFor();
        check(
            'with nothing chosen every service is listed',
            (await group('github').count()) === 1 &&
                (await palette.locator('[data-palette-not-listed]').count()) ===
                    0,
        );

        await palette.locator('[data-palette-choose]').click();
        await count.waitFor();
        const all = (await count.textContent()).trim();
        check(`the chooser ticks them all (${all})`, /^(\d+)\/\1$/.test(all));

        await palette.locator('[data-services-pick="none"]').click();
        await until(async () => (await count.textContent()).startsWith('0/'));
        check('None unticks every one', true);

        // The search box narrows the services; Enter ticks the first
        await search.fill('stripe');
        await until(
            async () => (await palette.locator('[data-service]').count()) === 1,
        );
        await search.press('Enter');
        await search.fill('');
        await palette.locator('[data-service="telegram"]').click();
        await until(async () => (await count.textContent()).startsWith('2/'));
        check('a service is ticked by Enter and by a click', true);
        check(
            'the choice is kept with the person, in the palette order',
            (await until(() => kept() === '["stripe","telegram"]')) === true,
            kept(),
        );

        await palette.screenshot({ path: `${SHOTS}/services-chooser.png` });
        await palette.locator('[data-palette-back]').click();
        await group('stripe').waitFor();
        await palette.screenshot({ path: `${SHOTS}/services-listed.png` });
        check(
            'only the chosen services are listed, the rest said to be left out',
            (await group('telegram').count()) === 1 &&
                (await group('github').count()) === 0 &&
                (
                    await palette
                        .locator('[data-palette-not-listed]')
                        .textContent()
                ).includes('more not listed'),
        );
        check(
            'the app’s own groups stay listed (Designs among them)',
            (await group('designs').count()) === 1 &&
                (await group('drive').count()) === 1,
        );

        // A search leaves them out, says so, and shows them when asked
        await search.fill('github');
        const inHidden = palette.locator('[data-palette-in-hidden]');
        await inHidden.waitFor();
        check(
            'a search says how many steps match in services not listed',
            (await palette.locator('[data-palette-found="github"]').count()) ===
                0,
        );
        await palette.screenshot({ path: `${SHOTS}/services-search.png` });
        await inHidden.click();
        await palette.locator('[data-palette-found="github"]').waitFor();
        check('and shows them when asked', true);

        await reopen(page);
        await group('stripe').waitFor();
        check(
            'a reload lists the same services',
            (await group('github').count()) === 0,
        );

        await palette.locator('[data-palette-choose]').click();
        await palette.locator('[data-services-pick="all"]').click();
        check(
            'All lists every service again, as nothing chosen',
            (await until(() => kept() === 'null')) === true,
            kept(),
        );
    },
    { width: 1400, height: 900, canvas: false },
);
forget();
tinker(
    `App\\Models\\Workflow\\Workflow::where('title', ${JSON.stringify(TITLE)})->get()->each->forceDelete();`,
);
process.exit(failed ? 1 : 0);

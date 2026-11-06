// Each kind of board offers its own tools and not the rest: a whiteboard has
// everything, a presentation its slides and no parts of a circuit, a laser drawing
// only what can be cut, and what is on a board already stays whatever it is.
import { open, runBoard, saved, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

await runBoard(
    '/presentations',
    async (b) => {
        const { page, check, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const has = async (name) => (await test(name).count()) > 0;
        const dragOnCanvas = async () => {
            const box = await page.locator('[data-zoom]').boundingBox();

            await page.mouse.move(
                box.x + box.width / 2,
                box.y + box.height / 2,
            );
            await page.mouse.down();
            await page.mouse.move(
                box.x + box.width / 2 + 120,
                box.y + box.height / 2 + 120,
                { steps: 5 },
            );
            await page.mouse.up();
        };
        const stickies = (ref) =>
            page.evaluate(async (board) => {
                const answer = await (
                    await fetch(`/boards/${board}/content`, {
                        headers: { Accept: 'application/json' },
                    })
                ).json();

                return answer.items.filter((item) => item.kind === 'sticky')
                    .length;
            }, ref);

        // ---- A presentation ----
        await test('presentation-new').click();
        await page.waitForURL(/\/presentations\/[a-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await b.ready();
        await page.screenshot({ path: `${SHOTS}/kind-presentation.png` });
        check(
            'a new presentation has its first slide, and Present',
            await has('present'),
        );
        check('it has no diagram templates', !(await has('board-templates')));
        const kept = tinker(
            `echo App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()->kind;`,
        );
        check('it is kept as a presentation', kept === 'presentation', kept);

        await test('tool-shapes').click();
        const flyout = page.locator('[data-test="shape-flyout"]');
        await flyout.waitFor();
        check(
            'its shapes have no electrical parts',
            !(await flyout.getByText('Electrical').count()) &&
                !(await flyout.getByText('Breadboard').count()),
        );
        await page.keyboard.press('Escape');

        // The list shows it, and the sidebar has it beside the rest
        await open(page, `${base}/presentations`);
        await test('presentation-card').first().waitFor();
        check(
            'it is in the list of presentations, with its one slide',
            (await test('presentation-card').first().innerText()).includes(
                '1 slide',
            ),
        );
        check(
            'the sidebar lists Presentations under Boards',
            await page
                .locator(
                    '[data-family-apps="boards"] [data-app="presentations"]',
                )
                .isVisible(),
        );

        // ---- A whiteboard keeps everything ----
        const plain = tinker(
            `$u = ${user}; $b = (new App\\Models\\Board\\Board(['title' => 'Plain ${RUN}']))->ownedBy($u, $u); $b->save(); echo $b->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${plain}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/boards/${plain}`);
        await b.ready();
        check(
            'a whiteboard keeps its templates, slides and every tool',
            (await has('board-templates')) &&
                (await has('present')) &&
                (await has('tool-sticky')) &&
                (await has('tool-frame')),
        );
        await test('tool-shapes').click();
        await page.locator('[data-test="shape-flyout"]').waitFor();
        check(
            'and its electrical parts, folded away',
            (await page
                .locator('[data-test="shape-flyout"]')
                .getByText('Electrical')
                .count()) > 0,
        );
        await page.keyboard.press('Escape');
        // A key pressed while a menu is still open is the menu's
        await page
            .locator('[data-test="shape-flyout"]')
            .waitFor({ state: 'detached' });
        await page.keyboard.press('s');
        await dragOnCanvas();
        await soon(
            'on a whiteboard the key for a note makes one',
            async () => (await stickies(plain)) === 1,
            '',
            { timeout: 15000 },
        );

        // Made a presentation and back: its tools change, not what is on it
        await test('new-slide').click();
        await test('board-change-kind').click();
        await page.waitForURL(new RegExp(`/presentations/${plain}$`));
        await b.ready();
        check(
            'a whiteboard can become a presentation, losing its templates',
            !(await has('board-templates')),
        );
        check('with what was on it still there', (await stickies(plain)) === 1);
        await test('new-slide').click();
        await test('board-change-kind').click();
        await page.waitForURL(new RegExp(`/boards/${plain}$`));
        await b.ready();
        check('and back', await has('board-templates'));

        // ---- A laser drawing ----
        await open(page, `${base}/cad`);
        await test('cad-new').click();
        await page.getByLabel('Title').fill(`Kinds ${RUN}`);
        await test('cad-new-make').click();
        await page.waitForURL(/\/cad\/[A-Za-z0-9]+$/);
        const cad = page.url().split('/').pop();
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${cad}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await b.ready();
        check(
            'a laser drawing has nothing that can’t be cut',
            !(await has('tool-sticky')) &&
                !(await has('tool-frame')) &&
                !(await has('tool-arrow')) &&
                !(await has('tool-math')) &&
                !(await has('open-video-picker')) &&
                !(await has('present')),
        );
        check(
            'and what can be',
            (await has('tool-text')) &&
                (await has('tool-path')) &&
                (await has('tool-shapes')) &&
                (await has('open-image-picker')),
        );
        check(
            'and no looks: its colours say what the laser does',
            !(await page.getByText('Restyle the board').count()) &&
                !(await page.getByText('Sketch the board').count()),
        );
        await page.screenshot({ path: `${SHOTS}/kind-cad.png` });

        // Shortcuts follow: the key for a note does nothing here
        await page.keyboard.press('s');
        await dragOnCanvas();
        await page.keyboard.press('Escape');
        await saved(page);
        check(
            'the key for a tool it hasn’t got does nothing',
            (await stickies(cad)) === 0,
        );
    },
    { canvas: false, width: 1400, height: 900 },
);

// Pictures of finished things for the guide (public/images/guide): a real case, a
// slide, an exercise, a product tree, a customer's chat. Made on the account kept
// for this alone, with made-up content, and taken away after. Take them again
// whenever a screen changes:
//
//     node tests/e2e/guide-examples.mjs
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.E2E_EMAIL = 'guide@example.com';
const { open, runBoard, tinker } = await import('./harness.mjs');

const OUT = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../public/images/guide',
);
const USER = `App\\Models\\User::where('email', 'guide@example.com')->firstOrFail()`;

// Calls one of the app's own MCP tools as that account, so what's made is laid
// out as anyone's would be
const tool = (name, args) => {
    const json = Buffer.from(JSON.stringify(args)).toString('base64');

    return tinker(
        `$u = ${USER}; Illuminate\\Support\\Facades\\Auth::setUser($u); $a = app(App\\Mcp\\Tools\\${name}::class)->handle(new Laravel\\Mcp\\Request(json_decode(base64_decode('${json}'), true))); echo json_encode($a instanceof Laravel\\Mcp\\ResponseFactory ? $a->responses()->map(fn ($x) => (string) $x->content())->all() : (string) $a->content());`,
    );
};
const ref = (answer) => {
    const found = /ref_id\\*"?\s*:\s*\\*"([a-z0-9]{6,})/.exec(answer);
    if (!found) {
        throw new Error(`No ref_id in: ${answer.slice(0, 300)}`);
    }

    return found[1];
};

const failed = await runBoard(
    '/dashboard',
    async ({ page, check, afterwards }) => {
        afterwards(() =>
            tinker(
                `$u = ${USER}; foreach (['notes', 'boards', 'songs', 'exercises', 'designs'] as $kind) { $u->{$kind}()->get()->each->delete(); } App\\Models\\Project::whereIn('id', $u->projects()->pluck('projects.id'))->where('name', 'Greenhouse')->get()->each->delete(); echo 'ok';`,
            ),
        );
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const shot = async (name) => {
            await page.waitForTimeout(700); // Lets a panel finish sliding before the picture
            await page.screenshot({ path: join(OUT, `${name}.png`) });
            check(`${name}.png is taken`, true);
        };
        await page.setViewportSize({ width: 1280, height: 800 });

        // ---- An exercise, done and edited ----
        const exercise = ref(
            tool('Exercises\\CreateExercise', {
                title: "Ohm's law",
                intro: 'Use $V = IR$. Every question is checked as you answer it.',
                questions: [
                    {
                        kind: 'number',
                        prompt: '2 A through 5 Ω: how many volts?',
                        answer: 10,
                        unit: 'V',
                        why: '2 × 5 = 10',
                    },
                    {
                        kind: 'choice',
                        prompt: 'Double the resistance at the same voltage. The current…',
                        options: [
                            { text: 'doubles', right: false },
                            { text: 'halves', right: true },
                            { text: 'stays the same', right: false },
                        ],
                        why: '$I = V / R$, so it halves.',
                    },
                ],
            }),
        );
        await open(page, `${base}/exercises/${exercise}`);
        await test('exercise-share').waitFor();
        await shot('exercises-do');
        await test('tab-edit').click();
        await page.waitForTimeout(300);
        await shot('exercises-editor');

        // ---- A case for a board, made by its own dialog ----
        await open(page, `${base}/designs`);
        await page.getByRole('button', { name: 'A case for a board' }).click();
        await test('enclosure-maker').waitFor();
        await shot('designs-case-dialog');
        await test('enclosure-make').click();
        await page.waitForURL(/\/designs\/[a-z0-9]+/);
        await page.locator('canvas').first().waitFor();
        await page.waitForTimeout(2500); // The model is drawn after the canvas appears
        await shot('designs-case');

        // ---- Deck ----
        const deck = ref(
            tool('Boards\\CreateBoard', {
                title: 'How a transistor switches',
                deck: { theme: 'ivory', footer: '{title}', numbers: true },
                slides: [
                    {
                        id: 'intro',
                        layout: 'title',
                        title: 'How a transistor switches',
                        subtitle: 'A small current steers a big one',
                    },
                    {
                        id: 'idea',
                        title: 'One small current opens the way',
                        body: '- Base current goes in\n- Collector current follows, about 100 times bigger\n- No base current, no collector current',
                    },
                ],
            }),
        );
        await open(page, `${base}/boards/${deck}`);
        await page.locator('canvas').first().waitFor();
        await page.waitForTimeout(2500);
        await shot('boards-deck');
        await page.getByRole('button', { name: 'Present' }).click();
        await page.waitForTimeout(1500);
        await page.keyboard.press('ArrowRight');
        await shot('boards-slide');
        await page.keyboard.press('Escape');

        // ---- A circuit, a drawing to cut, a prototype ----
        await open(page, `${base}/circuits`);
        await test('circuit-new').click();
        await test('circuit-new-dialog').waitFor();
        await page
            .locator('[data-test="circuit-new-dialog"] button')
            .filter({ hasText: 'Breadboard and Uno' })
            .click();
        await test('circuit-new-make').click();
        await page.waitForURL(/\/circuits\/[a-z0-9]+/);
        await page.locator('canvas').first().waitFor();
        await page.waitForTimeout(2500);
        await shot('circuits-uno');

        await open(page, `${base}/cad`);
        await test('cad-new').click();
        await test('cad-new-make').click();
        await page.waitForURL(/\/cad\/[a-z0-9]+/);
        await page.locator('canvas').first().waitFor();
        await page.waitForTimeout(1500);
        await shot('laser-cad-sheet');

        // ---- A project: its tree, its tickets, a customer's chat ----
        const project = tinker(
            `$p = App\\Models\\Project::start(${USER}, 'Greenhouse'); echo $p->getRouteKey();`,
        );
        tool('Product\\UpdateProduct', {
            project: 'Greenhouse',
            add: [
                {
                    key: 'sensors',
                    kind: 'component',
                    name: 'Sensors',
                    summary: 'Reads soil and air.',
                },
                {
                    kind: 'capability',
                    under: 'sensors',
                    name: 'Read soil moisture',
                    status: 'live',
                },
                {
                    kind: 'capability',
                    under: 'sensors',
                    name: 'Warn when too dry',
                    status: 'building',
                },
                {
                    key: 'phone',
                    kind: 'component',
                    name: 'Phone app',
                    summary: 'What the grower sees.',
                },
                {
                    kind: 'capability',
                    under: 'phone',
                    name: 'Today at a glance',
                    status: 'live',
                },
                {
                    kind: 'capability',
                    under: 'phone',
                    name: 'Water by hand',
                    status: 'planned',
                },
            ],
        });
        tool('Tickets\\CreateTicket', {
            project: 'Greenhouse',
            type: 'feature',
            title: 'Warn when the soil is too dry',
            unit: 'Sensors',
        });
        tool('Tickets\\CreateTicket', {
            project: 'Greenhouse',
            type: 'bug',
            title: 'Moisture reads 0 after a restart',
            unit: 'Sensors',
            priority: 'high',
        });
        await open(page, `${base}/p/${project}/product`);
        await page.getByText('Read soil moisture').first().waitFor();
        await shot('product-tree');
        const room = tinker(
            `$p = App\\Models\\Project::where((new App\\Models\\Project)->getRouteKeyName(), '${project}')->firstOrFail(); $r = App\\Models\\Chat\\ChatRoom::startGroup($p, $p->members()->firstOrFail(), 'Ada'); $r->forceFill(['link' => ['service' => 'line', 'connection' => 'none', 'chat' => 'U1']])->save(); $r->becomeCustomers(); $r->messages()->create(['role' => 'workflow', 'content' => 'Hello, does the kit work with a 12 V pump?', 'meta' => ['name' => 'Ada (LINE)', 'outside' => true]]); echo $r->ref_id;`,
        );
        await open(page, `${base}/p/${project}/inbox`);
        await page.getByText('Ada').first().waitFor();
        await page.getByText('Ada').first().click();
        await page.waitForTimeout(800);
        await shot('inbox');
        check('the customer chat exists', Boolean(room));
        await open(page, `${base}/p/${project}/prototypes`);
        await test('new-prototype').waitFor();
        await shot('prototypes');

        // ---- Lists of what takes no sample ----
        for (const [path, name] of [
            ['/media', 'media-editor'],
            ['/agents', 'ai-agents'],
            ['/knowledge', 'knowledge'],
            ['/checks', 'browser-checks'],
            ['/lab', 'lab'],
            ['/parts', 'parts'],
        ]) {
            await open(page, `${base}${path}`);
            await page.waitForTimeout(1000);
            await shot(name);
        }

        await open(page, `${base}/guide/designs/every-control`);
        await page.locator('[data-guide-topic] .tiptap').waitFor();
        await page.locator('[data-guide-search]').fill('reverb');
        await page.locator('[data-guide-result]').first().waitFor();
        await shot('guide-search');
    },
    { width: 1280, height: 800, canvas: false },
);
process.exit(failed ? 1 : 0);

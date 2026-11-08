// A design's bill of materials and fastening (#151, #152): an Uno on a
// plate stood on four standoffs in one click, each at its own hole; the
// bill counts them by size; out to a table, where a price typed in stays.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Bill ${RUN}`;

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
        const ref = tinker(
            `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${TITLE}', 'source' => "plate: box 90, 70, 3\\nuno: component system:arduino_uno at 0, 0, 13"]); echo $u->designs()->where('title', '${TITLE}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); App\\Models\\Table\\Table::where('title', '${TITLE}: bill of materials')->get()->each->delete(); echo 'ok';`,
            ),
        );
        const source = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
                ),
            );

        await open(page, `${base}/designs/${ref}`);
        await byTest('part-row-uno').click();
        await byTest('part-fasten-standoffs').waitFor();
        await byTest('part-fasten-standoffs').click();
        await soon(
            'one click stands the Uno on four M3 × 10 standoffs, one at each of its holes',
            async () =>
                (
                    source().match(
                        /component system:standoff with d = 3, length = 10 at/g,
                    ) ?? []
                ).length === 4,
            '',
            { timeout: 10000 },
        );
        check(
            'their tops against its underside',
            /standoff: component system:standoff with d = 3, length = 10 at -20\.32, -24\.13, 3$/m.test(
                source(),
            ),
        );

        await page.getByRole('button', { name: /Bill of materials/ }).click();
        await soon(
            'the bill counts them by size, and the board, and what is made',
            async () => {
                const text = await byTest('design-bill').innerText();

                return (
                    /4 ×\s*Hex standoff, M3 × 10/.test(text) &&
                    /1 ×\s*Arduino Uno/.test(text) &&
                    /plate/.test(text)
                );
            },
            '',
            { timeout: 10000 },
        );
        await page.screenshot({ path: `${SHOTS}/design-bill.png` });

        await byTest('design-bill-table').click();
        await byTest('design-bill-open').waitFor({ timeout: 20000 });
        check(
            'out to its own table',
            (await byTest('design-bill-open').innerText()).includes(
                `${TITLE}: bill of materials`,
            ),
        );
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;

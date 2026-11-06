// An Ask AI step answered by a real model, its answer shown in the run panel
// as it is written, then kept as the step's output.
//
// Needs an Ollama the app can reach, with the model below pulled:
//   E2E_OLLAMA=http://ollama:11434 E2E_OLLAMA_MODEL=qwen2.5:7b node tests/e2e/workflow-ai.mjs
import { SHOTS, runBoard, tinker, until } from './harness.mjs';

const HOST = process.env.E2E_OLLAMA ?? 'http://ollama:11434';
const MODEL = process.env.E2E_OLLAMA_MODEL ?? 'qwen2.5:7b';
const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e ai ${RUN}`;
const NAME = `e2e ollama ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

const connection = tinker(
    `echo ${user}->connections()->create(['name' => '${NAME}', 'service' => 'ollama', 'settings' => ['base_url' => '${HOST}', 'default_model' => '${MODEL}']])->ref_id;`,
);

// Long enough an answer that it is seen being written
const definition = {
    nodes: [
        {
            id: 'start',
            key: 'start',
            type: 'trigger.manual',
            position: { x: 0, y: 0 },
            config: {},
        },
        {
            id: 'ask',
            key: 'ask',
            type: 'ai.chat',
            position: { x: 320, y: 0 },
            config: {
                connection,
                prompt: 'Count from 1 to 40 in English words, separated by commas, and nothing else.',
            },
        },
    ],
    edges: [{ id: 'e1', source: 'start', sourceHandle: 'out', target: 'ask' }],
};

const ref = tinker(
    `$w = (new App\\Models\\Workflow\\Workflow)->ownedBy(${user}, ${user}); $w->title = '${TITLE}'; $w->definition = json_decode('${JSON.stringify(definition)}', true); $w->save(); echo $w->ref_id;`,
);

await runBoard(
    `/workflows/${ref}`,
    async ({ page, check, soon, afterwards }) => {
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); ${user}->connections()->where('name', '${NAME}')->delete();`,
            ),
        );

        const runStatus = page.locator('[data-run-status]');
        const stream = page.locator('[data-run-stream]');

        await page.locator('[data-step="ask"]').waitFor();
        await page.locator('[data-run]').click();

        await stream.waitFor({ timeout: 60000 });
        const early = await stream.innerText();
        await page.screenshot({ path: `${SHOTS}/workflow-ai-writing.png` });
        // The next words, or the writing done and gone
        const later = await until(
            async () => {
                const now = (await stream.count())
                    ? await stream.innerText()
                    : '';

                return now !== early ? { now } : null;
            },
            { timeout: 15000 },
        );
        check(
            'the answer shows in the run panel while it is being written',
            /is writing\s*\S/i.test(early),
            early.replace(/\s+/g, ' ').slice(0, 120),
        );
        check(
            'and grows as it comes',
            !!later && (later.now === '' || later.now.length > early.length),
            `${early.length} → ${later?.now.length}`,
        );

        await runStatus
            .filter({ hasText: 'Succeeded' })
            .waitFor({ timeout: 120000 });
        await page.locator('[data-run-step="ask"]').click();
        // Done is heard at once; what it gave out is asked for after
        const output = page.locator('[data-run-output]');
        await soon(
            'once done, the writing gives way to the step’s output',
            async () =>
                (await stream.count()) === 0 &&
                /forty/i.test(await output.innerText()),
            async () =>
                (await output.count())
                    ? (await output.innerText())
                          .replace(/\s+/g, ' ')
                          .slice(0, 120)
                    : 'no output shown',
        );
    },
    { canvas: false },
);

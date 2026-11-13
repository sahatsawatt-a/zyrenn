// How a Telegram bot's webhook stands (#160): from the bot's menu, Webhook
// asks Telegram and shows where the bot sends (secrets in the address
// hidden), whether that is this app, how many messages wait, and the last
// error and when. Telegram's answer is played by the page here, never
// reached; the asking itself is tested in ConnectionTelegramWebhookTest.
// Then on a phone, where it must fit.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const BOT = `e2e bot ${RUN}`;
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

// What the app says Telegram said, in turn
const answers = [
    {
        status: 200,
        body: {
            receive: 'webhook',
            url: 'https://other.example/bot/•••nopq/in?key=•••',
            ours: false,
            expected: 'https://zyrenn.example/hooks/telegram/x',
            pending: 3,
            last_error: {
                message: 'Wrong response from the webhook: 502 Bad Gateway',
                at: new Date(Date.now() - 5 * 60_000).toISOString(),
            },
            max_connections: 40,
        },
    },
    {
        status: 502,
        body: {
            message:
                "Telegram couldn't be asked just now. Try again in a moment.",
        },
    },
];

const failed = await runBoard(
    '/settings/connections',
    async ({ page, check, soon, afterwards, problems }) => {
        tinker(
            `$c = ${user}->connections()->make(); $c->forceFill(['name' => '${BOT}', 'service' => 'telegram', 'settings' => ['receive' => 'webhook'], 'secrets' => ['bot_token' => '123456:e2e-not-a-real-token']])->save(); echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `${user}->connections()->where('name', '${BOT}')->delete(); echo 'ok';`,
            ),
        );

        let asked = 0;
        await page.route('**/settings/connections/*/webhook', (route) => {
            const answer = answers[Math.min(asked++, answers.length - 1)];

            return route.fulfill({
                status: answer.status,
                contentType: 'application/json',
                body: JSON.stringify(answer.body),
            });
        });

        await page.reload();
        const row = page.locator('[data-connection]', { hasText: BOT });
        const panel = row.locator('[data-telegram-webhook]');
        await row.waitFor();
        check(
            'nothing of its webhook shows until asked',
            (await panel.count()) === 0,
        );

        await row.getByRole('button', { name: `More for ${BOT}` }).click();
        await page.getByRole('menuitem', { name: 'Webhook' }).click();
        await soon(
            'Webhook asks Telegram and says where the bot sends, hidden, and that it is elsewhere',
            async () =>
                (await panel
                    .locator('[data-webhook-url] code')
                    .textContent()) ===
                    'https://other.example/bot/•••nopq/in?key=•••' &&
                (
                    await panel.locator('[data-webhook-ours]').textContent()
                )?.trim() === 'elsewhere',
        );
        const text = (await panel.textContent()) ?? '';
        check(
            'how many wait, and the last error with when',
            (
                await panel.locator('[data-webhook-pending]').textContent()
            )?.trim() === '3 messages' &&
                text.includes('502 Bad Gateway') &&
                /5 min|minutes? ago/.test(text),
            text.slice(0, 200),
        );
        check(
            'it says the messages go elsewhere, not to this app',
            (
                (await panel.locator('[data-webhook-note]').textContent()) ?? ''
            ).includes('somewhere else'),
        );
        check(
            'the bot token is nowhere on the page',
            !((await page.content()) ?? '').includes('e2e-not-a-real-token'),
        );
        await page.screenshot({ path: `${SHOTS}/telegram-webhook.png` });

        // Asked again while Telegram can't be reached
        await panel
            .getByRole('button', { name: `Ask Telegram again about ${BOT}` })
            .click();
        await soon(
            'asked again when Telegram can’t answer, it says so',
            async () =>
                ((await panel.textContent()) ?? '').includes(
                    "Telegram couldn't be asked just now",
                ),
        );

        // Answered 502 on purpose, just above: the browser logs it
        problems.splice(
            0,
            problems.length,
            ...problems.filter(
                (problem) => !/status of 502 .*\/webhook\b/.test(problem),
            ),
        );

        await panel.getByRole('button', { name: 'Close' }).click();
        await soon('closed, it goes', async () => (await panel.count()) === 0);

        // ---- On a phone ----
        asked = 0;
        await page.setViewportSize({ width: 390, height: 844 });
        await row.getByRole('button', { name: `More for ${BOT}` }).click();
        await page.getByRole('menuitem', { name: 'Webhook' }).click();
        await panel.locator('[data-webhook-ours]').waitFor();
        await soon('on a phone it fits the width', async () => {
            const box = await panel.boundingBox();
            const wide = await page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            );

            return (
                box !== null && box.x >= 0 && box.x + box.width <= 390 && wide
            );
        });
        await page.screenshot({ path: `${SHOTS}/telegram-webhook-phone.png` });
    },
    { width: 1280, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;

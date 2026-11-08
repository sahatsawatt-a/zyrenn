// A Drive file shared with anyone who has its link, for as long as chosen:
// shared from its menu for a day, opened without signing in, said to have
// ended once past its end, and gone when sharing stops. Uses the first file
// in E2E_EMAIL's Drive, and leaves it unshared.
import { open, runBoard, tinker } from './harness.mjs';

const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

await runBoard(
    '/drive',
    async ({ page, check, soon, afterwards }) => {
        await open(page, `${new URL(page.url()).origin}/drive`);
        const card = page.locator('[data-layout]').first();
        await card.waitFor();
        const before = tinker(
            `echo App\\Models\\Drive\\DriveFile::where('user_id', ${user}->id)->whereNotNull('share_token')->pluck('id')->implode(',');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('user_id', ${user}->id)->whereNotNull('share_token')->whereNotIn('id', array_filter(explode(',', '${before}')))->get()->each(fn ($f) => $f->forceFill(['share_token' => null, 'share_until' => null])->saveQuietly()); echo 'ok';`,
            ),
        );
        // Opened as someone with no account would: no cookies
        const status = (url) =>
            fetch(url, { redirect: 'manual' }).then((answer) => answer.status);

        await card.click({ button: 'right', position: { x: 40, y: 40 } });
        await page.getByRole('menuitem', { name: 'Share a link…' }).click();
        const dialog = page.locator('[data-test="file-share"]');
        await dialog.waitFor();

        await dialog.locator('[data-test="file-share-lasts"]').click();
        await page.getByRole('option', { name: 'For a day' }).click();
        await dialog.locator('[data-test="file-share-make"]').click();
        const link = dialog.locator('[data-test="file-share-url"]');
        await soon(
            'shared for a day: its link, and until when',
            async () =>
                /\/shared\/files\/[A-Za-z0-9]{48}$/.test(
                    await link.inputValue().catch(() => ''),
                ) &&
                (
                    await dialog
                        .locator('[data-test="file-share-until"]')
                        .innerText()
                ).startsWith('Anyone with the link can open it until'),
            () => link.inputValue().catch(() => ''),
        );
        const url = await link.inputValue();
        check(
            'opened by anyone with the link, without signing in',
            (await status(url)) === 200,
        );

        // Past its end
        // (found by its link, which is its alone)
        const token = url.split('/').pop();
        tinker(
            `App\\Models\\Drive\\DriveFile::where('share_token', '${token}')->first()->forceFill(['share_until' => now()->subMinute()])->saveQuietly(); echo 'ok';`,
        );
        check(
            'past its end, the link says it has ended',
            (await status(url)) === 410,
        );

        await dialog.locator('[data-test="file-share-stop"]').click();
        await soon(
            'sharing stopped: its link is gone',
            async () =>
                (await link.count()) === 0 && (await status(url)) === 404,
        );
    },
    { canvas: false },
);

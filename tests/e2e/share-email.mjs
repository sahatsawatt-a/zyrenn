// Something shared, sent by email from its share dialog -- here a spreadsheet,
// from its own page's Share button (the Drive's FileShareDialog). With no
// mail server it says to add one; with one it says whom it comes from; with
// two it asks. Sending goes all the way to the mail server, which can't be
// reached (.invalid), so nothing leaves the machine and its answer is shown.
// Makes its own spreadsheet and connections, and takes them away again.
import { open, runBoard, tinker } from './harness.mjs';

const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const RUN = Date.now().toString(36);
const smtp = (name) =>
    `$u = ${user}; (new App\\Models\\Connection(['name' => '${name}', 'service' => 'smtp', 'settings' => ['host' => 'smtp.e2e-${RUN}.invalid', 'port' => '587', 'security' => 'tls', 'from' => '${name.toLowerCase().replace(/\W/g, '')}@example.com', 'from_name' => '${name}']]))->ownedBy($u, $u)->save(); echo 'ok';`;
const gone = `App\\Models\\Connection::where('user_id', ${user}->id)->where('settings->host', 'smtp.e2e-${RUN}.invalid')->delete(); echo 'ok';`;

await runBoard(
    '/sheets',
    async ({ page, check, soon, afterwards, problems }) => {
        const base = new URL(page.url()).origin;
        // Their own mail servers, if they have any: then there is no "none"
        const theirs = Number(
            tinker(
                `echo App\\Models\\Connection::where('user_id', ${user}->id)->where('service', 'smtp')->count();`,
            ).trim(),
        );
        afterwards(() => tinker(gone));

        const ref = tinker(
            `echo App\\Support\\Spreadsheet\\SheetEdits::blank('E2E share ${RUN}.xlsx', ${user}, null, ${user})->ref_id;`,
        ).trim();
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first()?->forceDelete(); echo 'ok';`,
            ),
        );

        const dialog = page.locator('[data-test="file-share"]');
        const email = dialog.locator('[data-test="file-share-email"]');
        const share = async () => {
            await open(page, `${base}/sheets/${ref}`);
            await page.locator('[data-test="sheet-share"]').click();
            await email.waitFor();
        };

        if (theirs === 0) {
            await share();
            check(
                'no mail server: it says to add an Email (SMTP) connection',
                await email
                    .locator('[data-test="file-share-email-none"]')
                    .isVisible(),
            );
        }

        tinker(smtp('Work Mail'));
        await share();
        const from = email.locator('[data-test="file-share-email-from"]');
        await soon(
            'one mail server: it is the one, said as whom it comes from',
            async () =>
                (await from.innerText().catch(() => '')) ===
                'From Work Mail · workmail@example.com',
            () => from.innerText().catch(() => ''),
        );

        // Attached by default; sent, the mail server's answer comes back
        const subject = email.locator('[data-test="file-share-email-subject"]');
        check(
            'its subject, left empty, says what it will be',
            (await subject.getAttribute('placeholder')) ===
                `Subject: Test User shared “E2E share ${RUN}.xlsx” with you`,
        );
        await subject.fill('The budget');
        check(
            'a small file goes attached by default',
            (await email
                .locator('[data-test="file-share-email-attach"]')
                .getAttribute('aria-checked')) === 'true',
        );
        await email
            .locator('[data-test="file-share-email-to"]')
            .fill('bo@example.com');
        await email.locator('[data-test="file-share-email-send"]').click();
        const problem = email.locator('[data-test="file-share-email-problem"]');
        await soon(
            'sent: the mail server that can’t be reached is said',
            async () => (await problem.count()) > 0,
            () => problem.innerText().catch(() => ''),
        );

        // The 422 that answer came in is the one asked for, nothing wrong
        problems.splice(
            0,
            problems.length,
            ...problems.filter(
                (problem) =>
                    !/status of 422 .*\/drive\/files\/\w+\/email\)$/.test(
                        problem,
                    ),
            ),
        );

        tinker(smtp('Home Mail'));
        await share();
        await email.locator('[data-test="file-share-email-from"]').click();
        const options = page.getByRole('option');
        await soon(
            'two mail servers: they choose whom it comes from',
            async () =>
                (await options.allInnerTexts()).join('|') ===
                'Home Mail · homemail@example.com|Work Mail · workmail@example.com',
            () => options.allInnerTexts(),
        );
    },
    { canvas: false },
);

// Several Drive files and folders chosen at once (#138): ticks, a Shift range
// from the folders into the files, Ctrl-click, all of a search's results,
// Escape; then the bar's Download (the zip opened and read), Move with Undo,
// Move to Trash with Undo bringing the folder back, and in the Trash, Put back
// and Delete for good. Cards and rows; a phone's ticks always show.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEPT, SHOTS, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
const name = (n) => `sel${RUN}-${n}.txt`;
const php = (code) => tinker(code.replace(/\n\s*/g, ' '));
// Pictures are taken once the ticks and the bar have finished fading in
const still = (page) =>
    page.waitForFunction(() =>
        document
            .getAnimations()
            .every(
                (a) =>
                    a.playState !== 'running' ||
                    a.effect?.getTiming().iterations === Infinity,
            ),
    );

await runBoard(
    '/drive',
    async (b) => {
        const { browser, page, check, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const dir = mkdtempSync(join(tmpdir(), 'drive-select-'));
        const top = `Sel ${RUN}`;

        // A folder holding two folders, four files, and one more file inside
        // the first folder
        const [folder, inner] = php(
            `$u = ${user};
            $top = $u->driveFolders()->create(['name' => '${top}']);
            $in = $u->driveFolders()->create(['name' => 'Inner', 'parent_id' => $top->id]);
            $u->driveFolders()->create(['name' => 'Target', 'parent_id' => $top->id]);
            $put = function ($name, $data, $folder) use ($u) { $tmp = tempnam(sys_get_temp_dir(), 'f'); file_put_contents($tmp, $data); App\\Models\\Drive\\DriveFile::keep($tmp, $name, $u, $folder, $u); };
            foreach ([1, 2, 3, 4] as $n) { $put('sel${RUN}-'.$n.'.txt', 'bytes of '.$n.' ${RUN}', $top); }
            $put('${name('deep')}', 'deep ${RUN}', $in);
            echo $top->ref_id.' '.$in->ref_id;`,
        ).split(' ');

        afterwards(() => {
            rmSync(dir, { recursive: true, force: true });
            php(
                `$u = ${user};
                App\\Models\\Drive\\DriveFile::withTrashed()->where('user_id', $u->id)->where('name', 'like', 'sel${RUN}-%')->get()->each->forceDelete();
                App\\Models\\Drive\\DriveFolder::where('user_id', $u->id)->where('name', '${top}')->get()->each->delete();
                echo 'ok';`,
            );
        });

        const fileCard = (n) =>
            page.locator('[data-test="drive-file"]', { hasText: name(n) });
        const folderCard = (label) =>
            page.locator('[data-test="drive-folder"]', { hasText: label });
        const tick = (card) => card.locator('[data-test="select-tick"]');
        const bar = page.locator('[data-test="selection-bar"]');
        const count = async () =>
            (await bar.count())
                ? (
                      await bar
                          .locator('[data-test="selection-count"]')
                          .textContent()
                  ).trim()
                : 'none';
        const toast = (words) =>
            page.locator('[data-sonner-toast]', { hasText: words });
        const where = (n) =>
            php(
                `$f = App\\Models\\Drive\\DriveFile::withTrashed()->where('user_id', ${user}->id)->where('name', '${name(n)}')->first(); echo ($f->trashed() ? 'trash:' : '').($f->folder?->name ?? 'top');`,
            );

        const atFolder = () =>
            open(page, `${base}/drive?folder=${folder}&sort=name`);
        await atFolder();
        await fileCard(4).waitFor();

        // ------------------------------------------- how much it holds
        // Said once, at the top of the Drive, as the server counts it
        const said = () => page.locator('h1 + p').first().innerText();
        check(
            'a folder does not say how much the Drive holds',
            !(await said()).includes('Using '),
            await said(),
        );
        await open(page, `${base}/drive`);
        const [held, files] = php(
            `$u = ${user}; echo $u->driveFiles()->sum('size').' '.$u->driveFiles()->count();`,
        )
            .split(' ')
            .map(Number);
        // As lib/utils formatBytes writes it
        const units = ['KB', 'MB', 'GB', 'TB'];
        let size = held / 1024;
        let unit = 0;
        while (size >= 1024 && unit < units.length - 1) {
            size /= 1024;
            unit++;
        }
        const usedLine = (await said()).match(/Using (.+?) in (\d+) files?/);
        check(
            'the top of the Drive says how much it holds, as the server counts it',
            Number(usedLine?.[2]) === files &&
                usedLine?.[1].endsWith(units[unit]),
            `${await said()} (server: ${held} bytes in ${files})`,
        );
        await atFolder();
        await fileCard(4).waitFor();

        // --------------------------------------------------------- ticks
        const hidden = await tick(fileCard(1)).evaluate(
            (el) => getComputedStyle(el).opacity,
        );
        await fileCard(1).hover();
        const shown = await until(async () =>
            (await tick(fileCard(1)).evaluate(
                (el) => getComputedStyle(el).opacity,
            )) === '1'
                ? '1'
                : null,
        );
        check(
            'a card’s tick shows only when pointed at',
            hidden === '0' && shown === '1',
            `${hidden} then ${shown}`,
        );

        await tick(folderCard('Inner')).click();
        await tick(fileCard(2)).click({ modifiers: ['Shift'] });
        await soon(
            'Shift takes the range from a folder across into the files',
            async () => (await count()) === '4 selected',
            count,
        );
        check(
            'those four, and only those, are ticked',
            JSON.stringify(
                await page
                    .locator('[data-test="select-tick"][aria-checked="true"]')
                    .evaluateAll((ticks) =>
                        ticks.map((t) => t.getAttribute('aria-label')),
                    ),
            ) ===
                JSON.stringify([
                    'Select “Inner”',
                    'Select “Target”',
                    `Select “${name(1)}”`,
                    `Select “${name(2)}”`,
                ]),
        );

        // On its picture, which opens it when nothing is held
        await fileCard(4)
            .getByRole('button', { name: 'Open' })
            .click({ modifiers: ['Control'] });
        await soon(
            'Ctrl-click adds a card without opening it',
            async () => (await count()) === '5 selected',
            count,
        );
        check(
            'and nothing opened',
            (await page.getByRole('dialog').count()) === 0 &&
                browser.contexts()[0].pages().length === 1,
        );

        await page.keyboard.press('Escape');
        await soon(
            'Escape lets go of them all',
            async () => (await count()) === 'none',
        );

        await page.keyboard.press('Control+a');
        await soon(
            'Ctrl+A takes everything shown: 2 folders and 4 files',
            async () => (await count()) === '6 selected',
            count,
        );
        await still(page);
        await page.screenshot({ path: `${SHOTS}/drive-select-grid.png` });

        // A search shows only some: All takes only those
        await page
            .getByPlaceholder(/Search file and folder names/)
            .fill(`sel${RUN}-3`);
        await soon(
            'a search lets go of what was chosen',
            async () =>
                (await count()) === 'none' &&
                (await page.locator('[data-test="drive-file"]').count()) === 1,
        );
        await tick(fileCard(3)).click();
        check(
            'the one result ticked is all of them: no All button',
            (await bar.locator('[data-test="selection-all"]').count()) === 0,
        );
        await page.keyboard.press('Escape');
        await page.keyboard.press('Control+a');
        await soon(
            'select all takes only the search’s one result',
            async () => (await count()) === '1 selected',
            count,
        );

        // ------------------------------------------------------ download
        await atFolder();
        await fileCard(4).waitFor();
        await tick(folderCard('Inner')).click();
        await tick(fileCard(1)).click();
        await tick(fileCard(2)).click();
        const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: 60000 }),
            bar.locator('[data-test="selection-download"]').click(),
        ]);
        const zip = join(dir, download.suggestedFilename());
        await download.saveAs(zip);
        const entries = execFileSync('unzip', ['-Z1', zip])
            .toString()
            .trim()
            .split('\n')
            .sort();
        const zipTop = 'Drive - 3 items';
        check(
            'Download gives one zip of the three: the folder with its file in it',
            JSON.stringify(entries) ===
                JSON.stringify([
                    `${zipTop}/Inner/${name('deep')}`,
                    `${zipTop}/${name(1)}`,
                    `${zipTop}/${name(2)}`,
                ]),
            entries.join(', '),
        );
        const bytes = (entry) =>
            execFileSync('unzip', ['-p', zip, entry]).toString();
        check(
            'and each file in it has its own bytes',
            bytes(`${zipTop}/${name(2)}`) === `bytes of 2 ${RUN}` &&
                bytes(`${zipTop}/Inner/${name('deep')}`) === `deep ${RUN}` &&
                /No errors detected/.test(
                    execFileSync('unzip', ['-t', zip]).toString(),
                ),
            bytes(`${zipTop}/${name(2)}`),
        );
        await page.keyboard.press('Escape');

        // ---------------------------------------------------------- move
        await tick(fileCard(3)).click();
        await tick(fileCard(4)).click();
        await tick(folderCard('Inner')).click();
        await bar.locator('[data-test="selection-move"]').click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('combobox').click();
        const offered = await page.getByRole('option').allTextContents();
        check(
            'Move doesn’t offer a folder that is being moved',
            !offered.some((o) => o.endsWith('/ Inner')) &&
                offered.some((o) => o.endsWith(`${top} / Target`)),
            offered.filter((o) => o.includes(top)).join(', '),
        );
        await page.getByRole('option', { name: `${top} / Target` }).click();
        await still(page);
        await page.screenshot({ path: `${SHOTS}/drive-select-move.png` });
        await dialog.getByRole('button', { name: 'Move' }).click();
        await soon(
            'Move says how many went where',
            async () =>
                (await toast('Moved 3 items to “Target”.').count()) === 1,
        );
        await soon(
            'and they leave the folder',
            async () =>
                (await fileCard(3).count()) === 0 &&
                (await folderCard('Inner').count()) === 0,
        );
        check(
            'the server has them in Target',
            where(3) === 'Target' && where(4) === 'Target',
        );
        await toast('Moved 3 items')
            .getByRole('button', { name: 'Undo' })
            .click();
        await soon(
            'Undo puts all three back in one step',
            async () =>
                (await fileCard(3).count()) === 1 &&
                (await fileCard(4).count()) === 1 &&
                (await folderCard('Inner').count()) === 1,
        );
        check(
            'the server agrees',
            where(3) === top && where('deep') === 'Inner',
        );

        // --------------------------------------------------------- trash
        const innerBefore = inner;
        await tick(folderCard('Inner')).click();
        await tick(fileCard(1)).click();
        await bar.locator('[data-test="selection-trash"]').click();
        await soon(
            'Move to Trash says how many',
            async () =>
                (await toast('Moved 2 items to the trash.').count()) === 1,
        );
        await soon(
            'and they leave the list',
            async () =>
                (await fileCard(1).count()) === 0 &&
                (await folderCard('Inner').count()) === 0,
        );
        check(
            'their files wait in the trash',
            where(1) === `trash:${top}` && where('deep') === 'trash:top',
            `${where(1)}, ${where('deep')}`,
        );
        await toast('Moved 2 items to the trash')
            .getByRole('button', { name: 'Undo' })
            .click();
        await soon(
            'Undo brings the folder and the file back',
            async () =>
                (await fileCard(1).count()) === 1 &&
                (await folderCard('Inner').count()) === 1,
        );
        const innerAfter = php(
            `echo App\\Models\\Drive\\DriveFolder::where('user_id', ${user}->id)->where('name', 'Inner')->where('parent_id', App\\Models\\Drive\\DriveFolder::where('ref_id', '${folder}')->value('id'))->value('ref_id');`,
        );
        check(
            'the folder is the same one, by its link, with its file in it',
            innerAfter === innerBefore && where('deep') === 'Inner',
            `${innerBefore} → ${innerAfter}, ${where('deep')}`,
        );

        // ------------------------------------------- in the trash, several
        await tick(fileCard(1)).click();
        await tick(fileCard(2)).click();
        await bar.locator('[data-test="selection-trash"]').click();
        await soon(
            'two more to the trash',
            async () => (await fileCard(2).count()) === 0,
        );
        await page.locator('[data-test="drive-trash"]').click();
        const row = (n) =>
            page.locator('[data-test="drive-trash-file"]', {
                hasText: name(n),
            });
        await row(2).waitFor();
        await tick(row(1)).click();
        await tick(row(2)).click();
        await still(page);
        await page.screenshot({ path: `${SHOTS}/drive-select-trash.png` });
        await page.locator('[data-test="trash-selection-restore"]').click();
        await soon(
            'the Trash puts both back at once',
            async () =>
                (await toast('Put back 2 items.').count()) === 1 &&
                (await row(1).count()) === 0,
        );
        check('back in their folder', where(1) === top && where(2) === top);
        await page.keyboard.press('Escape');
        await soon(
            'the folder lists them again',
            async () => (await fileCard(2).count()) === 1,
        );

        await tick(fileCard(2)).click();
        await bar.locator('[data-test="selection-trash"]').click();
        await soon(
            'one to the trash',
            async () => (await fileCard(2).count()) === 0,
        );
        await page.locator('[data-test="drive-trash"]').click();
        await row(2).waitFor();
        await tick(row(2)).click();
        await page.locator('[data-test="trash-selection-forever"]').click();
        await page.locator('[data-test="drive-trash-confirm"]').click();
        await soon(
            'Delete for good, after asking, lets it go',
            async () => (await toast('Deleted 1 item for good.').count()) === 1,
        );
        check(
            'it is gone from the server',
            php(
                `echo App\\Models\\Drive\\DriveFile::withTrashed()->where('user_id', ${user}->id)->where('name', '${name(2)}')->count();`,
            ) === '0',
        );
        await page.keyboard.press('Escape');

        // ------------------------------------------- one at a time as before
        await fileCard(3).hover();
        await fileCard(3).getByRole('button', { name: 'File actions' }).click();
        await soon(
            'a file’s own menu still opens, with Download and Delete',
            async () =>
                (await page
                    .getByRole('menuitem', { name: 'Download' })
                    .count()) === 1 &&
                (await page
                    .getByRole('menuitem', { name: 'Delete' })
                    .count()) === 1,
        );
        await page.keyboard.press('Escape');

        // ------------------------------------------------------ as rows
        await page.getByRole('radio', { name: 'List' }).click();
        await soon(
            'the List view shows rows',
            async () =>
                (await fileCard(3).getAttribute('data-layout')) === 'list',
        );
        await tick(fileCard(3)).click();
        await tick(folderCard('Target')).click({ modifiers: ['Shift'] });
        await soon(
            'and choosing works there too: Target to file 3',
            async () => (await count()) === '3 selected',
            count,
        );
        await still(page);
        await page.screenshot({ path: `${SHOTS}/drive-select-list.png` });
        await page.keyboard.press('Escape');
        await page.getByRole('radio', { name: 'Cards' }).click();

        // -------------------------------------------------------- phone
        const phone = await browser.newContext({
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
            storageState: `${KEPT}/session-${WHO}.json`,
        });
        const small = await phone.newPage();
        await open(small, `${base}/drive?folder=${folder}&sort=name`);
        const smallCard = (n) =>
            small.locator('[data-test="drive-file"]', { hasText: name(n) });
        await smallCard(3).waitFor();
        check(
            'on a touch screen the ticks always show',
            (await tick(smallCard(3)).evaluate(
                (el) => getComputedStyle(el).opacity,
            )) === '1',
        );
        await tick(smallCard(3)).tap();
        await tick(smallCard(4)).tap();
        await soon(
            'and a tap ticks',
            async () =>
                (
                    await small
                        .locator('[data-test="selection-count"]')
                        .textContent()
                )?.trim() === '2 selected',
        );
        const box = await small
            .locator('[data-test="selection-bar"]')
            .boundingBox();
        check(
            'the bar fits the phone’s width, at the foot of the screen',
            box &&
                box.x >= 0 &&
                box.x + box.width <= 390 &&
                box.y + box.height <= 844,
            JSON.stringify(box),
        );
        const wide = await small.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await still(small);
        await small.screenshot({ path: `${SHOTS}/drive-select-phone.png` });
        await small.getByRole('radio', { name: 'List' }).click();
        await soon(
            'and as rows on a phone',
            async () =>
                (await smallCard(3).getAttribute('data-layout')) === 'list',
        );
        await still(small);
        await small.screenshot({
            path: `${SHOTS}/drive-select-phone-list.png`,
        });
        await phone.close();

        // A long list: the bar stays at the foot of the screen
        await open(page, `${base}/drive`);
        await page.locator('[data-test="drive-folder"]').first().waitFor();
        await page.keyboard.press('Control+a');
        await soon(
            'a whole Drive chosen',
            async () => (await count()) !== 'none',
            count,
        );
        const longBar = await bar.boundingBox();
        check(
            'the bar is on the screen however long the list',
            longBar && longBar.y + longBar.height <= 950,
            JSON.stringify(longBar),
        );
        await still(page);
        await page.screenshot({ path: `${SHOTS}/drive-select-long.png` });
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);

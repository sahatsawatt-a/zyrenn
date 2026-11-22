// A digital PDF's text and pictures in the Drive (#77): opened from its menu, its pages' own words with a
// scanned page named and left, its pictures shown and opened large, and saved into the Drive as files.
//
// The PDF and what was taken from it are made behind the scenes (the text reader's own reading is
// DrivePdfTest's, faked, and was measured in ~/zyrenn-lab-work/pdf-extract), so nothing waits on a service.
import { open, runBoard, tinker } from './harness.mjs';

const stamp = Date.now();
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->firstOrFail()`;
const test = (page, name) => page.locator(`[data-test="${name}"]`);

const made = JSON.parse(
    tinker(`
        $u = ${user};
        config(['services.ocr.url' => null]); // made here, not read by the service
        $folder = App\\Support\\Folders::ensure($u->driveFolders(), 'PDF check ${stamp}', $u);
        $temp = tempnam(sys_get_temp_dir(), 'e2e'); file_put_contents($temp, "%PDF-1.7\\n% check\\n");
        $file = App\\Models\\Drive\\DriveFile::keep($temp, 'Watering manual ${stamp}.pdf', $u, $folder, $u);
        $img = imagecreatetruecolor(320, 200); imagefill($img, 0, 0, imagecolorallocate($img, 40, 140, 90));
        Illuminate\\Support\\Facades\\Storage::disk('local')->makeDirectory('drive-pdf/'.$file->ref_id);
        imagejpeg($img, Illuminate\\Support\\Facades\\Storage::disk('local')->path(App\\Support\\Drive\\PdfExtracting::pictureAt($file, 0, 'jpg')));
        $file->pdfExtract()->create(['state' => 'done', 'kind' => 'mixed', 'page_count' => 2, 'finished_at' => now(),
            'pages' => [['kind' => 'text', 'text' => "คู่มือเครื่องรดน้ำ\\nThe pump runs for 30 seconds."], ['kind' => 'scan', 'text' => '']],
            'text' => "คู่มือเครื่องรดน้ำ\\nThe pump runs for 30 seconds.", 'pictures' => [['page' => 1, 'width' => 320, 'height' => 200, 'ext' => 'jpg']]]);
        echo json_encode(['folder' => $folder->ref_id, 'file' => $file->ref_id]);
    `),
);

await runBoard(
    '/drive',
    async ({ page, check, soon, afterwards }) => {
        afterwards(() =>
            tinker(`
                $u = ${user};
                $ids = App\\Models\\Drive\\DriveFolder::where('user_id', $u->id)->where('name', 'like', '%${stamp}%')->pluck('id');
                App\\Models\\Drive\\DriveFile::withTrashed()->whereIn('folder_id', $ids)->get()->each->forceDelete();
                App\\Models\\Drive\\DriveFolder::whereIn('id', $ids)->orderByDesc('id')->get()->each->forceDelete();
                echo 'ok';
            `),
        );

        await open(
            page,
            `${new URL(page.url()).origin}/drive?folder=${made.folder}`,
        );
        const card = page.locator('[data-layout]', {
            hasText: `Watering manual ${stamp}`,
        });
        await card.waitFor();
        await card.click({ button: 'right', position: { x: 40, y: 40 } });
        await page.getByRole('menuitem', { name: 'Text and pictures' }).click();

        const dialog = test(page, 'pdf-dialog');
        await dialog.waitFor();
        await soon(
            'it says what the PDF is: digital with a scanned page, two pages, one picture',
            async () =>
                (await test(page, 'pdf-about').innerText()).includes(
                    'Digital, with some scanned pages · 2 pages · 1 picture',
                ),
            () => test(page, 'pdf-about').innerText(),
        );

        const pages = test(page, 'pdf-page');
        check(
            'the first page shows its own words',
            (await pages.nth(0).innerText()).includes(
                'The pump runs for 30 seconds.',
            ) && (await pages.nth(0).innerText()).includes('คู่มือเครื่องรดน้ำ'),
        );
        check(
            'the scanned page is named and left, for OCR later',
            (await pages.nth(1).getAttribute('data-kind')) === 'scan' &&
                (await pages.nth(1).innerText()).includes(
                    'Reading scans comes later',
                ),
        );

        await test(page, 'pdf-tab-pictures').click();
        const picture = test(page, 'pdf-picture').first();
        await picture.waitFor();
        await soon('its picture is shown', () =>
            picture
                .locator('img')
                .evaluate((img) => img.complete && img.naturalWidth === 320),
        );
        check(
            'with the page it is on and its size',
            (await picture.innerText()).includes('Page 1 · 320×200'),
        );

        await picture.click();
        const big = test(page, 'pdf-picture-big');
        await soon(
            'pressed, it opens large',
            async () =>
                (await big.count()) === 1 &&
                (await big.locator('img').isVisible()),
        );
        await page.keyboard.press('Escape');
        await soon(
            'and closes again, back to the PDF',
            async () => (await big.count()) === 0 && (await dialog.isVisible()),
        );

        await test(page, 'pdf-keep').click();
        await soon(
            'its pictures are saved into the Drive, in a folder named after it',
            () =>
                tinker(
                    `echo App\\Models\\Drive\\DriveFile::whereHas('folder', fn ($q) => $q->where('name', 'Watering manual ${stamp} pictures'))->pluck('name')->implode(',');`,
                ) === `Watering manual ${stamp} 01 (page 1).jpg`,
        );
    },
    { canvas: false },
);

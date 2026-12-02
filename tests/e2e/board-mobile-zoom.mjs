// A logo board on a phone, zoomed in and out (#212): the GPM logo board
// copied, with its own fonts, opened on a phone-sized screen; pinched to
// zoom; and at each of four zooms every frame compared with the picture the
// server draws of it -- what is seen on the phone is what is exported.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    SHOTS,
    boardKept,
    open,
    runBoard,
    steady,
    tinker,
    until,
} from './harness.mjs';

const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
// The board it copies: the GPM logo, in the Self Storage project
const SOURCE = process.env.ZOOM_BOARD ?? 'c7tqddcdwg';
// Of the pixels in a frame, how many may differ by more than the fuzz:
// letters are smoothed a little differently at other sizes, no more
const MOST_DIFFERENT = 0.03;

await runBoard(
    '/boards',
    async (b) => {
        const { page, check, soon, afterwards, screenOf, camera } = b;
        const base = new URL(page.url()).origin;
        const dir = mkdtempSync(join(tmpdir(), 'mobile-zoom-'));

        // The board and its fonts copied into the test account's own space
        const ref = tinker(
            `$src = App\\Models\\Board\\Board::where('ref_id', '${SOURCE}')->firstOrFail();
             $u = App\\Models\\User::where('email', '${WHO}')->first();
             $json = json_encode($src->content['items']);
             foreach (App\\Support\\Board\\BoardFonts::of($src->owner()) as $font) {
                 $file = App\\Models\\Drive\\DriveFile::where('ref_id', $font['ref_id'])->first();
                 $tmp = tempnam(sys_get_temp_dir(), 'font');
                 copy(Illuminate\\Support\\Facades\\Storage::disk(App\\Models\\Drive\\DriveFile::DISK)->path($file->path), $tmp);
                 $copy = App\\Models\\Drive\\DriveFile::keep($tmp, $file->name, $u, null, $u);
                 $json = str_replace('font:'.$file->ref_id, 'font:'.$copy->ref_id, $json);
             }
             $b = new App\\Models\\Board\\Board; $b->user_id = $u->id; $b->title = 'Mobile zoom '.now()->timestamp;
             $b->content = ['items' => json_decode($json, true)]; $b->save();
             echo $b->ref_id;`.replace(/\n\s*/g, ' '),
        );

        afterwards(() => {
            rmSync(dir, { recursive: true, force: true });
            tinker(
                `$b = App\\Models\\Board\\Board::where('ref_id', '${ref}')->first();
                 foreach (App\\Support\\Board\\BoardFonts::of(App\\Models\\User::where('email', '${WHO}')->first()) as $f) {
                     if (str_contains(json_encode($b?->content), $f['ref_id'])) App\\Models\\Drive\\DriveFile::where('ref_id', $f['ref_id'])->first()?->forceDelete();
                 }
                 $b?->delete(); echo 'ok';`.replace(/\n\s*/g, ' '),
            );
        });

        const frames = JSON.parse(
            tinker(
                `echo json_encode(collect(App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()->content['items'])->where('kind', 'frame')->map(fn ($f) => ['id' => $f['id'], 'x' => $f['x'], 'y' => $f['y'], 'width' => $f['width'], 'height' => $f['height']])->values());`,
            ),
        );

        // Each frame as the server draws it, at its largest
        const rendered = new Map();

        for (const frame of frames) {
            const inside = `/tmp/mobile-zoom-${ref}-${frame.id}.png`;
            const path = join(dir, `${frame.id}.png`);

            tinker(
                `$b = App\\Models\\Board\\Board::where('ref_id', '${ref}')->first();
                 file_put_contents('${inside}', App\\Support\\Board\\BoardRender::png($b, App\\Support\\Board\\BoardParts::frame($b->content['items'], '${frame.id}'), 3200)); echo 'ok';`.replace(
                    /\n\s*/g,
                    ' ',
                ),
            );
            execFileSync('docker', ['cp', `zyrenn-app-1:${inside}`, path]);
            rendered.set(frame.id, path);
        }

        await page.emulateMedia({ colorScheme: 'dark' });
        await open(page, `${base}/boards/${ref}`);
        const view = await b.ready();

        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setTouchEmulationEnabled', {
            enabled: true,
            maxTouchPoints: 5,
        });
        const touch = (type, points = []) =>
            cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: points.map((point, id) => ({ ...point, id })),
            });
        // Where on the phone's canvas nothing lies over the board
        const safe = {
            left: view.x + 8,
            top: view.y + 70,
            right: view.x + view.width - 8,
            bottom: view.y + view.height - 120,
        };
        const middle = {
            x: (safe.left + safe.right) / 2,
            y: (safe.top + safe.bottom) / 2,
        };

        /** Two fingers pinched apart (or together) from `wide` to `to` apart. */
        const pinch = async (wide, to) => {
            const at = (gap) => [
                { x: middle.x - gap / 2, y: middle.y },
                { x: middle.x + gap / 2, y: middle.y },
            ];

            await touch('touchStart', at(wide));

            for (let step = 1; step <= 10; step++) {
                await touch('touchMove', at(wide + ((to - wide) * step) / 10));
            }

            await touch('touchEnd');
        };

        // ------------------------------------------------------ a pinch
        const before = (await camera()).scale;

        await pinch(80, 240);
        await soon(
            'two fingers pinch the board bigger',
            async () => (await camera()).scale > before * 1.5,
        );

        /** The zoom made `scale`, near enough, by pinching, as on a phone. */
        const zoomTo = async (scale) => {
            for (let tries = 0; tries < 12; tries++) {
                const now = (await camera()).scale;
                const by = scale / now;

                if (by < 1.12 && by > 1 / 1.12) {
                    return now;
                }

                // As far as two fingers go on a phone, at a time
                const step = Math.min(3, Math.max(1 / 3, by));

                await pinch(
                    step > 1 ? 80 : 240,
                    step > 1 ? 80 * step : 240 * step,
                );
                await until(async () => (await camera()).scale !== now);
            }

            return (await camera()).scale;
        };

        /**
         * The frame's middle brought to the middle of the phone's canvas,
         * scrolled there (two fingers scrolling, a mouse wheel): a finger on
         * the board would pick up what it lands on.
         */
        const centre = async (frame) => {
            await page.mouse.move(middle.x, middle.y);

            for (let tries = 0; tries < 8; tries++) {
                const at = await screenOf(
                    frame.x + frame.width / 2,
                    frame.y + frame.height / 2,
                );
                const by = { x: at.x - middle.x, y: at.y - middle.y };

                if (Math.abs(by.x) < 2 && Math.abs(by.y) < 2) {
                    return;
                }

                const before = await camera();

                // (with some sideways in it: straight down, a wheel zooms)
                await page.mouse.wheel(Math.abs(by.x) < 1 ? 1 : by.x, by.y);
                await until(async () => {
                    const now = await camera();

                    return now.x !== before.x || now.y !== before.y;
                });
            }
        };

        /**
         * How much of what the phone shows of the frame differs from the
         * server's picture of the same part, at the phone's own pixels.
         */
        const differs = async (frame, label) => {
            // Measured once the board is still
            await steady(() => camera());

            const corner = await screenOf(frame.x, frame.y);
            const far = await screenOf(
                frame.x + frame.width,
                frame.y + frame.height,
            );
            const clip = {
                x: Math.max(corner.x, safe.left),
                y: Math.max(corner.y, safe.top),
                width:
                    Math.min(far.x, safe.right) - Math.max(corner.x, safe.left),
                height:
                    Math.min(far.y, safe.bottom) - Math.max(corner.y, safe.top),
            };
            const shot = join(dir, `${label}-phone.png`);

            await page.screenshot({ path: shot, clip });

            // The same part of the frame, from the server's picture
            const across = 3200 / frame.width;
            const scale = (far.x - corner.x) / frame.width;
            const part = {
                x: Math.round(((clip.x - corner.x) / scale) * across),
                y: Math.round(((clip.y - corner.y) / scale) * across),
                width: Math.round((clip.width / scale) * across),
                height: Math.round((clip.height / scale) * across),
            };
            const [wide, high] = execFileSync('identify', [
                '-format',
                '%w %h',
                shot,
            ])
                .toString()
                .split(' ')
                .map(Number);
            const server = join(dir, `${label}-server.png`);

            execFileSync('convert', [
                rendered.get(frame.id),
                '-crop',
                `${part.width}x${part.height}+${part.x}+${part.y}`,
                '+repage',
                '-resize',
                `${wide}x${high}!`,
                server,
            ]);

            let counted = '';

            try {
                counted = execFileSync(
                    'compare',
                    [
                        '-metric',
                        'AE',
                        '-fuzz',
                        '18%',
                        shot,
                        server,
                        join(SHOTS, `zoom-${label}-diff.png`),
                    ],
                    { stdio: ['ignore', 'pipe', 'pipe'] },
                ).toString();
            } catch (error) {
                // compare says the count on stderr, and exits 1 when they differ at all
                counted = String(error.stderr ?? '');
            }

            execFileSync('cp', [shot, join(SHOTS, `zoom-${label}-phone.png`)]);

            return Number.parseFloat(counted) / (wide * high);
        };

        // Where everything is to begin with: pinching must move none of it
        const placed = async () =>
            JSON.stringify(
                Object.values(await boardKept(page, ref))
                    .map((item) => [
                        item.id,
                        Math.round(item.x),
                        Math.round(item.y),
                    ])
                    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
            );
        const where = await placed();

        // ------------------------------------- every frame at four zooms
        for (const scale of [0.2, 0.5, 1, 1.9]) {
            const reached = await zoomTo(scale);

            for (const frame of frames) {
                await centre(frame);

                const label = `${frame.id}-${scale}`;
                const share = await differs(frame, label);

                check(
                    `${frame.id} at ${Math.round(reached * 100)}% on the phone looks as exported`,
                    share < MOST_DIFFERENT,
                    `${(share * 100).toFixed(2)}% of its pixels differ`,
                );
            }
        }

        check(
            'pinching on the designs moved none of them',
            (await placed()) === where,
        );
    },
    { width: 390, height: 844, scale: 3, canvas: false },
);

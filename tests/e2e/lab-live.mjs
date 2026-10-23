// The Lab's Live tab: a resistor held to the camera, its bands read as they
// come. Chrome's fake camera plays a still made here: a beige 4.7 kΩ ±5%
// resistor (yellow, violet, red, gold) across the middle, where the line
// starts out.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { SHOTS, runBoard } from './harness.mjs';

const CAMERA = `${SHOTS}/lab-live-resistor.y4m`;

const box = (x, y, w, h, colour) =>
    `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${colour}:t=fill`;

await mkdir(SHOTS, { recursive: true });
// A few frames are enough: Chrome plays the file round and round (needs ffmpeg)
if (!existsSync(CAMERA)) {
    execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x5a5a5a:s=1280x720:d=1:r=10',
        '-vf',
        [
            // The leads, the body, then its bands
            box(300, 352, 680, 16, '0xb8b8b8'),
            box(440, 300, 400, 120, '0xd7c3a0'),
            box(495, 300, 32, 120, '0xe6c655'),
            box(560, 300, 32, 120, '0xa46aa5'),
            box(625, 300, 32, 120, '0xc0303a'),
            box(745, 300, 32, 120, '0xaa8c50'),
        ].join(','),
        '-pix_fmt',
        'yuv420p',
        CAMERA,
    ]);
}

await runBoard(
    '/lab?tab=live',
    async ({ page, check, soon }) => {
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const value = test('live-value');

        await test('live-start').click();
        await soon(
            'the bands are read as 4.7 kΩ ±5%',
            async () =>
                (await value.textContent())?.replace(/\s+/g, ' ').trim() ===
                '4.7 kΩ ±5%',
            () => value.textContent(),
        );
        check(
            'each band is named',
            (
                await test('live-reading')
                    .getByRole('button', { name: /say what colour/ })
                    .allTextContents()
            )
                .map((one) => one.trim())
                .join(' ') === 'yellow violet red gold',
        );

        // Held, it stays as it is; stopped, the camera is let go
        await page.getByRole('button', { name: 'Hold this reading' }).click();
        await page.getByRole('button', { name: 'Go on reading' }).waitFor();
        await test('live-stop').click();
        await soon('stopping lets the camera go', async () =>
            page.evaluate(() => !document.querySelector('video')?.srcObject),
        );
    },
    {
        canvas: false,
        args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${CAMERA}`,
        ],
    },
);

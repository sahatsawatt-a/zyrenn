// Arduino sketches for the breadboard simulator (#105), in a real browser
// signed in: a sketch compiled by the `arduino` service (docker/arduino, from
// docker-compose.arduino.yml, which must be running), what is wrong with one
// said by its line, and the program run on the emulated Uno at the speed of
// a real one -- resting while the tab is hidden. The module is taken from the
// dev server as the page's own code is, so this runs against `vp dev`.
import { runBoard } from './harness.mjs';

const BLINK_FAST = [
    'void setup() { pinMode(13, OUTPUT); Serial.begin(115200); }',
    'void loop() {',
    '  digitalWrite(13, HIGH); delay(100);',
    '  digitalWrite(13, LOW); delay(100);',
    '  Serial.print(".");',
    '}',
].join('\n');

await runBoard(
    '/dashboard',
    async ({ page, check, soon }) => {
        const devOrigin = await page.evaluate(() => {
            const client = document.querySelector(
                'script[src*="@vite/client"]',
            );

            return client ? new URL(client.src).origin : null;
        });

        if (!devOrigin) {
            check('the page comes from the dev server', false);

            return;
        }

        await page.evaluate(async (origin) => {
            window.__arduino = await import(
                `${origin}/resources/js/features/circuits/arduino/index.ts`
            );
        }, devOrigin);

        // ------------------------------------------------------- compiling
        const broken = await page.evaluate(() =>
            window.__arduino.compileSketch(
                '\nvoid setup() {}\nvoid loop() { digitalWrit(13, 1); }\n',
            ),
        );
        check(
            'what is wrong with a sketch is said by its own line',
            broken.errors?.[0]?.line === 3 &&
                /digitalWrit/.test(broken.errors[0].message),
            JSON.stringify(broken),
        );

        const compiled = await page.evaluate(
            (source) => window.__arduino.compileSketch(source),
            BLINK_FAST,
        );
        check(
            'a sketch comes back as its program',
            typeof compiled.hex === 'string' && compiled.hex.startsWith(':'),
            JSON.stringify(compiled).slice(0, 200),
        );

        // --------------------------------------------------------- running
        await page.evaluate((hex) => {
            const seen = { flips: [], serial: '', last: null };
            const run = window.__arduino.runSketch(hex, {
                readDigital: () => false,
                readAnalog: () => 0,
            });
            run.onChange(() => {
                const on = run.pins().level[13];

                if (on !== seen.last) {
                    seen.last = on;
                    seen.flips.push(performance.now());
                }
            });
            run.onSerial((text) => (seen.serial += text));
            window.__run = run;
            window.__seen = seen;
        }, compiled.hex);

        await soon(
            '(pin 13 has blinked a while)',
            () => page.evaluate(() => window.__seen.flips.length >= 12),
            '',
            { timeout: 6000 },
        );
        const pace = await page.evaluate(() => {
            const { flips, serial } = window.__seen;
            const gaps = flips.slice(2).map((t, n) => t - flips[n + 1]);

            return {
                mean: gaps.reduce((a, b) => a + b, 0) / gaps.length,
                serial,
            };
        });
        check(
            'it blinks at the pace the sketch says, near real time',
            pace.mean > 85 && pace.mean < 130,
            `${pace.mean.toFixed(1)} ms a change, for 100 ms`,
        );
        check(
            'what it prints comes out',
            /\.{3,}/.test(pace.serial),
            pace.serial,
        );

        // ------------------------------------------------- a hidden tab rests
        const rested = await page.evaluate(async () => {
            const hide = (hidden) => {
                Object.defineProperty(document, 'visibilityState', {
                    configurable: true,
                    get: () => (hidden ? 'hidden' : 'visible'),
                });
                document.dispatchEvent(new Event('visibilitychange'));
            };
            const flips = () => window.__seen.flips.length;
            const wait = (ms) => new Promise((done) => setTimeout(done, ms));

            hide(true);
            await wait(50);
            const before = flips();
            await wait(600);
            const hidden = flips() - before;
            hide(false);
            await wait(600);
            const shown = flips() - before - hidden;
            window.__run.stop();

            return { hidden, shown };
        });
        check(
            'it rests while the tab is hidden, and goes on when it is back',
            rested.hidden === 0 && rested.shown >= 3,
            JSON.stringify(rested),
        );
    },
    { canvas: false },
);

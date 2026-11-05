// More pictures for the guide (public/images/guide), of the screens with many
// controls: taken from the app, on the account kept for this alone, with made-up
// content, and taken away after. They can be taken again whenever a screen changes:
//
//     node tests/e2e/guide-shots-more.mjs
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.E2E_EMAIL = 'guide@example.com';
const { open, runBoard, tinker } = await import('./harness.mjs');

const OUT = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../public/images/guide',
);
const user = `App\\Models\\User::where('email', 'guide@example.com')->first()`;
const notes = (p, every, v = 0.7, d = 0.5) =>
    Array.from({ length: Math.floor(32 / every) }, (_, at) => ({
        p,
        t: at * every,
        d,
        v,
    }));
const SONG = {
    tempo: 96,
    beats: 4,
    bars: 8,
    metronome: false,
    sections: [
        { bar: 1, name: 'Verse' },
        { bar: 5, name: 'Chorus' },
    ],
    tracks: [
        {
            id: 'd',
            name: 'Drums',
            kind: 'drums',
            instrument: 'kit',
            volume: -4,
            notes: notes(36, 2, 0.9, 0.25),
        },
        {
            id: 'k',
            name: 'Piano',
            kind: 'notes',
            instrument: 'piano',
            volume: -2,
            reverb: 0.2,
            eq: { low: -4, mid: 0, high: 2 },
            notes: notes(60, 1),
        },
        {
            id: 'b',
            name: 'Bass',
            kind: 'notes',
            instrument: 'ebass',
            volume: -5,
            duck: 0.4,
            notes: notes(36, 2, 0.8, 1.8),
        },
        {
            id: 'v',
            name: 'Voice',
            kind: 'audio',
            instrument: 'audio',
            volume: 0,
            takes: [],
        },
    ],
};
const song = tinker(
    `$u = ${user}; $s = new App\\Models\\Music\\Song(['title' => 'Our first song']); $s->user_id = $u->id; $s->content = App\\Support\\Music\\SongContent::clean(json_decode(${JSON.stringify(JSON.stringify(SONG))}, true)); $s->save(); echo $s->ref_id;`,
);
const note = tinker(
    `$u = ${user}; $n = (new App\\Models\\Note\\Note(['title' => 'Callouts']))->ownedBy($u, $u); $n->content = App\\Support\\Markdown\\TiptapMarkdown::toDoc(":::callout 🎯 blue\\nThe goal of this lesson.\\n:::\\n\\n:::callout ⚠️ yellow\\nMind the polarity.\\n:::\\n\\n:::callout ✅ green\\nYou should see the LED light up.\\n:::"); $n->save(); echo $n->ref_id;`,
);

const failed = await runBoard(
    '/dashboard',
    async ({ page, check, afterwards }) => {
        afterwards(() =>
            tinker(
                `$u = ${user}; foreach (['notes', 'boards', 'songs', 'exercises', 'designs'] as $kind) { $u->{$kind}()->get()->each(fn ($one) => $one->delete()); }`,
            ),
        );
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const shot = async (name) => {
            await page.waitForTimeout(700); // Lets a panel finish sliding before the picture
            await page.screenshot({ path: join(OUT, `${name}.png`) });
            check(`${name}.png is taken`, true);
        };
        await page.setViewportSize({ width: 1280, height: 800 });

        // ---- Music ----
        await open(page, `${base}/songs/${song}`);
        await test('music-play').waitFor();
        await test('music-level-full').click();
        await test('music-tracks').waitFor();
        await shot('music-tracks');
        await test('music-level-studio').click();
        await test('music-mixer').waitFor();
        await page
            .locator('[data-test="music-channel-open"]', { hasText: 'Piano' })
            .click();
        await page.locator('[data-test="music-inspector"]').waitFor();
        await shot('music-mixer');
        await test('music-view-check').click();
        await test('music-check-run').click();
        await test('music-check-notes').waitFor({ timeout: 120000 });
        await shot('music-sound-check');
        await page.setViewportSize({ width: 390, height: 844 });
        await test('music-view-mixer').click();
        await page.locator('[data-look="cards"]').waitFor();
        await shot('music-mixer-phone');
        await page.setViewportSize({ width: 1280, height: 800 });
        await test('music-level-simple').click();

        // ---- A callout's choices ----
        await open(page, `${base}/notes/${note}`);
        const icon = page.locator('.tiptap .callout-icon').first();
        await icon.waitFor();
        await icon.click();
        await page.locator('[data-callout-picker]').waitFor();
        await shot('notes-callout');
        await page.keyboard.press('Escape');

        // ---- Designs ----
        await open(page, `${base}/designs`);
        await page.getByRole('button', { name: 'New design' }).first().click();
        await page.locator('canvas').first().waitFor();
        await shot('designs-builder');

        // ---- Laser CAD and Circuits ----
        await open(page, `${base}/cad`);
        await test('cad-new').click();
        await test('cad-new-dialog').waitFor();
        await shot('laser-cad-new');
        await open(page, `${base}/circuits`);
        await test('circuit-new').click();
        await test('circuit-new-dialog').waitFor();
        await shot('circuits-new');
    },
    { width: 1280, height: 800, canvas: false },
);
process.exit(failed ? 1 : 0);

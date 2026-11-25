// A flowchart in a note shows every label whole: each line of a box's words
// fits inside the box, in the note and in its full-size view, light or dark,
// and the full-size view opens with the whole chart in sight (#197).
import { SHOTS, makeNote, open, runBoard } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

// Lines broken with <br/>, long enough that a box sized for a narrower font
// than the one drawn cuts them off
const FLOWCHART = `flowchart LR
  T["Trigger<br/>moving, renovating,<br/>stock, a long story"] --> S["Search<br/>maps, web, social media"]
  S --> C["Compare<br/>price, place, safety"]
  C --> E["Enquire<br/>LINE, phone, website"]
  E --> R["Reserve<br/>size, date, deposit"]
  R --> M["Move in<br/>ID, contract, payment, access"]
  M --> L["First load<br/>moving day"]
  L --> U["Renting<br/>visits, bills,<br/>price changes"]
  U --> O["Move out<br/>notice, inspection, refund"]
  O -.->|referral, return| S`;

await runBoard(
    '/notes',
    async (board) => {
        const { page, check } = board;
        const base = new URL(page.url()).origin;
        const ref = await makeNote(
            board,
            `Flowchart labels ${RUN}`,
            `\`\`\`mermaid\n${FLOWCHART}\n\`\`\``,
        );

        // Every node's words against its box: how far the widest line of
        // words reaches past the box it is drawn in, in pixels
        const overflow = (within) =>
            page.evaluate((scope) => {
                const root = document.querySelector(scope);
                const nodes = [...(root?.querySelectorAll('g.node') ?? [])];

                return nodes.map((node) => {
                    const box = node
                        .querySelector('rect, polygon, path')
                        ?.getBoundingClientRect();
                    const words = node.querySelector(
                        'foreignObject div, foreignObject span, text',
                    );
                    const label = node.querySelector('foreignObject, text');
                    // The words' own width, even where a box clips them
                    const range = document.createRange();
                    range.selectNodeContents(words ?? node);
                    const drawn = range.getBoundingClientRect();
                    const holder = label?.getBoundingClientRect();
                    const name = (words?.textContent ?? '').slice(0, 24);

                    return {
                        name,
                        past: box
                            ? Math.max(
                                  0,
                                  drawn.right - box.right,
                                  box.left - drawn.left,
                                  holder ? drawn.width - holder.width : 0,
                              )
                            : 0,
                    };
                });
            }, within);

        const clipped = (list) =>
            list
                .filter((one) => one.past > 1)
                .map((one) => `${one.name} (+${one.past.toFixed(1)}px)`);

        for (const scheme of ['light', 'dark']) {
            await page.emulateMedia({ colorScheme: scheme });
            await open(page, `${base}/notes/${ref}`);
            await page.evaluate((dark) => {
                document.documentElement.classList.toggle('dark', dark);
            }, scheme === 'dark');
            const block = page.locator('.mermaid-block').first();
            await block.locator('.mermaid-svg svg g.node').first().waitFor();

            const inNote = await overflow('.mermaid-block .mermaid-svg');
            check(
                `${scheme}: all 9 boxes are drawn`,
                inNote.length === 9,
                `${inNote.length}`,
            );
            check(
                `${scheme}: in the note, every label line fits its box`,
                clipped(inNote).length === 0,
                clipped(inNote).join('; '),
            );

            // The page zoomed after the chart is drawn (Chrome's zoom, as the
            // user had it): text drawn at another scale than it was measured
            // at must still fit
            const cdp = await page.context().newCDPSession(page);
            for (const zoom of [1.1, 1.25, 0.9]) {
                await cdp.send('Emulation.setDeviceMetricsOverride', {
                    width: Math.round(1920 / zoom),
                    height: Math.round(1080 / zoom),
                    deviceScaleFactor: zoom,
                    mobile: false,
                });
                const zoomed = await overflow('.mermaid-block .mermaid-svg');
                check(
                    `${scheme}: zoomed to ${zoom * 100}%, every label line fits its box`,
                    clipped(zoomed).length === 0,
                    clipped(zoomed).join('; '),
                );
            }
            await cdp.send('Emulation.clearDeviceMetricsOverride');
            await cdp.detach();

            // The full-size view: whole labels, and the whole chart in sight
            await block.getByRole('button', { name: 'Expand' }).click();
            await page.locator('[data-test="viewer-save"]').waitFor();
            const viewer = '[role="dialog"]';
            await page.locator(`${viewer} svg g.node`).first().waitFor();
            const inViewer = await overflow(viewer);
            await page.screenshot({
                path: `${SHOTS}/flowchart-${scheme}-full.png`,
            });
            await block
                .screenshot({ path: `${SHOTS}/flowchart-${scheme}-note.png` })
                .catch(() => {});
            check(
                `${scheme}: full size, every label line fits its box`,
                clipped(inViewer).length === 0,
                clipped(inViewer).join('; '),
            );
            const fits = await page.evaluate((scope) => {
                // The card the chart is drawn on, as the viewer sized it
                const chart = document
                    .querySelector(`${scope} .viewer-svg`)
                    ?.getBoundingClientRect();

                return chart
                    ? chart.left >= -1 &&
                          chart.right <= window.innerWidth + 1 &&
                          chart.top >= -1 &&
                          chart.bottom <= window.innerHeight + 1
                    : false;
            }, viewer);
            check(
                `${scheme}: full size, the whole chart is in sight when it opens`,
                fits,
            );
            await page.keyboard.press('Escape');
        }
    },
    { canvas: false, width: 1920, height: 1080 },
);

// 3D models (#95): an STL and a GLB in the Drive are their own kind, open in
// the viewer and turn when dragged; in a note a ```model block draws one,
// stays still while the page scrolls past it, turns once clicked, takes a
// colour, is added by /model from the Drive, and holds the PDF printer until
// it is drawn. Then on a phone.
//
// The models are made here, a few hundred bytes each: a box of 40 × 30 × 20
// mm as a binary STL, and a green board with a black chip on it as a GLB.
import {
    SHOTS,
    look,
    makeNote,
    open,
    removeAt,
    runBoard,
    saved,
    slash,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

// ---- the models ----

/** The 12 triangles of a box from `min` to `max`, each [normal, a, b, c]. */
const boxTriangles = ([x0, y0, z0], [x1, y1, z1]) => {
    const p = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
    // Each face's corners, counter-clockwise from outside, and its normal
    const faces = [
        [
            [0, 2, 6, 4],
            [-1, 0, 0],
        ],
        [
            [1, 5, 7, 3],
            [1, 0, 0],
        ],
        [
            [0, 4, 5, 1],
            [0, -1, 0],
        ],
        [
            [2, 3, 7, 6],
            [0, 1, 0],
        ],
        [
            [0, 1, 3, 2],
            [0, 0, -1],
        ],
        [
            [4, 6, 7, 5],
            [0, 0, 1],
        ],
    ];

    return faces.flatMap(([[a, b, c, d], normal]) => [
        [normal, p(a), p(b), p(c)],
        [normal, p(a), p(c), p(d)],
    ]);
};

/** A binary STL of a 40 × 30 × 20 box, standing on Z as CAD files do. */
const stl = () => {
    const triangles = boxTriangles([0, 0, 0], [40, 30, 20]);
    const bytes = new DataView(new ArrayBuffer(84 + triangles.length * 50));
    bytes.setUint32(80, triangles.length, true);
    triangles.forEach((triangle, t) =>
        triangle
            .flat()
            .forEach((value, i) =>
                bytes.setFloat32(84 + t * 50 + i * 4, value, true),
            ),
    );

    return Buffer.from(bytes.buffer);
};

/** A GLB: one unit cube, drawn twice -- a green board and a black chip on it. */
const glb = () => {
    const positions = [];
    const normals = [];
    const indices = [];
    boxTriangles([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]).forEach(
        ([normal, ...corners]) => {
            for (const corner of corners) {
                indices.push(positions.length / 3);
                positions.push(...corner);
                normals.push(...normal);
            }
        },
    );
    const bin = Buffer.concat([
        Buffer.from(new Float32Array(positions).buffer),
        Buffer.from(new Float32Array(normals).buffer),
        Buffer.from(new Uint16Array(indices).buffer),
        Buffer.alloc((4 - ((indices.length * 2) % 4)) % 4),
    ]);
    const floats = positions.length * 4;
    const gltf = {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0, 1] }],
        nodes: [
            { mesh: 0, scale: [0.05, 0.0016, 0.025] },
            {
                mesh: 1,
                scale: [0.012, 0.003, 0.012],
                translation: [0, 0.0023, 0],
            },
        ],
        meshes: [0, 1].map((material) => ({
            primitives: [
                {
                    attributes: { POSITION: 0, NORMAL: 1 },
                    indices: 2,
                    material,
                },
            ],
        })),
        materials: [
            {
                pbrMetallicRoughness: {
                    baseColorFactor: [0.05, 0.45, 0.15, 1],
                },
            },
            {
                pbrMetallicRoughness: {
                    baseColorFactor: [0.03, 0.03, 0.03, 1],
                },
            },
        ],
        buffers: [{ byteLength: bin.length }],
        bufferViews: [
            { buffer: 0, byteOffset: 0, byteLength: floats },
            { buffer: 0, byteOffset: floats, byteLength: floats },
            {
                buffer: 0,
                byteOffset: floats * 2,
                byteLength: indices.length * 2,
            },
        ],
        accessors: [
            {
                bufferView: 0,
                componentType: 5126,
                count: indices.length,
                type: 'VEC3',
                min: [-0.5, -0.5, -0.5],
                max: [0.5, 0.5, 0.5],
            },
            {
                bufferView: 1,
                componentType: 5126,
                count: indices.length,
                type: 'VEC3',
            },
            {
                bufferView: 2,
                componentType: 5123,
                count: indices.length,
                type: 'SCALAR',
            },
        ],
    };
    let json = Buffer.from(JSON.stringify(gltf));
    json = Buffer.concat([
        json,
        Buffer.alloc((4 - (json.length % 4)) % 4, 0x20),
    ]);
    const header = Buffer.alloc(12);
    header.write('glTF', 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
    const chunk = (body, type) => {
        const head = Buffer.alloc(8);
        head.writeUInt32LE(body.length, 0);
        head.write(type, 4, 'ascii');

        return Buffer.concat([head, body]);
    };

    return Buffer.concat([header, chunk(json, 'JSON'), chunk(bin, 'BIN\0')]);
};

/** Puts a file in the signed-in account's Drive, as the app's upload does. */
const upload = (page, name, bytes) =>
    page.evaluate(
        async ({ name, bytes }) => {
            const token = decodeURIComponent(
                document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
            );
            const body = new FormData();
            body.append('files[]', new File([new Uint8Array(bytes)], name));
            const response = await fetch('/drive/files', {
                method: 'POST',
                body,
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': token,
                },
            });

            return (await response.json()).files[0];
        },
        { name, bytes: [...bytes] },
    );

/** A drag across the middle of a box. */
const dragAcross = async (page, locator) => {
    const box = await locator.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, y + 10, { steps: 6 });
    await page.mouse.move(box.x + box.width * 0.7, y + 20, { steps: 6 });
    await page.mouse.up();
};

const fenceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('content')));`,
        ),
    );

const failedDesk = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;

        const box = await upload(page, `case-${RUN}.stl`, stl());
        const board = await upload(page, `board-${RUN}.glb`, glb());
        afterwards(() => removeAt(page, `/drive/files/${box.ref_id}`));
        afterwards(() => removeAt(page, `/drive/files/${board.ref_id}`));
        check(
            'an STL and a GLB are filed as 3D models',
            box.kind === 'model' && board.kind === 'model',
            `${box.kind} ${board.kind}`,
        );

        // ------------------------------------------------- In the Drive
        await open(page, `${base}/drive?type=model&q=case-${RUN}`);
        await page.getByRole('button', { name: 'Open' }).first().click();
        const shown = page.locator(
            '[data-test="viewer-model"] [data-test="model-viewer"]',
        );
        await soon(
            'opened from the Drive, the model is drawn in the viewer',
            async () =>
                (await shown.getAttribute('data-state')) === 'ready' &&
                ((await look(page, '[data-test="viewer-model"]'))?.drawn ?? 0) >
                    200,
            async () =>
                JSON.stringify(await look(page, '[data-test="viewer-model"]')),
        );
        check(
            'with how big it is, standing as it was made',
            (await shown.innerText()).includes('40 × 30 × 20 mm'),
            await shown.innerText(),
        );
        const before = await look(page, '[data-test="viewer-model"]');
        await dragAcross(page, shown);
        await soon(
            'a drag turns it',
            async () =>
                (await look(page, '[data-test="viewer-model"]')).hash !==
                before.hash,
        );
        await page.screenshot({ path: `${SHOTS}/note-model-drive.png` });
        await page.keyboard.press('Escape');
        await shown.waitFor({ state: 'detached' });

        // ------------------------------------------------- In a note
        const filler = Array.from(
            { length: 12 },
            (_, i) => `Line ${i + 1} of the build notes.`,
        ).join('\n\n');
        const ref = await makeNote(
            ctx,
            `Model ${RUN}`,
            `The sensor board.\n\n\`\`\`model\nfile: /drive/files/${board.ref_id}\nname: board-${RUN}.glb\n\`\`\`\n\n${filler}\n`,
        );
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('.ProseMirror');
        await saved(page);
        const stage = '[data-test="model-block-stage"]';
        const viewer = page.locator(`${stage} [data-test="model-viewer"]`);
        await soon(
            'a ```model fence is the model, drawn in the note in its own colours',
            async () =>
                (await viewer.getAttribute('data-state')) === 'ready' &&
                ((await look(page, stage))?.drawn ?? 0) > 100,
            async () => JSON.stringify(await look(page, stage)),
        );
        check(
            'named by its file, still until clicked',
            (await byTest('model-block-name').innerText()) ===
                `board-${RUN}.glb` && (await byTest('model-hint').isVisible()),
        );

        const resting = await look(page, stage);
        const blockBox = await viewer.boundingBox();
        await page.mouse.move(
            blockBox.x + blockBox.width / 2,
            blockBox.y + blockBox.height / 2,
        );
        await page.mouse.wheel(0, 300);
        // Whichever box scrolls, the block moves up the screen
        await soon(
            'a wheel over it scrolls the page, and leaves the model as it was',
            async () =>
                (await viewer.boundingBox()).y < blockBox.y - 50 &&
                (await look(page, stage)).hash === resting.hash,
            async () =>
                `${blockBox.y} → ${(await viewer.boundingBox()).y}, ${resting.hash} → ${(await look(page, stage)).hash}`,
        );
        await viewer.scrollIntoViewIfNeeded();
        await viewer.click();
        await soon(
            'clicked, it is ready to turn',
            async () => !(await byTest('model-hint').isVisible()),
        );
        await dragAcross(page, viewer);
        await soon(
            'and turns',
            async () => (await look(page, stage)).hash !== resting.hash,
        );
        await page.keyboard.press('Escape');

        // ---------------------------------------- /model, from the Drive
        await page.locator('.ProseMirror p').last().click();
        // The editor, focused already, takes the clicked caret a moment after
        // the browser does: keys pressed sooner go where the caret was
        const atLastLine = await until(() =>
            page.evaluate(() =>
                document
                    .querySelector('.ProseMirror')
                    ?.editor?.state.selection.$from.parent.textContent.startsWith(
                        'Line 12',
                    ),
            ),
        );
        if (!atLastLine) {
            throw new Error('the caret never came to the last line');
        }
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'model', '3D model');
        const dialog = page.getByRole('dialog', { name: 'Add 3D model' });
        await dialog.waitFor();
        check(
            'it is uploaded or chosen from the Drive -- a link elsewhere cannot be fetched',
            (await dialog.getByRole('button', { name: 'Link' }).count()) === 0,
        );
        await dialog.getByRole('button', { name: 'From Drive' }).click();
        await dialog.getByRole('button', { name: `case-${RUN}.stl` }).click();
        await dialog.getByRole('button', { name: 'Insert' }).click();
        await dialog.waitFor({ state: 'detached' });
        const second = page.locator('[data-test="model-block-stage"]').nth(1);
        await soon(
            '/model puts the chosen model in the note',
            async () =>
                (await second
                    .locator('[data-test="model-viewer"]')
                    .getAttribute('data-state')) === 'ready',
        );

        // --------------------------------------------------- A colour
        const blocks = page.locator('[data-test="model-block"]');
        const stlBlock = blocks.nth(1);
        const colours = async () =>
            `${await blocks.count()} blocks: ${await blocks
                .first()
                .locator('[data-test="model-block-colour"]')
                .count()} / ${await stlBlock
                .locator('[data-test="model-block-colour"]')
                .count()}, names ${await page
                .locator('[data-test="model-block-name"]')
                .allInnerTexts()}`;
        await soon(
            'a model with colours of its own offers none; one without does',
            async () => (await colours()).startsWith('2 blocks: 0 / 1'),
            colours,
        );
        await stlBlock.locator('[data-test="model-block-colour"]').click();
        // The board's own colour picker, its colour typed in
        await page.locator('[data-test="picker-hex"]').fill('#dc2626');
        await soon(
            'a red typed into the board’s colour picker paints it red',
            async () => ((await look(page, stage, 1))?.red ?? 0) > 50,
        );
        await saved(page);
        const markdown = await until(async () => {
            const now = fenceOf(ref);

            return now.includes('color: #dc2626') ? now : null;
        });
        check(
            'and is kept in the fence, as Markdown says it',
            markdown.includes(
                `\`\`\`model\nfile: /drive/files/${box.ref_id}\nname: case-${RUN}.stl\ncolor: #dc2626\n\`\`\``,
            ),
            markdown,
        );
        await page.screenshot({
            path: `${SHOTS}/note-model-note.png`,
            fullPage: true,
        });

        // ------------------------------------------------------ Paper
        await open(page, `${base}/notes/${ref}?print=simple`);
        await soon(
            'printed, the page waits for both models to be drawn',
            async () =>
                (await page.getAttribute('html', 'data-print-ready')) === '1' &&
                (await page
                    .locator('[data-test="model-viewer"][data-state="ready"]')
                    .count()) === 2,
        );
        await page.emulateMedia({ media: 'print' });
        check(
            'with no hint or buttons on the paper',
            !(await byTest('model-hint').first().isVisible()) &&
                !(await byTest('model-block-change').first().isVisible()),
        );
        await page.screenshot({
            path: `${SHOTS}/note-model-print.png`,
            fullPage: true,
        });
        await page.emulateMedia({ media: 'screen' });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const box = await upload(page, `phone-case-${RUN}.stl`, stl());
        afterwards(() => removeAt(page, `/drive/files/${box.ref_id}`));
        const ref = await makeNote(
            ctx,
            `Model phone ${RUN}`,
            `The case.\n\n\`\`\`model\nfile: /drive/files/${box.ref_id}\nname: phone-case-${RUN}.stl\n\`\`\`\n`,
        );
        await open(page, `${base}/notes/${ref}`);
        // Its blocks come with the note's shared copy, which takes a while
        // to arrive on a busy machine: the block first, then its drawing
        await page.locator('[data-test="model-block"]').waitFor();
        const viewer = page.locator('[data-test="model-viewer"]');
        await soon(
            'on a phone the model is drawn',
            async () => (await viewer.getAttribute('data-state')) === 'ready',
        );
        const shape = await viewer.boundingBox();
        check(
            'it fits the page, a little shorter than on a desk',
            shape.x >= 0 &&
                shape.x + shape.width <= 390 &&
                shape.height === 240,
            `${shape.x} ${shape.width}×${shape.height}`,
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/note-model-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;

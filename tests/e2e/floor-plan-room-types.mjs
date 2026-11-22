// Room types on a floor plan (#187): a room kept as a type from its panel;
// put down from the Rooms tab following it, and as a copy; the type updated
// from a room changed by hand -- the room following it on this plan and on
// another plan change, the copy doesn't; a room turned; and walls lying on
// each other merged (a warehouse's office drawn along its wall).
import {
    SHOTS,
    boardKept,
    boardOn,
    removeAt,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const TYPE = `Bedroom ${RUN}`;

// A bedroom with a hall beside it, and away below them a warehouse wall
// with an office drawn along it: made behind the scenes
const plan = (title, items) =>
    tinker(`
$user = App\\Models\\User::where('email', '${EMAIL}')->firstOrFail();
$board = (new App\\Models\\Board\\Board)->ownedBy($user, $user);
$board->title = '${title}';
$board->kind = App\\Models\\Board\\Board::FLOOR_PLAN;
$board->plan = App\\Support\\FloorPlan\\PlanSettings::merge(null, []);
$board->content = ['items' => App\\Support\\FloorPlan\\PlanItems::clean(json_decode('${JSON.stringify(items)}', true), ['ground'])];
$board->save();
echo $board->ref_id;
`).trim();

const wall = (id, a, b, thickness = 10, exterior = false) => ({
    id,
    kind: 'wall',
    plan: {
        storey: 'ground',
        a: { x: a[0], y: a[1] },
        b: { x: b[0], y: b[1] },
        thickness,
        ...(exterior ? { exterior: true } : {}),
    },
});
const name = (id, x, y, text) => ({
    id,
    kind: 'room',
    x: x - 60,
    y: y - 12,
    width: 120,
    height: 24,
    text,
    plan: { storey: 'ground', floor: 'wood', use: 'bedroom' },
});

const ref = plan(`Room types ${RUN}`, [
    wall('b1', [0, 0], [400, 0]),
    wall('b2', [400, 0], [400, 300]),
    wall('b3', [400, 300], [0, 300]),
    wall('b4', [0, 300], [0, 0]),
    wall('h1', [400, 0], [900, 0]),
    wall('h2', [900, 0], [900, 300]),
    wall('h3', [900, 300], [400, 300]),
    {
        id: 'bd',
        kind: 'door',
        plan: { storey: 'ground', wall: 'b3', at: 200, width: 80 },
    },
    name('bn', 200, 150, 'Bedroom'),
    name('hn', 650, 150, 'Hall'),
    {
        id: 'bed',
        kind: 'furniture',
        x: 40,
        y: 40,
        width: 152,
        height: 198,
        plan: { storey: 'ground', piece: 'bed-queen', height: 55 },
    },
    // The warehouse, and its office drawn along its north wall
    wall('wn', [0, 2000], [1500, 2000], 20, true),
    wall('o1', [100, 2012], [500, 2012]),
    wall('o2', [500, 2012], [500, 2300]),
    wall('o3', [500, 2300], [100, 2300]),
    wall('o4', [100, 2300], [100, 2012]),
    name('on', 300, 2150, 'Office'),
]);

/** The rooms put down from types on a plan, by room: their tags and names. */
const roomsOf = (items) => {
    const found = {};

    for (const item of Object.values(items)) {
        const tag = item.plan?.type;

        if (tag) {
            found[tag.of] ??= { tag, names: [], walls: [] };

            if (item.kind === 'room') {
                found[tag.of].names.push(item.text);
            }

            if (item.kind === 'wall') {
                found[tag.of].walls.push(item.plan);
            }
        }
    }

    return Object.values(found);
};

await runBoard(`/floor-plans/${ref}`, async (ctx) => {
    const { page, check, soon, afterwards } = ctx;
    const byTest = (id) => page.locator(`[data-test="${id}"]`);
    let other = null;
    afterwards(async () => {
        await removeAt(page, `/boards/${ref}`);

        if (other) {
            await removeAt(page, `/boards/${other}`);
        }

        tinker(
            `App\\Models\\Board\\BoardShape::where('name', 'like', '%${RUN}%')->delete();`,
        );
    });

    const board = boardOn(page);
    await board.ready();
    const click = async (x, y) => {
        const at = await board.screenOf(x, y);
        await page.mouse.click(at.x, at.y);
    };
    const kept = () => boardKept(page, ref);

    // ------------------------------------------------ Kept as a type
    await click(300, 260);
    await byTest('plan-room-type-name').waitFor();
    await byTest('plan-room-type-name').fill(TYPE);
    await byTest('plan-room-type-save').click();
    await soon(
        'the bedroom kept as a type, and the room itself now follows it',
        async () =>
            /Follows/.test(
                await byTest('plan-room-type-of')
                    .innerText({ timeout: 300 })
                    .catch(() => ''),
            ),
    );
    const typeRef = tinker(
        `echo App\\Models\\Board\\BoardShape::where('name', '${TYPE}')->value('ref_id');`,
    ).trim();
    check('the type is kept, of kind room', typeRef.length === 10, typeRef);
    await until(async () => roomsOf(await kept()).length === 1, {
        timeout: 15000,
    });
    const first = roomsOf(await kept())[0];
    const items = await kept();
    check(
        'the bedroom keeps the walls it had, none doubled, its door still in its south wall',
        first.walls.length === 0 &&
            first.tag.follow === true &&
            ['b1', 'b2', 'b3', 'b4'].every((id) => items[id]) &&
            Object.values(items).some(
                (item) =>
                    item.kind === 'door' &&
                    item.plan.type &&
                    item.plan.wall === 'b3',
            ),
        JSON.stringify(first.walls.map((one) => [one.a, one.b])),
    );

    // ------------------------------------- Put down from the Rooms tab
    await byTest('plan-side-rooms').click();
    await byTest(`plan-room-type-${typeRef}`).click();
    await byTest('plan-room-armed').waitFor();
    const at = await board.screenOf(1200, 150);
    await page.mouse.move(at.x - 20, at.y);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await page.screenshot({ path: `${SHOTS}/room-types-ghost.png` });
    await page.mouse.click(at.x, at.y);
    await byTest('plan-room-copy').click();
    await click(1200, 900);
    await page.keyboard.press('Escape');
    await soon(
        'Esc puts the room type away',
        async () => !(await byTest('plan-room-armed').isVisible()),
    );
    await until(async () => roomsOf(await kept()).length === 3, {
        timeout: 15000,
    });
    const three = roomsOf(await kept());
    check(
        'one put down following the type, one as a copy',
        three.filter((one) => one.tag.follow).length === 2 &&
            three.filter((one) => !one.tag.follow).length === 1,
        JSON.stringify(three.map((one) => one.tag.follow)),
    );
    await page.screenshot({ path: `${SHOTS}/room-types-placed.png` });

    // Another plan of the user's, with a room following the type there
    other = tinker(`
$type = App\\Models\\Board\\BoardShape::where('ref_id', '${typeRef}')->sole();
$user = $type->user;
$n = 0;
$items = App\\Support\\FloorPlan\\RoomTypes::place(App\\Support\\FloorPlan\\RoomTypes::shapeOf($type), ['at' => ['x' => 0, 'y' => 0], 'turn' => 0, 'flip' => false, 'follow' => true, 'storey' => 'ground', 'of' => 'far'], [], function () use (&$n) { return 'f'.(++$n); });
$board = (new App\\Models\\Board\\Board)->ownedBy($user, $user);
$board->title = 'Elsewhere ${RUN}';
$board->kind = App\\Models\\Board\\Board::FLOOR_PLAN;
$board->plan = App\\Support\\FloorPlan\\PlanSettings::merge(null, []);
$board->content = ['items' => array_map(App\\Support\\FloorPlan\\RoomTypes::asBoardItem(...), $items)];
$board->save();
echo $board->ref_id;
`).trim();

    // ----------------------------- Changed by hand, then the type updated
    await click(300, 260);
    await byTest('plan-room-name').waitFor();
    await byTest('plan-room-name').fill('Main bedroom');
    await soon('renamed by hand, the room says it was changed here', async () =>
        byTest('plan-room-type-changed').isVisible(),
    );
    await byTest('plan-room-type-update').click();
    await soon(
        'the type updated: the room following it on this plan renamed too, not the copy',
        async () => {
            const names = roomsOf(await kept())
                .map((one) => `${one.tag.follow}:${one.names[0]}`)
                .sort();

            return (
                JSON.stringify(names) ===
                JSON.stringify([
                    'false:Bedroom',
                    'true:Main bedroom',
                    'true:Main bedroom',
                ])
            );
        },
        async () =>
            JSON.stringify(
                roomsOf(await kept()).map((one) => [one.tag.follow, one.names]),
            ),
    );
    const far = () =>
        tinker(
            `echo json_encode(collect(App\\Models\\Board\\Board::where('ref_id', '${other}')->value('content')['items'])->where('kind', 'room')->pluck('text'));`,
        ).trim();
    await soon(
        'and the room following it on the other plan, by the server',
        async () => far() === '["Main bedroom"]',
        far,
    );

    // ---------------------------------------------- A room turned
    await click(1150, 260);
    await byTest('plan-room-type-turn').waitFor();
    await byTest('plan-room-type-turn').click();
    await soon(
        'the room following the type turned a quarter: 3 m wide and 4 m deep',
        async () => {
            const turned = roomsOf(await kept()).find(
                (one) => one.tag.turn === 90,
            );

            if (!turned) {
                return false;
            }

            const xs = turned.walls.flatMap((one) => [one.a.x, one.b.x]);
            const ys = turned.walls.flatMap((one) => [one.a.y, one.b.y]);

            return (
                Math.max(...xs) - Math.min(...xs) === 300 &&
                Math.max(...ys) - Math.min(...ys) === 400
            );
        },
    );

    // ------------------------------------------------- Walls merged
    await byTest('plan-back').click();
    await byTest('plan-merge-all').waitFor();
    await byTest('plan-merge-all').click();
    await soon(
        'the office’s wall along the warehouse’s is merged into it',
        async () => {
            const items = await kept();

            return (
                !items.o1 &&
                items.o2?.plan.a.y === 2000 &&
                items.o4?.plan.b.y === 2000
            );
        },
        async () => JSON.stringify((await kept()).o2?.plan),
    );
    await page.screenshot({ path: `${SHOTS}/room-types-merged.png` });
});

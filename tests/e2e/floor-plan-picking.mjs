// Picking on a floor plan (#188): a click anywhere in a room picks the room
// and opens its panel, through a zone lying over it; a second click goes on
// to the zone; a piece standing under a room's name is picked, not the name;
// the panel goes back to the plan's list.
import { SHOTS, boardOn, removeAt, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';

// A store with a zone over most of it, an office with a desk at its middle,
// where its name is written: made behind the scenes, it isn't under test
const ref = tinker(`
$user = App\\Models\\User::where('email', '${EMAIL}')->firstOrFail();
$built = App\\Support\\FloorPlan\\FromRooms::build(['storeys' => [[
    'name' => 'Ground floor', 'height' => 3,
    'rooms' => [
        ['name' => 'Store', 'use' => 'storage', 'rect' => [0, 0, 6, 5]],
        ['name' => 'Office', 'use' => 'office', 'rect' => [6, 0, 10, 5]],
    ],
    'furniture' => [
        ['piece' => 'zone', 'rect' => [0.4, 0.4, 5.6, 4.6]],
        ['piece' => 'desk', 'at' => [8, 2.5]],
    ],
]]]);
$settings = App\\Support\\FloorPlan\\PlanSettings::merge(null, $built['settings']);
$board = (new App\\Models\\Board\\Board)->ownedBy($user, $user);
$board->title = 'Picking ${RUN}';
$board->kind = App\\Models\\Board\\Board::FLOOR_PLAN;
$board->plan = $settings;
$board->content = ['items' => App\\Support\\FloorPlan\\PlanItems::clean($built['items'], array_column($settings['storeys'], 'id'))];
$board->save();
echo $board->ref_id;
`).trim();

await runBoard(`/floor-plans/${ref}`, async (ctx) => {
    const { page, check, soon, afterwards } = ctx;
    const byTest = (id) => page.locator(`[data-test="${id}"]`);
    afterwards(() => removeAt(page, `/boards/${ref}`));

    const board = boardOn(page);
    await board.ready();
    const items = Object.values(
        await page.evaluate(
            async (ref) =>
                (
                    await (
                        await fetch(`/boards/${ref}/content`, {
                            headers: { Accept: 'application/json' },
                        })
                    ).json()
                ).items,
            ref,
        ),
    );
    const named = (text) =>
        items.find((item) => item.kind === 'room' && item.text === text);
    const desk = items.find((item) => item.plan?.piece === 'desk');
    const zone = items.find((item) => item.plan?.piece === 'zone');
    const click = async (x, y) => {
        const at = await board.screenOf(x, y);
        await page.mouse.click(at.x, at.y);
    };
    const roomName = () =>
        byTest('plan-room-name')
            .inputValue({ timeout: 300 })
            .catch(() => null);
    const inspector = () =>
        byTest('plan-inspector')
            .innerText({ timeout: 300 })
            .catch(() => '');

    // The panel put away first: picking a room brings it back
    await byTest('inspector-close').click();
    await soon(
        'the panel is put away',
        async () => !(await byTest('plan-inspector').isVisible()),
    );

    // On the zone, well away from the store's name
    const spot = { x: zone.x + 60, y: zone.y + 60 };
    await click(spot.x, spot.y);
    await soon(
        'a click on a zone inside the store picks the store, its panel opened',
        async () => (await roomName()) === 'Store',
        roomName,
    );
    await page.screenshot({ path: `${SHOTS}/floor-plan-picking-room.png` });

    await click(spot.x, spot.y);
    await page.screenshot({ path: `${SHOTS}/floor-plan-picking-zone.png` });
    await soon(
        'a second click there goes on to the zone',
        async () =>
            (await roomName()) === null && /zone/i.test(await inspector()),
        async () => JSON.stringify([await roomName(), await inspector()]),
    );

    await byTest('plan-back').click();
    await soon(
        'Back to the list lets the pick go and shows the plan’s rooms',
        async () =>
            !(await byTest('plan-inspector').isVisible()) &&
            (await page.getByText('Office').count()) > 0,
    );

    // The office's name is written over its desk
    const label = named('Office');
    const middle = {
        x: label.x + label.width / 2,
        y: label.y + label.height / 2,
    };
    check(
        'the office’s name lies over its desk',
        middle.x > desk.x &&
            middle.x < desk.x + desk.width &&
            middle.y > desk.y &&
            middle.y < desk.y + desk.height,
        JSON.stringify({ middle, desk: [desk.x, desk.y, desk.width] }),
    );
    await click(middle.x, middle.y);
    await soon(
        'a click on the desk under the name picks the desk, not the name',
        async () =>
            (await roomName()) === null && /desk/i.test(await inspector()),
        inspector,
    );

    // The office picked by its floor, then its name clicked: still the desk
    await click(desk.x + desk.width / 2, desk.y - 60);
    await soon(
        'a click on the office’s floor picks the office',
        async () => (await roomName()) === 'Office',
        roomName,
    );
    await click(middle.x, middle.y);
    await soon(
        'with the office picked, a click on its name over the desk picks the desk',
        async () =>
            (await roomName()) === null && /desk/i.test(await inspector()),
        inspector,
    );
    await page.screenshot({ path: `${SHOTS}/floor-plan-picking-desk.png` });
});

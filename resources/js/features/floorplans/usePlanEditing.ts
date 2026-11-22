// Drawing and changing a floor plan on its board (#140), as the vector pen
// does its paths: while a plan tool is chosen, or a wall, a door or a wall's
// end is pressed with Select, the plan has the pointer. Walls are drawn a
// corner at a time (a length can be typed as the next one is drawn), a room
// as a box of walls, a door or a window put on the wall it is pointed at;
// a wall dragged takes the walls joined to it along, a wall's end moves with
// the ends that meet it, a door slides along its wall. Each change is one
// step to undo, and goes to everyone drawing as any change to a board does.
import type Konva from 'konva';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Ref } from 'vue';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import { ownKeys } from '@/features/boards/canvas/useShortcuts';
import type { Item, Tool } from '@/features/boards/model/items';
import type { PlanContext } from './context';
import { drawOpening } from './drawing';
import type { Follower, Snapped } from './edits';
import {
    boxWalls,
    followersOf,
    moveEnd,
    moveWalls,
    openingAt,
    pointToward,
    snapPoint,
    typedLength,
} from './edits';
import { pieceOf, ZONE } from './furniture';
import type { FenceStyle, OpeningPart, Point, Wall, WallPart } from './model';
import {
    DOOR,
    WINDOW,
    clampAt,
    isFence,
    isGap,
    isGate,
    isLine,
    isWall,
    FENCES,
    length,
    project,
    wallBox,
    wallLength,
} from './model';

type Board = ReturnType<typeof useBoard>;

export type PlanTool =
    | 'wall'
    | 'room'
    | 'door'
    | 'window'
    | 'furniture'
    | 'stair'
    | 'fence';

export const PLAN_TOOLS: PlanTool[] = [
    'wall',
    'room',
    'door',
    'window',
    'furniture',
    'stair',
    'fence',
];

export const isPlanTool = (tool: string): tool is PlanTool =>
    (PLAN_TOOLS as string[]).includes(tool);

export type WallType = 'exterior' | 'interior';

/** The name the handle on a wall's end goes by, with the wall and the end. */
export const WALL_END = 'plan-wall-end';

/** What is being drawn, for the overlay to show before it is put down. */
export type PlanPreview = {
    /** Walls drawn so far in this run, and where the next would end. */
    chain: Point[];
    cursor: Point | null;
    snap: Snapped | null;
    thickness: number;
    /** A box dragged out for a room or a stair. */
    box: { a: Point; b: Point } | null;
    /** A door or a window about to go on a wall, or a gate on a fence. */
    opening: {
        wall: WallPart;
        part: OpeningPart;
        kind: 'door' | 'window' | 'gate';
    } | null;
    /** A piece of furniture about to be put down. */
    piece: { x: number; y: number; width: number; height: number } | null;
    /** What has been typed for the next wall's length. */
    typed: string;
};

type Options = {
    board: Board;
    camera: { scale: Ref<number>; toBoard: (point: Point) => Point };
    stage: () => Konva.Stage | null | undefined;
    tool: Ref<Tool>;
    plan: PlanContext;
    /** Whether this person may change the plan. */
    editable: () => boolean;
    /** The piece of furniture the furniture tool puts down. */
    piece: Ref<string>;
    /** Whether new walls are outside walls or inside ones. */
    wallType: Ref<WallType>;
    /**
     * A room type picked to put down (#187, useRoomTypes): while one is, the
     * plan has the pointer -- its ghost follows it, a click puts it down.
     */
    rooms?: {
        armed: () => boolean;
        hover: (at: Point) => void;
        put: (at: Point) => void;
        cancel: () => void;
    } | null;
};

const blank = (): PlanPreview => ({
    chain: [],
    cursor: null,
    snap: null,
    thickness: 20,
    box: null,
    opening: null,
    piece: null,
    typed: '',
});

export function usePlanEditing({
    board,
    camera,
    stage,
    tool,
    plan,
    editable,
    piece,
    wallType,
    rooms = null,
}: Options) {
    const preview = ref<PlanPreview>(blank());

    /** A gap as drawOpening draws it: a gate as a door -- two leaves, or sliding. */
    const asDoor = (gap: Item): [OpeningPart, 'door' | 'window'] => {
        const part = gap.plan as OpeningPart;

        return gap.kind === 'gate'
            ? [
                  {
                      ...part,
                      style:
                          (part.style as string) === 'swing'
                              ? 'double'
                              : 'sliding',
                  },
                  'door',
              ]
            : [part, gap.kind as 'door' | 'window'];
    };

    const storey = () => plan.storey.value;
    /** The piece the furniture tool has, and how it goes down. */
    const chosen = () =>
        tool.value === 'furniture' ? (pieceOf(piece.value) ?? null) : null;
    /** Drawing a fence or a hedge corner to corner, as walls are. */
    const fencing = () => tool.value === 'fence';
    /** The fence the fence tool draws: a hedge, or steel mesh. */
    const fenceStyle = (): FenceStyle =>
        piece.value === 'hedge' ? 'hedge' : 'mesh';
    const walls = (): Wall[] =>
        board.items.value
            .filter(isWall)
            .filter((wall) => wall.plan.storey === storey()) as Wall[];
    // Fences, read as walls are where only their lines matter: snapping,
    // joining, a gate along one. Their own family: a fence's end dragged
    // never takes a wall's with it
    const fences = (): Wall[] =>
        board.items.value
            .filter(isFence)
            .filter((fence) => fence.plan.storey === storey()) as never;
    const familyOf = (item: Item): Wall[] =>
        isFence(item) ? fences() : walls();
    /** What a door is in: its wall; a gate's, its fence. */
    const lineOf = (gap: Item): Wall | null => {
        const line = board.byId.value.get(
            (gap.plan as { wall?: string } | undefined)?.wall ?? '',
        );

        return line && isLine(line) ? (line as never) : null;
    };
    /** What a drawing snaps to: a fence to walls and fences, a wall to walls. */
    const snapTo = (): Wall[] =>
        fencing() ? [...walls(), ...fences()] : walls();
    // How near counts, the same few pixels at any zoom
    const reach = () => 12 / camera.scale.value;
    const thickness = () =>
        fencing()
            ? FENCES[fenceStyle()].thickness
            : wallType.value === 'exterior'
              ? plan.settings.value.exterior
              : plan.settings.value.interior;

    const pointer = (): Point | null => {
        const at = stage()?.getPointerPosition();

        return at ? camera.toBoard(at) : null;
    };

    // ------------------------------------------------------------ Boxes
    /**
     * An item's box kept to its drawing: a wall's round its centre line, a
     * door's round its leaf and swing. The board picks, frames and fits by
     * these boxes; the plan draws from the parts.
     */
    const fit = (item: Item) => {
        let box: {
            x: number;
            y: number;
            width: number;
            height: number;
        } | null = null;

        if (isLine(item)) {
            box = wallBox(item.plan);
        } else if (isGap(item)) {
            const wall = lineOf(item);

            if (wall) {
                box = drawOpening(wall.plan, ...asDoor(item)).box;
            }
        }

        if (
            box &&
            (Math.abs(box.x - item.x) > 0.01 ||
                Math.abs(box.y - item.y) > 0.01 ||
                Math.abs(box.width - item.width) > 0.01 ||
                Math.abs(box.height - item.height) > 0.01)
        ) {
            Object.assign(item, box);
        }
    };

    /** The doors and windows on these walls, kept on them and their boxes fitted. */
    const fitOpenings = (wallIds: Set<string>) => {
        for (const item of board.items.value) {
            if (isGap(item) && wallIds.has(item.plan.wall)) {
                const wall = lineOf(item);

                if (wall) {
                    const at = clampAt(
                        wall.plan,
                        item.plan.width,
                        item.plan.at,
                    );

                    if (Math.abs(at - item.plan.at) > 0.01) {
                        item.plan = { ...item.plan, at };
                    }
                }

                fit(item);
            }
        }
    };

    /** New walls' parts put on their items, with their boxes and doors. */
    const putWalls = (changed: Map<string, WallPart>) => {
        for (const [id, part] of changed) {
            const item = board.byId.value.get(id);

            if (item) {
                item.plan = part;
                fit(item);
            }
        }

        fitOpenings(new Set(changed.keys()));
    };

    // ------------------------------------------------------------- Making
    const addWall = (a: Point, b: Point, width = thickness()): Item | null => {
        if (length(a, b) < 5) {
            return null;
        }

        const item = board.makeItem('wall', 0, 0);
        item.plan = {
            storey: storey(),
            a: { ...a },
            b: { ...b },
            thickness: width,
            ...(wallType.value === 'exterior' ? { exterior: true } : {}),
        };
        fit(item);
        board.items.value.push(item);

        return item;
    };

    /** A piece put down whole: its middle where it was dropped, or a box it fills. */
    const addPiece = (
        id: string,
        at: Point,
        box?: { a: Point; b: Point },
    ): Item | null => {
        const one = pieceOf(id);

        if (!one) {
            return null;
        }

        const item = board.makeItem('furniture', 0, 0);
        item.width = box ? Math.round(Math.abs(box.a.x - box.b.x)) : one.width;
        item.height = box ? Math.round(Math.abs(box.a.y - box.b.y)) : one.depth;
        item.x = box
            ? Math.round(Math.min(box.a.x, box.b.x))
            : Math.round(at.x - one.width / 2);
        item.y = box
            ? Math.round(Math.min(box.a.y, box.b.y))
            : Math.round(at.y - one.depth / 2);
        item.plan = {
            storey: storey(),
            piece: one.id,
            height: one.height,
            ...(one.lift ? { lift: one.lift } : {}),
        };

        if (id === ZONE) {
            item.text = 'Zone';
        }

        board.items.value.push(item);

        return item;
    };

    /** A fence from a to b, in the style the fence tool has. */
    const addFence = (a: Point, b: Point): Item | null => {
        if (length(a, b) < 5) {
            return null;
        }

        const style = fenceStyle();
        const item = board.makeItem('fence', 0, 0);
        item.plan = {
            storey: storey(),
            a: { ...a },
            b: { ...b },
            thickness: FENCES[style].thickness,
            ...(style === 'mesh' ? {} : { style }),
        };
        fit(item);
        board.items.value.push(item);

        return item;
    };

    /**
     * A gate from the catalogue on the fence nearest a point -- as a door
     * goes on a wall -- or null where no fence is near.
     */
    const gateAt = (id: string, at: Point, near: number) => {
        const one = pieceOf(id);
        const found = one ? openingAt(at, fences(), near) : null;

        if (!one || !found) {
            return null;
        }

        const total = wallLength(found.wall.plan);
        const width = Math.min(one.width, Math.max(100, total - 20));

        return {
            wall: found.wall.plan,
            kind: 'gate' as const,
            part: {
                storey: storey(),
                wall: found.wall.id,
                at: clampAt(
                    found.wall.plan,
                    width,
                    Math.round(found.at / 5) * 5,
                ),
                width,
                height: one.height,
                sill: 0,
                style: (id === 'swing-gate'
                    ? 'swing'
                    : 'sliding') as OpeningPart['style'],
                hinge: found.hinge,
                side: found.side,
            },
        };
    };

    const addGate = (ghost: NonNullable<ReturnType<typeof gateAt>>) => {
        const item = board.makeItem('gate', 0, 0);
        item.plan = { ...ghost.part };
        board.items.value.push(item);
        fit(item);

        return item;
    };

    /** A piece from the catalogue dropped on the plan at a point. */
    const dropPiece = (id: string, at: Point) => {
        if (!editable()) {
            return;
        }

        board.commit();
        // A gate let go over a fence goes into it; anywhere else it stands free
        const ghost = pieceOf(id)?.draw === 'gate' ? gateAt(id, at, 120) : null;
        const item = ghost ? addGate(ghost) : addPiece(id, at);

        if (item) {
            board.select([item.id]);
        }
    };

    const addRoomLabel = (middle: Point, name = 'Room') => {
        const item = board.makeItem('room', 0, 0);
        item.x = middle.x - item.width / 2;
        item.y = middle.y - item.height / 2;
        item.text = name;
        item.plan = { storey: storey(), floor: 'tile', use: 'other' };
        board.items.value.push(item);

        return item;
    };

    // ------------------------------------------------- Drawing walls on
    let drawing = false;

    const finishChain = () => {
        drawing = false;
        preview.value = { ...blank(), thickness: thickness() };
    };

    const placeCorner = (at: Point) => {
        const chain = preview.value.chain;
        const last = chain[chain.length - 1];

        if (!last) {
            drawing = true;
            preview.value = {
                ...preview.value,
                chain: [at],
                thickness: thickness(),
                typed: '',
            };

            return;
        }

        // A second click where the last corner is: done
        if (length(last, at) < 2) {
            finishChain();

            return;
        }

        // Each wall its own step to undo
        board.commit();

        if (fencing()) {
            addFence(last, at);
        } else {
            addWall(last, at);
        }

        // Back at the first corner: the walls close a room, and that is that
        if (chain.length > 1 && length(chain[0], at) <= 2) {
            finishChain();

            return;
        }

        preview.value = { ...preview.value, chain: [...chain, at], typed: '' };
    };

    // ------------------------------------------------------- Dragging
    type Drag =
        | {
              kind: 'walls';
              from: Point;
              start: Map<string, WallPart>;
              moving: Set<string>;
              followers: Follower[];
              items: Map<string, Point>;
          }
        | { kind: 'end'; wall: string; end: 'a' | 'b' }
        | { kind: 'opening'; id: string }
        | { kind: 'box'; from: Point; what: 'room' | 'stair' | 'piece' };

    let drag: Drag | null = null;
    let moved = false;

    /** The plan's own item a press landed on, if any: a wall, a door, a window. */
    const pressedPiece = (
        event: Konva.KonvaEventObject<PointerEvent>,
    ): Item | null => {
        const id = event.target
            .findAncestor(
                (node: Konva.Node) => board.byId.value.has(node.id()),
                true,
            )
            ?.id();
        const item = id ? board.byId.value.get(id) : null;

        return item && (isLine(item) || isGap(item)) && !item.locked
            ? item
            : null;
    };

    /** Whether the pointer is the plan's for this press. */
    const takes = (event: Konva.KonvaEventObject<PointerEvent>): boolean => {
        if (!editable()) {
            return false;
        }

        if (isPlanTool(tool.value) || rooms?.armed()) {
            return true;
        }

        return (
            tool.value === 'select' &&
            ((event.target as Konva.Node).name() === WALL_END ||
                pressedPiece(event) !== null)
        );
    };

    /** While drawing a run of walls, the plan keeps the pointer between presses. */
    const active = () =>
        isPlanTool(tool.value) || drag !== null || !!rooms?.armed();

    const down = (event: Konva.KonvaEventObject<PointerEvent>) => {
        const at = pointer();

        if (!at) {
            return;
        }

        moved = false;
        const free = event.evt.altKey;

        // A room type picked: put down where clicked
        if (rooms?.armed()) {
            rooms.put(at);

            return;
        }

        switch (tool.value) {
            case 'fence':
            case 'wall': {
                const chain = preview.value.chain;
                const snapped = snapPoint(at, snapTo(), {
                    reach: reach(),
                    from: chain[chain.length - 1] ?? null,
                    free,
                });
                placeCorner(snapped.point);

                return;
            }
            case 'room':
            case 'stair': {
                const snapped = snapPoint(at, walls(), {
                    reach: reach(),
                    free,
                });
                drag = { kind: 'box', from: snapped.point, what: tool.value };
                preview.value = {
                    ...blank(),
                    box: { a: snapped.point, b: snapped.point },
                };

                return;
            }
            case 'door':
            case 'window': {
                const ghost = preview.value.opening;

                if (ghost) {
                    board.commit();
                    const item = board.makeItem(tool.value, 0, 0);
                    item.plan = { ...ghost.part };
                    board.items.value.push(item);
                    fit(item);
                    board.select([item.id]);
                }

                return;
            }
            case 'furniture': {
                const one = chosen();

                if (!one) {
                    return;
                }

                // A gate: into the fence it is over, as a door into a wall
                if (one.draw === 'gate') {
                    const ghost = gateAt(one.id, at, Math.max(reach(), 60));

                    // Picked, and the tool kept, as the door tool keeps
                    // its own: the click that follows is the tool's, not a
                    // pick of the fence under it
                    if (ghost) {
                        board.commit();
                        board.select([addGate(ghost).id]);
                    }

                    return;
                }

                // Paving, a parking lot, a zone: dragged out to its size
                if (one.draw === 'area') {
                    const snapped = snapPoint(at, walls(), {
                        reach: reach(),
                        free,
                    });
                    drag = { kind: 'box', from: snapped.point, what: 'piece' };
                    preview.value = {
                        ...blank(),
                        box: { a: snapped.point, b: snapped.point },
                    };

                    return;
                }

                board.commit();
                const item = addPiece(one.id, at);

                if (item) {
                    board.select([item.id]);
                }

                tool.value = 'select';

                return;
            }
        }

        // With Select: a wall's end, a wall, or a door pressed
        if ((event.target as Konva.Node).name() === WALL_END) {
            const id = (event.target as Konva.Node).getAttr('wall') as string;
            const end = (event.target as Konva.Node).getAttr('end') as
                | 'a'
                | 'b';
            drag = { kind: 'end', wall: id, end };

            return;
        }

        const pressed = pressedPiece(event);

        if (!pressed) {
            return;
        }

        if (event.evt.shiftKey) {
            board.toggleInSelection(pressed.id);
        } else if (!board.selection.value.includes(pressed.id)) {
            board.select([pressed.id]);
        }

        if (isGap(pressed)) {
            drag = { kind: 'opening', id: pressed.id };

            return;
        }

        // The walls picked move together, and anything else picked with them;
        // fences with fences, their joined ones following
        const all = familyOf(pressed);
        const family = new Set(all.map((one) => one.id));
        const moving = new Set(
            board.selected.value
                .filter((item) => family.has(item.id))
                .map((item) => item.id),
        );
        moving.add(pressed.id);
        drag = {
            kind: 'walls',
            from: at,
            start: new Map(all.map((wall) => [wall.id, wall.plan])),
            moving,
            followers: followersOf(all, moving),
            items: new Map(
                board.selected.value
                    .filter(
                        (item) => !isLine(item) && !isGap(item) && !item.locked,
                    )
                    .map((item) => [item.id, { x: item.x, y: item.y }]),
            ),
        };
    };

    const move = (event?: Konva.KonvaEventObject<PointerEvent>) => {
        const at = pointer();

        if (!at) {
            return;
        }

        // A room type picked: its ghost follows the pointer
        if (rooms?.armed()) {
            rooms.hover(at);

            return;
        }

        const free = !!event?.evt.altKey;

        // The step to undo is taken as a drag starts to change something: a
        // press that only picked a wall leaves none
        if (drag && drag.kind !== 'box' && !moved) {
            board.commit();
        }

        if (drag?.kind === 'walls') {
            moved = true;
            // Moved to the grid, not to wherever the pointer is
            const dx = Math.round((at.x - drag.from.x) / 5) * 5;
            const dy = Math.round((at.y - drag.from.y) / 5) * 5;
            putWalls(
                moveWalls(drag.start, drag.moving, drag.followers, dx, dy),
            );

            for (const [id, start] of drag.items) {
                const item = board.byId.value.get(id);

                if (item) {
                    item.x = start.x + dx;
                    item.y = start.y + dy;
                }
            }

            return;
        }

        if (drag?.kind === 'end') {
            moved = true;
            const { wall: id, end } = drag;
            const dragged = board.byId.value.get(id);
            const all = dragged ? familyOf(dragged) : walls();
            const wall = all.find((one) => one.id === id);

            if (!wall) {
                return;
            }

            const other = wall.plan[end === 'a' ? 'b' : 'a'];
            // Its own wall and those joined at the end don't catch it
            const joined = new Set(
                all
                    .filter(
                        (one) =>
                            length(one.plan.a, wall.plan[end]) <= 1 ||
                            length(one.plan.b, wall.plan[end]) <= 1,
                    )
                    .map((one) => one.id),
            );
            const snapped = snapPoint(at, all, {
                reach: reach(),
                from: other,
                except: joined,
                free,
            });
            preview.value = { ...preview.value, snap: snapped };
            putWalls(moveEnd(all, wall.id, end, snapped.point));

            return;
        }

        if (drag?.kind === 'opening') {
            moved = true;
            const item = board.byId.value.get(drag.id);

            if (!item || !isGap(item)) {
                return;
            }

            // Along its wall, or onto another one it is taken to; a gate
            // along its fence, or onto another fence
            const found = openingAt(
                at,
                isGate(item) ? fences() : walls(),
                Math.max(reach(), 40),
            );

            if (found) {
                const at2 = clampAt(
                    found.wall.plan,
                    item.plan.width,
                    Math.round(found.at),
                );
                item.plan = { ...item.plan, wall: found.wall.id, at: at2 };
                fit(item);
            }

            return;
        }

        if (drag?.kind === 'box') {
            const snapped = snapPoint(at, walls(), { reach: reach(), free });
            preview.value = {
                ...preview.value,
                box: { a: drag.from, b: snapped.point },
                snap: snapped,
            };

            return;
        }

        // Hovering with a tool: show where it would go
        switch (tool.value) {
            case 'fence':
            case 'wall': {
                const chain = preview.value.chain;
                const snapped = snapPoint(at, snapTo(), {
                    reach: reach(),
                    from: chain[chain.length - 1] ?? null,
                    free,
                });
                preview.value = {
                    ...preview.value,
                    cursor: snapped.point,
                    snap: snapped,
                    thickness: thickness(),
                };
                break;
            }
            case 'room':
            case 'stair': {
                const snapped = snapPoint(at, walls(), {
                    reach: reach(),
                    free,
                });
                preview.value = {
                    ...blank(),
                    cursor: snapped.point,
                    snap: snapped,
                };
                break;
            }
            case 'door':
            case 'window': {
                const kind = tool.value;
                const found = openingAt(at, walls(), Math.max(reach(), 30));
                const size = kind === 'door' ? DOOR : WINDOW;

                preview.value = {
                    ...blank(),
                    opening: found
                        ? {
                              wall: found.wall.plan,
                              kind,
                              part: {
                                  storey: storey(),
                                  wall: found.wall.id,
                                  at: clampAt(
                                      found.wall.plan,
                                      size.width,
                                      Math.round(found.at / 5) * 5,
                                  ),
                                  width: Math.min(
                                      size.width,
                                      Math.max(
                                          30,
                                          wallLength(found.wall.plan) - 20,
                                      ),
                                  ),
                                  height: size.height,
                                  sill: size.sill,
                                  style: kind === 'door' ? 'single' : 'sliding',
                                  hinge: found.hinge,
                                  side: found.side,
                              },
                          }
                        : null,
                };
                break;
            }
            case 'furniture': {
                const one = chosen();

                if (one?.draw === 'gate') {
                    preview.value = {
                        ...blank(),
                        opening: gateAt(one.id, at, Math.max(reach(), 60)),
                    };
                    break;
                }

                if (one?.draw === 'area') {
                    const snapped = snapPoint(at, walls(), {
                        reach: reach(),
                        free,
                    });
                    preview.value = {
                        ...blank(),
                        cursor: snapped.point,
                        snap: snapped,
                    };
                    break;
                }

                preview.value = {
                    ...blank(),
                    piece: one
                        ? {
                              x: at.x - one.width / 2,
                              y: at.y - one.depth / 2,
                              width: one.width,
                              height: one.depth,
                          }
                        : null,
                };
                break;
            }
        }
    };

    const up = () => {
        const done = drag;
        drag = null;

        if (done?.kind === 'box') {
            const box = preview.value.box;
            preview.value = blank();

            if (
                !box ||
                Math.abs(box.a.x - box.b.x) < 30 ||
                Math.abs(box.a.y - box.b.y) < 30
            ) {
                // A click with an area's piece puts it down at its usual size
                if (done.what === 'piece' && box) {
                    board.commit();
                    const item = addPiece(piece.value, box.a);

                    if (item) {
                        board.select([item.id]);
                    }

                    tool.value = 'select';
                }

                // A click with the stair tool puts down a usual flight
                if (done.what === 'stair' && box) {
                    makeStair(
                        { x: box.a.x - 187, y: box.a.y - 45 },
                        { x: box.a.x + 188, y: box.a.y + 45 },
                    );
                }

                return;
            }

            if (done.what === 'piece') {
                board.commit();
                const item = addPiece(piece.value, box.a, box);

                if (item) {
                    board.select([item.id]);
                }

                tool.value = 'select';

                return;
            }

            if (done.what === 'room') {
                board.commit();
                for (const [a, b] of boxWalls(box.a, box.b, walls())) {
                    addWall(a, b);
                }

                addRoomLabel({
                    x: (box.a.x + box.b.x) / 2,
                    y: (box.a.y + box.b.y) / 2,
                });
            } else {
                makeStair(box.a, box.b);
            }

            return;
        }

        if (done?.kind === 'end') {
            preview.value = { ...preview.value, snap: null };
        }
    };

    const makeStair = (a: Point, b: Point) => {
        board.commit();
        const item = board.makeItem('stair', 0, 0);
        item.x = Math.min(a.x, b.x);
        item.y = Math.min(a.y, b.y);
        item.width = Math.abs(a.x - b.x);
        item.height = Math.abs(a.y - b.y);
        // The storey it climbs to: the next one up, if there is one
        const storeys = [...plan.settings.value.storeys].sort(
            (m, n) => m.elevation - n.elevation,
        );
        const here = storeys.findIndex((one) => one.id === storey());
        const above = storeys[here + 1];
        item.plan = { storey: storey(), ...(above ? { to: above.id } : {}) };
        board.items.value.push(item);
        board.select([item.id]);
        tool.value = 'select';
    };

    // ------------------------------------------------------------ Keys
    /**
     * While a run of walls is being drawn: a number typed is the next wall's
     * length, Enter puts it down (or, with nothing typed, ends the run),
     * Escape ends the run, Backspace takes back a figure.
     */
    const onKey = (event: KeyboardEvent) => {
        // A room type picked: Escape puts it away
        if (rooms?.armed() && event.key === 'Escape' && !ownKeys(event)) {
            rooms.cancel();
            event.preventDefault();
            event.stopPropagation();

            return;
        }

        if (
            (tool.value !== 'wall' && !fencing()) ||
            !drawing ||
            ownKeys(event)
        ) {
            return;
        }

        const target = event.target as HTMLElement | null;

        if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
            return;
        }

        const typed = preview.value.typed;

        if (
            /^[0-9.,]$/.test(event.key) ||
            (typed && /^[cm]$/i.test(event.key))
        ) {
            preview.value = { ...preview.value, typed: typed + event.key };
        } else if (event.key === 'Backspace' && typed) {
            preview.value = { ...preview.value, typed: typed.slice(0, -1) };
        } else if (event.key === 'Enter') {
            const distance = typedLength(typed);
            const chain = preview.value.chain;
            const last = chain[chain.length - 1];
            const toward = preview.value.cursor;

            if (distance && last && toward && length(last, toward) > 0.5) {
                placeCorner(pointToward(last, toward, distance));
            } else {
                finishChain();
            }
        } else if (event.key === 'Escape') {
            finishChain();
        } else {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
    };

    onMounted(() => window.addEventListener('keydown', onKey, true));
    onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));

    /** Another tool chosen: whatever was being drawn is left. */
    const reset = () => {
        drag = null;
        drawing = false;
        preview.value = { ...blank(), thickness: thickness() };
    };

    // --------------------------------------------------------- Handles
    /** The ends of the walls picked, to be dragged. */
    const handles = computed(() =>
        board.selected.value
            .filter(isLine)
            .filter((wall) => wall.plan.storey === storey())
            .flatMap((wall) =>
                (['a', 'b'] as const).map((end) => ({
                    wall: wall.id,
                    end,
                    at: wall.plan[end],
                })),
            ),
    );

    /** Lengths to show: each wall picked, along it. */
    const lengths = computed(() =>
        board.selected.value
            .filter(isLine)
            .filter((wall) => wall.plan.storey === storey())
            .map((wall) => ({ id: wall.id, wall: wall.plan })),
    );

    /** Keep every plan piece's box to its drawing: once, when the board opens. */
    const fitAll = () => {
        for (const item of board.items.value) {
            if (isLine(item) || isGap(item)) {
                fit(item);
            }
        }
    };

    /** How far along its wall the middle of a door is, from a point. */
    const alongWall = (wall: WallPart, point: Point) => project(wall, point).at;

    return {
        preview,
        handles,
        lengths,
        takes,
        active,
        down,
        move,
        up,
        reset,
        fit,
        fitAll,
        putWalls,
        alongWall,
        dropPiece,
    };
}

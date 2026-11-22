import { useMediaQuery } from '@vueuse/core';
import type Konva from 'konva';
import type { Ref, WritableComputedRef } from 'vue';
import { computed, onMounted, ref, watch } from 'vue';
import type { Item, Tool } from '../model/items';
import type { useBoard } from './useBoard';
import type { useCamera } from './useCamera';
import { planOrder, providePlan } from '@/features/floorplans/context';
import {
    isZone,
    pieceOf,
    PLAN_PIECE,
    PLAN_WALKER,
} from '@/features/floorplans/furniture';
import { inRoom } from '@/features/floorplans/geometry';
import type { PlanItem, PlanSettings } from '@/features/floorplans/model';
import {
    builtBy,
    isPlanKind,
    isWall,
    phaseOf,
    settingsOf,
    storeyOf,
} from '@/features/floorplans/model';
import { usePlanEditing } from '@/features/floorplans/usePlanEditing';
import type { WallType } from '@/features/floorplans/usePlanEditing';
import { provideRoomTypes } from '@/features/floorplans/useRoomTypes';
import type { Where } from '@/features/houses/useHouseStage';

type FloorPlan = {
    board: ReturnType<typeof useBoard>;
    camera: ReturnType<typeof useCamera>;
    stage: () => Konva.Stage | undefined;
    tool: Ref<Tool>;
    /** The plan's settings: none on any other board. */
    settings: () => Partial<PlanSettings> | null;
    /** Whether this person may change it. */
    editable: () => boolean;
    /** The board's ref, for the room types offered on it. */
    boardRef: () => string | null;
    /** Whether the board is a project's, whose people share room types. */
    forProject: () => boolean;
    /** The resize handles, put away while a part of the board is pictured. */
    transformer: () => Konva.Transformer | undefined;
    /** The canvas, for where something was dropped on it. */
    canvas: () => HTMLElement | null;
    /** What is drawn, in paint order, for what a click lands on. */
    painted: () => Item[];
    width: Ref<number>;
    panelOpen: WritableComputedRef<boolean>;
    layersOpen: WritableComputedRef<boolean>;
    uncovered: () => { left: number; right: number; bottom: number };
    fitAll: () => void;
    /** A floor plan's settings changed: its storeys. */
    changeSettings: (changes: Partial<PlanSettings>) => void;
    /** The house in 3D beside the plan, shown or put away. */
    showHouse: (shown: boolean) => void;
};

/**
 * A house drawn to scale (#140), wired into the board editor (BoardCanvas):
 * the storey drawn on and the phase looked at, what every piece of the plan
 * hears (features/floorplans), the plan's own drawing tools, its room types,
 * a click on a room's floor, the walker and the house in 3D beside it. On any
 * other board `context` is null and none of it does anything.
 */
export function useFloorPlan({
    board,
    camera,
    stage,
    tool,
    settings,
    editable,
    boardRef,
    forProject,
    transformer,
    canvas,
    painted,
    width,
    panelOpen,
    layersOpen,
    uncovered,
    fitAll,
    changeSettings,
    showHouse,
}: FloorPlan) {
    // The storey drawn on, and what every piece of the plan hears -- the
    // walls' outlines, the rooms they close -- worked out once for the board
    const storey = ref(settingsOf(settings()).storeys[0].id);
    // A plan built in phases, seen as it stands after one: later ones left out
    const phase = ref<number | null>(null);
    const phases = computed(() =>
        settings()
            ? Math.max(1, ...board.items.value.map((item) => phaseOf(item)))
            : 1,
    );
    const context = settings()
        ? providePlan(
              () => builtBy(board.items.value, phase.value),
              settings,
              storey,
          )
        : null;
    // Another storey drawn: what was picked on the one left is let go of --
    // its handles would hang over pieces that are not there
    watch(storey, (now) => {
        const kept = board.selected.value.filter((item) => {
            const on = storeyOf(item as PlanItem);

            return on === null || on === now;
        });

        if (kept.length !== board.selected.value.length) {
            board.select(kept.map((item) => item.id));
        }
    });
    const wallType = ref<WallType>('exterior');
    const piece = ref('sofa-3');
    const dimensions = ref(true);
    const house = ref(false);
    // A phone's screen: the house in 3D goes over the plan rather than beside
    // it. Read from the window, not the canvas, which the 3D beside it narrows
    const phone = useMediaQuery('(max-width: 767px)');
    // Walking through the house in 3D: where, shown on the plan as it goes
    const walker = ref<Where | null>(null);

    const onWalk = (where: Where | null) => {
        walker.value = where;

        // Up or down the stairs, the plan follows to the storey walked on
        if (where && where.storey !== storey.value) {
            storey.value = where.storey;
        }
    };

    // A room picked on the plan: walking starts in it
    const walkStart = computed(() => {
        const room = board.selected.value.find((item) => item.kind === 'room');

        return room
            ? { x: room.x + room.width / 2, y: room.y + room.height / 2 }
            : null;
    });

    /** On a floor plan, only what is on the storey drawn can be picked: the others are not shown. */
    const pickable = (item: Item) => {
        const on = context ? storeyOf(item as PlanItem) : null;

        return on === null || on === storey.value;
    };

    /** What was picked when the pointer last went down on the board. */
    let selectionAtPress: string[] = [];

    /** The pointer went down on the board: what was picked then, for a click on the floor. */
    const pressed = () => {
        selectionAtPress = [...board.selection.value];
    };

    /**
     * The piece of furniture or the stair standing at a point on the storey
     * drawn, as turned as it is: the smallest of them, which is drawn on top.
     */
    function pieceUnder(point: { x: number; y: number }): Item | null {
        return (
            painted()
                .filter((item) => {
                    if (
                        (item.kind !== 'furniture' && item.kind !== 'stair') ||
                        isZone(item) ||
                        item.hidden ||
                        item.locked
                    ) {
                        return false;
                    }

                    // The point in the piece's own frame: it turns about its top left
                    const turn = (-(item.rotation ?? 0) * Math.PI) / 180;
                    const dx = point.x - item.x;
                    const dy = point.y - item.y;
                    const x = dx * Math.cos(turn) - dy * Math.sin(turn);
                    const y = dx * Math.sin(turn) + dy * Math.cos(turn);

                    return (
                        x >= 0 && x <= item.width && y >= 0 && y <= item.height
                    );
                })
                .sort((a, b) => a.width * a.height - b.width * b.height)[0] ??
            null
        );
    }

    /**
     * A floor plan's floor clicked, with nothing on it there: the room it is
     * in is picked -- not only by its name -- or, out of the rooms, the zone.
     */
    function pickFloor(event: Konva.KonvaEventObject<MouseEvent>): boolean {
        const node = stage();

        // The walker picked up: this tap is where it goes
        if (context && walkerHeld.value) {
            const at = node?.getPointerPosition();

            if (at) {
                walkFromHere(camera.toBoard(at));

                return true;
            }
        }

        // What the click landed on: the floor itself, or something lying
        // over it that is only an area -- a zone, a picture traced over --
        // which a click goes through to the room under it (#188)
        const under =
            event.target === node
                ? null
                : (board.byId.value.get(
                      event.target
                          .findAncestor(
                              (one: Konva.Node) =>
                                  board.byId.value.has(one.id()),
                              true,
                          )
                          ?.id() ?? '',
                  ) ?? null);
        const through =
            event.target === node ||
            (!!under && (isZone(under) || under.kind === 'image'));
        const at = node?.getPointerPosition();
        const point = at ? camera.toBoard(at) : null;

        // A picked room's name clicked (not dragged) over a piece standing
        // there: the piece is what was meant -- its name only takes the
        // pointer while the room is picked, to be dragged
        if (context && tool.value === 'select' && under?.kind === 'room') {
            const piece = point ? pieceUnder(point) : null;

            if (!piece) {
                return false;
            }

            if (event.evt.shiftKey) {
                board.toggleInSelection(piece.id);
            } else {
                board.select([piece.id]);
            }

            return true;
        }

        if (!context || tool.value !== 'select' || !through || !point) {
            return false;
        }

        const room = context.shape.value.rooms
            .filter((one) => one.room && inRoom(point, one))
            .sort((a, b) => a.area - b.area)[0]?.room;

        // The room already picked: a second click goes on to what lies over
        // its floor there -- the zone or the picture -- picked as any item is
        // when it was clicked itself, else (a zone taking clicks only on its
        // edge) the smallest zone round the point
        // (as it was when the pointer went down: a press on the floor lets go
        // of the pick, to start a marquee)
        const roomPicked =
            !!room &&
            selectionAtPress.length === 1 &&
            selectionAtPress[0] === room.id;

        if (under && (!room || roomPicked)) {
            return false;
        }

        const inBox = (item: Item) =>
            point.x >= item.x &&
            point.x <= item.x + item.width &&
            point.y >= item.y &&
            point.y <= item.y + item.height;
        // A name in walls that don't close a room yet: picked by its own box
        const loose = room
            ? null
            : painted().find(
                  (item) => item.kind === 'room' && !item.hidden && inBox(item),
              );
        const zone =
            (room && !roomPicked) || loose
                ? null
                : painted()
                      .filter(
                          (item) => isZone(item) && !item.hidden && inBox(item),
                      )
                      .sort(
                          (a, b) => a.width * a.height - b.width * b.height,
                      )[0];
        // The board's own item, which knows whether it is locked
        const picked = board.byId.value.get(
            (roomPicked ? zone?.id : null) ??
                room?.id ??
                loose?.id ??
                zone?.id ??
                '',
        );

        if (!picked || picked.locked || picked.hidden) {
            return false;
        }

        if (event.evt.shiftKey) {
            board.toggleInSelection(picked.id);
        } else {
            board.select([picked.id]);
        }

        // ...and its panel opened, put away or not, to change it there
        panelOpen.value = true;

        return true;
    }

    // A floor plan's room types (#187): rooms kept to put on any plan, put
    // down following their type or as copies; and walls lying on each other
    // merged
    const roomTypes = context
        ? provideRoomTypes({
              board,
              plan: context,
              boardRef,
              editable,
              fit: (item) => edit?.fit(item),
              picture: pictureOfBox,
              reach: () => 12 / camera.scale.value,
              forProject,
          })
        : null;

    /** A part of the board as a small picture, as it is drawn now: a room type's card. */
    function pictureOfBox(box: {
        x: number;
        y: number;
        width: number;
        height: number;
    }) {
        const node = stage();

        if (!node) {
            return null;
        }

        const scale = camera.scale.value;
        const at = camera.position.value;
        const handles = transformer();
        const shown = handles?.visible();

        try {
            handles?.visible(false);

            return node.toDataURL({
                x: box.x * scale + at.x,
                y: box.y * scale + at.y,
                width: box.width * scale,
                height: box.height * scale,
                pixelRatio: Math.min(2, 200 / Math.max(1, box.width * scale)),
                mimeType: 'image/png',
            });
        } catch {
            // A picture from elsewhere that taints the canvas: kept without one
            return null;
        } finally {
            handles?.visible(shown ?? true);
        }
    }

    // A floor plan drawn on: its walls drawn corner to corner, a room as a
    // box, a door put on a wall, a wall dragged with what is joined to it
    const edit = context
        ? usePlanEditing({
              board,
              camera,
              stage,
              tool,
              plan: context,
              editable,
              piece,
              wallType,
              rooms: roomTypes
                  ? {
                        armed: () => !!roomTypes.armed.value,
                        hover: roomTypes.hover,
                        put: roomTypes.put,
                        cancel: roomTypes.disarm,
                    }
                  : null,
          })
        : null;

    watch([tool, piece], () => edit?.reset());

    // A room type picked puts the plan's other tools away, and another tool
    // picked puts the room type away
    watch(
        () => roomTypes?.armed.value,
        (armed) => {
            if (armed && tool.value !== 'select') {
                tool.value = 'select';
            }
        },
    );
    watch(tool, (now) => {
        if (now !== 'select') {
            roomTypes?.disarm();
        }
    });
    onMounted(() => {
        if (roomTypes && editable()) {
            void roomTypes.load();
        }
    });

    // A floor plan's tools, along the top between the panels: their names
    // beside them with room to spare, under them when the panels leave less
    const bar = computed(() => {
        const open = uncovered();
        const room = Math.max(240, width.value - open.left - open.right - 32);

        return {
            room,
            centre: open.left + (width.value - open.left - open.right) / 2,
            stacked: room < 980,
        };
    });

    // Down a floor plan's left: the things to put in, picked first, or its layers
    const side = ref<'things' | 'rooms' | 'layers'>(
        editable() ? 'things' : 'layers',
    );
    // The Rooms tab left: a room type picked there is put away
    watch(side, (tab) => {
        if (tab !== 'rooms') {
            roomTypes?.disarm();
        }
    });

    const toggleLibrary = () => {
        if (layersOpen.value && side.value === 'things') {
            layersOpen.value = false;

            return;
        }

        side.value = 'things';
        layersOpen.value = true;
    };

    /** A thing picked from the catalogue: the plan puts it down where clicked next. */
    const choosePiece = (id: string) => {
        if (
            (tool.value === 'furniture' || tool.value === 'fence') &&
            piece.value === id
        ) {
            tool.value = 'select';

            return;
        }

        piece.value = id;
        // A fence or a hedge is drawn corner to corner with the fence tool
        tool.value = pieceOf(id)?.draw === 'run' ? 'fence' : 'furniture';
    };

    // The walker, dropped on a floor plan (or picked up, then a tap on it):
    // the 3D opens beside the plan, walking from that spot
    const walkerHeld = ref(false);
    const walkDrop = ref<{
        x: number;
        y: number;
        storey: string;
        seq: number;
    } | null>(null);

    /** The house in 3D shown or put away, and the page told. */
    const setHouse = (shown: boolean) => {
        house.value = shown;
        showHouse(shown);
    };

    const walkFromHere = (at: { x: number; y: number }) => {
        walkerHeld.value = false;
        walkDrop.value = { ...at, storey: storey.value, seq: Date.now() };

        if (!house.value) {
            setHouse(true);
        }
    };

    /**
     * Something dropped on the board: a piece from a floor plan's catalogue
     * goes where it was let go, the walker walks from there. Whether it was
     * the plan's: anything else -- files -- is the board's.
     */
    function drop(event: DragEvent): boolean {
        const id = event.dataTransfer?.getData(PLAN_PIECE);
        const box = canvas()?.getBoundingClientRect();

        if (event.dataTransfer?.getData(PLAN_WALKER) && context && box) {
            event.preventDefault();
            walkFromHere(
                camera.toBoard({
                    x: event.clientX - box.left,
                    y: event.clientY - box.top,
                }),
            );

            return true;
        }

        if (id && edit && box) {
            event.preventDefault();
            edit.dropPiece(
                id,
                camera.toBoard({
                    x: event.clientX - box.left,
                    y: event.clientY - box.top,
                }),
            );

            return true;
        }

        return false;
    }

    // The 3D opened or put away: the plan fitted again to the room it has now
    watch(house, () => setTimeout(() => fitAll(), 60));

    // The plan's pieces' boxes kept to their drawing, once it has opened: a
    // plan made from a sample or a file has only rough ones for its doors
    onMounted(() => {
        if (edit && editable()) {
            edit.fitAll();
        }
    });

    /** What is drawn of a list: only the storey drawn on, its doors over its walls -- and only what is built by the phase looked at. */
    const shown = (list: Item[]) =>
        context ? planOrder(builtBy(list, phase.value), storey.value) : list;

    /** What the house in 3D is built of: what is built by the phase looked at. */
    const built = (list: Item[]) => builtBy(list, phase.value);

    // What is picked is all the plan's: its own section says it all
    const picked = computed(
        () =>
            !!context &&
            board.selected.value.length > 0 &&
            board.selected.value.every((item) => isPlanKind(item.kind)),
    );

    /** A room with no name given one, where its name goes, to be typed over. */
    const nameRoom = (at: { x: number; y: number }) => {
        board.commit();
        const label = board.makeItem('room', 0, 0);
        label.x = Math.round(at.x - label.width / 2);
        label.y = Math.round(at.y - label.height / 2);
        label.plan = { storey: storey.value, floor: 'tile', use: 'other' };
        board.items.value.push(label);
        board.select([label.id]);
    };

    /** A storey above the top one, with the outside walls of the one below if asked. */
    const addStorey = (copyWalls: boolean) => {
        const now = settingsOf(settings());
        const top = [...now.storeys].sort(
            (a, b) => b.elevation - a.elevation,
        )[0];
        let number = now.storeys.length;
        let id = `floor${number}`;

        while (now.storeys.some((one) => one.id === id)) {
            id = `floor${++number}`;
        }

        changeSettings({
            storeys: [
                ...now.storeys,
                {
                    id,
                    name: `Floor ${now.storeys.length + 1}`,
                    elevation: top.elevation + top.height,
                    height: top.height,
                },
            ],
        });

        if (copyWalls) {
            const below = board.items.value.filter(
                (item) =>
                    isWall(item) &&
                    item.plan.storey === top.id &&
                    !!item.plan.exterior,
            );

            if (below.length) {
                board.commit();
                board.items.value.push(
                    ...below.map((wall) => ({
                        ...wall,
                        id: board.makeItem('wall', 0, 0).id,
                        plan: { ...wall.plan, storey: id },
                    })),
                );
            }
        }

        storey.value = id;
    };

    return {
        context,
        storey,
        phase,
        phases,
        wallType,
        piece,
        dimensions,
        house,
        setHouse,
        phone,
        walker,
        onWalk,
        walkStart,
        walkerHeld,
        walkDrop,
        roomTypes,
        edit,
        bar,
        side,
        toggleLibrary,
        choosePiece,
        pickable,
        pressed,
        pickFloor,
        drop,
        shown,
        built,
        picked,
        nameRoom,
        addStorey,
    };
}

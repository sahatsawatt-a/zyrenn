<script setup lang="ts">
// What a floor plan's panel says of what is picked (#140): a wall's length,
// thickness and height; a door's or a window's size, how it opens and which
// way; a room's name, what it is and its floor, with its area; a piece of
// furniture's size; a stair's storeys and steps. Each change is one step to
// undo and goes to everyone drawing, as the plan's changes do.
import { ArrowLeftRight, ChevronLeft, FlipHorizontal2 } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import type { Item } from '@/features/boards/model/items';
import type { PlanContext } from '../context';
import { risersFor } from '../drawing';
import { isZone, pieceOf } from '../furniture';
import type {
    DoorStyle,
    FenceStyle,
    FurniturePart,
    Point,
    OpeningPart,
    RoomPart,
    RoomUse,
    StairPart,
    WallPart,
    WindowStyle,
    Finish,
} from '../model';
import {
    areaText,
    clampAt,
    isFurniture,
    fenceStyleOf,
    FENCES,
    isPlanKind,
    PHASES,
    phaseOf,
    isFence,
    isGap,
    isLine,
    isRoom,
    isStair,
    ceilingKindOf,
    isWall,
    lengthText,
    pointAlong,
    wallLength,
} from '../model';
import { wallsRound, wallsTop } from '../geometry';
import { useRoomTypes } from '../useRoomTypes';
import PlanNumber from './PlanNumber.vue';
import PlanSelect from './PlanSelect.vue';
import RoomTypePanel from './RoomTypePanel.vue';
import {
    CEILINGS,
    DOOR_STYLES,
    FENCE_STYLES,
    GATE_STYLES,
    FINISHES,
    ROOM_USES,
    WINDOW_STYLES,
} from './choices';

const props = defineProps<{
    board: ReturnType<typeof useBoard>;
    plan: PlanContext;
    /** Puts walls' new parts on them, with what is joined to them and their doors. */
    putWalls: (changed: Map<string, WallPart>) => void;
    fit: (item: Item) => void;
}>();

/** Doors with a leaf or a shutter, which take a colour. */
const LEAVED = new Set(['single', 'double', 'folding', 'roller']);

const picked = computed(() => props.board.selected.value);
const one = computed(() =>
    picked.value.length === 1 ? picked.value[0] : null,
);
// Walls -- or fences, which are drawn, joined and sized as walls are
const walls = computed(() => picked.value.filter(isLine));
const fenced = computed(
    () => walls.value.length > 0 && walls.value.every(isFence),
);

// A burst of changes to one field -- a stepper held, a number typed -- is
// one step to undo
let lastStep = { key: '', at: 0 };
const step = (key: string) => {
    const now = Date.now();

    if (key !== lastStep.key || now - lastStep.at > 1200) {
        props.board.commit();
    }

    lastStep = { key, at: now };
};

// --------------------------------------------------------------- Walls
const wallLengthOf = computed(() =>
    walls.value.length === 1
        ? Math.round(wallLength(walls.value[0].plan))
        : null,
);

/** A wall made so long: its b end moved along it, with whatever is joined there. */
const setLength = (value: number | null) => {
    const wall = walls.value[0];

    if (!wall || !value || value < 10) {
        return;
    }

    step('length');
    const b = pointAlong(wall.plan, value);
    const ends = new Map<string, WallPart>();

    const family = fenced.value
        ? props.plan.shape.value.pieces.fences
        : props.plan.shape.value.pieces.walls;

    for (const other of family) {
        for (const end of ['a', 'b'] as const) {
            if (
                other.id === wall.id
                    ? end === 'b'
                    : Math.hypot(
                          other.plan[end].x - wall.plan.b.x,
                          other.plan[end].y - wall.plan.b.y,
                      ) <= 1
            ) {
                ends.set(other.id, {
                    ...(ends.get(other.id) ?? other.plan),
                    [end]: {
                        x: Math.round(b.x * 100) / 100,
                        y: Math.round(b.y * 100) / 100,
                    },
                });
            }
        }
    }

    props.putWalls(ends);
};

const setWalls = (key: string, patch: (part: WallPart) => WallPart) => {
    step(key);
    props.putWalls(
        new Map(walls.value.map((wall) => [wall.id, patch(wall.plan)])),
    );
};

const sameOf = <T>(values: T[]): T | undefined =>
    values.every((value) => value === values[0]) ? values[0] : undefined;

// ------------------------------------------------------ Doors and windows
// ...and a gate, in its fence as a door in its wall
const opening = computed(() =>
    one.value && isGap(one.value) ? one.value : null,
);
const openingWall = computed(() => {
    const wall = opening.value
        ? props.board.byId.value.get(opening.value.plan.wall)
        : null;

    return wall && isLine(wall) ? wall : null;
});

const setOpening = (key: string, patch: Partial<OpeningPart>) => {
    const item = opening.value;

    if (!item) {
        return;
    }

    step(key);
    const next = { ...item.plan, ...patch };

    if (openingWall.value) {
        next.width = Math.min(
            next.width,
            wallLength(openingWall.value.plan) - 10,
        );
        next.at = clampAt(openingWall.value.plan, next.width, next.at);
    }

    item.plan = next;
    props.fit(item);
};

// Walls lying on each other, made one (#187): the picked ones and whatever
// lies on them
const roomTypes = useRoomTypes();
const mergeable = computed(() =>
    roomTypes?.editable() && walls.value.length && !fenced.value
        ? roomTypes.overlaps(new Set(walls.value.map((wall) => wall.id)))
        : 0,
);

// --------------------------------------------------------------- Rooms
const room = computed(() =>
    one.value && isRoom(one.value) ? one.value : null,
);
// The lowest storey stands on the ground: it has no storey below to open to
const lowest = computed(() => {
    const storeys = props.plan.settings.value.storeys;
    const bottom = Math.min(...storeys.map((one) => one.elevation));

    return (
        storeys.find((one) => one.id === room.value?.plan.storey)?.elevation ===
        bottom
    );
});
// What its ceiling is made of: as it says, or as its use and walls suggest
const ceilingKind = computed(() => {
    const item = room.value;

    if (!item) {
        return 'board';
    }

    const own =
        item.plan.ceiling !== undefined ||
        ceilingByDefault.value !== 'As the storey';

    return ceilingKindOf(item.plan, own);
});

// Where its ceiling is with none of its own: on its walls, or the storey's
const ceilingByDefault = computed(() => {
    const shape = roomShape.value;
    const storey = props.plan.settings.value.storeys.find(
        (one) => one.id === room.value?.plan.storey,
    );

    if (!shape || !storey) {
        return 'As the storey';
    }

    const top = wallsTop(
        shape.outline,
        props.plan.shape.value.pieces.walls,
        storey.height,
    );

    return top === null ? 'As the storey' : `On its walls, ${lengthText(top)}`;
});
const roomShape = computed(
    () =>
        props.plan.shape.value.rooms.find((shape) =>
            shape.labels.some((label) => label.id === room.value?.id),
        ) ?? null,
);
// ----------------------------------------------------- A room's height
// Its ceiling and the inside walls round it, together: a room boxed into a
// warehouse is as tall as its walls, its ceiling on them
const storeyOfRoom = computed(() =>
    props.plan.settings.value.storeys.find(
        (one) => one.id === room.value?.plan.storey,
    ),
);
const roundIt = computed(() =>
    roomShape.value
        ? wallsRound(
              roomShape.value,
              props.plan.shape.value.pieces.walls,
              props.plan.shape.value.rooms,
          )
        : [],
);
const roomHeight = computed(() => {
    const item = room.value;
    const shape = roomShape.value;
    const storey = storeyOfRoom.value;

    if (!item || !storey) {
        return null;
    }

    if (item.plan.ceiling !== undefined && !item.plan.open) {
        return item.plan.ceiling;
    }

    const top = shape
        ? wallsTop(
              shape.outline,
              props.plan.shape.value.pieces.walls,
              storey.height,
          )
        : null;

    return top ?? storey.height;
});

const setRoomHeight = (value: number | null) => {
    const item = room.value;
    const storey = storeyOfRoom.value;

    if (!item || !storey || !value || value < 180) {
        return;
    }

    const height = Math.min(value, storey.height);
    step('room-height');

    if (!item.plan.open) {
        item.plan = { ...item.plan, ceiling: height };
    }

    // Each wall as tall as the tallest room it stands between; up to the
    // storey's height, it is simply as tall as the storey
    const changed = new Map<string, WallPart>();

    for (const { wall, past } of roundIt.value) {
        const others = past
            .map((one) =>
                one.room && !one.room.plan.open ? one.room.plan.ceiling : null,
            )
            .filter((one): one is number => typeof one === 'number');
        const tall = Math.max(height, ...others);
        const { height: _, ...rest } = wall.plan;

        changed.set(
            wall.id,
            tall >= storey.height ? rest : { ...rest, height: tall },
        );
    }

    if (changed.size) {
        props.putWalls(changed);
    }
};

const sharedWith = computed(() =>
    roomShape.value && roomShape.value.labels.length > 1
        ? roomShape.value.labels
              .filter((label) => label.id !== room.value?.id)
              .map((label) => label.text || 'Room')
              .join(', ')
        : null,
);

/** A room's part put whole: what is left out of it is taken away. */
const putRoom = (key: string, plan: RoomPart) => {
    const item = room.value;

    if (item) {
        step(key);
        item.plan = plan;
    }
};

const setRoom = (key: string, patch: Partial<RoomPart>, text?: string) => {
    const item = room.value;

    if (!item) {
        return;
    }

    step(key);
    item.plan = { ...item.plan, ...patch };

    if (text !== undefined) {
        item.text = text;
    }
};

/** What a room is used for, picked: named so too, while it has its first name. */
const setUse = (use: RoomUse) => {
    const item = room.value;
    const before = ROOM_USES.find(
        (option) => option.value === item?.plan.use,
    )?.label;
    const named = !item?.text || item.text === 'Room' || item.text === before;
    const label = ROOM_USES.find((option) => option.value === use)?.label;
    const floor: Finish =
        use === 'bathroom' ||
        use === 'toilet' ||
        use === 'kitchen' ||
        use === 'laundry'
            ? 'tile'
            : use === 'bedroom'
              ? 'wood'
              : (item?.plan.floor ?? 'tile');

    setRoom('use', { use, floor }, named && label ? label : undefined);
};

// ----------------------------------------------------------- Furniture
const furniture = computed(() =>
    one.value && isFurniture(one.value) ? one.value : null,
);

const setFurniture = (key: string, patch: Partial<FurniturePart>) => {
    const item = furniture.value;

    if (item) {
        step(key);
        item.plan = { ...item.plan, ...patch };
    }
};

// ------------------------------------------------------------- Phases
/** What is picked put in a phase: 1, the first, said by saying nothing. */
const setPhase = (value: number | null) => {
    if (!value) {
        return;
    }

    step('phase');
    const to = Math.max(1, Math.min(PHASES, Math.round(value)));

    for (const item of picked.value) {
        const { phase: _, ...rest } = (item.plan ?? {}) as Record<
            string,
            unknown
        >;
        item.plan = (
            to > 1 ? { ...rest, phase: to } : rest
        ) as typeof item.plan;
    }
};

/** Everything standing in a zone -- walls, doors, rooms, furniture -- put in its phase. */
const zonePhase = () => {
    const zone = furniture.value;

    if (!zone) {
        return;
    }

    const to = phaseOf(zone);
    const inZone = (x: number, y: number) =>
        x >= zone.x &&
        x <= zone.x + zone.width &&
        y >= zone.y &&
        y <= zone.y + zone.height;
    step('zone-phase');

    for (const item of props.board.items.value) {
        if (
            item.id === zone.id ||
            !isPlanKind(item.kind) ||
            item.plan?.storey !== zone.plan.storey
        ) {
            continue;
        }

        const part = item.plan as { a?: Point; b?: Point };
        const middle =
            part.a && part.b
                ? { x: (part.a.x + part.b.x) / 2, y: (part.a.y + part.b.y) / 2 }
                : { x: item.x + item.width / 2, y: item.y + item.height / 2 };

        if (inZone(middle.x, middle.y)) {
            const { phase: _, ...rest } = item.plan as Record<string, unknown>;
            item.plan = (
                to > 1 ? { ...rest, phase: to } : rest
            ) as typeof item.plan;
        }
    }
};

// A zone, and pieces that say something (a sign), have words of their own
const zoned = computed(() => !!furniture.value && isZone(furniture.value));
const worded = computed(
    () =>
        zoned.value ||
        ['sign', 'wall-sign'].includes(furniture.value?.plan.piece ?? ''),
);

const setBox = (key: 'width' | 'height' | 'rotation', value: number | null) => {
    const item = one.value;

    if (!item || value === null || !Number.isFinite(value)) {
        return;
    }

    step(key);

    if (key !== 'rotation') {
        item[key] = Math.max(10, value);

        return;
    }

    // Turned about its middle, where it stays: the board turns a box about
    // its corner
    const turn = (degrees: number) => (degrees * Math.PI) / 180;
    const middle = (degrees: number) => ({
        x:
            (item.width / 2) * Math.cos(turn(degrees)) -
            (item.height / 2) * Math.sin(turn(degrees)),
        y:
            (item.width / 2) * Math.sin(turn(degrees)) +
            (item.height / 2) * Math.cos(turn(degrees)),
    });
    const before = middle(item.rotation ?? 0);
    const after = middle(value);
    item.x = Math.round((item.x + before.x - after.x) * 100) / 100;
    item.y = Math.round((item.y + before.y - after.y) * 100) / 100;
    item.rotation = value;
};

// ---------------------------------------------------------------- Stairs
const stair = computed(() =>
    one.value && isStair(one.value) ? one.value : null,
);
const stairNumbers = computed(() => {
    const item = stair.value;

    if (!item) {
        return null;
    }

    const storey = props.plan.settings.value.storeys.find(
        (one) => one.id === item.plan.storey,
    );
    const rise = storey?.height ?? 280;
    const risers = risersFor(rise, item.plan.risers);

    return {
        risers,
        riser: rise / risers,
        tread: item.width / Math.max(1, risers - 1),
    };
});

const setStair = (key: string, patch: Partial<StairPart>) => {
    const item = stair.value;

    if (item) {
        step(key);
        item.plan = { ...item.plan, ...patch } as StairPart;
    }
};

const storeyOptions = computed(() =>
    props.plan.settings.value.storeys.map((one) => ({
        value: one.id,
        label: one.name,
    })),
);
</script>

<template>
    <div
        class="inspector-section plan-panel space-y-2"
        data-test="plan-inspector"
    >
        <!-- Back to the plan's own panel: its rooms, mistakes, storeys -->
        <button
            type="button"
            class="plan-back"
            data-test="plan-back"
            @click="board.select([])"
        >
            <ChevronLeft class="size-3.5" />
            Back to the list
        </button>

        <!-- Walls -->
        <template v-if="walls.length && walls.length === picked.length">
            <p class="inspector-label">
                {{
                    fenced
                        ? walls.length === 1
                            ? 'Fence'
                            : `${walls.length} fences`
                        : walls.length === 1
                          ? 'Wall'
                          : `${walls.length} walls`
                }}
            </p>
            <PlanNumber
                v-if="wallLengthOf !== null"
                label="Length"
                unit="cm"
                :model-value="wallLengthOf"
                :min="10"
                test="plan-wall-length"
                @update:model-value="setLength"
            />
            <template v-if="fenced">
                <PlanSelect
                    label="Kind"
                    :model-value="
                        sameOf(walls.map((w) => fenceStyleOf(w.plan))) ?? ''
                    "
                    :options="FENCE_STYLES"
                    test="plan-fence-style"
                    @update:model-value="
                        (style) =>
                            setWalls('style', (part) => {
                                const { style: _, height: __, ...rest } = part;
                                const kind = style as FenceStyle;

                                return {
                                    ...rest,
                                    thickness: FENCES[kind].thickness,
                                    style: kind,
                                };
                            })
                    "
                />
                <PlanNumber
                    label="Height"
                    unit="cm"
                    :min="50"
                    :max="400"
                    :model-value="
                        sameOf(
                            walls.map(
                                (w) =>
                                    w.plan.height ??
                                    FENCES[fenceStyleOf(w.plan)].height,
                            ),
                        )
                    "
                    test="plan-fence-height"
                    @update:model-value="
                        (value) =>
                            value &&
                            setWalls('height', (part) => ({
                                ...part,
                                height: value,
                            }))
                    "
                />
                <p class="plan-note">
                    Its ends stay joined to the fences they meet: drag one and
                    they follow. Drop a gate from Things on it.
                </p>
            </template>
            <PlanNumber
                v-if="!fenced"
                label="Thick"
                unit="cm"
                :min="5"
                :max="80"
                :model-value="sameOf(walls.map((w) => w.plan.thickness))"
                test="plan-wall-thickness"
                @update:model-value="
                    (value) =>
                        value &&
                        setWalls('thickness', (part) => ({
                            ...part,
                            thickness: value,
                        }))
                "
            />
            <PlanNumber
                v-if="!fenced"
                label="Height"
                unit="cm"
                :min="50"
                :max="1000"
                nullable
                placeholder="As the storey"
                :model-value="sameOf(walls.map((w) => w.plan.height ?? null))"
                test="plan-wall-height"
                @update:model-value="
                    (value) =>
                        setWalls('height', (part) => {
                            const { height: _, ...rest } = part;

                            return value ? { ...rest, height: value } : rest;
                        })
                "
            />
            <PlanNumber
                v-if="!fenced"
                label="Columns"
                unit=""
                :min="0"
                :max="60"
                :model-value="sameOf(walls.map((w) => w.plan.piers ?? 0))"
                test="plan-wall-piers"
                @update:model-value="
                    (value) =>
                        value !== null &&
                        setWalls('piers', (part) => {
                            const { piers: _, ...rest } = part;

                            return value > 0
                                ? { ...rest, piers: Math.round(value) }
                                : rest;
                        })
                "
            />
            <p
                v-if="walls.some((w) => (w.plan.piers ?? 0) > 0)"
                class="plan-note"
            >
                Spaced evenly from end to end: hidden outside, a bump inside.
            </p>
            <label v-if="!fenced" class="plan-row">
                <span class="plan-key">Outside</span>
                <Switch
                    :model-value="walls.every((w) => !!w.plan.exterior)"
                    aria-label="An outside wall"
                    data-test="plan-wall-exterior"
                    @update:model-value="
                        (on: boolean) =>
                            setWalls('exterior', (part) => {
                                const { exterior: _, ...rest } = part;

                                return on ? { ...rest, exterior: true } : rest;
                            })
                    "
                />
            </label>
            <Button
                v-if="mergeable"
                variant="outline"
                size="sm"
                class="w-full"
                data-test="plan-merge-walls"
                @click="roomTypes?.merge(new Set(walls.map((wall) => wall.id)))"
            >
                Merge with the walls lying on
                {{ walls.length === 1 ? 'it' : 'them' }} ({{ mergeable }})
            </Button>
            <p v-if="mergeable" class="plan-note">
                One wall where they lie on each other: the outside or thicker
                one is kept, and doors move into it.
            </p>
        </template>

        <!-- A door or a window -->
        <template v-else-if="opening">
            <p class="inspector-label">
                {{
                    opening.kind === 'gate'
                        ? 'Gate'
                        : opening.kind === 'door'
                          ? 'Door'
                          : 'Window'
                }}
            </p>
            <PlanSelect
                label="Kind"
                :model-value="opening.plan.style as string"
                :options="
                    opening.kind === 'gate'
                        ? GATE_STYLES
                        : opening.kind === 'door'
                          ? DOOR_STYLES
                          : WINDOW_STYLES
                "
                test="plan-opening-style"
                @update:model-value="
                    (style) =>
                        setOpening('style', {
                            style: style as DoorStyle | WindowStyle,
                        })
                "
            />
            <label
                v-if="
                    opening.kind === 'door' &&
                    LEAVED.has(opening.plan.style as string)
                "
                class="plan-row"
            >
                <span class="plan-key">Colour</span>
                <input
                    type="color"
                    :value="
                        opening.plan.colour ??
                        (opening.plan.style === 'roller'
                            ? '#a9b0b8'
                            : '#8a6847')
                    "
                    class="h-8 w-12 rounded border"
                    :aria-label="
                        opening.plan.style === 'roller'
                            ? 'The shutter\'s colour'
                            : 'The door\'s colour'
                    "
                    data-test="plan-opening-colour"
                    @change="
                        (event: Event) =>
                            setOpening('colour', {
                                colour: (event.target as HTMLInputElement)
                                    .value,
                            })
                    "
                />
            </label>
            <PlanNumber
                label="Wide"
                unit="cm"
                :min="30"
                :model-value="opening.plan.width"
                test="plan-opening-width"
                @update:model-value="
                    (value) => value && setOpening('width', { width: value })
                "
            />
            <PlanNumber
                label="High"
                unit="cm"
                :min="30"
                :model-value="opening.plan.height"
                test="plan-opening-height"
                @update:model-value="
                    (value) => value && setOpening('height', { height: value })
                "
            />
            <PlanNumber
                v-if="opening.kind === 'window'"
                label="Sill"
                unit="cm"
                :min="0"
                :model-value="opening.plan.sill"
                test="plan-opening-sill"
                @update:model-value="
                    (value) =>
                        value !== null && setOpening('sill', { sill: value })
                "
            />
            <PlanNumber
                v-if="openingWall"
                label="From end"
                unit="cm"
                :min="0"
                :model-value="
                    Math.round(opening.plan.at - opening.plan.width / 2)
                "
                test="plan-opening-at"
                @update:model-value="
                    (value) =>
                        value !== null &&
                        setOpening('at', {
                            at: value + opening!.plan.width / 2,
                        })
                "
            />
            <div class="flex gap-1.5">
                <Button
                    variant="outline"
                    size="sm"
                    class="flex-1"
                    data-test="plan-opening-side"
                    @click="
                        setOpening('side', {
                            side:
                                opening.plan.side === 'left' ? 'right' : 'left',
                        })
                    "
                >
                    <FlipHorizontal2 class="size-4 rotate-90" /> Open other way
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    class="flex-1"
                    data-test="plan-opening-hinge"
                    @click="
                        setOpening('hinge', {
                            hinge: opening.plan.hinge === 'a' ? 'b' : 'a',
                        })
                    "
                >
                    <ArrowLeftRight class="size-4" /> Hinge
                </Button>
            </div>
            <label
                v-if="opening.kind === 'door' || opening.kind === 'gate'"
                class="plan-row"
            >
                <span class="plan-key">Open by day</span>
                <Switch
                    :model-value="!!opening.plan.dayOpen"
                    aria-label="Open in the day, shut at night"
                    data-test="plan-opening-day-open"
                    @update:model-value="
                        (on: boolean) => {
                            const { dayOpen: _, ...rest } = opening!.plan;
                            step('dayOpen');
                            opening!.plan = on
                                ? { ...rest, dayOpen: true }
                                : rest;
                        }
                    "
                />
            </label>
            <p v-if="opening.plan.dayOpen" class="plan-note">
                Open 8:00 to 18:00 in the 3D, shut at night.
            </p>
        </template>

        <!-- A room -->
        <template v-else-if="room">
            <p class="inspector-label">Room</p>
            <label class="plan-row">
                <span class="plan-key">Name</span>
                <Input
                    :model-value="room.text"
                    class="h-8 flex-1 text-xs"
                    aria-label="The room's name"
                    data-test="plan-room-name"
                    @update:model-value="
                        (text) => setRoom('name', {}, String(text))
                    "
                />
            </label>
            <PlanSelect
                label="Used as"
                :model-value="room.plan.use ?? 'other'"
                :options="ROOM_USES"
                test="plan-room-use"
                @update:model-value="setUse"
            />
            <PlanSelect
                label="Floor"
                :model-value="room.plan.floor"
                :options="FINISHES"
                test="plan-room-floor"
                @update:model-value="(floor) => setRoom('floor', { floor })"
            />
            <PlanNumber
                :label="room.plan.open ? 'Walls round it' : 'Height'"
                unit="cm"
                :min="180"
                :step="10"
                :model-value="roomHeight"
                test="plan-room-height"
                @update:model-value="setRoomHeight"
            />
            <p class="plan-note" data-test="plan-room-height-note">
                {{
                    room.plan.open
                        ? `Sets the ${roundIt.length} inside walls round it.`
                        : roundIt.length
                          ? `Its ceiling, and the ${roundIt.length} inside wall${roundIt.length === 1 ? '' : 's'} round it with it.`
                          : 'Its ceiling.'
                }}
            </p>
            <PlanSelect
                v-if="!room.plan.open"
                label="Ceiling"
                :model-value="ceilingKind"
                :options="CEILINGS"
                test="plan-room-ceiling-kind"
                @update:model-value="
                    (ceilingKind) => setRoom('ceilingKind', { ceilingKind })
                "
            />
            <label class="plan-row">
                <span class="plan-key">Open to roof</span>
                <Switch
                    :model-value="!!room.plan.open"
                    aria-label="No ceiling: open to the roof"
                    data-test="plan-room-open"
                    @update:model-value="
                        (on: boolean) => {
                            // Open to the roof, it has no ceiling of its own either
                            const {
                                open: _,
                                ceiling: __,
                                ...rest
                            } = room!.plan;
                            putRoom(
                                'open',
                                on
                                    ? { ...rest, open: true }
                                    : {
                                          ...rest,
                                          ...(room!.plan.ceiling
                                              ? { ceiling: room!.plan.ceiling }
                                              : {}),
                                      },
                            );
                        }
                    "
                />
            </label>
            <label v-if="!lowest" class="plan-row">
                <span class="plan-key">Open to below</span>
                <Switch
                    :model-value="!!room.plan.void"
                    aria-label="No floor: open to the storey below"
                    data-test="plan-room-void"
                    @update:model-value="
                        (on: boolean) => {
                            const { void: _, ...rest } = room!.plan;
                            putRoom(
                                'void',
                                on ? { ...rest, void: true } : rest,
                            );
                        }
                    "
                />
            </label>
            <p class="plan-note" data-test="plan-room-area">
                {{
                    roomShape
                        ? `${areaText(roomShape.area)} of floor, inside its walls`
                        : 'Not inside walls that close a room yet'
                }}
            </p>
            <p v-if="sharedWith" class="plan-note" data-test="plan-room-shared">
                Open to {{ sharedWith }}: the area is the floor they share.
            </p>
            <RoomTypePanel v-if="roomTypes?.editable()" :room="room" />
        </template>

        <!-- Furniture -->
        <template v-else-if="furniture">
            <p class="inspector-label">
                {{ pieceOf(furniture.plan.piece)?.label ?? 'Furniture' }}
            </p>
            <label v-if="worded" class="plan-row">
                <span class="plan-key">{{ zoned ? 'Name' : 'Words' }}</span>
                <Input
                    :model-value="furniture.text"
                    class="h-8 flex-1 text-xs"
                    :placeholder="zoned ? 'Zone' : 'Title|tagline'"
                    :aria-label="zoned ? 'The zone\'s name' : 'What it says'"
                    data-test="plan-piece-text"
                    @update:model-value="
                        (text) => {
                            step('text');
                            furniture!.text = String(text);
                        }
                    "
                />
            </label>
            <PlanNumber
                label="Wide"
                unit="cm"
                :min="10"
                :model-value="Math.round(furniture.width)"
                test="plan-piece-width"
                @update:model-value="setBox('width', $event)"
            />
            <PlanNumber
                label="Deep"
                unit="cm"
                :min="10"
                :model-value="Math.round(furniture.height)"
                test="plan-piece-depth"
                @update:model-value="setBox('height', $event)"
            />
            <p v-if="zoned" class="plan-note">
                A named area: what is in it is grouped under it in the layers.
                It isn't built in 3D.
            </p>
            <PlanNumber
                v-if="!zoned"
                label="High"
                unit="cm"
                :min="1"
                :model-value="furniture.plan.height"
                test="plan-piece-height"
                @update:model-value="
                    (value) =>
                        value && setFurniture('height', { height: value })
                "
            />
            <PlanNumber
                v-if="!zoned"
                label="Off floor"
                unit="cm"
                :min="0"
                :model-value="furniture.plan.lift ?? 0"
                test="plan-piece-lift"
                @update:model-value="
                    (value) =>
                        value !== null && setFurniture('lift', { lift: value })
                "
            />
            <PlanNumber
                label="Turned"
                unit="°"
                :step="15"
                :model-value="Math.round(furniture.rotation)"
                test="plan-piece-turn"
                @update:model-value="setBox('rotation', $event)"
            />
        </template>

        <!-- A stair -->
        <template v-else-if="stair && stairNumbers">
            <p class="inspector-label">Stair</p>
            <PlanSelect
                label="Up to"
                :model-value="stair.plan.to ?? ''"
                :options="
                    storeyOptions.filter(
                        (option) => option.value !== stair!.plan.storey,
                    )
                "
                test="plan-stair-to"
                @update:model-value="(to) => setStair('to', { to })"
            />
            <PlanNumber
                label="Risers"
                unit=""
                :min="2"
                :max="40"
                :model-value="stairNumbers.risers"
                test="plan-stair-risers"
                @update:model-value="
                    (value) =>
                        value &&
                        setStair('risers', { risers: Math.round(value) })
                "
            />
            <label class="plan-row">
                <span class="plan-key">Climbs back</span>
                <Switch
                    :model-value="!!stair.plan.reverse"
                    aria-label="Climbs the other way"
                    data-test="plan-stair-reverse"
                    @update:model-value="
                        (on: boolean) => setStair('reverse', { reverse: on })
                    "
                />
            </label>
            <p class="plan-note" data-test="plan-stair-steps">
                Each step {{ stairNumbers.riser.toFixed(1) }} cm up,
                {{ stairNumbers.tread.toFixed(1) }} cm deep;
                {{ (stair.height / 100).toFixed(2) }} m wide.
            </p>
        </template>

        <!-- Whatever is picked: the phase it is built in -->
        <template v-if="picked.length">
            <PlanNumber
                label="Phase"
                unit=""
                :min="1"
                :max="PHASES"
                :model-value="sameOf(picked.map(phaseOf)) ?? null"
                test="plan-phase-of"
                @update:model-value="setPhase"
            />
            <Button
                v-if="zoned"
                variant="outline"
                size="sm"
                class="w-full"
                data-test="plan-zone-phase"
                @click="zonePhase"
            >
                Everything in it: phase {{ phaseOf(furniture!) }}
            </Button>
            <p class="plan-note">
                Built in this phase. Looking at an earlier one (the bar's
                Phase), it is left out of the plan and the 3D.
            </p>
        </template>
    </div>
</template>

<style scoped>
.plan-panel :deep(.plan-row) {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.plan-panel :deep(.plan-key) {
    width: 4.5rem;
    flex: none;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.plan-back {
    display: inline-flex;
    align-items: center;
    gap: 0.125rem;
    margin-left: -0.25rem;
    padding: 0.125rem 0.375rem 0.125rem 0.125rem;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.plan-back:hover {
    background-color: var(--muted);
    color: var(--foreground);
}

.plan-panel :deep(.plan-note) {
    font-size: 0.75rem;
    color: var(--muted-foreground);
}
</style>

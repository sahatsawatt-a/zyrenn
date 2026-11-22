// What every piece of a floor plan drawn on a board hears (#140): the plan's
// settings, the storey shown, and the storey's shapes -- each wall's outline,
// mitred where walls meet, and the rooms they close off with their areas --
// worked out once for the whole board rather than by each wall alone -- and
// what on the storey is drawn wrong (mistakes.ts), for the plan to ring. The
// editor (BoardCanvas) and a board shown read-only (BoardView) both provide
// it; a board with no plan on it has none.
import type { ManifoldToplevel } from 'manifold-3d/manifold';
import { computed, inject, provide, shallowRef, watch } from 'vue';
import type { ComputedRef, InjectionKey, Ref } from 'vue';
import { loadManifold } from '@/features/designs/engine/manifold';
import type { Polygon, RoomShape } from './geometry';
import { insideOf, piersOf, storeyShape, wallOutlines } from './geometry';
import type {
    Opening,
    PlanItem,
    PlanSettings,
    StoreyPieces,
    Wall,
} from './model';
import { isPlanKind, piecesOn, settingsOf, storeyOf } from './model';
import type { Mistake } from './mistakes';
import { findMistakes } from './mistakes';

export type PlanShape = {
    pieces: StoreyPieces;
    walls: Map<string, Wall>;
    openings: Map<string, Opening>;
    /** Each wall's outline, by its id. */
    outlines: Map<string, Polygon>;
    /** The rooms, once Manifold has joined the walls; none until then. */
    rooms: RoomShape[];
    /** The house's outline on this storey: its outside walls' outer faces. */
    footprint: Polygon[];
    /** The columns cast in each wall that has them, by its id: a bump inside. */
    piers: Map<string, Polygon[]>;
    /** Square board units: the rooms' floors together, and inside the outside walls. */
    net: number;
    gross: number;
};

export type PlanContext = {
    settings: ComputedRef<PlanSettings>;
    storey: Readonly<Ref<string>>;
    shape: ComputedRef<PlanShape>;
    /** The storey below, faint under this one; none on the lowest. */
    below: ComputedRef<Polygon[]>;
    /** What is drawn wrong on the storey shown. */
    mistakes: ComputedRef<Mistake[]>;
};

const KEY: InjectionKey<PlanContext | null> = Symbol('floor-plan');

/** Each wall's columns, on the side its room is. */
const piersAll = (walls: Wall[], rooms: RoomShape[]) =>
    new Map(
        walls
            .filter((wall) => (wall.plan.piers ?? 0) > 0)
            .map((wall) => [
                wall.id,
                piersOf(
                    wall.plan,
                    insideOf(
                        wall.plan,
                        rooms.map((room) => room.outline),
                    ),
                ),
            ]),
    );

/** Whether a board's items hold a plan: any wall, door, room… on it. */
export const hasPlan = (items: PlanItem[]): boolean =>
    items.some((item) => isPlanKind(item.kind));

/**
 * A plan's context, worked out from a board's items: given by the editor and
 * by a board drawn read-only, for its pieces to draw themselves from.
 */
export function providePlan(
    items: () => PlanItem[],
    settings: () => Partial<PlanSettings> | null | undefined,
    storey: Readonly<Ref<string>>,
): PlanContext {
    const wasm = shallowRef<ManifoldToplevel | null>(null);
    const whole = computed(() => settingsOf(settings()));

    // Joining the walls into rooms takes Manifold, fetched once a plan is there
    watch(
        () => hasPlan(items()),
        (there) => {
            if (there && !wasm.value) {
                void loadManifold().then((loaded) => (wasm.value = loaded));
            }
        },
        { immediate: true },
    );

    // Only what the plan is drawn from: a sticky moved leaves it be
    const planItems = computed(
        () => items().filter((item) => isPlanKind(item.kind)),
        // (a new list each time; the walls' own JSON is compared below)
    );
    const key = computed(() =>
        JSON.stringify(
            planItems.value
                .filter(
                    (item) =>
                        storeyOf(item) === storey.value &&
                        item.kind !== 'furniture',
                )
                .map((item) =>
                    item.kind === 'room'
                        ? [
                              item.id,
                              item.x,
                              item.y,
                              item.width,
                              item.height,
                              item.text,
                              item.plan,
                          ]
                        : [item.id, item.plan],
                ),
        ),
    );

    const shape = computed<PlanShape>((previous) => {
        void key.value;
        const pieces = piecesOn(planItems.value, storey.value);
        const walls = new Map(pieces.walls.map((wall) => [wall.id, wall]));
        const openings = new Map(
            pieces.openings.map((opening) => [opening.id, opening]),
        );

        if (!wasm.value) {
            return {
                pieces,
                walls,
                openings,
                outlines: wallOutlines(pieces.walls),
                piers: piersAll(pieces.walls, previous?.rooms ?? []),
                rooms: previous?.rooms ?? [],
                footprint: previous?.footprint ?? [],
                net: previous?.net ?? 0,
                gross: previous?.gross ?? 0,
            };
        }

        const made = storeyShape(wasm.value, pieces);

        return {
            pieces,
            walls,
            openings,
            outlines: made.outlines,
            piers: piersAll(pieces.walls, made.rooms),
            rooms: made.rooms,
            footprint: made.footprint,
            net: made.rooms.reduce((sum, room) => sum + room.area, 0),
            gross: made.gross,
        };
    });

    const below = computed(() => {
        const storeys = [...whole.value.storeys].sort(
            (a, b) => a.elevation - b.elevation,
        );
        const at = storeys.findIndex((one) => one.id === storey.value);

        if (at <= 0) {
            return [];
        }

        return [
            ...wallOutlines(
                piecesOn(planItems.value, storeys[at - 1].id).walls,
            ).values(),
        ];
    });

    const mistakes = computed(() =>
        findMistakes(
            planItems.value,
            whole.value,
            storey.value,
            shape.value.rooms,
        ),
    );

    const context: PlanContext = {
        settings: whole,
        storey,
        shape,
        below,
        mistakes,
    };
    provide(KEY, context);

    return context;
}

/** The plan this piece is drawn on, or null on a board with none. */
export const usePlan = (): PlanContext | null => inject(KEY, null);

/**
 * A board's items as a plan draws them: those on another storey left out,
 * and the walls, then the doors and windows in them, over everything else --
 * whatever order they were added in, a door is never under its wall, and
 * the rooms' names on top.
 */
export function planOrder<T extends PlanItem>(items: T[], storey: string): T[] {
    const shown = items.filter((item) => {
        const on = storeyOf(item);

        return on === null || on === storey;
    });
    // ...and a room's name over all of it, never hidden under a bed
    const rank = (item: T) =>
        item.kind === 'wall' || item.kind === 'fence'
            ? 1
            : item.kind === 'door' ||
                item.kind === 'window' ||
                item.kind === 'gate'
              ? 2
              : item.kind === 'room'
                ? 3
                : 0;

    // Furniture biggest first: paving or a parking lot under the bays and the
    // cars on it, so the small ones stay on top to be picked
    // (a picture traced over stays under them all)
    const size = (item: T) =>
        item.kind === 'image'
            ? Infinity
            : item.kind === 'furniture'
              ? item.width * item.height
              : 0;

    return [0, 1, 2, 3].flatMap((at) => {
        const these = shown.filter((item) => rank(item) === at);

        return at === 0
            ? these
                  .map((item, index) => ({ item, index }))
                  .sort(
                      (a, b) =>
                          size(b.item) - size(a.item) || a.index - b.index,
                  )
                  .map((one) => one.item)
            : these;
    });
}

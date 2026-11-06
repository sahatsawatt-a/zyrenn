import type Konva from 'konva';
import type { ComputedRef, Ref } from 'vue';
import { ref } from 'vue';
import { UNITS_PER_MM, useCad } from '@/features/cad/context';
import { isSymbol, snapped } from '@/features/boards/circuit/symbols';
import { fittedHeight } from '../drawing/labels';
import { boundsOf } from '../model/geometry';
import type { Guide } from '../model/guides';
import { alignmentFor } from '../model/guides';
import { groupKeys } from '../model/layers';
import { carriedBy } from '../model/slides';
import type { Item } from '../model/items';
import { isConnector, isStroke } from '../model/items';
import { snapGrid, toGrid as toStep } from './useSnapGrid';

// Items picked up and moved, or resized and turned, on the board (useDrawing):
// what a frame takes along, lines held free carried with them, the guides they
// line up by, and Konva's scaling folded back into sizes.

type ItemDrag = {
    board: {
        items: Ref<Item[]>;
        byId: ComputedRef<Map<string, Item>>;
        selection: Ref<string[]>;
        selected: ComputedRef<Item[]>;
        select: (ids: string[]) => void;
        commit: () => void;
        settle: (dropped?: string[]) => void;
    };
    camera: {
        scale: Ref<number>;
        position: Ref<{ x: number; y: number }>;
    };
    /** The Konva stage, once it is mounted. */
    stage: () => Konva.Stage | null | undefined;
};

export function useItemDrag({ board, camera, stage }: ItemDrag) {
    const guides = ref<Guide[]>([]);
    // A CAD board (#97): moves keep to the millimetre, sizes to half of one
    const cad = useCad();

    let dragOrigin: Map<string, { x: number; y: number }> | null = null;
    // What a dragged frame takes along without being picked itself
    let carried = new Set<string>();
    // The frame (or "board") each thing being dragged started on
    let dragHomes: Map<string, string> | null = null;
    let floatingOrigin: Map<
        string,
        { from: { x: number; y: number }; to: { x: number; y: number } }
    > | null = null;

    // Dragging one of several selected items should move the whole selection
    const onItemDragStart = (event: Konva.KonvaEventObject<DragEvent>) => {
        const id = event.target.id();

        if (!board.selection.value.includes(id)) {
            board.select([id]);
        }

        board.commit();

        // A frame takes along what is on it and the notes that belong to it
        // (model/slides) -- not what is locked there; with Alt held, it goes
        // alone
        const frames = board.selected.value
            .filter((item) => item.kind === 'frame')
            .map((item) => item.id);
        carried = new Set(
            frames.length && !event.evt.altKey
                ? carriedBy(board.items.value, frames)
                      .filter(
                          (item) => !board.selection.value.includes(item.id),
                      )
                      .map((item) => item.id)
                : [],
        );
        const moving = [
            ...board.selected.value,
            ...board.items.value.filter((item) => carried.has(item.id)),
        ];

        dragOrigin = new Map(
            moving.map((item) => [item.id, { x: item.x, y: item.y }]),
        );
        dragHomes = groupKeys(board.items.value);

        // A connector pinned to a shape follows it on its own. One floating free is
        // carried along with whatever else is being dragged -- and a loose end of
        // one carried with a frame
        floatingOrigin = new Map(
            moving
                .filter(
                    (item) =>
                        isConnector(item) &&
                        (carried.has(item.id)
                            ? !item.from?.item || !item.to?.item
                            : !item.from?.item && !item.to?.item),
                )
                .map((item) => [
                    item.id,
                    {
                        from: { x: item.from?.x ?? 0, y: item.from?.y ?? 0 },
                        to: { x: item.to?.x ?? 0, y: item.to?.y ?? 0 },
                    },
                ]),
        );
    };

    const onItemDragMove = (event: Konva.KonvaEventObject<DragEvent>) => {
        const origins = dragOrigin;
        const id = event.target.id();
        const origin = origins?.get(id);

        if (!origins || !origin || !board.byId.value.has(id)) {
            return;
        }

        const dx = event.target.x() - origin.x;
        const dy = event.target.y() - origin.y;

        floatingOrigin?.forEach((start, connectorId) => {
            const connector = board.byId.value.get(connectorId);

            if (!connector?.from || !connector.to) {
                return;
            }

            // (an end pinned to a shape is wherever the shape is)
            if (!connector.from.item) {
                connector.from = {
                    ...connector.from,
                    x: start.from.x + dx,
                    y: start.from.y + dy,
                };
            }

            if (!connector.to.item) {
                connector.to = {
                    ...connector.to,
                    x: start.to.x + dx,
                    y: start.to.y + dy,
                };
            }
        });

        origins.forEach((start, otherId) => {
            const item = board.byId.value.get(otherId);

            if (!item) {
                return;
            }

            // A connector is wherever its ends are, and its points are already
            // in board coordinates: giving it an x and a y as well would draw
            // the whole line over again, shifted by the drag.
            if (isConnector(item)) {
                return;
            }

            item.x = otherId === id ? event.target.x() : start.x + dx;
            item.y = otherId === id ? event.target.y() : start.y + dy;
        });
    };

    /**
     * Konva asks this for the position it is about to put a dragged node at, which
     * is the one place a nudge does not fight the drag: moving the node inside
     * dragmove instead makes Konva re-base the drag and the nudges pile up.
     */
    const snapWhileDragging =
        (item: Item) => (position: { x: number; y: number }) => {
            // A part keeps to the grid its pins are on, however many are
            // dragged with it: they were on it already, and stay on it
            if (isSymbol(item)) {
                const scale = camera.scale.value;
                const at = snapped(item, {
                    x: (position.x - camera.position.value.x) / scale,
                    y: (position.y - camera.position.value.y) / scale,
                });

                return {
                    x: at.x * scale + camera.position.value.x,
                    y: at.y * scale + camera.position.value.y,
                };
            }

            // Only a single item lines up: a group would jump to suit one member
            if (
                isConnector(item) ||
                item.kind === 'draw' ||
                (dragOrigin?.size ?? 0) - carried.size !== 1
            ) {
                return position;
            }

            const scale = camera.scale.value;
            const box = {
                ...boundsOf(item),
                x: (position.x - camera.position.value.x) / scale,
                y: (position.y - camera.position.value.y) / scale,
            };

            const others = board.items.value
                .filter(
                    (other) =>
                        other.id !== item.id &&
                        // (what a frame takes along moves with it)
                        !carried.has(other.id) &&
                        !isConnector(other) &&
                        other.kind !== 'draw',
                )
                .map(boundsOf);

            const alignment = alignmentFor(box, others, 8 / scale);
            guides.value = alignment.guides;

            // On a CAD board, a side not lined up with something keeps to the
            // millimetre
            if (cad.value) {
                const toGrid = (at: number) =>
                    Math.round(at / UNITS_PER_MM) * UNITS_PER_MM - at;

                if (alignment.dx === 0) alignment.dx = toGrid(box.x);
                if (alignment.dy === 0) alignment.dy = toGrid(box.y);
            } else if (snapGrid.value > 0) {
                // Elsewhere, the person's own grid, when they keep to one
                if (alignment.dx === 0) {
                    alignment.dx = toStep(box.x, snapGrid.value);
                }

                if (alignment.dy === 0) {
                    alignment.dy = toStep(box.y, snapGrid.value);
                }
            }

            return {
                x: position.x + alignment.dx * scale,
                y: position.y + alignment.dy * scale,
            };
        };

    const onItemDragEnd = () => {
        // Put down on another frame, it comes up on top of that frame rather
        // than staying wherever it was in the stack -- under it, as often as not
        const homes = dragHomes;
        const now = groupKeys(board.items.value);
        const dropped = homes
            ? [...(dragOrigin?.keys() ?? [])].filter(
                  (id) => now.get(id) !== homes.get(id),
              )
            : [];

        if (dragOrigin) {
            board.settle(dropped);
        }

        dragHomes = null;
        dragOrigin = null;
        floatingOrigin = null;
        carried = new Set();
        guides.value = [];
    };

    // Konva resizes by scaling; fold it back into width/height so text and corner
    // radii keep their proportions.
    // Written on every frame of a resize, not just at the end: anything pinned to
    // the shape -- a connector's anchor above all -- has to keep up with it.
    const applyTransform = () => {
        board.selection.value.forEach((id) => {
            const node = stage()?.findOne(`#${id}`);
            const item = board.byId.value.get(id);

            if (!node || !item) {
                return;
            }

            const scaleX = node.scaleX();
            const scaleY = node.scaleY();

            item.x = node.x();
            item.y = node.y();
            item.rotation = node.rotation();

            if (isStroke(item)) {
                item.points = item.points.map((value, index) =>
                    index % 2 === 0 ? value * scaleX : value * scaleY,
                );
            } else if (cad.value) {
                // A CAD board's shapes size to half a millimetre
                const half = UNITS_PER_MM / 2;
                item.width = Math.max(
                    12,
                    Math.round((item.width * scaleX) / half) * half,
                );
                item.height = Math.max(
                    12,
                    Math.round((item.height * scaleY) / half) * half,
                );
            } else {
                item.width = Math.max(12, item.width * scaleX);
                // One that hugs its words is as tall as they are at its new
                // width, and a sticky no shorter
                item.height = fittedHeight({
                    ...item,
                    height: Math.max(12, item.height * scaleY),
                });
            }

            node.scaleX(1);
            node.scaleY(1);
        });
    };

    return {
        guides,
        onItemDragStart,
        onItemDragMove,
        onItemDragEnd,
        snapWhileDragging,
        applyTransform,
    };
}

import type Konva from 'konva';
import { onMounted } from 'vue';
import type { Ref } from 'vue';

/**
 * Drags heard on the editor's two layers (BoardCanvas): a connector's end
 * handle on the overlay, an item on the content layer.
 *
 * vue-konva components render a fragment, so Vue cannot inherit listeners onto
 * them and warns on every mount. Konva's own events bubble, so one set on the
 * layer covers every item and stays cheap with hundreds of them.
 */
export function useLayerDrags({
    content,
    overlay,
    endpoint,
    commit,
    draggingEnd,
    clearTarget,
    onEndpointDragMove,
    onItemDragStart,
    onItemDragMove,
    onItemDragEnd,
}: {
    content: () => Konva.Layer | undefined;
    overlay: () => Konva.Layer | undefined;
    /** The name a connector's end handle carries. */
    endpoint: string;
    commit: () => void;
    draggingEnd: Ref<boolean>;
    clearTarget: () => void;
    onEndpointDragMove: (event: Konva.KonvaEventObject<DragEvent>) => void;
    onItemDragStart: (event: Konva.KonvaEventObject<DragEvent>) => void;
    onItemDragMove: (event: Konva.KonvaEventObject<DragEvent>) => void;
    onItemDragEnd: () => void;
}) {
    onMounted(() => {
        const layer = content();
        const handles = overlay();

        handles?.on('dragstart', (event) => {
            if (event.target.name().startsWith(endpoint)) {
                commit();
                // The dots come out while an end is in the air, so there is
                // something to aim at
                draggingEnd.value = true;
            }
        });
        handles?.on('dragmove', (event) => {
            if (event.target.name().startsWith(endpoint)) {
                onEndpointDragMove(event as Konva.KonvaEventObject<DragEvent>);
            }
        });
        handles?.on('dragend', () => {
            clearTarget();
            draggingEnd.value = false;
        });

        layer?.on('dragstart', onItemDragStart);
        layer?.on('dragmove', onItemDragMove);
        layer?.on('dragend', onItemDragEnd);
    });
}

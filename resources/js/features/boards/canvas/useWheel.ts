import type Konva from 'konva';
import type { Ref } from 'vue';

// The camera moved from the board itself (useDrawing): zoomed and panned by
// the wheel, a pinch or a trackpad, and following the board dragged about.

type Wheel = {
    camera: {
        position: Ref<{ x: number; y: number }>;
        zoomBy: (factor: number) => void;
    };
    /** The Konva stage, once it is mounted. */
    stage: () => Konva.Stage | null | undefined;
};

export function useWheel({ camera, stage }: Wheel) {
    // A mouse wheel zooms, as it always has. A pinch arrives as a wheel with
    // Ctrl held and small steps, so it zooms by as much as the fingers moved;
    // a trackpad's two-finger scroll, which moves sideways as well, pans.
    const onWheel = (event: Konva.KonvaEventObject<WheelEvent>) => {
        const wheel = event.evt;

        wheel.preventDefault();

        if (wheel.ctrlKey || wheel.metaKey) {
            camera.zoomBy(Math.exp(-wheel.deltaY * 0.01));

            return;
        }

        if (wheel.deltaX !== 0 || wheel.shiftKey) {
            const across = wheel.shiftKey && !wheel.deltaX ? wheel.deltaY : 0;

            camera.position.value = {
                x: camera.position.value.x - wheel.deltaX - across,
                y: camera.position.value.y - (across ? 0 : wheel.deltaY),
            };

            return;
        }

        camera.zoomBy(wheel.deltaY > 0 ? 0.92 : 1.08);
    };

    const onStageDragEnd = (event: Konva.KonvaEventObject<DragEvent>) => {
        if (event.target === stage()) {
            camera.position.value = {
                x: event.target.x(),
                y: event.target.y(),
            };
        }
    };

    return { onWheel, onStageDragEnd };
}

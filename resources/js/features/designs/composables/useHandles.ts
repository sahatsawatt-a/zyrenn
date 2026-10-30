import { Box3, Euler, MathUtils, Object3D, Vector3 } from 'three';
import type { Group } from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { onBeforeUnmount, onMounted, watch } from 'vue';
import type { Stage } from '@/components/model/useModelStage';
import type { Part, Shape } from '../lang/evaluate';

// Handles on the part chosen in a design's preview, to move it, turn it or
// size it by hand (Tinkercad's way). They hold a stand-in placed where the
// part's base is, turned as it is; as it is dragged, what it comes to is said
// -- where to, how far turned, what sizes -- and the page writes that into
// the part's line, so the text stays the one thing kept.

export type HandleMode = 'move' | 'turn' | 'size';

/** What a drag came to; `done` once it is let go. */
export type HandleChange = {
    name: string;
    at?: [number, number, number];
    turn?: [number, number, number];
    /** The shape's own sizes, in order; null for one left as it was. */
    args?: (number | null)[];
    options?: Record<string, number>;
    done: boolean;
};

/** A turn snaps to this many degrees. */
const TURN_SNAP = 15;

const round = (value: number, step: number) =>
    step > 0 ? Math.round(value / step) * step : value;

/** A shape's sizes after being stretched by `scale` along its x, y and z. */
function stretched(
    shape: Shape,
    [sx, sy, sz]: [number, number, number],
    snap: number,
): Pick<HandleChange, 'args' | 'options'> {
    // Round things take whichever of x and y was pulled more
    const across = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
    const size = (value: number, by: number) =>
        Math.max(snap || 0.1, round(value * by, snap));

    switch (shape.kind) {
        case 'box':
            return {
                args: [
                    size(shape.width, sx),
                    size(shape.depth, sy),
                    size(shape.height, sz),
                ],
            };
        case 'cylinder':
            return {
                args: [size(shape.diameter, across), size(shape.height, sz)],
            };
        case 'cone':
            return {
                args: [
                    size(shape.bottom, across),
                    shape.top > 0 ? size(shape.top, across) : null,
                    size(shape.height, sz),
                ],
            };
        case 'sphere':
            return { args: [size(shape.diameter, Math.max(sx, sy, sz))] };
        case 'text':
            return {
                options: {
                    size: size(shape.size, across),
                    depth: size(shape.depth, sz),
                },
            };
        case 'prism':
            return { options: { height: size(shape.height, sz) } };
        case 'revolve':
        case 'tube':
            // Its outline, or the points it passes through, are its size:
            // changed point by point
            return {};
        case 'coil':
            return {
                args: [
                    size(shape.diameter, across),
                    size(shape.height, sz),
                    null,
                ],
                // A narrowing one narrows as much again
                ...(shape.top !== shape.diameter
                    ? { options: { top: size(shape.top, across) } }
                    : {}),
            };
        case 'component':
            // Another design is used as it is made: moved and turned only
            return {};
    }
}

export function useHandles({
    stage,
    root,
    parts,
    selected,
    mode,
    snap,
    editable,
    changed,
}: {
    stage: Stage;
    /** The design's own group, standing on Z: the stand-in goes in it. */
    root: Group;
    parts: () => Part[];
    selected: () => string | null;
    mode: () => HandleMode;
    /** Millimetres a move or a size snaps to; 0 for none. */
    snap: () => number;
    editable: () => boolean;
    changed: (change: HandleChange) => void;
}) {
    const standIn = new Object3D();
    standIn.rotation.order = 'ZYX';
    root.add(standIn);

    let controls: TransformControls | null = null;
    let dragging = false;
    let from: Part | null = null;

    const chosen = () =>
        parts().find((part) => part.name === selected()) ?? null;

    /** The stand-in where the chosen part is, the handles on it, or none. */
    const place = () => {
        if (!controls || dragging) {
            return;
        }

        const part = editable() ? chosen() : null;

        if (!part) {
            controls.detach();
            stage.draw();

            return;
        }

        standIn.position.set(...part.at);
        standIn.rotation.set(
            ...(part.turn.map((degrees) => MathUtils.degToRad(degrees)) as [
                number,
                number,
                number,
            ]),
            'ZYX',
        );
        standIn.scale.set(1, 1, 1);
        controls.attach(standIn);
        stage.draw();
    };

    const say = (done: boolean) => {
        if (!from) {
            return;
        }

        const step = snap();
        const base = { name: from.name, done };

        if (mode() === 'move') {
            changed({
                ...base,
                at: standIn.position
                    .toArray()
                    .map((value) => round(value, step)) as [
                    number,
                    number,
                    number,
                ],
            });
        } else if (mode() === 'turn') {
            const turned = new Euler().copy(standIn.rotation);
            changed({
                ...base,
                turn: [turned.x, turned.y, turned.z].map((radians) =>
                    round(MathUtils.radToDeg(radians), 1),
                ) as [number, number, number],
            });
        } else {
            changed({
                ...base,
                ...stretched(
                    from.shape,
                    standIn.scale.toArray() as [number, number, number],
                    step,
                ),
            });
        }
    };

    const modes = { move: 'translate', turn: 'rotate', size: 'scale' } as const;

    onMounted(() => {
        const canvas = stage.element();

        if (!canvas) {
            return;
        }

        controls = new TransformControls(stage.camera, canvas);
        controls.setSpace('local');
        controls.setMode(modes[mode()]);
        controls.setRotationSnap(MathUtils.degToRad(TURN_SNAP));
        controls.setTranslationSnap(snap() > 0 ? snap() : null);
        controls.getHelper().userData.unpictured = true;
        stage.scene.add(controls.getHelper());

        controls.addEventListener('change', stage.draw);
        controls.addEventListener('dragging-changed', (event) => {
            dragging = Boolean(event.value);
            stage.holdTurning(dragging);

            if (dragging) {
                from = chosen();
            } else {
                say(true);
                from = null;
                place();
            }
        });
        controls.addEventListener('objectChange', () => dragging && say(false));

        place();
    });

    watch(mode, (now) => controls?.setMode(modes[now]));
    watch(snap, (now) => controls?.setTranslationSnap(now > 0 ? now : null));
    watch([selected, parts, editable], place);

    /**
     * Where on the screen a handle is ("X", "Y", "Z"; "XY" a plane), in page
     * pixels: for the browser suite, which drags it as a hand would.
     */
    const aim = (axis: string): { x: number; y: number } | null => {
        const canvas = stage.element();
        const gizmo = (
            controls as unknown as {
                _gizmo?: { picker: Record<string, Object3D> };
            }
        )?._gizmo;
        const picker = gizmo?.picker[modes[mode()]]?.children.find(
            (child) => child.name === axis,
        );

        if (!canvas || !picker) {
            return null;
        }

        controls?.getHelper().updateMatrixWorld(true);
        const middle = new Box3()
            .setFromObject(picker, true)
            .getCenter(new Vector3());
        const seen = middle.project(stage.camera);
        const box = canvas.getBoundingClientRect();

        return {
            x: box.left + ((seen.x + 1) / 2) * box.width,
            y: box.top + ((1 - seen.y) / 2) * box.height,
        };
    };

    onMounted(() => {
        const canvas = stage.element();

        if (canvas) {
            Object.assign(canvas, { __handles: { aim } });
        }
    });

    onBeforeUnmount(() => {
        controls?.detach();
        controls?.getHelper().removeFromParent();
        controls?.dispose();
    });

    return {
        /** Whether a handle has the pointer now, so a click isn't a pick. */
        dragging: () => dragging || Boolean(controls?.axis),
    };
}

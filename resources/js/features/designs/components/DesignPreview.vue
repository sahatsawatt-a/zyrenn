<script setup lang="ts">
import { onClickOutside, onKeyStroke } from '@vueuse/core';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
    BufferAttribute,
    BufferGeometry,
    EdgesGeometry,
    Group,
    LineBasicMaterial,
    LineSegments,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Raycaster,
    Vector2,
} from 'three';
import type { Object3D } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useModelStage } from '@/components/model/useModelStage';
import { MODEL_COLOR } from '@/lib/models';
import type { Built, MeshData } from '../engine/build';
import type { HandleChange, HandleMode } from '../composables/useHandles';
import { useHandles } from '../composables/useHandles';
import type { Part } from '../lang/evaluate';
import type { Mover, Moving } from './moving';
import { moverOf, pose } from './moving';
import type { ViewName } from '@/components/model/views';

// A design as it is built, on the same stage as a model from the Drive: the
// solid in its colour, each hole as a faint red ghost (as a hole is drawn in
// Tinkercad), and the part the cursor is on outlined. A rebuild keeps where
// it is looked at from; the first one, and a double click, frame it.
//
// Where it may be changed (`editable`), a click chooses a part and handles
// move, turn or size it (useHandles); the page writes what they come to.
const props = withDefaults(
    defineProps<{
        built: Built | null;
        /** The part to outline, by name. */
        selected?: string | null;
        color?: string | null;
        /** Holes drawn as ghosts. */
        holes?: boolean;
        /** Turns only once clicked, as in a note. */
        still?: boolean;
        /** Its parts as worked out, for the handles to stand on. */
        parts?: Part[];
        editable?: boolean;
        mode?: HandleMode;
        /** Millimetres a move or a size snaps to. */
        snap?: number;
        /**
         * Pieces built on their own that move or shine -- a pot's shaft, a
         * bulb's filament -- posed as they are now (moving.ts).
         */
        moving?: Moving[];
        /** Its room's lights out, to see what shines as in the dark. */
        lightsOut?: boolean;
    }>(),
    {
        selected: null,
        color: null,
        holes: true,
        still: false,
        parts: () => [],
        editable: false,
        mode: 'move',
        snap: 1,
        moving: () => [],
        lightsOut: false,
    },
);

const emit = defineEmits<{
    select: [name: string | null];
    change: [change: HandleChange];
}>();

const host = ref<HTMLElement>();
const active = ref(false);
const turnable = computed(() => !props.still || active.value);
const stage = useModelStage(host, turnable);

// The design, standing on Z (Three.js stands on Y), kept for the page: the
// handles' stand-in lives in it. What is drawn in it is made again with
// each build.
const root = new Group();
root.rotation.x = -Math.PI / 2;
let shown: Object3D | null = null;
let framed = false;

const handles = useHandles({
    stage,
    root,
    parts: () => props.parts,
    selected: () => props.selected,
    mode: () => props.mode,
    snap: () => props.snap,
    editable: () => props.editable,
    changed: (change) => emit('change', change),
});

const geometryOf = (mesh: MeshData) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    geometry.setIndex(new BufferAttribute(mesh.index, 1));

    return geometry;
};

/**
 * How a colour is drawn: "#rrggbbaa" says how solid it is, seen through to
 * what is inside it -- an LED's clear epoxy round its leads.
 */
const paintOf = (colour: string, solid = 1) => {
    const alpha = colour.length === 9 ? parseInt(colour.slice(7), 16) / 255 : 1;
    const opacity = alpha * solid;

    return {
        color: colour.slice(0, 7),
        ...(opacity < 1
            ? { transparent: true, opacity, depthWrite: false }
            : {}),
    };
};

/** Flat faces flat, round ones smooth. */
const shaded = (mesh: MeshData) => {
    const plain = geometryOf(mesh);
    const creased = toCreasedNormals(plain, Math.PI / 6);
    plain.dispose();

    return creased;
};

const letGo = (object: Object3D | null) =>
    object?.traverse((part) => {
        if (part instanceof Mesh || part instanceof LineSegments) {
            part.geometry.dispose();
            (part.material as { dispose: () => void }).dispose();
        }
    });

/** Framed again when the next build is drawn: something new is beside it. */
let frameWhenBuilt = false;

/** A design's pieces, a mesh for each colour, and its see-through parts over them. */
const addPieces = (into: Group, built: Built) => {
    for (const piece of built.pieces) {
        into.add(
            new Mesh(
                shaded(piece.mesh),
                new MeshStandardMaterial({
                    ...paintOf(piece.color || props.color || MODEL_COLOR),
                    metalness: 0.1,
                    roughness: 0.6,
                }),
            ),
        );
    }

    for (const clear of built.clears ?? []) {
        for (const piece of clear.pieces) {
            into.add(
                new Mesh(
                    shaded(piece.mesh),
                    new MeshStandardMaterial({
                        ...paintOf(piece.color || props.color || MODEL_COLOR),
                        metalness: 0.1,
                        roughness: 0.25,
                    }),
                ),
            );
        }
    }
};

// The pieces that move, as last drawn: posed again without a rebuild
let movers: Mover[] = [];

const draw = (rebuilt = false) => {
    const built = props.built;

    if (!built) {
        return;
    }

    const group = new Group();

    // A piece for each colour its parts asked for; the rest in the design's;
    // see-through parts over what is inside them
    addPieces(group, built);

    // What moves or shines, each on its own, as it is now
    movers = props.moving.map((moving) => {
        const mover = moverOf(moving, addPieces);
        pose(mover, moving.pose, props.lightsOut);
        group.add(mover.outer);

        return mover;
    });

    // Ghosts: what goes in it, seen through, in their own colours
    for (const ghost of built.ghosts) {
        for (const piece of ghost.pieces) {
            group.add(
                new Mesh(
                    shaded(piece.mesh),
                    new MeshStandardMaterial({
                        ...paintOf(
                            piece.color || props.color || MODEL_COLOR,
                            ghost.name === props.selected ? 0.6 : 0.4,
                        ),
                        transparent: true,
                        depthWrite: false,
                        metalness: 0.1,
                        roughness: 0.6,
                    }),
                ),
            );
        }
    }

    if (props.holes) {
        for (const name of built.holes) {
            const mesh = built.parts[name];

            if (mesh) {
                const hole = new Mesh(
                    shaded(mesh),
                    new MeshStandardMaterial({
                        color: '#ef4444',
                        transparent: true,
                        opacity: name === props.selected ? 0.35 : 0.15,
                        depthWrite: false,
                    }),
                );
                hole.userData.hole = true;
                group.add(hole);
            }
        }
    }

    // Each part on its own, unseen, to find the one clicked
    if (props.editable) {
        for (const [name, mesh] of Object.entries(built.parts)) {
            const pick = new Mesh(
                geometryOf(mesh),
                new MeshBasicMaterial({ visible: false }),
            );
            pick.userData.part = name;
            group.add(pick);
        }
    }

    const chosen = props.selected ? built.parts[props.selected] : null;

    if (chosen) {
        const plain = geometryOf(chosen);
        const edges = new EdgesGeometry(plain, 25);
        plain.dispose();
        const outline = new LineSegments(
            edges,
            new LineBasicMaterial({
                color: '#2563eb',
                depthTest: false,
                transparent: true,
            }),
        );
        // Which is chosen is the page's, not the design's
        outline.userData.unpictured = true;
        group.add(outline);
    }

    if (shown) {
        root.remove(shown);
    }

    letGo(shown);
    shown = group;
    root.add(group);
    root.updateMatrixWorld(true);
    stage.show(root, {
        centre: false,
        reframe: !framed || (rebuilt && frameWhenBuilt),
    });
    framed = true;

    if (rebuilt) {
        frameWhenBuilt = false;
    }
};

watch(
    () => props.built,
    () => draw(true),
);
// Built again: drawn again; only moved: posed where it is
watch(
    () => props.moving.map((moving) => moving.built),
    (now, before) => {
        if (
            now.length !== before.length ||
            now.some((built, at) => built !== before[at])
        ) {
            draw();
        }
    },
);
watch(
    () => props.moving.map((moving) => moving.pose),
    (poses) => {
        if (poses.length !== movers.length) {
            return;
        }

        poses.forEach((now, at) => pose(movers[at], now, props.lightsOut));
        stage.draw();
    },
);
watch(
    () => props.lightsOut,
    (out) => {
        stage.lit.value = !out;
        props.moving.forEach(
            (moving, at) => movers[at] && pose(movers[at], moving.pose, out),
        );
    },
    { immediate: true },
);
watch(
    () => [props.selected, props.color, props.holes, props.editable],
    () => draw(),
);

// ---- choosing a part: a click, not a drag ----

let down: { x: number; y: number } | null = null;
const raycaster = new Raycaster();

const pressed = (event: PointerEvent) => {
    down = { x: event.clientX, y: event.clientY };
};

const released = (event: PointerEvent) => {
    const canvas = stage.element();

    // A click on the tools over it is theirs, not a choice of nothing
    if (
        !props.editable ||
        !down ||
        !canvas ||
        event.target !== canvas ||
        !shown ||
        handles.dragging() ||
        Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4
    ) {
        down = null;

        return;
    }

    down = null;
    const box = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
        new Vector2(
            ((event.clientX - box.left) / box.width) * 2 - 1,
            -((event.clientY - box.top) / box.height) * 2 + 1,
        ),
        stage.camera,
    );
    const hit = raycaster
        .intersectObjects(
            shown.children.filter((child) => child.userData.part),
            false,
        )
        .at(0);

    emit('select', (hit?.object.userData.part as string | undefined) ?? null);
};
watch(stage.failed, (now) => now && (active.value = false));
onBeforeUnmount(() => letGo(shown));

onClickOutside(host, () => (active.value = false));
onKeyStroke('Escape', () => (active.value = false));

const wake = () => {
    if (props.still) {
        active.value = true;
    }
};

defineExpose({
    /**
     * A picture of all of it as first seen, for the list, as a PNG data URL:
     * the thing itself, without its holes drawn.
     */
    picture: (width = 480) => {
        const holes: Object3D[] = [];
        shown?.traverse((object) => object.userData.hole && holes.push(object));
        holes.forEach((hole) => (hole.visible = false));

        try {
            return stage.framed(width, Math.round(width * 0.75));
        } finally {
            holes.forEach((hole) => (hole.visible = true));
            // Drawn again on the page, holes and all
            stage.draw();
        }
    },
    /**
     * Pictures of it from several sides, straight on (useModelStage.views),
     * its edges drawn: seen straight on, a shallow cut is the same shade as
     * the face round it, and only its edges show it is there.
     */
    views: (names: ViewName[], size?: number) => {
        const built = props.built;
        const edges = new Group();

        for (const piece of built?.pieces ?? []) {
            const plain = geometryOf(piece.mesh);
            edges.add(
                new LineSegments(
                    new EdgesGeometry(plain, 30),
                    new LineBasicMaterial({ color: '#27272a' }),
                ),
            );
            plain.dispose();
        }

        // In 3D its shading says enough; lines there only catch at the edges
        const shaded = stage.views(
            names.filter((name) => name === '3d'),
            size,
        );
        root.add(edges);
        root.updateMatrixWorld(true);
        const flat = stage.views(
            names.filter((name) => name !== '3d'),
            size,
        );
        root.remove(edges);
        letGo(edges);
        stage.draw();

        return { ...flat, ...shaded };
    },
    /** Turned to look at it from one side. */
    lookFrom: stage.lookFrom,
    resetView: stage.resetView,
    /** Framed again, all of it, when next drawn: something new is beside it. */
    frameNext: () => (frameWhenBuilt = true),
});
</script>

<template>
    <div
        ref="host"
        class="design-preview"
        data-test="design-preview"
        :data-state="
            stage.failed.value ? 'failed' : built ? 'ready' : 'loading'
        "
        @pointerdown="
            wake();
            pressed($event);
        "
        @pointerup="released"
        @dblclick="stage.resetView"
    >
        <p v-if="stage.failed.value" class="design-problem">
            This browser can’t draw 3D.
        </p>
        <slot />
    </div>
</template>

<style scoped>
.design-preview {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: #f4f4f5;
}
:global(.dark) .design-preview {
    background-color: #1c1c1f;
}

.design-preview :deep(.model-canvas) {
    display: block;
    width: 100%;
    height: 100%;
}

.design-problem {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted-foreground);
    font-size: 0.8125rem;
}
</style>

<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue';
import { onClickOutside, onKeyStroke } from '@vueuse/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { MODEL_COLOR, modelFormat } from '@/lib/models';
import type { LoadedModel } from './loadModel';
import { dispose, loadModel, paint } from './loadModel';
import { useModelStage } from './useModelStage';

// One 3D model file, to turn and zoom: in the Drive's viewer, or in a note.
// The stage it is shown on (useModelStage) is a design's too.
//
// In a note (`still`), a drag or a wheel over it must still scroll the page,
// so it turns only once clicked or tapped, until a click elsewhere or Escape.
const props = withDefaults(
    defineProps<{
        src: string;
        /** The file's name, which says its format. */
        name?: string;
        color?: string;
        still?: boolean;
        /** Show how big it is, in a corner. */
        showSize?: boolean;
    }>(),
    { name: '', color: '', still: false, showSize: false },
);

const emit = defineEmits<{ ready: []; failed: [message: string] }>();

const host = ref<HTMLElement>();
const state = ref<'loading' | 'ready' | 'failed'>('loading');
const problem = ref('');
const size = ref<{ x: number; y: number; z: number; unit: string } | null>(
    null,
);
const active = ref(false);

const color = computed(() => props.color || MODEL_COLOR);
const turnable = computed(() => !props.still || active.value);
const stage = useModelStage(host, turnable);

let model: LoadedModel | null = null;
let loading: AbortController | null = null;

const failed = (message: string) => {
    state.value = 'failed';
    problem.value = message;
    emit('failed', message);
};

const load = async () => {
    if (stage.failed.value) {
        failed('This browser can’t draw 3D.');

        return;
    }

    loading?.abort();
    loading = new AbortController();
    state.value = 'loading';
    problem.value = '';

    try {
        const loaded = await loadModel(
            props.src,
            modelFormat(props.name),
            color.value,
            loading.signal,
        );

        if (model) {
            dispose(model.object);
        }

        model = loaded;
        const extent = stage.show(model.object);
        // glTF is in metres, CAD files in millimetres by custom; OBJ and PLY
        // say nothing. A glTF smaller than a metre is told in millimetres.
        const metres = model.format === 'glb' || model.format === 'gltf';
        const small = metres && Math.max(extent.x, extent.y, extent.z) < 1;
        const scale = small ? 1000 : 1;
        const unit = small
            ? 'mm'
            : metres
              ? 'm'
              : model.format === 'stl' || model.format === '3mf'
                ? 'mm'
                : '';
        size.value = {
            x: extent.x * scale,
            y: extent.z * scale,
            z: extent.y * scale,
            unit,
        };
        state.value = 'ready';

        // Said once it is on the screen, so a printer waiting for it sees it
        requestAnimationFrame(() => requestAnimationFrame(() => emit('ready')));
    } catch (error) {
        if ((error as Error).name !== 'AbortError') {
            failed((error as Error).message || 'Couldn’t show this model.');
        }
    }
};

watch(() => props.src, load);
watch(color, (now) => {
    if (model) {
        paint(model, now);
        stage.draw();
    }
});

onMounted(load);
onBeforeUnmount(() => {
    loading?.abort();

    if (model) {
        dispose(model.object);
    }
});

// ---- turning it ----

onClickOutside(host, () => (active.value = false));
onKeyStroke('Escape', () => (active.value = false));

const wake = () => {
    if (props.still && state.value === 'ready') {
        active.value = true;
    }
};

const shownSize = computed(() => {
    if (!size.value) {
        return '';
    }

    const { x, y, z, unit } = size.value;
    const round = (value: number) =>
        Number(value.toPrecision(value < 10 ? 2 : 3)).toLocaleString();

    return `${round(x)} × ${round(y)} × ${round(z)}${unit ? ` ${unit}` : ''}`;
});
</script>

<template>
    <div
        ref="host"
        class="model-viewer"
        :class="{ 'is-still': still && !active, 'is-active': still && active }"
        data-test="model-viewer"
        :data-state="state"
        @pointerdown="wake"
        @dblclick="stage.resetView"
    >
        <div v-if="state === 'loading'" class="model-overlay">
            <LoaderCircle class="size-5 animate-spin" />
        </div>
        <p
            v-else-if="state === 'failed'"
            class="model-overlay model-problem"
            data-test="model-problem"
        >
            {{ problem }}
        </p>
        <template v-else>
            <span
                v-if="still && !active"
                class="model-hint"
                data-test="model-hint"
                >Click to turn</span
            >
            <span v-if="showSize && shownSize" class="model-size">{{
                shownSize
            }}</span>
        </template>
    </div>
</template>

<style scoped>
.model-viewer {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: #f4f4f5;
}
:global(.dark .model-viewer) {
    background-color: #1c1c1f;
}

.model-viewer :deep(.model-canvas) {
    display: block;
    width: 100%;
    height: 100%;
}

/* Still in a note: the page scrolls through it until it is clicked */
.model-viewer.is-still :deep(.model-canvas) {
    cursor: pointer;
}

.model-viewer.is-active {
    box-shadow: inset 0 0 0 2px var(--ring);
}

.model-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    color: var(--muted-foreground);
    font-size: 0.8125rem;
    text-align: center;
}

.model-hint,
.model-size {
    position: absolute;
    bottom: 0.5rem;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    background-color: rgb(0 0 0 / 0.45);
    color: white;
    font-size: 0.6875rem;
    pointer-events: none;
}
.model-hint {
    right: 0.5rem;
}
.model-size {
    left: 0.5rem;
}

@media (hover: none) {
    .model-hint {
        font-size: 0;
    }
    .model-hint::after {
        content: 'Tap to turn';
        font-size: 0.6875rem;
    }
}

@media print {
    .model-hint {
        display: none;
    }
}
</style>

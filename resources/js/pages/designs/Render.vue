<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import {
    computed,
    nextTick,
    ref,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { VIEW_LABELS, VIEW_SETS } from '@/components/model/views';
import type { ViewName } from '@/components/model/views';
import DesignPreview from '@/features/designs/components/DesignPreview.vue';
import type { Built, Components } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { UNITS, parseDesign } from '@/features/designs/lang/parse';
import { markEditorReady } from '@/lib/printReady';

// A design drawn for the renderer (App\Support\Design\DesignRender) and
// nothing else: as first seen in 3D, or from several sides at once, each
// named -- a picture for MCP to look its work over with -- or as a list
// shows it ("list", 480 by 360, framed close). Built here as on its page;
// the renderer sizes the window to fit.
const props = defineProps<{
    title: string;
    source: string;
    components: Components;
    views: '3d' | 'four' | 'six' | 'list';
}>();

const names = computed<ViewName[]>(() =>
    props.views === '3d' || props.views === 'list'
        ? ['3d']
        : VIEW_SETS[props.views],
);
/** How big each picture is, so the sheet comes out the size asked for. */
const size = computed(() =>
    props.views === '3d' ? 1024 : props.views === 'four' ? 512 : 400,
);
const listed = props.views === 'list';

const read = parseDesign(props.source);
const built = shallowRef<Built | null>(null);
const problem = ref('');
const preview = useTemplateRef<InstanceType<typeof DesignPreview>>('preview');
const pictures = ref<Record<string, string>>({});

void import('@/features/designs/engine/build')
    .then(({ buildDesign }) =>
        buildDesign(
            evaluateDesign(read).parts,
            UNITS[read.settings.units],
            props.components,
        ),
    )
    .then((done) => (built.value = done))
    .catch((error: Error) => {
        problem.value = error.message || 'It could not be built.';
        markEditorReady();
    });

// Drawn on the preview, then pictured from each side
watch(built, async () => {
    await nextTick();
    requestAnimationFrame(() => {
        pictures.value = listed
            ? { '3d': preview.value?.picture(480) ?? '' }
            : (preview.value?.views(names.value, size.value) ?? {});

        // The renderer waits for this, then for the pictures to load
        markEditorReady();
    });
});
</script>

<template>
    <Head :title="title || 'Design'" />

    <div class="render-design" data-test="design-render">
        <p v-if="problem" class="render-problem">{{ problem }}</p>
        <div
            v-else
            class="render-sheet"
            :style="{
                gridTemplateColumns: `repeat(${views === 'six' ? 3 : views === 'four' ? 2 : 1}, ${listed ? 480 : size}px)`,
            }"
        >
            <figure v-for="name in names" :key="name" class="render-view">
                <img
                    v-if="pictures[name]"
                    :src="pictures[name]"
                    :width="listed ? 480 : size"
                    :height="listed ? 360 : size"
                    :alt="VIEW_LABELS[name]"
                />
                <figcaption v-if="views !== '3d' && !listed">
                    {{ VIEW_LABELS[name] }}
                </figcaption>
            </figure>
        </div>

        <!-- Where it is drawn, out of the picture -->
        <div class="render-stage">
            <DesignPreview
                ref="preview"
                :built="built"
                :color="read.settings.color"
                :holes="true"
            />
        </div>
    </div>
</template>

<style scoped>
.render-design {
    background: #f4f4f5;
    min-height: 100vh;
}

.render-sheet {
    display: grid;
    gap: 0;
}

.render-view {
    position: relative;
    margin: 0;
}
.render-view img {
    display: block;
}
.render-view figcaption {
    position: absolute;
    top: 10px;
    left: 10px;
    padding: 2px 10px;
    border-radius: 999px;
    background: rgb(0 0 0 / 0.6);
    color: white;
    font:
        600 15px/1.4 system-ui,
        sans-serif;
}

.render-stage {
    position: fixed;
    top: 0;
    left: -2000px;
    width: 600px;
    height: 600px;
}

.render-problem {
    padding: 2rem;
    font:
        15px/1.5 system-ui,
        sans-serif;
    color: #b91c1c;
}
</style>

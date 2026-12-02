<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { onMounted, useTemplateRef } from 'vue';
import BoardView from '@/features/boards/drawing/BoardView.vue';
import type { OwnFontFile } from '@/features/boards/drawing/ownFonts';
import { registerOwnFonts } from '@/features/boards/drawing/ownFonts';
import type { Deck } from '@/features/boards/deck/deck';
import type { Item } from '@/features/boards/model/items';
import { PRINT_READY_ATTR, markEditorReady } from '@/lib/printReady';

// A board drawn for the renderer (App\Support\Board\BoardRender) and nothing else:
// as a picture -- one frame, or everything -- or as pages, a frame to each,
// for a PDF. The renderer sizes the window (or the paper) to fit. Or, to be
// exported (#207), drawn as SVG or as a PNG with nothing behind it, the file
// written on the page's root (data-run-done) for the browser to take back.
const props = defineProps<{
    items: Item[];
    mode: 'picture' | 'pages' | 'export';
    frame: string | null;
    frames: string[];
    deck: Deck | null;
    title: string;
    /** For an export: which file, nothing behind it, and its size. */
    format?: 'svg' | 'png' | null;
    clear?: boolean;
    width?: number | null;
    height?: number | null;
    /** An SVG's words as outlines (#210). */
    outline?: boolean;
    /** Its space's fonts, by links this page may follow (#211). */
    fonts?: OwnFontFile[];
}>();

registerOwnFonts(props.fonts);

// An export is laid out at its own size, whatever the window it opens in
const exportSize =
    props.mode === 'export' && props.width && props.height
        ? { width: `${props.width}px`, height: `${props.height}px` }
        : undefined;

const view = useTemplateRef<InstanceType<typeof BoardView>>('view');

/** Once the page's typefaces are here and it has drawn, the file it makes. */
const exported = async () => {
    const said = (what: object) =>
        (document.documentElement.dataset.runDone = JSON.stringify(what));

    try {
        await until(
            () =>
                document.documentElement.getAttribute(PRINT_READY_ATTR) ===
                    '1' && !!view.value,
        );
        await document.fonts.ready;

        const file =
            props.format === 'svg'
                ? await view.value!.svg(props.outline ?? false)
                : await view.value!.png(props.width ?? 1600);

        said(file ? { file } : { error: 'Nothing was drawn.' });
    } catch (error) {
        said({ error: error instanceof Error ? error.message : String(error) });
    }
};

/** Answers once `ready` says so, looked at each frame. */
const until = async (ready: () => boolean) => {
    while (!ready()) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
    }
};

// A board with no frames prints as one page of everything
const pages = props.frames.length ? props.frames : [null];

// Drawn: the renderer waits for this, then for the pictures to finish loading
onMounted(() => {
    markEditorReady();

    if (props.mode === 'export') {
        void exported();
    }
});
</script>

<template>
    <Head title="Board" />

    <div
        v-if="mode === 'picture' || mode === 'export'"
        class="render-picture"
        :class="{ 'is-clear': clear }"
        :style="exportSize"
    >
        <BoardView
            ref="view"
            :items="items"
            :frame="frame"
            :bare="!!frame"
            :padding="frame ? 0 : 24"
            :deck="deck"
            :title="title"
            :clear="clear"
            plain
        />
    </div>

    <template v-else>
        <div
            v-for="(page, index) in pages"
            :key="page ?? `whole-${index}`"
            class="render-page"
        >
            <BoardView
                :items="items"
                :frame="page"
                :bare="!!page"
                :padding="page ? 0 : 24"
                :deck="deck"
                :title="title"
                plain
            />
        </div>
    </template>
</template>

<style scoped>
.render-picture {
    width: 100vw;
    height: 100vh;
}

/* One frame to a sheet of paper the size of the frame */
.render-page {
    width: 100vw;
    height: 100vh;
    overflow: hidden;
    break-after: page;
}
.render-page:last-child {
    break-after: auto;
}

.render-picture.is-clear {
    background: transparent;
}

:global(html),
:global(body) {
    margin: 0;
    overflow: hidden;
}
</style>

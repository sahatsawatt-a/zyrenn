<script setup lang="ts">
import { caretAfterBlock } from '@/features/notes/lib/links';
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { Box, Maximize } from '@lucide/vue';
import {
    computed,
    defineAsyncComponent,
    onBeforeUnmount,
    ref,
    watch,
} from 'vue';
import Tip from '@/components/common/Tip.vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { MODEL_COLOR, keepsItsColours, modelFormat } from '@/lib/models';
import type { ModelBlockFile } from '@/features/notes/lib/model';
import { readModelFence, writeModelFence } from '@/features/notes/lib/model';
import ColourPicker from '@/features/boards/inspector/ColourPicker.vue';
import { holdPrint } from '@/lib/printReady';
import type { DesignChoice } from '@/features/designs/lib/designs';
import { show as designPage } from '@/routes/designs';

// A 3D model from the Drive, shown in the note to be turned: an enclosure, a
// board, a part. Kept as a ```model fence (file, name, colour), so the
// Markdown says what it is. It stays still until clicked, so the page
// scrolls past it, and it is drawn once for paper. Or one of the space's
// designs (design: its ref), built as it is now.
const props = defineProps<NodeViewProps>();

// The PDF printer waits for the model to be drawn (see printReady)
const releasePrint = holdPrint();
onBeforeUnmount(releasePrint);

const kept = computed(() => readModelFence(props.node.textContent));
const editable = computed(() => props.editor.isEditable);

// Nothing to draw: nothing to wait for
watch(
    kept,
    (now) => {
        if (!now) {
            releasePrint();
        }
    },
    { immediate: true },
);

/** Writes the model back into the fence, which is what is saved. */
const write = (next: Partial<ModelBlockFile>) => {
    const from = props.getPos();

    if (typeof from !== 'number') {
        return;
    }

    props.editor
        .chain()
        .focus()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            writeModelFence({ ...kept.value, ...next }),
        )
        .run();
    // The caret out of its hidden text, on the line after it
    caretAfterBlock(props.editor, from);
};

// ---- choosing the file ----

const choosing = ref(false);

const picked = ([chosen]: PickedMedia<'model'>[]) => {
    if (chosen) {
        write({ file: chosen.src, design: '', name: chosen.name, color: '' });
    }
};

// ---- or a design ----

const choosingDesign = ref(false);

const DesignPickerDialog = defineAsyncComponent(
    () => import('@/features/designs/components/DesignPickerDialog.vue'),
);
// Brings Manifold and Three.js with it, so only for a block that shows a design
const DesignView = defineAsyncComponent(
    () => import('@/features/designs/components/DesignView.vue'),
);

const pickedDesign = (design: DesignChoice) =>
    write({ file: '', design: design.ref_id, name: design.title, color: '' });

/** Change what it shows: the same kind of thing as it shows now. */
const change = () => {
    if (kept.value?.design) {
        choosingDesign.value = true;
    } else {
        choosing.value = true;
    }
};

// ---- its colour, for a model without its own ----

const colourable = computed(() => {
    const format =
        kept.value && !kept.value.design ? modelFormat(kept.value.name) : null;

    return editable.value && !!format && !keepsItsColours(format);
});
const colouring = ref(false);

// The board's own picker; "no colour" is the viewer's grey
const colour = (value: string) =>
    write({ color: value === 'transparent' ? '' : value });

// ---- the model ----

// Brings Three.js with it; most notes hold no model, so it comes when needed
const ModelViewer = defineAsyncComponent(
    () => import('@/components/model/ModelViewer.vue'),
);

const viewer = useMediaViewer();
const fullScreen = () =>
    kept.value &&
    viewer.open([
        { type: 'model', src: kept.value.file, title: kept.value.name },
    ]);

const download = computed(() =>
    kept.value ? `${kept.value.file}?download=1` : '',
);
</script>

<template>
    <NodeViewWrapper class="model-block" data-test="model-block">
        <div class="model-toolbar" contenteditable="false">
            <Box class="text-muted-foreground size-3.5 shrink-0" />
            <span v-if="kept" class="model-name" data-test="model-block-name">{{
                kept.name || '3D model'
            }}</span>
            <span v-else class="model-name text-muted-foreground"
                >3D model</span
            >
            <div class="model-actions">
                <Popover v-if="kept && colourable" v-model:open="colouring">
                    <PopoverTrigger as-child>
                        <button type="button" data-test="model-block-colour">
                            Colour
                        </button>
                    </PopoverTrigger>
                    <PopoverContent class="w-64 p-3" align="end">
                        <ColourPicker
                            :model-value="kept.color || MODEL_COLOR"
                            label="Colour"
                            @update:model-value="colour"
                        />
                    </PopoverContent>
                </Popover>
                <button
                    v-if="kept && editable"
                    type="button"
                    data-test="model-block-change"
                    @click="change"
                >
                    Change
                </button>
                <a
                    v-if="kept?.design"
                    :href="designPage.url(kept.design)"
                    data-test="model-block-open-design"
                    >Open design</a
                >
                <a
                    v-else-if="kept"
                    :href="download"
                    data-test="model-block-download"
                    >Download</a
                >
                <Tip v-if="kept && !kept.design" text="Full screen">
                    <button
                        type="button"
                        aria-label="Full screen"
                        data-test="model-block-full"
                        @click="fullScreen"
                    >
                        <Maximize class="size-3.5" />
                    </button>
                </Tip>
            </div>
        </div>

        <div
            v-if="kept"
            class="model-stage"
            contenteditable="false"
            data-test="model-block-stage"
        >
            <DesignView
                v-if="kept.design"
                :key="kept.design"
                :ref-id="kept.design"
                still
                @ready="releasePrint"
                @failed="releasePrint"
            />
            <ModelViewer
                v-else
                :src="kept.file"
                :name="kept.name"
                :color="kept.color"
                still
                @ready="releasePrint"
                @failed="releasePrint"
            />
        </div>
        <div v-else class="model-message" contenteditable="false">
            <div v-if="editable" class="flex flex-wrap justify-center gap-2">
                <button
                    type="button"
                    class="model-choose"
                    data-test="model-block-choose"
                    @click="choosing = true"
                >
                    A 3D file
                </button>
                <button
                    type="button"
                    class="model-choose"
                    data-test="model-block-choose-design"
                    @click="choosingDesign = true"
                >
                    One of your designs
                </button>
            </div>
            <p v-else>No model chosen.</p>
        </div>

        <MediaPickerDialog
            v-if="editable"
            v-model:open="choosing"
            kind="model"
            @insert="picked"
        />
        <DesignPickerDialog
            v-if="editable && choosingDesign"
            v-model:open="choosingDesign"
            @pick="pickedDesign"
        />

        <!-- The fence's own text: the model, kept out of sight -->
        <pre class="model-source"><code /></pre>
    </NodeViewWrapper>
</template>

<style scoped>
.model-block {
    margin: 1rem 0;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background-color: var(--card);
    break-inside: avoid;
}

.model-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.5rem;
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--muted);
    font-size: 0.8125rem;
}

.model-name {
    min-width: 0;
    overflow: hidden;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.model-actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.75rem;
    margin-left: auto;
    font-size: 0.75rem;
}
/* [href], to outweigh the note's own link style (.tiptap a[href]) */
.model-actions a[href],
.model-actions button {
    color: var(--muted-foreground);
    text-decoration: none;
    cursor: pointer;
}
.model-actions a[href]:hover,
.model-actions button:hover {
    color: var(--foreground);
}

.model-stage {
    height: 320px;
}
@media (max-width: 640px) {
    .model-stage {
        height: 240px;
    }
}

.model-message {
    padding: 2rem 1rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
}

.model-choose {
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background-color: var(--background);
    color: var(--foreground);
    cursor: pointer;
}
.model-choose:hover {
    background-color: var(--muted);
}

/* The fence still holds the model; nobody needs to read it here */
.model-source {
    display: none;
}

@media print {
    .model-actions {
        display: none;
    }
}
</style>

<script setup lang="ts">
import { useMutationObserver, useResizeObserver } from '@vueuse/core';
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as En from 'blockly/msg/en';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Rig } from '../../rig';
import { defineBlocks, namesIn, offer, themesOf, toolboxFor } from '../blocks';
import type { Workspace } from '../types';

// The blocks themselves (#153): Blockly, loaded only when a program is
// opened. What it holds is told out as Blockly's JSON a moment after each
// change; JSON brought in (a saved program, an example) is loaded whole.
// The block running now is lit.
const props = defineProps<{
    blocks: Workspace;
    rig: Rig;
    editable: boolean;
    /** The block the program is on now. */
    running: string | null;
    /** A challenge's blocks alone (#165); the whole toolbox when left out. */
    allowed?: string[] | null;
}>();
const emit = defineEmits<{ change: [blocks: Workspace] }>();

Blockly.setLocale(En as unknown as Record<string, string>);
defineBlocks(Blockly);
const themes = themesOf(Blockly);

const host = ref<HTMLDivElement | null>(null);
let workspace: Blockly.WorkspaceSvg | null = null;
/** The last JSON told out: the same coming back in isn't loaded again. */
let told: Workspace | null = null;
let loading = false;

const isDark = () => document.documentElement.classList.contains('dark');
const narrow = () => window.innerWidth < 640;

const load = (blocks: Workspace) => {
    if (!workspace) {
        return;
    }

    offer(props.rig, namesIn(blocks));
    loading = true;
    Blockly.Events.disable();

    try {
        workspace.clear();

        if (blocks.blocks?.blocks?.length) {
            Blockly.serialization.workspaces.load(blocks, workspace);
        } else {
            // A new program starts with where it starts
            const start = workspace.newBlock('robot_start');
            start.moveBy(24, 24);
            start.initSvg();
            start.render();
        }
    } finally {
        Blockly.Events.enable();
        loading = false;
    }

    workspace.clearUndo();
    // Its start in sight, top left, however big it is
    workspace.scrollCenter();
    workspace.scrollBoundsIntoView(workspace.getBlocksBoundingBox(), 16);
};

let timer: ReturnType<typeof setTimeout> | null = null;
const tell = () => {
    timer = null;

    if (workspace) {
        told = Blockly.serialization.workspaces.save(workspace) as Workspace;
        emit('change', told);
    }
};

onMounted(() => {
    offer(props.rig, namesIn(props.blocks));
    workspace = Blockly.inject(host.value!, {
        toolbox: props.editable
            ? toolboxFor(props.rig, props.allowed)
            : undefined,
        readOnly: !props.editable,
        renderer: 'zelos',
        theme: isDark() ? themes.dark : themes.light,
        // Served by the app: nothing fetched from Blockly's own site
        media: '/blockly/',
        sounds: false,
        trashcan: props.editable,
        maxInstances: { robot_start: 1 },
        zoom: {
            controls: true,
            wheel: false,
            pinch: true,
            startScale: narrow() ? 0.55 : 0.65,
            minScale: 0.3,
            maxScale: 1.5,
        },
        move: { scrollbars: true, drag: true, wheel: true },
    });
    // A block not under "when it starts" doesn't run: shown greyed
    workspace.addChangeListener(Blockly.Events.disableOrphans);
    workspace.addChangeListener((event) => {
        if (loading || event.isUiEvent || !props.editable) {
            return;
        }

        if (timer) {
            clearTimeout(timer);
        }

        timer = setTimeout(tell, 250);
    });
    load(props.blocks);
});

watch(
    () => props.blocks,
    (blocks) => {
        if (blocks !== told) {
            load(blocks);
        }
    },
);
watch(
    () => props.rig,
    (rig) => {
        offer(rig, namesIn(props.blocks));

        if (workspace && props.editable) {
            workspace.updateToolbox(toolboxFor(rig, props.allowed));
        }
    },
);
watch(
    () => props.running,
    (id) =>
        workspace?.highlightBlock(id && workspace.getBlockById(id) ? id : null),
);
// Not to be changed while it runs: held so, rather than a change made then
// let go of unsaid. (One drawn to be read only stays so: it has no toolbox.)
watch(
    () => props.editable,
    (editable) => {
        if (workspace?.getToolbox()) {
            workspace.setIsReadOnly(!editable);
        }
    },
);

useMutationObserver(
    document.documentElement,
    () => workspace?.setTheme(isDark() ? themes.dark : themes.light),
    { attributes: true, attributeFilter: ['class'] },
);
useResizeObserver(host, () => workspace && Blockly.svgResize(workspace));

onBeforeUnmount(() => {
    if (timer) {
        clearTimeout(timer);
        tell();
    }

    workspace?.dispose();
    workspace = null;
});
</script>

<template>
    <div
        ref="host"
        class="program-blocks h-[min(58svh,420px)] w-full overflow-hidden rounded-md border"
        data-test="robot-program-blocks"
        :data-running="running ?? ''"
    />
</template>

<style scoped>
/* The categories in the app's own small type, so the blocks get the room */
.program-blocks :deep(.blocklyToolboxCategoryLabel) {
    font: 500 12px var(--font-sans, sans-serif);
}

.program-blocks :deep(.blocklyToolboxCategory) {
    height: 28px;
    line-height: 28px;
    margin-bottom: 0;
}
</style>

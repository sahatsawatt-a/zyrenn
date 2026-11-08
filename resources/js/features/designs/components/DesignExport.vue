<script setup lang="ts">
import {
    Download,
    HardDrive,
    ListOrdered,
    LoaderCircle,
    Printer,
    Scissors,
} from '@lucide/vue';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { driveFileLink, uploadToDrive } from '@/lib/drive';
import BuildGuide from '../assembly/BuildGuide.vue';
import PartsToMake from '../assembly/PartsToMake.vue';
import type { DesignPlan } from '../composables/useDesign';
import type { ExportFormat } from '../engine/export';

// A design out, for printing: as STL or 3MF to the Drive or a download, or
// handed straight to a slicer on this computer; its build guide, and its
// parts to make one by one.
const props = defineProps<{ plan: DesignPlan }>();

const viewer = useMediaViewer();
const exporting = ref(false);
// How it goes together (#156), and what of it is made to do so (#157)
const guideOpen = ref(false);
const makeOpen = ref(false);

const fileOf = async (format: ExportFormat) => {
    const solid = props.plan.built.value?.solid;

    if (!solid) {
        throw new Error('There is nothing solid to save yet.');
    }

    const { exportDesign } = await import('@/features/designs/engine/export');

    return exportDesign(
        solid,
        props.plan.title.value || 'design',
        format,
        props.plan.mmPerUnit.value,
    );
};

const toDrive = async (format: ExportFormat) => {
    exporting.value = true;

    try {
        const stored = await uploadToDrive(await fileOf(format));
        toast.success(`${stored.name} is in the Drive.`, {
            action: {
                label: 'Look at it',
                onClick: () =>
                    viewer.open([
                        { type: 'model', src: stored.url, title: stored.name },
                    ]),
            },
        });
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        exporting.value = false;
    }
};

/**
 * Slicers that open a file from a link of their own kind: the design goes to
 * the Drive as 3MF, and the slicer on this computer is handed a link to it
 * that works for half an hour.
 */
const SLICERS = [
    { key: 'orca', name: 'OrcaSlicer', scheme: 'orcaslicer' },
    { key: 'bambu', name: 'Bambu Studio', scheme: 'bambustudio' },
] as const;

const openIn = async (slicer: (typeof SLICERS)[number]) => {
    exporting.value = true;

    try {
        const stored = await uploadToDrive(await fileOf('3mf'));
        const url = await driveFileLink(stored.ref_id);
        window.location.href = `${slicer.scheme}://open?file=${encodeURIComponent(url)}`;
        toast.success(`Sent to ${slicer.name}.`, {
            description: `Nothing happened? Is ${slicer.name} installed on this computer? ${stored.name} is in the Drive too.`,
        });
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        exporting.value = false;
    }
};

const download = async (format: ExportFormat) => {
    try {
        const file = await fileOf(format);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (error) {
        toast.error((error as Error).message);
    }
};
</script>

<template>
    <BuildGuide v-model:open="guideOpen" :plan="plan" />
    <PartsToMake v-model:open="makeOpen" :plan="plan" />
    <DropdownMenu>
        <DropdownMenuTrigger as-child>
            <Button
                size="sm"
                :disabled="!plan.built.value?.solid || exporting"
                data-test="design-export"
            >
                <LoaderCircle v-if="exporting" class="size-4 animate-spin" />
                <Download v-else class="size-4" />
                Export
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56">
            <DropdownMenuLabel>For a slicer</DropdownMenuLabel>
            <DropdownMenuItem
                data-test="export-stl-drive"
                @select="toDrive('stl')"
            >
                <HardDrive class="size-4" /> STL to the Drive
            </DropdownMenuItem>
            <DropdownMenuItem
                data-test="export-3mf-drive"
                @select="toDrive('3mf')"
            >
                <HardDrive class="size-4" /> 3MF to the Drive
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-test="export-stl" @select="download('stl')">
                <Download class="size-4" /> Download STL
            </DropdownMenuItem>
            <DropdownMenuItem data-test="export-3mf" @select="download('3mf')">
                <Download class="size-4" /> Download 3MF
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>For other 3D tools</DropdownMenuLabel>
            <DropdownMenuItem data-test="export-obj" @select="download('obj')">
                <Download class="size-4" /> Download OBJ
            </DropdownMenuItem>
            <DropdownMenuItem data-test="export-glb" @select="download('glb')">
                <Download class="size-4" /> Download GLB
            </DropdownMenuItem>
            <DropdownMenuItem
                data-test="export-glb-drive"
                @select="toDrive('glb')"
            >
                <HardDrive class="size-4" /> GLB to the Drive
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>To make it</DropdownMenuLabel>
            <DropdownMenuItem
                data-test="export-guide"
                @select="guideOpen = true"
            >
                <ListOrdered class="size-4" /> Build guide
            </DropdownMenuItem>
            <DropdownMenuItem
                data-test="export-parts"
                @select="makeOpen = true"
            >
                <Scissors class="size-4" /> Parts to make
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>To print now</DropdownMenuLabel>
            <DropdownMenuItem
                v-for="slicer in SLICERS"
                :key="slicer.key"
                :data-test="`export-${slicer.key}`"
                @select="openIn(slicer)"
            >
                <Printer class="size-4" /> Open in
                {{ slicer.name }}
            </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>
</template>

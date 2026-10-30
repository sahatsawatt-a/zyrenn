<script setup lang="ts">
import { Head, Link, router, setLayoutProps } from '@inertiajs/vue3';
import {
    AlertTriangle,
    Check,
    CloudOff,
    Download,
    HardDrive,
    LoaderCircle,
    Maximize,
    Printer,
    Code,
    Eye,
    Grid2x2,
    LayoutGrid,
    Package,
    Rotate3d,
    X,
} from '@lucide/vue';
import { useEventListener, useMediaQuery } from '@vueuse/core';
import {
    computed,
    nextTick,
    ref,
    useTemplateRef,
    watch,
    watchEffect,
} from 'vue';
import { toast } from 'vue-sonner';
import CodeEditor from '@/components/common/CodeEditor.vue';
import FoldSection from '@/components/common/FoldSection.vue';
import RangeField from '@/components/common/RangeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import MediaViewer from '@/components/media/MediaViewer.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import ColourPicker from '@/features/boards/inspector/ColourPicker.vue';
import { MODEL_COLOR } from '@/lib/models';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { usePresence } from '@/composables/usePresence';
import { VIEW_LABELS, VIEW_SETS } from '@/components/model/views';
import type { ViewName } from '@/components/model/views';
import DesignPreview from '@/features/designs/components/DesignPreview.vue';
import DesignViews from '@/features/designs/components/DesignViews.vue';
import HandTools from '@/features/designs/components/HandTools.vue';
import PartPanel from '@/features/designs/components/PartPanel.vue';
import PartsList from '@/features/designs/components/PartsList.vue';
import SizesPanel from '@/features/designs/components/SizesPanel.vue';
import type { HandleMode } from '@/features/designs/composables/useHandles';
import { useDesign } from '@/features/designs/composables/useDesign';
import type { OpenDesign } from '@/features/designs/composables/useDesign';
import type { ExportFormat } from '@/features/designs/engine/export';
import { keepCodeOpen } from '@/features/designs/lib/designs';
import type { DesignChoice } from '@/features/designs/lib/designs';
import type { Components } from '@/features/designs/engine/build';
import DesignPickerDialog from '@/features/designs/components/DesignPickerDialog.vue';
import { SHAPE_PALETTE } from '@/features/designs/lib/shapes';
import type { BasicShape } from '@/features/designs/lang/parse';
import { driveFileLink, uploadToDrive } from '@/lib/drive';
import { canChange, owned } from '@/lib/projects';
import { index as partsPage } from '@/routes/parts';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { filledNames } from '@/features/circuits/edits';
import { index as ownIndex, show } from '@/routes/designs';
import { index as projectIndex } from '@/routes/projects/designs';

// A design: built by hand on one side -- a palette of shapes, its parts in
// order, a panel for the part picked, its sizes -- or, behind Code, its
// text; the part as it is built on the other, holes faint, the part picked
// outlined; and out to the Drive or a download as STL or 3MF for a slicer.
// Whatever the builder does is written into the text (useDesign), which
// stays what the design is. On a phone the part is on top, the builder
// below it, and a picked part's panel comes up as a sheet.

const props = defineProps<{
    design: OpenDesign & { updated_at: string };
    breadcrumbs: { ref_id: string; name: string }[];
    // Whether this person opens designs on their text
    code: boolean;
    /** The designs it uses whole, to build it with. */
    components: Components;
    // The system's own design it stands in for: "system:aa_cell", "model:bb_led"
    system?: string | null;
}>();

// One of the system's own, as an admin changes it: what it is, and the names
// a part's value colours, said over its text
const systemPart = computed(() => {
    const name = props.system;

    if (!name) {
        return null;
    }

    const part = name.startsWith('model:') ? name.slice(6) : null;

    return {
        what: part
            ? `3D model of the ${symbolOf(part)?.label ?? part}`
            : `${name.slice(7).replace(/_/g, ' ')} design`,
        fills: part ? filledNames(part) : [],
        // Its page among the parts: the part it is the 3D model of, or itself
        key: part ?? name,
    };
});

const editable = canChange();
const preview = useTemplateRef<InstanceType<typeof DesignPreview>>('preview');
const editor = useTemplateRef<InstanceType<typeof CodeEditor>>('editor');
const plan = useDesign(
    props.design,
    editable,
    () => preview.value?.picture(480) ?? null,
    props.components,
);

const index = owned(ownIndex, projectIndex);
watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            { title: 'Designs', href: index() },
            ...props.breadcrumbs.map((crumb) => ({
                title: crumb.name,
                href: index({ query: { folder: crumb.ref_id } }),
            })),
            {
                title: plan.title.value || 'Untitled design',
                href: show(props.design.ref_id),
            },
        ],
    }),
);

// ---- what is shown ----

const showHoles = ref(true);
const mode = ref<HandleMode>('move');
const snap = ref(1);
const phone = useMediaQuery('(max-width: 767px)');

// The text, behind Code: shut until the person opens it, then as they left it
const codeOpen = ref(props.code);

// Ctrl+Z steps back, Ctrl+Shift+Z (or Ctrl+Y) on again -- outside a field
// or the text, which keep their own
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const at = event.target as HTMLElement | null;

    if (
        !editable ||
        !(event.ctrlKey || event.metaKey) ||
        (key !== 'z' && key !== 'y') ||
        at?.closest(
            'input, textarea, select, [contenteditable="true"], .cm-editor',
        )
    ) {
        return;
    }

    event.preventDefault();

    if (key === 'y' || event.shiftKey) {
        plan.redo();
    } else {
        plan.undo();
    }
});
const toggleCode = async () => {
    codeOpen.value = !codeOpen.value;
    void keepCodeOpen(codeOpen.value).catch(() => {});

    if (codeOpen.value && plan.selectedLine.value) {
        await nextTick();
        editor.value?.goTo(plan.selectedLine.value, false);
    }
};

// On a desk the parts and sizes start open; on a phone, folded
const partsOpen = ref(!phone.value);
const sizesOpen = ref(!phone.value);

/** A new part from the palette, picked, and the preview shows all of it. */
const addShape = (kind: BasicShape) => {
    plan.add(kind);
    preview.value?.frameNext();
};

/** Another design to use whole, chosen from the space's. */
const pickingComponent = ref(false);
const addComponent = (design: DesignChoice) => {
    plan.addComponent(design.ref_id, design.title);
    preview.value?.frameNext();
};

// ---- Preview: nothing changes, it is only looked at ----

const previewing = ref(false);

/** On a desk, building by hand: the part picked has its settings down the right. */
const sideShown = computed(
    () => !phone.value && editable && !previewing.value && !codeOpen.value,
);
/** Turned by hand, or seen from several sides at once. */
const look = ref<'turn' | 'four' | 'six'>('turn');
const pictures = ref<Record<string, string>>({});
const viewNames = computed<ViewName[]>(() =>
    look.value === 'turn' ? [] : VIEW_SETS[look.value],
);

/** The views drawn again: the design or its holes changed, or more views asked for. */
const drawViews = async () => {
    if (!previewing.value || look.value === 'turn') {
        return;
    }

    // Once the preview has drawn what changed
    await nextTick();
    requestAnimationFrame(() => {
        pictures.value = preview.value?.views(viewNames.value, 480) ?? {};
    });
};

watch(
    [
        previewing,
        look,
        () => plan.built.value,
        showHoles,
        () => plan.read.value.settings.color,
    ],
    drawViews,
    { flush: 'post' },
);

/** A view picked from the several: looked at from there, to turn by hand. */
const lookFrom = async (name: ViewName) => {
    look.value = 'turn';
    await nextTick();
    preview.value?.lookFrom(name);
};

const togglePreview = () => {
    previewing.value = !previewing.value;
};

const sheetOpen = computed(
    () =>
        phone.value &&
        !codeOpen.value &&
        !previewing.value &&
        plan.selected.value !== null,
);
const sliders = computed(() =>
    plan.worked.value.sizes.filter((size) => size.range),
);
const sizeNames = computed(() =>
    plan.read.value.sizes.map((size) => size.name),
);
const problemLines = computed(() =>
    plan.problems.value.map((problem) => problem.line),
);

const round = (value: number) =>
    Number(value.toPrecision(value < 10 ? 2 : 3)).toLocaleString();
const statsLine = computed(() => {
    const stats = plan.stats.value;

    if (!stats) {
        return '';
    }

    const size = `${stats.size.map(round).join(' × ')} ${stats.units}`;

    // A part's volume and print weight; a room's or a house's in cubic metres
    return stats.grams !== null
        ? `${size} · ${round(stats.cm3)} cm³ · about ${round(stats.grams)} g of PLA`
        : `${size} · ${round(stats.cm3 / 1e6)} m³`;
});

/** A part clicked on the preview: chosen, and the text's cursor on its line. */
const choose = (name: string | null) => {
    plan.select(name);

    if (plan.selectedLine.value) {
        editor.value?.goTo(plan.selectedLine.value, false);
    }
};

/** A problem's line, in the text: Code opens first if it is shut. */
const goTo = async (line: number) => {
    if (!codeOpen.value) {
        codeOpen.value = true;
        void keepCodeOpen(true).catch(() => {});
    }

    await nextTick();
    requestAnimationFrame(() => editor.value?.goTo(line));
};

// ---- out, for printing ----

const viewer = useMediaViewer();
const exporting = ref(false);

const fileOf = async (format: ExportFormat) => {
    const solid = plan.built.value?.solid;

    if (!solid) {
        throw new Error('There is nothing solid to save yet.');
    }

    const { exportDesign } = await import('@/features/designs/engine/export');

    return exportDesign(
        solid,
        plan.title.value || 'design',
        format,
        plan.mmPerUnit.value,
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

// ---- someone else saved ----

const theirs = () =>
    router.reload({
        only: ['design'],
        onSuccess: () => plan.catchUp(props.design),
    });

usePresence(
    () => `designs.${props.design.ref_id}`,
    {
        changed: (change: {
            change: 'saved' | 'deleted';
            revision: number;
        }) => {
            if (change.change === 'deleted') {
                toast.info('Someone deleted this design.');
                router.visit(index());
            } else if (plan.canCatchUp(change.revision)) {
                theirs();
            }
        },
    },
    // Back after a break: theirs, if it is newer and nothing waits here
    theirs,
);

const conflictOpen = computed({
    get: () => plan.conflict.value !== null,
    set: () => {},
});
</script>

<template>
    <Head :title="plan.title.value || 'Untitled design'" />

    <div
        class="flex h-[calc(100svh-4rem)] flex-col overflow-hidden md:grid md:grid-cols-[minmax(240px,300px)_1fr] xl:grid-cols-[minmax(300px,380px)_1fr]"
        data-test="design-page"
    >
        <!-- The part: first on a phone, on the right on a desk -->
        <div
            class="relative shrink-0 border-b md:order-2 md:flex md:h-auto md:min-w-0 md:border-b-0 md:border-l"
            :class="previewing ? 'h-[68svh]' : 'h-[42svh]'"
        >
            <DesignPreview
                ref="preview"
                class="min-w-0 flex-1"
                :built="plan.built.value"
                :selected="previewing ? null : plan.selected.value"
                :color="plan.read.value.settings.color"
                :holes="showHoles"
                :parts="plan.worked.value.parts"
                :editable="editable && !previewing"
                :mode="mode"
                :snap="snap"
                @select="choose"
                @change="plan.handle"
            >
                <!-- In Preview: how to look, in place of the tools -->
                <div
                    v-if="previewing"
                    class="absolute top-2 left-2 z-20 flex max-w-[calc(100%-9rem)] flex-wrap items-center gap-1.5"
                    data-test="preview-tools"
                >
                    <SegmentTabs
                        v-model="look"
                        label="Look"
                        class="bg-background/80 backdrop-blur"
                        :options="[
                            {
                                value: 'turn',
                                label: phone ? '' : 'Turn it',
                                title: 'One view to turn yourself',
                                icon: Rotate3d,
                                test: 'look-turn',
                            },
                            {
                                value: 'four',
                                label: phone ? '' : '4 views',
                                title: 'Front, right, top and 3D at once',
                                icon: Grid2x2,
                                test: 'look-four',
                            },
                            {
                                value: 'six',
                                label: phone ? '' : 'All sides',
                                title: 'Every side, and 3D, at once',
                                icon: LayoutGrid,
                                test: 'look-six',
                            },
                        ]"
                    />
                    <div
                        v-if="look === 'turn'"
                        class="bg-background/80 flex flex-wrap items-center gap-0.5 rounded-md border p-0.5 backdrop-blur"
                        role="group"
                        aria-label="Look from"
                    >
                        <button
                            v-for="name in VIEW_SETS.six"
                            :key="name"
                            type="button"
                            class="hover:bg-accent h-9 rounded px-2.5 text-sm md:h-7 md:px-2 md:text-xs"
                            :data-test="`look-from-${name}`"
                            @click="preview?.lookFrom(name)"
                        >
                            {{ VIEW_LABELS[name] }}
                        </button>
                    </div>
                </div>
                <DesignViews
                    v-if="previewing && look !== 'turn'"
                    class="bg-muted/95 absolute inset-x-0 top-12 bottom-0 z-10"
                    :names="viewNames"
                    :pictures="pictures"
                    @pick="lookFrom"
                />
                <!-- One row: the tools wrap, rather than run under what is on the right -->
                <div
                    class="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start gap-1.5"
                >
                    <HandTools
                        v-if="editable && !previewing"
                        v-model:mode="mode"
                        v-model:snap="snap"
                        :plan="plan"
                        @added="preview?.frameNext()"
                        class="pointer-events-auto min-w-0"
                    />
                    <div
                        class="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5"
                    >
                        <!-- The board's own colour picker, for the whole design -->
                        <Tip v-if="editable && !previewing" text="Colour">
                            <span class="inline-flex">
                                <Popover>
                                    <PopoverTrigger as-child>
                                        <button
                                            type="button"
                                            class="bg-background/80 flex size-8 items-center justify-center rounded-md border backdrop-blur"
                                            aria-label="Colour"
                                            data-test="design-colour"
                                        >
                                            <span
                                                class="size-4 rounded-full border"
                                                :style="{
                                                    background:
                                                        plan.read.value.settings
                                                            .color ||
                                                        MODEL_COLOR,
                                                }"
                                            />
                                        </button>
                                    </PopoverTrigger>
                                    <PopoverContent
                                        class="w-64 p-3"
                                        align="end"
                                    >
                                        <ColourPicker
                                            :model-value="
                                                plan.read.value.settings
                                                    .color || MODEL_COLOR
                                            "
                                            label="Colour"
                                            @update:model-value="
                                                plan.paint(
                                                    $event === 'transparent'
                                                        ? null
                                                        : $event,
                                                )
                                            "
                                        />
                                    </PopoverContent>
                                </Popover>
                            </span>
                        </Tip>
                        <label
                            class="bg-background/80 flex h-8 items-center gap-2 rounded-md border px-2 text-xs backdrop-blur"
                        >
                            <Switch
                                v-model="showHoles"
                                data-test="design-holes"
                            />
                            Holes
                        </label>
                        <Tip
                            :text="
                                previewing
                                    ? 'Back to changing it'
                                    : 'Preview: look it over, with nothing to change by accident'
                            "
                        >
                            <Button
                                variant="outline"
                                size="sm"
                                class="h-8 gap-1.5 backdrop-blur"
                                :class="
                                    previewing
                                        ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground border-transparent'
                                        : 'bg-background/80'
                                "
                                :aria-pressed="previewing"
                                data-test="design-preview-toggle"
                                @click="togglePreview"
                            >
                                <Eye class="size-4" />
                                <span class="max-sm:hidden">{{
                                    previewing ? 'Done' : 'Preview'
                                }}</span>
                            </Button>
                        </Tip>
                        <Tip text="Look at it from the start (or double-click)">
                            <Button
                                variant="outline"
                                size="icon"
                                class="bg-background/80 size-8 backdrop-blur"
                                aria-label="Look at it from the start"
                                @click="preview?.resetView()"
                            >
                                <Maximize class="size-4" />
                            </Button>
                        </Tip>
                    </div>
                </div>
                <p
                    v-if="statsLine"
                    class="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-black/45 px-2.5 py-0.5 text-[11px] text-white"
                    data-test="design-stats"
                >
                    {{ statsLine }}
                </p>
                <LoaderCircle
                    v-if="plan.building.value"
                    class="text-muted-foreground absolute right-3 bottom-3 size-4 animate-spin"
                />
            </DesignPreview>
            <!-- On a desk the part picked has its settings down the right, as
             a board's selection does: always there while it is changed, so
             the view never jumps as parts are picked; on a phone, a sheet -->
            <aside
                v-if="sideShown"
                class="bg-background flex w-[21rem] shrink-0 flex-col border-l"
                aria-label="The part picked"
                data-test="design-side"
            >
                <template v-if="plan.selected.value">
                    <div
                        class="flex items-center gap-2 border-b px-3 py-2"
                        data-test="design-part"
                    >
                        <span
                            class="min-w-0 flex-1 truncate text-sm font-medium"
                            >{{ plan.selected.value }}</span
                        >
                        <Tip text="Let it go">
                            <button
                                type="button"
                                class="text-muted-foreground hover:text-foreground flex size-7 items-center justify-center rounded"
                                aria-label="Close"
                                data-test="design-part-close"
                                @click="choose(null)"
                            >
                                <X class="size-4" />
                            </button>
                        </Tip>
                    </div>
                    <div class="min-h-0 flex-1 overflow-y-auto p-3">
                        <PartPanel
                            :key="plan.selected.value"
                            :plan="plan"
                            :name="plan.selected.value"
                        />
                    </div>
                </template>
                <p
                    v-else
                    class="text-muted-foreground p-4 text-sm"
                    data-test="design-side-empty"
                >
                    Pick a part, on the preview or in the list, to change it
                    here.
                </p>
            </aside>
        </div>

        <!-- Its sizes and its text -->
        <div class="flex min-h-0 flex-1 flex-col gap-3 p-3 md:order-1">
            <!-- The system's own: changed here, changed for everyone -->
            <p
                v-if="systemPart"
                class="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100"
                data-test="design-system"
            >
                The system's own {{ systemPart.what }}: what is saved here is
                what the app draws for everyone.
                <template v-if="systemPart.fills.length">
                    Parts named {{ systemPart.fills.join(', ') }} take their
                    colours from the part's value.
                </template>
                <Link
                    :href="partsPage(systemPart.key)"
                    class="font-medium underline"
                >
                    Its page in Parts
                </Link>
            </p>
            <div class="flex items-center gap-2">
                <input
                    v-model="plan.title.value"
                    :readonly="!editable || previewing"
                    class="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none"
                    placeholder="Untitled design"
                    aria-label="Title"
                    data-test="design-title"
                />
                <Tip
                    :text="
                        plan.status.value === 'error'
                            ? `Not saved: ${plan.saveError.value}`
                            : plan.status.value === 'saved'
                              ? 'Saved'
                              : 'Saving…'
                    "
                >
                    <button
                        type="button"
                        class="text-muted-foreground flex size-7 items-center justify-center"
                        :aria-label="plan.status.value"
                        data-test="design-save-state"
                        :data-state="plan.status.value"
                        @click="plan.status.value === 'error' && plan.retry()"
                    >
                        <CloudOff
                            v-if="plan.status.value === 'error'"
                            class="text-destructive size-4"
                        />
                        <Check
                            v-else-if="plan.status.value === 'saved'"
                            class="size-4"
                        />
                        <LoaderCircle v-else class="size-4 animate-spin" />
                    </button>
                </Tip>
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            size="sm"
                            :disabled="!plan.built.value?.solid || exporting"
                            data-test="design-export"
                        >
                            <LoaderCircle
                                v-if="exporting"
                                class="size-4 animate-spin"
                            />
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
                        <DropdownMenuItem
                            data-test="export-stl"
                            @select="download('stl')"
                        >
                            <Download class="size-4" /> Download STL
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            data-test="export-3mf"
                            @select="download('3mf')"
                        >
                            <Download class="size-4" /> Download 3MF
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
            </div>

            <p
                v-if="previewing"
                class="bg-muted text-muted-foreground rounded-md px-3 py-2 text-xs"
                data-test="design-paused"
            >
                Previewing: changes are paused. Press Done to change it again.
            </p>
            <div
                class="flex min-h-0 flex-1 flex-col gap-3"
                :class="{ 'pointer-events-none opacity-50': previewing }"
                :inert="previewing"
            >
                <!-- A shape to add, and the text behind Code: either goes onto
                     a line of its own where they don't fit side by side -->
                <div class="flex flex-wrap items-center gap-1.5">
                    <div
                        v-if="editable && !codeOpen"
                        class="flex flex-wrap items-center gap-0.5 rounded-md border p-0.5"
                        role="group"
                        aria-label="Add a part"
                        data-test="design-palette"
                    >
                        <span
                            class="text-muted-foreground px-1.5 text-xs max-sm:hidden"
                            >Add</span
                        >
                        <Tip
                            v-for="shape in SHAPE_PALETTE"
                            :key="shape.kind"
                            :text="`Add a ${shape.label.toLowerCase()}`"
                        >
                            <button
                                type="button"
                                class="hover:bg-accent text-muted-foreground hover:text-foreground flex size-10 items-center justify-center rounded md:size-7"
                                :aria-label="`Add a ${shape.label.toLowerCase()}`"
                                :data-test="`palette-${shape.kind}`"
                                @click="addShape(shape.kind)"
                            >
                                <component :is="shape.icon" class="size-4" />
                            </button>
                        </Tip>
                        <Tip text="Use another design whole">
                            <button
                                type="button"
                                class="hover:bg-accent text-muted-foreground hover:text-foreground flex size-10 items-center justify-center rounded md:size-7"
                                aria-label="Use another design whole"
                                data-test="palette-component"
                                @click="pickingComponent = true"
                            >
                                <Package class="size-4" />
                            </button>
                        </Tip>
                    </div>
                    <Tip
                        :text="
                            codeOpen
                                ? 'Back to building by hand'
                                : 'The design as text, to read or write'
                        "
                    >
                        <Button
                            variant="outline"
                            size="sm"
                            class="ml-auto h-10 gap-1.5 md:h-8"
                            :class="{
                                'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground border-transparent':
                                    codeOpen,
                            }"
                            :aria-pressed="codeOpen"
                            data-test="design-code-toggle"
                            @click="toggleCode"
                        >
                            <Code class="size-4" /> Code
                        </Button>
                    </Tip>
                </div>

                <!-- Built by hand: the parts in order, the one picked, the sizes -->
                <div
                    v-if="!codeOpen"
                    class="-mx-3 min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3"
                    data-test="design-builder"
                >
                    <FoldSection
                        v-model:open="partsOpen"
                        title="Parts"
                        :hint="`${plan.read.value.parts.length} · each added to or cut from those above`"
                        data-test="design-parts"
                    >
                        <PartsList
                            :plan="plan"
                            :editable="editable"
                            @pick="choose"
                        />
                        <p
                            v-if="!plan.read.value.parts.length"
                            class="text-muted-foreground py-2 text-xs"
                        >
                            Nothing yet: add a shape from the row above.
                        </p>
                    </FoldSection>

                    <FoldSection
                        v-model:open="sizesOpen"
                        title="Sizes"
                        :hint="`${plan.read.value.sizes.length} · numbers with names the parts use`"
                        data-test="design-sizes"
                    >
                        <SizesPanel :plan="plan" :editable="editable" />
                    </FoldSection>

                    <ul
                        v-if="plan.problems.value.length"
                        class="space-y-0.5 text-xs"
                        data-test="design-problems"
                    >
                        <li
                            v-for="(problem, at) in plan.problems.value"
                            :key="at"
                        >
                            <button
                                type="button"
                                class="text-destructive flex w-full items-start gap-1.5 text-left hover:underline"
                                @click="goTo(problem.line)"
                            >
                                <AlertTriangle class="mt-0.5 size-3 shrink-0" />
                                <span
                                    >Line {{ problem.line }}:
                                    {{ problem.message }}</span
                                >
                            </button>
                        </li>
                    </ul>
                    <p
                        v-if="plan.buildFailed.value"
                        class="text-destructive text-xs"
                    >
                        {{ plan.buildFailed.value }}
                    </p>
                </div>

                <!-- The text: sliders over it, as before the builder -->
                <template v-else>
                    <section
                        v-if="sliders.length"
                        class="max-h-[30%] shrink-0 space-y-3 overflow-y-auto"
                        data-test="design-sliders"
                    >
                        <div
                            v-for="size in sliders"
                            :key="size.name"
                            class="space-y-1"
                        >
                            <div class="text-muted-foreground text-xs">
                                {{ size.name }}
                            </div>
                            <RangeField
                                :model-value="size.value"
                                :label="size.name"
                                :min="size.range!.from"
                                :max="size.range!.to"
                                :step="size.range!.step"
                                :disabled="!editable"
                                :data-test="`size-${size.name}`"
                                @update:model-value="
                                    plan.slide(size.name, $event)
                                "
                            />
                        </div>
                    </section>

                    <div class="flex min-h-0 flex-1 flex-col gap-2">
                        <CodeEditor
                            ref="editor"
                            v-model="plan.source.value"
                            language="design"
                            wrap
                            label="The design's text"
                            :readonly="!editable"
                            :names="sizeNames"
                            :marks="problemLines"
                            height="fill"
                            data-test="design-text"
                            @line="plan.cursorLine.value = $event"
                        />
                        <ul
                            v-if="plan.problems.value.length"
                            class="max-h-28 shrink-0 space-y-0.5 overflow-auto text-xs"
                            data-test="design-problems"
                        >
                            <li
                                v-for="(problem, at) in plan.problems.value"
                                :key="at"
                            >
                                <button
                                    type="button"
                                    class="text-destructive flex w-full items-start gap-1.5 text-left hover:underline"
                                    @click="goTo(problem.line)"
                                >
                                    <AlertTriangle
                                        class="mt-0.5 size-3 shrink-0"
                                    />
                                    <span
                                        >Line {{ problem.line }}:
                                        {{ problem.message }}</span
                                    >
                                </button>
                            </li>
                        </ul>
                        <p
                            v-if="plan.buildFailed.value"
                            class="text-destructive text-xs"
                        >
                            {{ plan.buildFailed.value }}
                        </p>
                    </div>
                </template>
            </div>
        </div>

        <!-- A part picked on a phone: its panel as a sheet, the part above it still in sight -->
        <div
            v-if="sheetOpen && editable"
            class="bg-background fixed inset-x-0 bottom-0 z-40 flex max-h-[58svh] flex-col rounded-t-xl border-t shadow-[0_-8px_24px_rgb(0_0_0/0.12)]"
            role="dialog"
            :aria-label="`${plan.selected.value}: its settings`"
            data-test="design-part-sheet"
        >
            <div class="flex items-center justify-between px-3 pt-2">
                <span class="bg-muted mx-auto h-1 w-10 rounded-full" />
            </div>
            <button
                type="button"
                class="text-muted-foreground hover:text-foreground absolute top-2 right-2 flex size-8 items-center justify-center"
                aria-label="Close"
                data-test="design-part-close"
                @click="choose(null)"
            >
                <X class="size-4" />
            </button>
            <div
                class="overflow-y-auto px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
                <PartPanel
                    :key="plan.selected.value!"
                    :plan="plan"
                    :name="plan.selected.value!"
                />
            </div>
        </div>

        <MediaViewer />

        <Dialog v-model:open="conflictOpen">
            <DialogContent
                class="sm:max-w-md"
                data-test="design-conflict"
                @escape-key-down.prevent
                @pointer-down-outside.prevent
            >
                <DialogHeader>
                    <DialogTitle>This design changed elsewhere</DialogTitle>
                    <DialogDescription>
                        {{
                            plan.conflict.value?.edited_by
                                ? `${plan.conflict.value.edited_by} saved`
                                : 'Someone saved'
                        }}
                        changes since you opened it. Keep theirs, or save yours
                        over them?
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button
                        variant="outline"
                        data-test="take-theirs"
                        @click="plan.takeTheirs()"
                    >
                        Load their version
                    </Button>
                    <Button data-test="keep-mine" @click="plan.keepMine()"
                        >Keep mine</Button
                    >
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <DesignPickerDialog
            v-if="editable"
            v-model:open="pickingComponent"
            heading="Use another design"
            about="It goes in whole, as it is saved: change that design and it changes here too. Move and turn it like any part."
            :leave-out="design.ref_id"
            @pick="addComponent"
        />
    </div>
</template>

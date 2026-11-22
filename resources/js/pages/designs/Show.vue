<script setup lang="ts">
import DesignMaterial from '@/features/designs/components/DesignMaterial.vue';
import { useDesignMaterial } from '@/features/designs/composables/useDesignMaterial';
import { Head, setLayoutProps } from '@inertiajs/vue3';
import { Bot, Code, LoaderCircle, X } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import {
    computed,
    defineAsyncComponent,
    nextTick,
    ref,
    useTemplateRef,
    watchEffect,
} from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import FoldSection from '@/components/common/FoldSection.vue';
import SaveState from '@/components/common/SaveState.vue';
import Tip from '@/components/common/Tip.vue';
import MediaViewer from '@/components/media/MediaViewer.vue';
import { Button } from '@/components/ui/button';
import DesignBill from '@/features/designs/components/DesignBill.vue';
import DesignConflictDialog from '@/features/designs/components/DesignConflictDialog.vue';
import DesignExport from '@/features/designs/components/DesignExport.vue';
import DesignPalette from '@/features/designs/components/DesignPalette.vue';
import DesignPickerDialog from '@/features/designs/components/DesignPickerDialog.vue';
import DesignPreview from '@/features/designs/components/DesignPreview.vue';
import DesignProblems from '@/features/designs/components/DesignProblems.vue';
import DesignSliders from '@/features/designs/components/DesignSliders.vue';
import DesignViews from '@/features/designs/components/DesignViews.vue';
import DesignViewTools from '@/features/designs/components/DesignViewTools.vue';
import HandTools from '@/features/designs/components/HandTools.vue';
import PartsLibraryDialog from '@/features/designs/components/PartsLibraryDialog.vue';
import PartsList from '@/features/designs/components/PartsList.vue';
import PreviewTools from '@/features/designs/components/PreviewTools.vue';
import SizesPanel from '@/features/designs/components/SizesPanel.vue';
import SystemPartNote from '@/features/designs/components/SystemPartNote.vue';
import { useDesign } from '@/features/designs/composables/useDesign';
import type { OpenDesign } from '@/features/designs/composables/useDesign';
import { useDesignLive } from '@/features/designs/composables/useDesignLive';
import type { HandleMode } from '@/features/designs/composables/useHandles';
import { usePreviewViews } from '@/features/designs/composables/usePreviewViews';
import { useUndoKeys } from '@/features/designs/composables/useUndoKeys';
import type { Components } from '@/features/designs/engine/build';
import type { BasicShape } from '@/features/designs/lang/parse';
import { keepCodeOpen } from '@/features/designs/lib/designs';
import { placePart } from '@/features/designs/system/library';
import type { LibraryPart, Size } from '@/features/designs/system/library';
import type { DesignChoice } from '@/features/designs/lib/designs';
import RobotView from '@/features/robots/RobotView.vue';
import { useRobot } from '@/features/robots/useRobot';
import { canChange, owned } from '@/lib/projects';
import { index as ownIndex, show } from '@/routes/designs';
import { index as projectIndex } from '@/routes/projects/designs';

// A design: built by hand on one side -- a palette of shapes, its parts in
// order, a panel for the part picked, its sizes -- or, behind Code, its
// text; the part as it is built on the other, holes faint, the part picked
// outlined; and out to the Drive or a download as STL or 3MF for a slicer.
// Whatever the builder does is written into the text (useDesign), which
// stays what the design is. On a phone the part is on top, the builder
// below it, and a picked part's panel comes up as a sheet. The page's
// pieces are in features/designs.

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

// Shown only once a part is picked, or for a robot: fetched then -- a
// part's ratings bring the circuits' parts, a robot its program
const PartPanel = defineAsyncComponent(
    () => import('@/features/designs/components/PartPanel.vue'),
);
const RobotPanel = defineAsyncComponent(
    () => import('@/features/robots/components/RobotPanel.vue'),
);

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

useUndoKeys(plan, editable);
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
// What it takes to make, folded until asked for (#151)
const billOpen = ref(false);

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

/** A real part from the library, beside what is there: at its size, or as its kit. */
const pickingParts = ref(false);
const addLibraryPart = (part: LibraryPart, size?: Size) => {
    const box = plan.built.value?.box;
    const gap = { mm: 20, cm: 2, m: 0.02 }[plan.read.value.settings.units];
    const placed = placePart(
        plan.source.value,
        part,
        [box ? box.max[0] + gap : 0, 0, 0],
        size,
    );
    plan.source.value = placed.source;
    plan.select(placed.name);
    preview.value?.frameNext();
};

// ---- Preview: nothing changes, it is only looked at ----

const previewing = ref(false);

/** On a desk, building by hand: the part picked has its settings down the right. */
const sideShown = computed(
    () =>
        !phone.value &&
        editable &&
        !previewing.value &&
        !codeOpen.value &&
        !robotOn.value,
);
const { look, pictures, viewNames, lookFrom } = usePreviewViews(
    preview,
    plan,
    previewing,
    showHoles,
);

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
const sizeNames = computed(() =>
    plan.read.value.sizes.map((size) => size.name),
);
const problemLines = computed(() =>
    plan.problems.value.map((problem) => problem.line),
);

const round = (value: number) =>
    Number(value.toPrecision(value < 10 ? 2 : 3)).toLocaleString();
const { material, weightIn } = useDesignMaterial();

const statsLine = computed(() => {
    const stats = plan.stats.value;

    if (!stats) {
        return '';
    }

    const size = `${stats.size.map(round).join(' × ')} ${stats.units}`;

    // A part's volume and print weight; a room's or a house's in cubic metres
    return stats.grams !== null
        ? `${size} · ${round(stats.cm3)} cm³ · about ${round(weightIn(stats.cm3, stats.cm2))} g of ${material.value.label}`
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

// ---- tried as a robot (#144, #145): its joints moved, in the physics ----

const robotOn = ref(false);
const robot = useRobot(plan.read, plan.worked, plan.components, robotOn);
const toggleRobot = () => {
    robotOn.value = !robotOn.value;

    if (robotOn.value) {
        previewing.value = false;
        plan.select(null);
    }
};

// ---- someone else saved ----

useDesignLive(() => props.design, plan, index);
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
            :class="
                previewing ? 'h-[68svh]' : robotOn ? 'h-[50svh]' : 'h-[42svh]'
            "
        >
            <RobotView
                v-if="robotOn"
                class="min-w-0 flex-1"
                :robot="robot"
                :color="plan.read.value.settings.color"
            >
                <div
                    class="pointer-events-none absolute inset-x-2 top-2 flex items-start gap-1.5"
                >
                    <Button
                        variant="secondary"
                        size="sm"
                        class="pointer-events-auto ml-auto gap-1.5"
                        aria-pressed="true"
                        data-test="design-robot-toggle"
                        @click="toggleRobot"
                    >
                        <Bot class="size-4" /> Done
                    </Button>
                </div>
                <LoaderCircle
                    v-if="robot.building.value"
                    class="text-muted-foreground absolute right-3 bottom-3 size-4 animate-spin"
                />
            </RobotView>
            <DesignPreview
                v-else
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
                <PreviewTools
                    v-if="previewing"
                    v-model:look="look"
                    :phone="phone"
                    @from="preview?.lookFrom($event)"
                />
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
                    <Tip
                        v-if="!previewing"
                        text="Try it as a robot: its joints, moves and sensors, in physics"
                    >
                        <Button
                            variant="secondary"
                            size="sm"
                            class="pointer-events-auto order-last ml-auto h-8 gap-1.5"
                            :aria-pressed="false"
                            data-test="design-robot-toggle"
                            @click="toggleRobot"
                        >
                            <Bot class="size-4" /> Robot
                        </Button>
                    </Tip>
                    <DesignViewTools
                        v-model:holes="showHoles"
                        :plan="plan"
                        :editable="editable"
                        :previewing="previewing"
                        @preview="togglePreview"
                        @reset="preview?.resetView()"
                    />
                </div>
                <p
                    v-if="statsLine"
                    class="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-black/45 px-2.5 py-0.5 text-[11px] text-white"
                    data-test="design-stats"
                >
                    {{ statsLine }}
                </p>
                <div
                    v-if="plan.stats.value?.grams !== null && statsLine"
                    class="absolute right-9 bottom-2"
                >
                    <DesignMaterial />
                </div>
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
            <SystemPartNote v-if="system" :system="system" />
            <div class="flex items-center gap-2">
                <input
                    v-model="plan.title.value"
                    :readonly="!editable || previewing"
                    class="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none"
                    placeholder="Untitled design"
                    aria-label="Title"
                    data-test="design-title"
                />
                <SaveState :plan="plan" />
                <DesignExport :plan="plan" />
            </div>

            <div
                v-if="robotOn"
                class="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 pb-3"
            >
                <RobotPanel
                    :robot="robot"
                    :worked="plan.worked.value"
                    :source="plan.source.value"
                    :units="plan.read.value.settings.units"
                    :editable="editable"
                    @write="plan.source.value = $event"
                />
            </div>
            <p
                v-if="previewing"
                class="bg-muted text-muted-foreground rounded-md px-3 py-2 text-xs"
                data-test="design-paused"
            >
                Previewing: changes are paused. Press Done to change it again.
            </p>
            <div
                v-show="!robotOn"
                class="flex min-h-0 flex-1 flex-col gap-3"
                :class="{ 'pointer-events-none opacity-50': previewing }"
                :inert="previewing"
            >
                <!-- A shape to add, and the text behind Code: either goes onto
                     a line of its own where they don't fit side by side -->
                <div class="flex flex-wrap items-center gap-1.5">
                    <DesignPalette
                        v-if="editable && !codeOpen"
                        @add="addShape"
                        @component="pickingComponent = true"
                        @parts="pickingParts = true"
                    />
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

                    <FoldSection
                        v-model:open="billOpen"
                        title="Bill of materials"
                        hint="what to buy and make"
                        data-test="design-bill-fold"
                    >
                        <DesignBill
                            :plan="plan"
                            :ref-id="design.ref_id"
                            :editable="editable"
                        />
                    </FoldSection>

                    <DesignProblems :plan="plan" @go="goTo" />
                </div>

                <!-- The text: sliders over it, as before the builder -->
                <template v-else>
                    <DesignSliders :plan="plan" :editable="editable" />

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
                        <DesignProblems
                            :plan="plan"
                            class="max-h-28 shrink-0 overflow-auto"
                            @go="goTo"
                        />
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

        <DesignConflictDialog :plan="plan" />

        <PartsLibraryDialog
            v-if="editable"
            v-model:open="pickingParts"
            @pick="addLibraryPart"
        />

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

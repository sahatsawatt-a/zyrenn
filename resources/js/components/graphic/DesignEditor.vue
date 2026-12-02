<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import {
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    Copy,
    Download,
    HardDriveUpload,
    LoaderCircle,
    Maximize,
    Minus,
    Plus,
    Redo2,
    Scaling,
    Send,
    Trash2,
    Undo2,
} from '@lucide/vue';
import { strToU8, zipSync } from 'fflate';
import { computed, ref, shallowRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import WorkspaceShell from '@/components/common/WorkspaceShell.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { usePresence } from '@/composables/usePresence';
import { sameness, useRevisionedSave } from '@/composables/useRevisionedSave';
import { makePost, savePost } from '@/features/planner/api';
import { MOST_PICTURES } from '@/features/planner/planner';
import { uploadToDrive } from '@/lib/drive';
import {
    copyPage,
    MOST_PAGES,
    newPage,
    resizePages,
    SIZES,
} from '@/lib/graphic/designs';
import type { Background, Page } from '@/lib/graphic/designs';
import { changed as changedLayer, MOST_LAYERS } from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import {
    makeGraphic,
    saveBrand,
    saveGraphic,
    saveGraphicPreview,
    StaleGraphic,
} from '@/lib/graphics';
import type { Brand, Graphic } from '@/lib/graphics';
import { index as plannerIndex } from '@/routes/projects/planner';
import DesignPanel from './DesignPanel.vue';
import {
    backgroundOf,
    blobOf,
    drawPage,
    pdfOfPages,
    scaleFor,
} from './designRender';
import LayerPanels from './LayerPanels.vue';
import LayerStage from './LayerStage.vue';
import { useLayerWorkspace } from './useLayerWorkspace';

// A graphic made as Canva makes them, taking the whole page: its pages down
// the side, the page chosen on the stage with the photo editor's layer tools
// over it (choosing, painting, effects), its design tools and its layers
// beside it. It saves itself a moment after each change. Made again at
// another size, exported (PNG, JPG, a PDF of every page), kept in the
// Drive, or sent to the project's content planner.

const props = defineProps<{
    graphic: Graphic;
    editable: boolean;
    /** The project it is in, which has a planner; none for one's own. */
    project: { ref_id: string; name: string } | null;
    brand: Brand;
}>();
const open = defineModel<boolean>('open', { required: true });

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const name = ref(props.graphic.name);
const pages = ref<Page[]>(clone(props.graphic.pages));
const current = ref(0);
const size = computed(() => ({
    width: props.graphic.width,
    height: props.graphic.height,
}));
const page = computed(() => pages.value[current.value] ?? pages.value[0]);
const brand = ref<Brand>(clone(props.brand));

// ---- undo: each step the pages and which is open

const history = ref<string[]>([]);
const at = ref(0);
const state = () =>
    JSON.stringify({ pages: pages.value, current: current.value });

const record = () => {
    const now = state();

    if (history.value[at.value] === now) {
        return;
    }

    history.value = [...history.value.slice(0, at.value + 1), now].slice(-80);
    at.value = history.value.length - 1;
};
record();

const goTo = async (step: number) => {
    await workspace.paint.idle();
    at.value = step;
    const back = JSON.parse(history.value[step]) as {
        pages: Page[];
        current: number;
    };
    pages.value = back.pages;
    current.value = Math.min(back.current, back.pages.length - 1);
};
const canUndo = computed(() => at.value > 0);
const canRedo = computed(() => at.value < history.value.length - 1);
const undo = () => canUndo.value && goTo(at.value - 1);
const redo = () => canRedo.value && goTo(at.value + 1);

// ---- the page on the stage: its background under its layers

/** Not larger than this either way on the stage: saving draws it again at full size. */
const STAGE_SIDE = 2048;
const base = shallowRef<HTMLCanvasElement | null>(null);

watch(
    () => [JSON.stringify(page.value.background), size.value] as const,
    async () => {
        const made = await backgroundOf(
            page.value,
            size.value,
            scaleFor(size.value, STAGE_SIDE),
        );
        base.value = made;
    },
    { immediate: true },
);

const layers = computed<Layers>(() => page.value.layers);
const setLayers = (now: Layers) => {
    pages.value = pages.value.map((each, n) =>
        n === current.value
            ? { ...each, layers: { ...now, size: { ...size.value } } }
            : each,
    );
};

const workspace = useLayerWorkspace({
    base,
    layers,
    setLayers,
    record,
    name,
    fullPhoto: () => backgroundOf(page.value, size.value, 1),
    active: () => open.value && props.editable,
});
const { chosen, selection, paint } = workspace;

const chosenLayer = computed(
    () =>
        page.value.layers.items.find((layer) => layer.id === chosen.value) ??
        null,
);

// Another page: nothing on it is chosen yet
watch(current, () => {
    chosen.value = null;
    selection.none();
});

const tab = ref<'design' | 'layers'>('design');

// ---- what the design tools do

const setBackground = (background: Background) => {
    pages.value = pages.value.map((each, n) =>
        n === current.value ? { ...each, background } : each,
    );
    record();
};

const addLayer = (layer: Layer) => {
    if (page.value.layers.items.length >= MOST_LAYERS) {
        toast.error(`A page holds at most ${MOST_LAYERS} layers.`);

        return;
    }

    setLayers({
        ...page.value.layers,
        items: [...page.value.layers.items, layer],
    });
    chosen.value = layer.id;
    record();
};

const useTemplate = (made: Page) => {
    pages.value = pages.value.map((each, n) =>
        n === current.value ? { ...made, id: each.id } : each,
    );
    chosen.value = null;
    record();
};

const changeChosen = (patch: Partial<Layer>) => {
    const layer = chosenLayer.value;

    if (!layer) {
        return;
    }

    setLayers({
        ...page.value.layers,
        items: page.value.layers.items.map((each) =>
            each.id === layer.id ? changedLayer(each, patch) : each,
        ),
    });
    record();
};

const setBrand = async (made: Brand) => {
    const was = brand.value;
    brand.value = made;

    try {
        brand.value = await saveBrand(made, props.project?.ref_id ?? null);
    } catch (thrown) {
        brand.value = was;
        toast.error((thrown as Error).message);
    }
};

// ---- its pages

const addPage = () => {
    if (pages.value.length >= MOST_PAGES) {
        return;
    }

    const made = newPage(size.value, { ...page.value.background });
    pages.value = [
        ...pages.value.slice(0, current.value + 1),
        made,
        ...pages.value.slice(current.value + 1),
    ];
    current.value += 1;
    record();
};

const duplicatePage = () => {
    if (pages.value.length >= MOST_PAGES) {
        return;
    }

    pages.value = [
        ...pages.value.slice(0, current.value + 1),
        copyPage(page.value),
        ...pages.value.slice(current.value + 1),
    ];
    current.value += 1;
    record();
};

const removePage = () => {
    if (pages.value.length < 2) {
        return;
    }

    pages.value = pages.value.filter((_, n) => n !== current.value);
    current.value = Math.min(current.value, pages.value.length - 1);
    record();
};

const movePage = (by: -1 | 1) => {
    const to = current.value + by;

    if (to < 0 || to >= pages.value.length) {
        return;
    }

    const now = [...pages.value];
    [now[current.value], now[to]] = [now[to], now[current.value]];
    pages.value = now;
    current.value = to;
    record();
};

/** Each page small, for the strip: drawn again a moment after it changes. */
const thumbs = ref<Record<string, string>>({});
const drawnAs = new Map<string, string>();
let thumbTimer = 0;
watch(
    pages,
    () => {
        clearTimeout(thumbTimer);
        thumbTimer = window.setTimeout(async () => {
            for (const each of pages.value) {
                const key = JSON.stringify(each);

                if (drawnAs.get(each.id) === key) {
                    continue;
                }

                drawnAs.set(each.id, key);
                const drawn = await drawPage(
                    each,
                    size.value,
                    scaleFor(size.value, 220),
                );
                thumbs.value = {
                    ...thumbs.value,
                    [each.id]: drawn.toDataURL('image/jpeg', 0.8),
                };
            }
        }, 400);
    },
    { deep: true, immediate: true },
);

// ---- saved a moment after each change

/** What was painted on this page kept in the Drive, before it is saved or sent. */
const keepAll = async () => {
    const kept = await Promise.all(
        pages.value.map(async (each) => ({
            ...each,
            layers: await paint.keepPainted(each.layers),
        })),
    );

    if (JSON.stringify(kept) !== JSON.stringify(pages.value)) {
        pages.value = kept;
    }
};

let previewOf = '';
const preview = async () => {
    const key = JSON.stringify(pages.value[0]);

    if (key === previewOf) {
        return null;
    }

    previewOf = key;
    const drawn = await drawPage(
        pages.value[0],
        size.value,
        scaleFor(size.value, 480),
    );

    return drawn.toDataURL('image/jpeg', 0.82);
};

// Opened with no picture of it for its list yet: drawn now
if (props.editable && !props.graphic.previewed) {
    window.setTimeout(async () => {
        const made = await preview().catch(() => null);

        if (made) {
            await saveGraphicPreview(props.graphic.ref_id, made).catch(
                () => {},
            );
        }
    }, 600);
}

const saving = useRevisionedSave<
    Graphic & { edited_by?: string | null },
    { revision: number }
>({
    firstRevision: props.graphic.revision,
    editable: props.editable,
    send: async (revision, keepalive) => {
        try {
            if (!keepalive) {
                await paint.idle();
                await keepAll();
            }

            const saved = await saveGraphic(
                props.graphic.ref_id,
                {
                    name: name.value,
                    pages: clone(pages.value),
                    revision,
                    ...(keepalive ? {} : { preview: await preview() }),
                },
                keepalive,
            );

            return { saved };
        } catch (thrown) {
            return thrown instanceof StaleGraphic
                ? { stale: thrown.current }
                : { error: (thrown as Error).message };
        }
    },
    apply: (copy) => {
        // The same page stays open, wherever it is now
        const was = page.value.id;
        const now = copy.pages.findIndex((each) => each.id === was);
        name.value = copy.name;
        pages.value = clone(copy.pages);
        current.value =
            now >= 0 ? now : Math.min(current.value, pages.value.length - 1);
        // Theirs is a step here too, so undo goes back to what was
        record();
    },
    held: () => sameness({ name: name.value, pages: pages.value }),
    heldIn: (copy) => sameness({ name: copy.name, pages: copy.pages }),
});
watch([name, pages], saving.changed, { deep: true });

// Someone else saved it, or an assistant did over MCP: theirs is taken in
// when nothing waits to be saved here
const theirs = () =>
    router.reload({
        only: ['graphic'],
        onSuccess: () => saving.catchUp(props.graphic),
    });

usePresence(
    () => `graphics.${props.graphic.ref_id}`,
    {
        changed: (change: {
            change: 'saved' | 'deleted';
            revision: number;
        }) => {
            if (change.change === 'deleted') {
                toast.info('Someone deleted this design.');
                open.value = false;
            } else if (saving.canCatchUp(change.revision)) {
                theirs();
            }
        },
    },
    // Back after a break: theirs, if it is newer and nothing waits here
    theirs,
);

const said = computed(
    () =>
        ({
            saved: 'Saved',
            saving: 'Saving…',
            unsaved: 'Not saved yet',
            error: 'Not saved',
            conflict: 'Changed elsewhere',
        })[saving.status.value],
);

// ---- zoom

const zoom = ref(1);
const fit = ref(1);
const percent = computed(() => Math.round(fit.value * zoom.value * 100));
const zoomTo = (value: number) => {
    zoom.value = Math.min(Math.max(1, 4 / fit.value), Math.max(1, value));
};

// ---- made again at another size, exported, kept, sent

const busy = ref('');
const fileBase = () =>
    (name.value || 'Design').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Design';

const download = (blob: Blob, filename: string) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};

/** Something long, said as it goes and when it went wrong. */
const working = async (what: string, run: () => Promise<void>) => {
    busy.value = what;

    try {
        await paint.idle();
        await run();
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        busy.value = '';
    }
};

/** Every page drawn at its full size, as a picture of a type. */
const pictures = async (type: 'image/png' | 'image/jpeg') => {
    const made: { blob: Blob; name: string; canvas: HTMLCanvasElement }[] = [];
    const several = pages.value.length > 1;

    for (const [n, each] of pages.value.entries()) {
        const canvas = await drawPage(each, size.value, 1);
        made.push({
            blob: await blobOf(canvas, type),
            canvas,
            name: `${fileBase()}${several ? ` ${n + 1}` : ''}.${type === 'image/png' ? 'png' : 'jpg'}`,
        });
    }

    return made;
};

const exportPage = (type: 'image/png' | 'image/jpeg') =>
    working('Exporting…', async () => {
        const canvas = await drawPage(page.value, size.value, 1);
        const several = pages.value.length > 1 ? ` ${current.value + 1}` : '';
        download(
            await blobOf(canvas, type),
            `${fileBase()}${several}.${type === 'image/png' ? 'png' : 'jpg'}`,
        );
    });

const exportZip = () =>
    working('Exporting…', async () => {
        const files: Record<string, Uint8Array> = {};

        for (const each of await pictures('image/png')) {
            files[each.name] = new Uint8Array(await each.blob.arrayBuffer());
        }

        files['about.txt'] = strToU8(
            `${name.value}\n${size.value.width} × ${size.value.height}\n`,
        );
        download(
            new Blob([zipSync(files, { level: 0 }).slice().buffer], {
                type: 'application/zip',
            }),
            `${fileBase()}.zip`,
        );
    });

const exportPdf = () =>
    working('Making a PDF…', async () =>
        download(
            await pdfOfPages(pages.value, size.value),
            `${fileBase()}.pdf`,
        ),
    );

/** Every page as a picture in the Drive of the space the design is in. */
const keepInDrive = async (type: 'image/png' | 'image/jpeg') => {
    const kept = [];

    for (const each of await pictures(type)) {
        kept.push(
            await uploadToDrive(new File([each.blob], each.name, { type })),
        );
    }

    return kept;
};

const saveToDrive = () =>
    working('Keeping it in the Drive…', async () => {
        const kept = await keepInDrive('image/png');
        toast.success(
            kept.length === 1
                ? `Kept in the Drive as “${kept[0].name}”.`
                : `${kept.length} pages kept in the Drive.`,
        );
    });

/** A post in the project's planner, its pictures the pages. */
const sendToPlanner = () =>
    working('Sending to the planner…', async () => {
        const project = props.project;

        if (!project) {
            return;
        }

        if (pages.value.length > MOST_PICTURES) {
            toast.message(
                `A post holds ${MOST_PICTURES} pictures: the first ${MOST_PICTURES} pages go.`,
            );
        }

        const kept = (await keepInDrive('image/jpeg')).slice(0, MOST_PICTURES);
        const { post } = await makePost(project.ref_id, null);
        await savePost(project.ref_id, post.ref_id, {
            title: name.value,
            pictures: kept.map((file) => ({
                src: `/drive/files/${file.ref_id}`,
                name: file.name,
            })),
        });
        router.visit(
            plannerIndex.url(project.ref_id, { query: { post: post.ref_id } }),
        );
    });

const resizeTo = (to: { width: number; height: number; label: string }) =>
    working('Making it at that size…', async () => {
        await keepAll();
        const { url } = await makeGraphic({
            name: `${name.value} (${to.label})`,
            width: to.width,
            height: to.height,
            pages: resizePages(clone(pages.value), to),
        });
        await saving.flush();
        router.visit(url);
    });

// ---- keys

const onKey = (event: KeyboardEvent) => {
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (key !== 'escape' && key !== 'tab') {
        event.stopPropagation();
    }

    if (workspace.key(event, command, key)) {
        return;
    }

    if (command && (key === 'z' || key === 'y')) {
        event.preventDefault();

        if (event.type === 'keydown') {
            void (key === 'y' || event.shiftKey ? redo() : undo());
        }
    }
};
</script>

<template>
    <WorkspaceShell
        v-model:open="open"
        page
        title="Design"
        description="A graphic of pages: words, shapes, pictures and paint over a background."
        data-test="design-editor"
        @keydown="onKey"
        @keyup="onKey"
    >
        <header
            class="flex h-12 shrink-0 items-center gap-1 border-b px-2"
            data-test="design-top"
        >
            <Tip text="Back">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Back"
                    data-test="design-close"
                    @click="open = false"
                >
                    <ArrowLeft class="size-4" />
                </Button>
            </Tip>
            <Input
                v-model="name"
                class="h-8 w-40 text-sm font-medium sm:w-56"
                aria-label="Its name"
                :disabled="!editable"
                data-test="design-name"
            />
            <span
                class="text-muted-foreground hidden text-xs sm:inline"
                data-test="design-status"
                :data-status="saving.status.value"
            >
                {{ said }} · {{ graphic.width }} × {{ graphic.height }}
            </span>
            <Tip text="Undo (Ctrl+Z)">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Undo"
                    :disabled="!canUndo"
                    data-test="design-undo"
                    @click="undo"
                >
                    <Undo2 class="size-4" />
                </Button>
            </Tip>
            <Tip text="Redo (Ctrl+Shift+Z)">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Redo"
                    :disabled="!canRedo"
                    data-test="design-redo"
                    @click="redo"
                >
                    <Redo2 class="size-4" />
                </Button>
            </Tip>

            <div class="ml-auto flex items-center gap-1">
                <span
                    v-if="busy"
                    class="text-muted-foreground flex items-center gap-1 text-xs"
                >
                    <LoaderCircle class="size-3.5 animate-spin" /> {{ busy }}
                </span>
                <div
                    class="hidden items-center rounded-md border lg:flex"
                    role="group"
                    aria-label="Zoom"
                >
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Zoom out"
                        :disabled="zoom <= 1"
                        @click="zoomTo(zoom / 1.5)"
                    >
                        <Minus class="size-3.5" />
                    </Button>
                    <span class="w-12 text-center text-xs tabular-nums"
                        >{{ percent }}%</span
                    >
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Zoom in"
                        @click="zoomTo(zoom * 1.5)"
                    >
                        <Plus class="size-3.5" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Fit"
                        :disabled="zoom === 1"
                        @click="zoomTo(1)"
                    >
                        <Maximize class="size-3.5" />
                    </Button>
                </div>
                <DropdownMenu v-if="editable">
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="outline"
                            size="sm"
                            :disabled="!!busy"
                            data-test="design-resize"
                        >
                            <Scaling class="size-4" />
                            <span class="hidden sm:inline">Resize</span>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        class="max-h-96 overflow-y-auto"
                    >
                        <DropdownMenuLabel class="text-xs"
                            >A copy at another size</DropdownMenuLabel
                        >
                        <DropdownMenuItem
                            v-for="each in SIZES"
                            :key="each.id"
                            :data-test="`design-resize-${each.id}`"
                            @select="resizeTo(each)"
                        >
                            {{ each.label }}
                            <span
                                class="text-muted-foreground ml-auto pl-3 text-xs"
                                >{{ each.width }} × {{ each.height }}</span
                            >
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            size="sm"
                            :disabled="!!busy"
                            data-test="design-export"
                        >
                            <Download class="size-4" />
                            <span class="hidden sm:inline">Export</span>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem
                            data-test="design-export-png"
                            @select="exportPage('image/png')"
                            >This page as PNG</DropdownMenuItem
                        >
                        <DropdownMenuItem
                            data-test="design-export-jpg"
                            @select="exportPage('image/jpeg')"
                            >This page as JPG</DropdownMenuItem
                        >
                        <DropdownMenuItem
                            data-test="design-export-pdf"
                            @select="exportPdf"
                            >Every page as a PDF</DropdownMenuItem
                        >
                        <DropdownMenuItem
                            v-if="pages.length > 1"
                            data-test="design-export-zip"
                            @select="exportZip"
                            >Every page as PNGs (zip)</DropdownMenuItem
                        >
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            data-test="design-to-drive"
                            @select="saveToDrive"
                        >
                            <HardDriveUpload class="size-4" /> Keep in the Drive
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            v-if="project"
                            data-test="design-to-planner"
                            @select="sendToPlanner"
                        >
                            <Send class="size-4" /> Send to the planner
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </header>

        <div
            v-if="saving.conflict.value"
            class="flex items-center gap-2 border-b bg-amber-500/10 px-3 py-1.5 text-xs"
            data-test="design-conflict"
        >
            Someone else changed this design since you opened it.
            <Button
                size="sm"
                variant="outline"
                class="h-7 text-xs"
                @click="saving.takeTheirs"
                >Take theirs</Button
            >
            <Button
                size="sm"
                variant="outline"
                class="h-7 text-xs"
                @click="saving.keepMine"
                >Keep mine</Button
            >
        </div>

        <div
            class="flex min-h-0 flex-1 flex-col overflow-y-auto @4xl:flex-row @4xl:overflow-hidden"
        >
            <!-- Its pages: down the side, or along the top on a phone -->
            <div
                class="order-2 flex shrink-0 gap-2 overflow-x-auto border-b p-2 @4xl:order-1 @4xl:w-32 @4xl:flex-col @4xl:overflow-y-auto @4xl:border-r @4xl:border-b-0"
                data-test="design-pages"
            >
                <button
                    v-for="(each, n) in pages"
                    :key="each.id"
                    type="button"
                    class="relative w-20 shrink-0 overflow-hidden rounded-md border-2 @4xl:w-full"
                    :class="
                        n === current
                            ? 'border-primary'
                            : 'hover:border-border border-transparent'
                    "
                    :aria-label="`Page ${n + 1}`"
                    :aria-current="n === current ? 'page' : undefined"
                    data-test="design-page"
                    @click="current = n"
                >
                    <img
                        v-if="thumbs[each.id]"
                        :src="thumbs[each.id]"
                        alt=""
                        class="w-full"
                    />
                    <span
                        v-else
                        class="bg-muted block"
                        :style="{
                            aspectRatio: `${graphic.width} / ${graphic.height}`,
                        }"
                    />
                    <span
                        class="bg-background/80 absolute bottom-0.5 left-0.5 rounded px-1 text-[10px]"
                        >{{ n + 1 }}</span
                    >
                </button>
                <div
                    v-if="editable"
                    class="flex shrink-0 flex-wrap gap-0.5 @4xl:justify-center"
                >
                    <Tip text="A new page after this one">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Add a page"
                            :disabled="pages.length >= MOST_PAGES"
                            data-test="design-page-add"
                            @click="addPage"
                        >
                            <Plus class="size-3.5" />
                        </Button>
                    </Tip>
                    <Tip text="This page again">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Copy this page"
                            :disabled="pages.length >= MOST_PAGES"
                            data-test="design-page-copy"
                            @click="duplicatePage"
                        >
                            <Copy class="size-3.5" />
                        </Button>
                    </Tip>
                    <Tip text="Earlier">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Move this page earlier"
                            :disabled="current === 0"
                            @click="movePage(-1)"
                        >
                            <ArrowUp class="size-3.5" />
                        </Button>
                    </Tip>
                    <Tip text="Later">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Move this page later"
                            :disabled="current === pages.length - 1"
                            @click="movePage(1)"
                        >
                            <ArrowDown class="size-3.5" />
                        </Button>
                    </Tip>
                    <Tip text="Take this page away">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Delete this page"
                            :disabled="pages.length < 2"
                            data-test="design-page-remove"
                            @click="removePage"
                        >
                            <Trash2 class="size-3.5" />
                        </Button>
                    </Tip>
                </div>
            </div>

            <!-- The page, as large as it goes -->
            <div
                class="bg-muted sticky top-0 z-10 order-1 h-[42dvh] min-w-0 shrink-0 @2xl:h-[52dvh] @4xl:relative @4xl:top-auto @4xl:order-2 @4xl:h-auto @4xl:flex-1 @4xl:shrink"
                data-test="photo-stage-area"
            >
                <LayerStage
                    v-if="base"
                    :workspace="workspace"
                    :base="base"
                    :layers="layers"
                    :zoom="zoom"
                    @update:layers="setLayers"
                    @settle="record"
                    @fit="fit = $event"
                />
            </div>

            <!-- Its design tools, and its layers -->
            <div
                class="order-3 flex min-w-0 flex-col @4xl:min-h-0 @4xl:w-80 @4xl:flex-none @4xl:border-l"
            >
                <div
                    class="flex shrink-0 gap-1 border-b p-1.5"
                    role="tablist"
                    aria-label="Tools"
                >
                    <button
                        v-for="each in ['design', 'layers'] as const"
                        :key="each"
                        type="button"
                        role="tab"
                        class="flex-1 rounded-md py-1.5 text-xs capitalize"
                        :class="
                            tab === each
                                ? 'bg-primary/10 text-primary font-medium'
                                : 'text-muted-foreground hover:bg-accent'
                        "
                        :aria-selected="tab === each"
                        :data-test="`design-tab-${each}`"
                        @click="tab = each"
                    >
                        {{ each }}
                    </button>
                </div>
                <div class="p-4 @4xl:min-h-0 @4xl:flex-1 @4xl:overflow-y-auto">
                    <DesignPanel
                        v-show="tab === 'design'"
                        :page="page"
                        :size="size"
                        :brand="brand"
                        :editable="editable"
                        :chosen="chosenLayer"
                        @background="setBackground"
                        @add="addLayer"
                        @template="useTemplate"
                        @change="changeChosen"
                        @brand="setBrand"
                    />
                    <LayerPanels
                        v-show="tab === 'layers'"
                        :workspace="workspace"
                        :base="base"
                        :layers="layers"
                        base-name="Background"
                        :developable="false"
                        @settle="record"
                    />
                </div>
            </div>
        </div>
    </WorkspaceShell>
</template>

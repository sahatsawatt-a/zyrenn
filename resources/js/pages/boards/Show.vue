<script setup lang="ts">
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import { Check, Copy, Ellipsis, FileDown, Trash2 } from '@lucide/vue';
import { computed, ref, watchEffect } from 'vue';
import { toast } from 'vue-sonner';
import BoardCanvas from '@/features/boards/canvas/BoardCanvas.vue';
import {
    CadBar,
    PlanBar,
    PrototypeBar,
    ScreenFeedback,
    useKindParts,
} from '@/features/boards/canvas/kindParts';
import BoardView from '@/features/boards/drawing/BoardView.vue';
import type { Deck } from '@/features/boards/deck/deck';
import type { Item } from '@/features/boards/model/items';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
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
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { copyToClipboard, formatRelativeTime } from '@/lib/utils';
import PresenceAvatars from '@/components/common/PresenceAvatars.vue';
import BoardVersions from '@/features/boards/canvas/BoardVersions.vue';
import { useSharedItems } from '@/features/boards/canvas/useBoardSync';
import { useFieldsSave } from '@/composables/useFieldsSave';
import { usePresence } from '@/composables/usePresence';
import { sharingIsOn, useShared } from '@/composables/useShared';
import { canChange, currentProject, owned } from '@/lib/projects';
import {
    destroy,
    index as ownIndex,
    pdf,
    png,
    presenter,
    show,
    svg,
    update,
} from '@/routes/boards';
import { presenterChannel } from '@/features/boards/deck/usePresenterLink';
import PdfPreview from '@/components/media/PdfPreview.vue';
import type { OwnFontFile } from '@/features/boards/drawing/ownFonts';
import { registerOwnFonts } from '@/features/boards/drawing/ownFonts';
import { kind as boardKind } from '@/routes/boards';
import {
    index as presentationsOwnIndex,
    show as presentationShow,
} from '@/routes/presentations';
import { index as presentationsProjectIndex } from '@/routes/projects/presentations';
import type { CadSettings } from '@/features/cad/context';
import { index as cadOwnIndex, show as cadShow } from '@/routes/cad';
import { index as cadProjectIndex } from '@/routes/projects/cad';
import {
    index as circuitsOwnIndex,
    show as circuitShow,
} from '@/routes/circuits';
import { index as circuitsProjectIndex } from '@/routes/projects/circuits';
import {
    index as floorplansOwnIndex,
    show as floorplanShow,
    update as floorplanUpdate,
} from '@/routes/floorplans';
import { index as floorplansProjectIndex } from '@/routes/projects/floorplans';
import type { PlanSettings } from '@/features/floorplans/model';
import type { PrototypeSettings } from '@/features/prototypes/devices';
import NoteBacklinks from '@/features/notes/components/NoteBacklinks.vue';
import { fetchExport, nameFrom } from '@/lib/exporting';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import { zip } from '@/lib/zip';
import type { ZipEntry } from '@/lib/zip';
import { index as projectIndex } from '@/routes/projects/boards';
import { index as prototypesIndex } from '@/routes/projects/prototypes';
import { show as prototypeShow } from '@/routes/prototypes';

type Board = {
    ref_id: string;
    title: string;
    content: { items?: Item[]; deck?: Deck | null } | null;
    updated_at: string;
};

const props = defineProps<{
    board: Board;
    // The folders the board sits in, top level first
    breadcrumbs: { ref_id: string; name: string }[];
    // A prototype's own settings: a board drawn as clickable screens
    prototype: PrototypeSettings | null;
    // A CAD board's sheet and kerf (#97): parts drawn to cut
    cad: CadSettings | null;
    kind?: string;
    // A circuit (features/circuits): a breadboard and parts to wire up and run
    circuit?: boolean;
    // A floor plan's settings (#140): its storeys, roof and the rest
    plan?: Partial<PlanSettings> | null;
    // A prototype's project's tables, for its screens to list and save to
    tables: {
        ref_id: string;
        title: string;
        columns: { label: string; type: string }[];
    }[];
    // Fonts in its space's Drive, for its font picker (#211)
    fonts?: OwnFontFile[];
}>();

registerOwnFonts(props.fonts);

// A prototype is drawn here as a board, but is called what it is, and its
// way back is to its project's prototypes
const presentation = props.kind === 'presentation';
const floorPlan = !!props.plan;
const noun = props.prototype
    ? 'prototype'
    : props.cad
      ? 'drawing'
      : props.circuit
        ? 'circuit'
        : presentation
          ? 'presentation'
          : floorPlan
            ? 'house'
            : 'board';
const untitled = `Untitled ${noun}`;
const cadIndex = owned(cadOwnIndex, cadProjectIndex);
const circuitsIndex = owned(circuitsOwnIndex, circuitsProjectIndex);
const presentationsIndex = owned(
    presentationsOwnIndex,
    presentationsProjectIndex,
);
const floorplansIndex = owned(floorplansOwnIndex, floorplansProjectIndex);
const listOf = () =>
    props.prototype && currentProject()
        ? prototypesIndex(currentProject()!.ref_id)
        : props.cad
          ? cadIndex()
          : props.circuit
            ? circuitsIndex()
            : presentation
              ? presentationsIndex()
              : floorPlan
                ? floorplansIndex()
                : index();

// The canvas, for the prototype's bar to go to and add screens
const canvas = ref<InstanceType<typeof BoardCanvas> | null>(null);
// A floor plan's, a circuit's, a CAD sheet's or a prototype's own tools and
// panels, fetched before the board is drawn, so it opens whole
const partsReady = useKindParts(props);

// A project's viewers see the whole board, drawn as it is, and change nothing
const editable = canChange();
// Shapes of one's own are kept from this board; its project's owners and
// editors may keep one for everyone there
const myShapes = {
    board: props.board.ref_id,
    project: editable ? (currentProject()?.name ?? null) : null,
};

// Set as this page deletes the board, which then hears of it like everyone else
let deletingHere = false;

// Who else has the board open
const { others } = usePresence(() => `boards.${props.board.ref_id}`, {
    // Deleted by someone else: close it rather than edit into nothing. One's
    // own delete is heard here too, and goes where the server sends it
    deleted: () => {
        if (deletingHere) {
            return;
        }

        toast.info(`Someone deleted this ${noun}.`);
        router.visit(listOf());
    },
});

const title = ref(props.board.title);
let items: Item[] = props.board.content?.items ?? [];
// The deck its frames make: one look, and what every slide says
const deck = ref<Deck | null>(props.board.content?.deck ?? null);

// Drawn on live with everyone who has it open, when the collaboration server
// is on: the items are the shared document, the title a map beside it. The
// title is written there only once the saved one has arrived, so the two
// never race. Otherwise the page saves as it goes, below.
const shared = sharingIsOn() ? useShared(`boards.${props.board.ref_id}`) : null;
const meta = shared?.document.getMap('meta');

const readMeta = () => {
    const next = meta?.get('title');

    if (typeof next === 'string' && next !== title.value) {
        title.value = next;
    }

    const nextDeck = (meta?.get('deck') as Deck | null | undefined) ?? null;

    if (JSON.stringify(nextDeck) !== JSON.stringify(deck.value)) {
        deck.value = nextDeck;
    }
};

if (shared && meta) {
    shared.whenMerged(readMeta, meta);
}

// A viewer's board follows the others' drawing as it happens
const viewed = shared ? useSharedItems(shared, items) : ref<Item[]>(items);

// Alone, the page saves the way a note's does, a field at a time. A board
// changes on every drag frame, so it waits longer than a note's typing.
const { status, savedAt, save, markDirty } = useFieldsSave({
    url: () => update.url(props.board.ref_id),
    updatedAt: props.board.updated_at,
    fields: ['title', 'content'],
    payload: (field) =>
        field === 'title'
            ? title.value
            : deck.value
              ? { items, deck: deck.value }
              : { items },
    wait: 1200,
    deleting: () => (deletingHere = true),
});

// Back to the list the page came from: the project's, or the user's own
const index = owned(ownIndex, projectIndex);

watchEffect(() => {
    setLayoutProps({
        breadcrumbs: [
            props.prototype
                ? { title: 'Prototypes', href: listOf() }
                : props.cad
                  ? { title: 'Laser CAD', href: listOf() }
                  : props.circuit
                    ? { title: 'Circuits', href: listOf() }
                    : presentation
                      ? { title: 'Presentations', href: listOf() }
                      : floorPlan
                        ? { title: 'Floor plans', href: listOf() }
                        : { title: 'Boards', href: index() },
            ...props.breadcrumbs.map((crumb) => ({
                title: crumb.name,
                href: index({ query: { folder: crumb.ref_id } }),
            })),
            {
                title: title.value || 'Untitled',
                href: props.prototype
                    ? prototypeShow(props.board.ref_id)
                    : props.cad
                      ? cadShow(props.board.ref_id)
                      : props.circuit
                        ? circuitShow(props.board.ref_id)
                        : presentation
                          ? presentationShow(props.board.ref_id)
                          : floorPlan
                            ? floorplanShow(props.board.ref_id)
                            : show(props.board.ref_id),
            },
        ],
    });
});

// A whiteboard made a presentation, or back: what is on it is saved first
async function changeKind(kind: 'board' | 'presentation') {
    await freshen();
    router.patch(boardKind(props.board.ref_id).url, { kind });
}

function onBoardChange(next: Item[]): void {
    // Shared, the collaboration server keeps the board
    if (shared) {
        return;
    }

    items = next;
    markDirty('content');
}

// A floor plan's settings changed: kept a moment after the last change, so a
// number typed figure by figure goes as one
let planChanges: Partial<PlanSettings> = {};
let planTimer: ReturnType<typeof setTimeout> | null = null;

function onPlanChange(changes: Partial<PlanSettings>): void {
    planChanges = { ...planChanges, ...changes };

    if (planTimer) {
        clearTimeout(planTimer);
    }

    planTimer = setTimeout(() => {
        const sent = planChanges;
        planChanges = {};
        router.patch(floorplanUpdate(props.board.ref_id).url, sent, {
            preserveScroll: true,
            preserveState: true,
            only: ['plan'],
        });
    }, 400);
}

function onDeckChange(next: Deck | null): void {
    deck.value = next;

    if (meta) {
        // Kept as plain JSON, not the reactive copy the canvas handed over
        meta.set('deck', next && JSON.parse(JSON.stringify(next)));

        return;
    }

    markDirty('content');
}

function onTitleInput(): void {
    if (meta) {
        meta.set('title', title.value);

        return;
    }

    markDirty('title');
}

// The server draws the saved board, so anything still unsaved goes first --
// shared, whatever anyone has drawn that the app has not been handed yet.
// Shown before it is handed over, the way a note's PDF is (PdfPreview).
type Format = 'pdf' | 'png' | 'svg';

/** What the server is about to draw: the board as everyone has it now. */
const currentFrames = () =>
    (shared ? viewed.value : items).filter((item) => item.kind === 'frame');

// Counted as the dialog opens, so the choice says what it will make
const frameCount = ref(0);

const formats = computed<{ id: Format; label: string; hint: string }[]>(() => [
    {
        id: 'pdf',
        label: 'PDF',
        hint: frameCount.value
            ? `One file, a page for each of the ${frameCount.value} frame${frameCount.value === 1 ? '' : 's'}`
            : 'One file, the whole board on a page',
    },
    {
        id: 'png',
        label: 'Pictures',
        hint: frameCount.value
            ? `A PNG of each of the ${frameCount.value} frame${frameCount.value === 1 ? '' : 's'}`
            : 'A PNG of the whole board',
    },
    {
        id: 'svg',
        label: 'SVG',
        hint: frameCount.value
            ? `Vectors, for print and signs: an SVG of each of the ${frameCount.value} frame${frameCount.value === 1 ? '' : 's'}`
            : 'Vectors, for print and signs: an SVG of the whole board',
    },
]);

const format = ref<Format>('pdf');

// How many pixels across a picture is drawn: BoardRender::PICTURE_WIDTHS.
// A tall one comes out narrower, so its height stays within what is drawn
const PICTURE_SIZES = [
    { value: '800', label: 'Small · 800 px' },
    { value: '1600', label: 'Usual · 1600 px' },
    { value: '2400', label: 'Large · 2400 px' },
    { value: '3200', label: 'Largest · 3200 px' },
];
const pictureWidth = ref('1600');
const sized = () =>
    pictureWidth.value === '1600' ? {} : { width: pictureWidth.value };

// What is behind a picture or an SVG: the board's frames as they are, or
// nothing -- a logo for any background (#207)
const BACKGROUNDS = [
    { value: 'board', label: 'As on the board' },
    { value: 'none', label: 'None, see-through' },
];
const background = ref('board');
const behind = () => (background.value === 'none' ? { clear: 1 } : {});

// An SVG's words: as words in their typeface, or as the outlines of their
// letters, needing no font -- what a printer or a sign maker wants (#210)
const WORDINGS = [
    { value: 'text', label: 'As words' },
    { value: 'shapes', label: 'As shapes' },
];
const wording = ref('text');

/** A frame, or the whole board, as a picture or an SVG. */
const fileUrl = (type: 'png' | 'svg', frame?: Item) => {
    const query = {
        ...(frame ? { frame: frame.id } : {}),
        ...(type === 'png' ? sized() : {}),
        ...(type === 'svg' && wording.value === 'shapes' ? { outline: 1 } : {}),
        ...behind(),
    };

    return type === 'svg'
        ? svg.url(props.board.ref_id, { query })
        : png.url(props.board.ref_id, { query });
};
const previewing = ref(false);
const deleting = ref(false);
const drawing = ref('Drawing the board…');

function openExport(): void {
    frameCount.value = currentFrames().length;
    videoCount.value = boardVideos().length;
    previewing.value = true;
}

/**
 * The board's videos kept in the Drive, each once: a PDF or a picture can
 * only show a still of them, so an export of a board with videos is a zip
 * with them beside it, to be played.
 */
const boardVideos = () => {
    const seen = new Set<string>();

    return (shared ? viewed.value : items).filter((item) => {
        const src = item.kind === 'video' ? item.src?.split('?')[0] : null;

        if (!src || !/^\/drive\/files\/\w+$/.test(src) || seen.has(src)) {
            return false;
        }

        seen.add(src);

        return true;
    });
};

// Counted as the dialog opens, so it says what the zip will hold
const videoCount = ref(0);

/** What was drawn, and the board's videos in a folder beside it, as one zip. */
async function zipWithVideos(files: File[]): Promise<File> {
    const entries: ZipEntry[] = files.map((file) => ({
        name: file.name,
        data: file,
    }));
    const taken = new Set<string>();

    for (const [index, video] of boardVideos().entries()) {
        const response = await fetch(video.src!.split('?')[0]);

        if (!response.ok) {
            throw new Error(`Couldn’t take video ${index + 1} along.`);
        }

        const data = await response.blob();
        const extension = data.type.split('/')[1]?.split(';')[0] || 'mp4';
        const wanted = nameFrom(response) ?? `Video ${index + 1}.${extension}`;
        let name = wanted.replace(/[/\\]/g, '-');

        // Two videos of one name stay two files
        for (let n = 2; taken.has(name); n++) {
            name = wanted.replace(/(\.[^.]+)?$/, ` (${n})$1`);
        }

        taken.add(name);
        entries.push({ name: `videos/${name}`, data });
    }

    return new File([await zip(entries)], `${boardName()}.zip`, {
        type: 'application/zip',
    });
}

const bundle = computed(() =>
    videoCount.value
        ? {
              note: `It comes as a zip, with the board’s ${videoCount.value === 1 ? 'video' : `${videoCount.value} videos`} beside the ${format.value === 'pdf' ? 'PDF' : 'pictures'}, to play.`,
              make: zipWithVideos,
          }
        : null,
);

const boardName = () => title.value.trim() || untitled;

/**
 * Anything still unsaved goes to the app first -- shared, whatever anyone
 * has drawn that it has not been handed yet -- since the server draws what
 * it has.
 */
async function freshen(): Promise<void> {
    if (shared) {
        await shared.flush({ everyone: true });
    } else if (editable) {
        await save();
    }

    if (status.value === 'error') {
        throw new Error(
            'Couldn’t save the latest changes, so the export would be out of date.',
        );
    }
}

// A version pinned or restored sees the board as it is on screen
async function freshenForHistory(): Promise<boolean> {
    try {
        await freshen();

        return true;
    } catch {
        return false;
    }
}

// Shared, the restored board reaches every open page through the
// collaboration server. Alone, the page holds its own copy of the items, so
// it is opened again to show the restored one.
function onRestored(): void {
    if (!shared) {
        window.location.reload();
    }
}

/**
 * One frame as a picture. Numbered when it is one of a set, so they list in
 * the order they are presented and two frames of one name stay two files.
 */
function drawFrame(
    frame: Item,
    number?: number,
    type: 'png' | 'svg' = 'png',
): Promise<File> {
    const named = frame.text?.trim() || 'Frame';

    return fetchExport(
        fileUrl(type, frame),
        `${boardName()} - ${number ? `${number}. ` : ''}${named}.${type}`,
        type === 'svg' ? 'image/svg+xml' : 'image/png',
        `Couldn’t draw “${named}” as ${type === 'svg' ? 'an SVG' : 'a picture'}.`,
    );
}

/** Every frame's picture, a couple at a time, in the order they are presented. */
async function drawFrames(
    frames: Item[],
    type: 'png' | 'svg',
): Promise<File[]> {
    const pictures: File[] = [];
    let next = 0;
    let done = 0;

    drawing.value = `Drawing frame 1 of ${frames.length}…`;

    const worker = async () => {
        while (next < frames.length) {
            const index = next++;

            pictures[index] = await drawFrame(frames[index], index + 1, type);
            done++;
            drawing.value = `Drawing frame ${Math.min(done + 1, frames.length)} of ${frames.length}…`;
        }
    };

    // Each holds a browser on the server for a moment, so not all at once
    await Promise.all([worker(), worker()]);

    return pictures;
}

async function printBoard(): Promise<File | File[]> {
    drawing.value = 'Drawing the board…';
    await freshen();

    const type = format.value;
    const frames = currentFrames();

    if (type !== 'pdf' && frames.length) {
        return drawFrames(frames, type);
    }

    return fetchExport(
        type === 'pdf' ? pdf.url(props.board.ref_id) : fileUrl(type),
        `${boardName()}.${type}`,
        {
            pdf: 'application/pdf',
            png: 'image/png',
            svg: 'image/svg+xml',
        }[type],
        `Couldn’t draw this board as ${type === 'png' ? 'a' : 'an'} ${type.toUpperCase()}.`,
    );
}

/** A frame right-clicked on the canvas, as a picture of its own. */
async function pictureOfFrame(frame: Item): Promise<File> {
    await freshen();

    return drawFrame(frame);
}

const refCopied = ref(false);

// The ref_id is how this board is referenced elsewhere
async function copyRefId(): Promise<void> {
    try {
        await copyToClipboard(props.board.ref_id);
        refCopied.value = true;
        setTimeout(() => (refCopied.value = false), 2000);
    } catch (error) {
        console.error('Failed to copy board reference: ', error);
    }
}

const statusLabel = computed(() => {
    if (shared) {
        return shared.label.value;
    }

    switch (status.value) {
        case 'saving':
            return 'Saving…';
        case 'unsaved':
            return 'Unsaved changes';
        case 'error':
            return 'Could not save — retrying on next change';
        default:
            return `Saved ${formatRelativeTime(savedAt.value)}`;
    }
});
</script>

<template>
    <Head :title="title || untitled" />

    <div
        v-if="!editable"
        class="flex h-[calc(100svh-6rem)] min-h-0 flex-col gap-3 p-4 md:p-6"
        data-test="board-read-only"
    >
        <div class="flex items-center gap-3">
            <h1 class="truncate text-lg font-semibold">
                {{ title || untitled }}
            </h1>
            <span class="text-muted-foreground text-xs whitespace-nowrap"
                >View only</span
            >
            <PresenceAvatars :others="others" />
            <NoteBacklinks folded kind="board" :page="props.board.ref_id" />

            <div class="ml-auto">
                <Button
                    variant="ghost"
                    size="sm"
                    data-test="board-export"
                    @click="openExport"
                >
                    <FileDown />
                    Export
                </Button>
            </div>
            <Button
                variant="ghost"
                size="sm"
                :title="`Copy this board's reference (${props.board.ref_id})`"
                @click="copyRefId"
            >
                <Check v-if="refCopied" class="text-emerald-600" />
                <Copy v-else />
            </Button>
        </div>
        <div class="min-h-0 flex-1 overflow-hidden rounded-xl border">
            <BoardView
                :items="viewed"
                :deck="deck"
                :title="title"
                :plan="props.plan"
            />
        </div>
    </div>

    <BoardCanvas
        v-else-if="partsReady"
        ref="canvas"
        :items="props.board.content?.items ?? []"
        :title="title || untitled"
        :status="statusLabel"
        :shared="shared"
        :picture-of-frame="pictureOfFrame"
        :deck="deck"
        :deck-ready="shared === null || shared.synced.value"
        :presenter="{
            url: presenter.url(props.board.ref_id),
            channel: presenterChannel(props.board.ref_id),
        }"
        :my-shapes="myShapes"
        :prototype="props.prototype"
        :tables="props.tables"
        :cad="props.cad"
        :circuit="props.circuit"
        :plan="props.plan"
        :ref-id="props.board.ref_id"
        :editable="editable"
        :kind="props.kind"
        @plan="onPlanChange"
        @change-kind="changeKind"
        @change="onBoardChange"
        @deck="onDeckChange"
    >
        <template #title>
            <input
                v-model="title"
                class="board-title"
                :placeholder="untitled"
                data-test="board-title"
                :readonly="shared !== null && !shared.synced.value"
                @input="onTitleInput"
            />
        </template>

        <!-- A prototype's comments over its screens, and its plays' taps -->
        <template v-if="props.prototype" #overlay="{ scale, position }">
            <ScreenFeedback
                :board="props.board.ref_id"
                :frames="canvas?.board.frames.value ?? []"
                :scale="scale"
                :position="position"
                :can-change="editable"
            />
        </template>

        <template #actions>
            <PresenceAvatars :others="others" class="mr-1" />

            <PlanBar
                v-if="props.plan && canvas"
                :ref-id="props.board.ref_id"
                :plan="props.plan"
                :board="canvas.board"
                :title="title || untitled"
                :can-change="editable"
                :storey="canvas.storey"
            />

            <CadBar
                v-if="props.cad"
                :ref-id="props.board.ref_id"
                :cad="props.cad"
                :board="canvas?.board ?? null"
                :title="title || untitled"
                :can-change="editable"
            />

            <PrototypeBar
                v-if="props.prototype"
                :board="props.board.ref_id"
                :prototype="props.prototype"
                :can-change="editable"
                :canvas="canvas"
            />

            <NoteBacklinks folded kind="board" :page="props.board.ref_id" />

            <!-- Earlier versions, and those kept before a save took a lot away -->
            <BoardVersions
                :board-ref="props.board.ref_id"
                compact
                :before-change="freshenForHistory"
                @restored="onRestored"
            />

            <Button
                variant="ghost"
                size="sm"
                class="hidden sm:inline-flex"
                :title="`Copy this board's reference (${props.board.ref_id})`"
                @click="copyRefId"
            >
                <Check v-if="refCopied" class="text-emerald-600" />
                <Copy v-else />
            </Button>

            <Button
                variant="ghost"
                size="sm"
                class="hidden sm:inline-flex"
                title="Export as a PDF or a picture"
                data-test="board-export"
                @click="openExport"
            >
                <FileDown />
                Export
            </Button>

            <Button
                variant="ghost"
                size="sm"
                class="hidden sm:inline-flex"
                :title="`Delete this ${noun}`"
                data-test="delete-board"
                @click="deleting = true"
            >
                <Trash2 />
            </Button>

            <!-- On a phone the two rarely wanted share one menu, so the title keeps its room -->
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="sm:hidden"
                        aria-label="More"
                        data-test="board-more"
                    >
                        <Ellipsis />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem @select="openExport">
                        <FileDown /> Export
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        variant="destructive"
                        @select="deleting = true"
                    >
                        <Trash2 /> Delete {{ noun }}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <Dialog v-model:open="deleting">
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Delete this {{ noun }}?</DialogTitle>
                        <DialogDescription>
                            “{{ title || untitled }}” and everything on it will
                            be deleted for good.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <DialogClose as-child>
                            <Button variant="outline">Keep it</Button>
                        </DialogClose>
                        <Button
                            variant="destructive"
                            @click="
                                router.delete(destroy.url(props.board.ref_id))
                            "
                        >
                            Delete {{ noun }}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </template>
    </BoardCanvas>

    <PdfPreview
        v-model:open="previewing"
        v-model:chosen="format"
        :styles="formats"
        :print="printBoard"
        title="Export preview"
        styles-label="Export as"
        :working="drawing"
        :bundle="bundle"
        :redraw="`${pictureWidth}-${background}-${wording}`"
        wait-for-choice
    >
        <template #options>
            <TicketPick
                v-if="format === 'png'"
                v-model="pictureWidth"
                compact
                label="Size"
                data-test="board-png-size"
                :options="PICTURE_SIZES"
            />
            <TicketPick
                v-if="format !== 'pdf'"
                v-model="background"
                compact
                label="Background"
                data-test="board-export-background"
                :options="BACKGROUNDS"
            />
            <TicketPick
                v-if="format === 'svg'"
                v-model="wording"
                compact
                label="Words"
                data-test="board-export-words"
                :options="WORDINGS"
            />
        </template>
    </PdfPreview>
</template>

<style scoped>
.board-title {
    width: 14rem;
    /* On a phone it gives way to what is beside it */
    min-width: 0;
    flex-shrink: 1;
    height: 2rem;
    padding: 0 0.5rem;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--foreground);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
}
.board-title:hover {
    border-color: var(--border);
}
.board-title:focus {
    outline: none;
    border-color: var(--primary);
}
</style>

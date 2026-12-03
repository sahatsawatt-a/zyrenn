<script setup lang="ts">
import { refDebounced, useLocalStorage } from '@vueuse/core';
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import type { JSONContent } from '@tiptap/vue-3';
import { toast } from 'vue-sonner';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    provide,
    ref,
    useTemplateRef,
    watch,
    watchEffect,
} from 'vue';
import NoteBacklinks from '@/features/notes/components/NoteBacklinks.vue';
import NoteSequence from '@/features/notes/components/NoteSequence.vue';
import type { Sequence } from '@/features/notes/components/NoteSequence.vue';
import NoteToolbar from '@/features/notes/components/NoteToolbar.vue';
import TiptapEditor from '@/features/notes/components/TiptapEditor.vue';
import { useReadingPlace } from '@/features/notes/composables/useReadingPlace';
import { deliver, fetchExport } from '@/lib/exporting';
import { formatRelativeTime, xsrfToken } from '@/lib/utils';
import PdfPreview from '@/components/media/PdfPreview.vue';
import NotePdfMargins from '@/features/notes/components/NotePdfMargins.vue';
import NotePdfPage from '@/features/notes/components/NotePdfPage.vue';
import type { PdfPage } from '@/features/notes/components/NotePdfPage.vue';
import PresenceAvatars from '@/components/common/PresenceAvatars.vue';
import { useFieldsSave } from '@/composables/useFieldsSave';
import { usePresence } from '@/composables/usePresence';
import { sharingIsOn, useShared } from '@/composables/useShared';
import { refreshValues, valuesNote } from '@/features/notes/lib/noteValues';
import { knowPictures } from '@/features/notes/lib/notePictures';
import type { PictureSizes } from '@/features/notes/lib/notePictures';
import { linksNote } from '@/features/notes/lib/pageLinks';
import { SYNCED_INSIDE, flushSynced } from '@/features/notes/lib/syncedBlocks';
import {
    NO_MARGINS,
    applyMargins,
    marginQuery,
} from '@/features/notes/lib/pdfMargins';
import type { PdfMargins } from '@/features/notes/lib/pdfMargins';
import { quizNote } from '@/features/notes/quiz/scores';
import { canChange, owned } from '@/lib/projects';
import {
    index as ownIndex,
    markdown,
    pdf,
    pdfMargins as pdfMarginsRoute,
    show,
    copy as copyNote,
    text as noteText,
    update,
    word,
} from '@/routes/notes';
import { index as projectIndex } from '@/routes/projects/notes';
import type { FolderPath } from '@/components/folders/MoveDialog.vue';

type Note = {
    ref_id: string;
    title: string;
    content: JSONContent | null;
    is_wide: boolean;
    updated_at: string;
    created_at: string;
    // The folder it is in (null = the top level), and who changed it last
    folder: string | null;
    edited_by: string | null;
    // Its public link, while it is shared to read
    share_url: string | null;
    // Words shown in several notes (SyncedBlock), opened on their own page
    synced?: boolean;
    // Its PDF's own header and footer, when it has them
    pdf_margins?: PdfMargins | null;
};

const props = defineProps<{
    note: Note;
    // The folders the note sits in, top level first
    breadcrumbs: { ref_id: string; name: string }[];
    // Where it can be moved: only sent when the toolbar asks, to move it
    allFolders?: FolderPath[];
    // Its place among its folder's notes, when they are kept in order
    sequence?: Sequence | null;
    // How large its pictures are, to leave them their room
    pictures?: PictureSizes;
}>();

// Before the editor draws them
watch(() => props.pictures, knowPictures, { immediate: true });

// A project's viewers read the note; nothing they do is saved
const editable = canChange();

// On its own page, a synced block isn't shown inside itself
provide(SYNCED_INSIDE, props.note.synced ? [props.note.ref_id] : []);

// Set as this page deletes the note, which then hears of it like everyone else
let deletingHere = false;

// Who else has the note open
// Its live values, {{ … }}, are asked for as this note's
watch(
    () => props.note.ref_id,
    (refId: string) => {
        valuesNote.value = refId;
        // ...and so are its links to other pages, [[ … ]]
        linksNote.value = refId;
        // ...and the reader's best at its quizzes
        quizNote.value = refId;
    },
    { immediate: true },
);

const { others } = usePresence(
    () => `notes.${props.note.ref_id}`,
    {
        // A trip or table its values read changed: ask for them again
        'values.changed': () => refreshValues(),
        // Deleted by someone else: close it rather than edit into nothing. One's
        // own delete is heard here too -- the request doesn't say which socket
        // sent it -- and goes where the server sends it, back to its folder
        deleted: () => {
            if (deletingHere) {
                return;
            }

            toast.info('Someone deleted this note.');
            router.visit(index());
        },
    },
    refreshValues,
);

const editorRef = useTemplateRef('editorRef');
const titleInput = useTemplateRef('titleInput');

const title = ref(props.note.title);
// What it is called while it has no title
const unnamed = props.note.synced ? 'Synced block' : 'Untitled';
const called = computed(() => title.value || unnamed);
let content: JSONContent | null = props.note.content;
const isWide = ref(props.note.is_wide);

// Edited live with everyone who has it open, when the collaboration server is
// on: the body is the shared document, the title and width a map beside it.
// Otherwise the page saves as it goes, below.
//
// The PDF printer (?print=, see NotePdf) reads the note as the app keeps it:
// joining the live document, it could print before that had arrived.
const printing = document.documentElement.dataset.printStyle !== undefined;

// Opened again where it was read to; a print opens at its start
if (!printing) {
    useReadingPlace(
        () => props.note.ref_id,
        () =>
            (editorRef.value?.$el as HTMLElement | undefined)?.querySelector?.(
                '.ProseMirror',
            ) ?? null,
    );
}
const shared =
    sharingIsOn() && !printing ? useShared(`notes.${props.note.ref_id}`) : null;
// The title is written into the shared map only once the saved one has
// arrived: set before that, the two would race and either could win
const meta = shared?.document.getMap('meta');

const readMeta = () => {
    const nextTitle = meta?.get('title');
    const nextWide = meta?.get('is_wide');

    if (typeof nextTitle === 'string' && nextTitle !== title.value) {
        title.value = nextTitle;
    }

    if (typeof nextWide === 'boolean') {
        isWide.value = nextWide;
    }
};

if (shared && meta) {
    shared.whenMerged(readMeta, meta);
}

// Alone, the page saves each changed field as it goes
const { status, savedAt, save, markDirty, saveNow } = useFieldsSave({
    url: () => update.url(props.note.ref_id),
    updatedAt: props.note.updated_at,
    fields: ['title', 'content', 'is_wide'],
    payload: (field) =>
        field === 'title'
            ? title.value
            : field === 'content'
              ? content
              : isWide.value,
    wait: 800,
    deleting: () => (deletingHere = true),
    // A page opened to be printed only reads the note. Its copy is the one
    // it was handed, and one of its blocks tidying itself as it is drawn
    // would otherwise save that copy over what has been written since: a
    // lesson's slides and 3D model were emptied so, as its pictures were taken
    readOnly: printing,
});

// Back to the list the page came from: the project's, or the user's own
const index = owned(ownIndex, projectIndex);

watchEffect(() => {
    setLayoutProps({
        breadcrumbs: [
            { title: 'Notes', href: index() },
            ...props.breadcrumbs.map((crumb) => ({
                title: crumb.name,
                href: index({ query: { folder: crumb.ref_id } }),
            })),
            { title: called.value, href: show(props.note.ref_id) },
        ],
    });
});

function onTitleInput(): void {
    // One line of words, however it wraps: a line break pasted in is a space
    title.value = title.value.replace(/\s*[\r\n]+\s*/g, ' ');

    if (meta) {
        meta.set('title', title.value);

        return;
    }

    markDirty('title');
}

function toggleWide(): void {
    isWide.value = !isWide.value;

    if (meta) {
        meta.set('is_wide', isWide.value);

        return;
    }

    // A layout switch is a single deliberate click, so save it right away
    void saveNow('is_wide');
}

function onContentUpdate(json: JSONContent): void {
    // Shared, the collaboration server keeps the document
    if (shared) {
        return;
    }

    content = json;
    markDirty('content');
}

// How the note looks on paper (NotePdf::STYLES, styled in print.css)
type PdfStyle = 'simple' | 'report';

const pdfStyles: { id: PdfStyle; label: string; hint: string }[] = [
    { id: 'simple', label: 'Simple', hint: 'As it looks on screen' },
    {
        id: 'report',
        label: 'Report',
        hint: 'Serif type, page header and numbers',
    },
];

// The paper it prints on, left as this person last had it
const pdfPage = useLocalStorage<PdfPage>('zyrenn.pdfPage', {
    paper: 'a4',
    landscape: false,
    margin: 'normal',
});

// This note's own header and footer, and whether its pages are numbered:
// kept on the note for everyone who prints it, saved by those who may change
// it, and printed again a moment after the typing stops, not at every key.
// Before they were kept on the note, each browser kept its own: one kept
// here is taken up while the note has none
const browsersMargins = (): Partial<PdfMargins> => {
    try {
        const kept = localStorage.getItem(
            `zyrenn.pdfMargins.${props.note.ref_id}`,
        );

        return kept ? (JSON.parse(kept) as Partial<PdfMargins>) : {};
    } catch {
        return {};
    }
};
const marginsSaid = (margins: PdfMargins) =>
    JSON.stringify({
        header: margins.header,
        footer: margins.footer,
        numbers: margins.numbers,
    });
const pdfMargins = ref<PdfMargins>({
    ...NO_MARGINS,
    ...(props.note.pdf_margins ?? browsersMargins()),
});
const pdfMarginsSettled = refDebounced(pdfMargins, 700);
let marginsKept = marginsSaid({ ...NO_MARGINS, ...props.note.pdf_margins });

watch(pdfMarginsSettled, async (now) => {
    const said = marginsSaid(now);

    if (!editable || printing || said === marginsKept) {
        return;
    }

    marginsKept = said;

    try {
        const answer = await fetch(pdfMarginsRoute.url(props.note.ref_id), {
            method: 'PUT',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: said,
        });

        if (!answer.ok) {
            throw new Error(String(answer.status));
        }
    } catch {
        // Tried again with the next change
        marginsKept = '';
        toast.error('The header and footer weren’t saved.');
    }
});

const PDF_STYLE_KEY = 'zyrenn.pdfStyle';
const pdfStyle = ref<PdfStyle>('simple');

try {
    const saved = localStorage.getItem(PDF_STYLE_KEY);

    if (pdfStyles.some((style) => style.id === saved)) {
        pdfStyle.value = saved as PdfStyle;
    }
} catch {
    // Storage blocked: every export starts from Simple
}

function choosePdfStyle(style: PdfStyle): void {
    pdfStyle.value = style;

    try {
        localStorage.setItem(PDF_STYLE_KEY, style);
    } catch {
        // Storage blocked: remembered for this visit only
    }
}

// The report's running header and title block read these; a CSS string, so
// quotes and backslashes in the title are escaped
watchEffect(() => {
    const text = (title.value || 'Untitled').replace(/["\\]/g, '\\$&');
    document.documentElement.style.setProperty('--note-title', `"${text}"`);
});

onBeforeUnmount(() => {
    document.documentElement.style.removeProperty('--note-title');
});

// Printing: the header and footer asked for in the address, in the margins
if (printing) {
    applyMargins(
        document.documentElement,
        window.location.search,
        title.value || 'Untitled',
        new Date().toLocaleDateString(undefined, { dateStyle: 'long' }),
    );
}

const editedOn = computed(() =>
    new Date(savedAt.value).toLocaleDateString(undefined, {
        dateStyle: 'long',
    }),
);

// The server exports the saved note, so anything still unsaved goes first --
// shared, whatever anyone has typed that the app has not been handed yet
async function saveForExport(what: string): Promise<void> {
    await flushSynced();

    if (shared) {
        await shared.flush({ everyone: true });
    } else {
        await save();
    }

    if (status.value === 'error') {
        throw new Error(
            `Couldn’t save the latest changes, so the ${what} would be out of date.`,
        );
    }
}

async function printPdf(): Promise<File> {
    await saveForExport('PDF');

    return fetchExport(
        pdf.url(props.note.ref_id, {
            query: {
                style: pdfStyle.value,
                paper: pdfPage.value.paper,
                landscape: pdfPage.value.landscape ? 1 : 0,
                margin: pdfPage.value.margin,
                ...marginQuery(pdfMargins.value),
            },
        }),
        `${title.value.trim() || 'Untitled'}.pdf`,
        'application/pdf',
        'Couldn’t print this note to PDF.',
    );
}

// Its words as a .txt file (NoteText), downloaded at once
async function downloadText(): Promise<void> {
    try {
        await saveForExport('text file');
        await deliver(
            await fetchExport(
                noteText.url(props.note.ref_id),
                `${title.value.trim() || 'Untitled'}.txt`,
                'text/plain',
                'Couldn’t make the text file.',
            ),
            'download',
        );
    } catch (error) {
        toast.error((error as Error).message);
    }
}

// As Markdown (NoteExport): the file on its own, or a zip when it has pictures
// to go with it. A note with diagrams takes a while, each pictured on the server
async function downloadMarkdown(): Promise<void> {
    const working = toast.loading('Making the Markdown file…');

    try {
        await saveForExport('Markdown file');
        const file = await fetchExport(
            markdown.url(props.note.ref_id),
            `${title.value.trim() || 'Untitled'}.md`,
            'text/markdown',
            'Couldn’t make the Markdown file.',
            true,
        );

        await deliver(file, 'download');

        if (file.name.endsWith('.zip')) {
            toast.info('It has pictures, so they come with it in a zip.');
        }
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        toast.dismiss(working);
    }
}

// As Word (NoteDocx), made as the Markdown is, its pictures inside it
async function downloadWord(): Promise<void> {
    const working = toast.loading('Making the Word document…');

    try {
        await saveForExport('Word document');
        await deliver(
            await fetchExport(
                // With this note's own header and footer, as its PDF has them
                word.url(props.note.ref_id, {
                    query: marginQuery(pdfMargins.value),
                }),
                `${title.value.trim() || 'Untitled'}.docx`,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'Couldn’t make the Word document.',
            ),
            'download',
        );
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        toast.dismiss(working);
    }
}

// A copy beside it, as it is now: what is being typed is saved first, then
// the copy opens
async function makeCopy(): Promise<void> {
    try {
        await saveForExport('copy');
        // A page of its own, not this one's state: its title and live copy are the copy's
        router.post(
            copyNote.url(props.note.ref_id),
            {},
            { preserveState: false },
        );
    } catch (error) {
        toast.error((error as Error).message);
    }
}

// The PDF, printed and shown before it is downloaded or saved (PdfPreview)
const previewing = ref(false);

// Flush edits before a pin or restore; false when they could not be saved
async function saveBeforeVersionChange(): Promise<boolean> {
    // Shared, what everyone has typed goes to the app first
    if (shared) {
        await shared.flush({ everyone: true });

        return true;
    }

    await save();

    return status.value !== 'error';
}

// Shared, the restored note reaches every open editor through the
// collaboration server. Alone, the editor holds its own copy of the content,
// so reload to show the restored one.
function onRestored(): void {
    if (!shared) {
        window.location.reload();
    }
}

function focusEditor(): void {
    editorRef.value?.focus();
}

onMounted(() => {
    if (editable && !props.note.title && !props.note.synced) {
        titleInput.value?.focus();
    }
});

// The colour of the dot beside it
const statusTone = computed<'ok' | 'busy' | 'offline' | 'error'>(() => {
    if (shared) {
        return shared.tone.value;
    }

    if (status.value === 'error') {
        return 'error';
    }

    return status.value === 'saved' ? 'ok' : 'busy';
});

const statusLabel = computed(() => {
    if (!editable) {
        return 'View only';
    }

    if (shared) {
        return shared.label.value;
    }

    switch (status.value) {
        case 'saving':
            return 'Saving…';
        case 'unsaved':
            return 'Unsaved changes';
        case 'error':
            return 'Could not save — retrying on next edit';
        default:
            return `Saved ${formatRelativeTime(savedAt.value)}`;
    }
});
</script>

<template>
    <Head :title="called" />

    <!-- On a phone the words run nearly edge to edge: the room either side is
         for a wide screen, where a line would otherwise be too long to read -->
    <div class="mx-3 flex flex-1 flex-col sm:mx-8 print:mx-0">
        <NoteToolbar
            :ref-id="note.ref_id"
            :title="title"
            :editable="editable"
            :synced="note.synced"
            :status="{ label: statusLabel, tone: statusTone }"
            :others="others"
            :is-wide="isWide"
            :created-at="note.created_at"
            :saved-at="savedAt"
            :edited-by="note.edited_by"
            :folder="note.folder"
            :all-folders="allFolders"
            :stats="() => editorRef?.stats() ?? { words: 0, characters: 0 }"
            :before-version-change="saveBeforeVersionChange"
            :share-url="note.share_url"
            @toggle-wide="toggleWide"
            @export="previewing = true"
            @export-text="downloadText"
            @export-markdown="downloadMarkdown"
            @export-word="downloadWord"
            @make-copy="makeCopy"
            @find="editorRef?.find()"
            @restored="onRestored"
        />

        <PdfPreview
            v-model:open="previewing"
            :chosen="pdfStyle"
            :styles="pdfStyles"
            :print="printPdf"
            :redraw="JSON.stringify([pdfPage, pdfMarginsSettled])"
            @update:chosen="choosePdfStyle($event as PdfStyle)"
        >
            <template #options>
                <NotePdfPage v-model="pdfPage" />
                <NotePdfMargins v-model="pdfMargins" />
            </template>
        </PdfPreview>

        <div
            class="mx-auto w-full px-1 pt-4 sm:px-10 sm:pt-6 print:max-w-none print:px-0 print:pt-0"
            :class="isWide ? 'max-w-none' : 'max-w-[800px]'"
        >
            <NoteSequence v-if="sequence" :sequence="sequence" at="top" />
            <!-- Grows with its words: a long title wraps rather than being cut.
                 Room above and below its lines: the font reaches past a line
                 of this height, and with no room the box scrolls by those
                 pixels, cutting the top or the bottom of the words -->
            <textarea
                ref="titleInput"
                v-model="title"
                rows="1"
                maxlength="255"
                :placeholder="unnamed"
                aria-label="Note title"
                :readonly="
                    !editable || (shared !== null && !shared.synced.value)
                "
                class="placeholder:text-muted-foreground/60 field-sizing-content w-full resize-none overflow-hidden bg-transparent py-[0.15em] text-3xl font-bold tracking-tight break-words outline-none sm:text-4xl print:hidden"
                @input="onTitleInput"
                @keydown.enter.prevent="focusEditor"
            />
            <!-- The title on paper -->
            <h1
                class="note-print-title hidden text-4xl font-bold tracking-tight break-words print:block"
            >
                {{ title || 'Untitled' }}
            </h1>
            <!-- Shown under the title by the report style only (print.css) -->
            <p class="note-print-meta hidden">Last edited {{ editedOn }}</p>
        </div>

        <TiptapEditor
            ref="editorRef"
            :key="note.ref_id"
            :content="note.content"
            :wide="isWide"
            :editable="editable"
            :shared="shared"
            :trailing="!note.synced"
            class="min-h-0! pt-2!"
            @update="onContentUpdate"
        />

        <!-- Where this note is mentioned: in the column the title is in,
             and left off paper -->
        <div
            class="mx-auto w-full px-10 pb-16 print:hidden"
            :class="isWide ? 'max-w-none' : 'max-w-[800px]'"
        >
            <NoteSequence
                v-if="sequence"
                :sequence="sequence"
                at="bottom"
                class="mb-8"
            />
            <NoteBacklinks
                :page="note.ref_id"
                :heading="note.synced ? 'Shown in' : undefined"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import {
    Box,
    Clapperboard,
    Download,
    ExternalLink,
    File as FileIcon,
    FileArchive,
    FileAudio,
    FileText,
    FileSpreadsheet,
    FileVideo,
    Folder,
    Link2,
    Play,
    ScanSearch,
    ScrollText,
    Sheet,
    SlidersHorizontal,
} from '@lucide/vue';
import { Link, router } from '@inertiajs/vue3';
import { computed, ref, useTemplateRef } from 'vue';
import { toast } from 'vue-sonner';
import Highlight from '@/components/common/Highlight.vue';
import ItemActions from '@/components/folders/ItemActions.vue';
import PhotoEditor from '@/components/photo/PhotoEditor.vue';
import MediaEditor from '@/components/media-editor/MediaEditor.vue';
import FileShareDialog from '@/features/drive/components/FileShareDialog.vue';
import PdfDialog from '@/features/drive/components/PdfDialog.vue';
import SheetPreview from '@/features/drive/components/SheetPreview.vue';
import TranscriptDialog from '@/features/drive/components/TranscriptDialog.vue';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import type { DriveFile } from '@/lib/drive';
import { transcribe } from '@/lib/drive';
import { canChange } from '@/lib/projects';
import { formatBytes, formatRelativeTime } from '@/lib/utils';
import { poster, show, thumb } from '@/routes/drive/files';
import { show as sheetRoute } from '@/routes/sheets';
import Tip from '@/components/common/Tip.vue';

// A file in the Drive grid. Drag handlers bound on it fall through to the card.
const props = defineProps<{
    // `path` is only there in search results, which span every folder
    file: DriveFile & { path?: string | null };
    query: string;
    searching: boolean;
    dragging: boolean;
    // This machine has the picture model, so a picture can find its look-alikes
    findSimilar?: boolean;
    // This machine has speech-to-text, so a recording can be transcribed
    transcribe?: boolean;
    // A card in a grid, or a row in a list
    layout?: 'grid' | 'list';
    // Chosen among several (the Drive's selection), for its outline
    chosen?: boolean;
}>();

const listed = computed(() => props.layout === 'list');

const emit = defineEmits<{
    open: [];
    rename: [];
    move: [];
    remove: [];
    similar: [];
}>();

// Pictures are viewed and videos and sounds played, in place; anything else
// is opened
const action = computed(() =>
    props.file.is_image
        ? 'View'
        : props.file.is_video || props.file.kind === 'audio'
          ? 'Play'
          : 'Open',
);

const downloadUrl = computed(() =>
    show.url(props.file.ref_id, { query: { download: 1 } }),
);

// A picture is edited into a new one beside it, which the list then shows
const editable = computed(() => props.file.is_image && canChange());
// A video or a sound is edited by anyone who may add to the Drive: the edit
// is kept as a copy unless they may change this one
const isSound = computed(() => props.file.kind === 'audio');
const mediaEditable = computed(
    () => (props.file.is_video || isSound.value) && canChange(),
);
const editing = ref(false);
// After the menu has closed, so the dialog takes the focus it hands back
const startEditing = () => setTimeout(() => (editing.value = true));

// A recording's words: asked for from its menu, read in a dialog that
// follows it while it works
const recording = computed(
    () =>
        props.transcribe &&
        (props.file.kind === 'audio' || props.file.kind === 'video'),
);
const transcriptState = computed(() => props.file.transcript?.state ?? null);

// A PDF's own text and the pictures it holds (#77), read in a dialog
const isPdf = computed(
    () =>
        props.file.mime === 'application/pdf' ||
        props.file.name.toLowerCase().endsWith('.pdf'),
);
const readingPdf = ref(false);
const readPdf = () => setTimeout(() => (readingPdf.value = true));

// A video's poster can't be made when the media service is away
const posterFailed = ref(false);

// While it is made into what every browser plays: a WebM made MP4 in place,
// or a copy beside one an iPhone recorded (PlayableCopy)
const making = computed(() =>
    !props.file.is_video
        ? null
        : props.file.mime === 'video/webm'
          ? 'Making MP4…'
          : props.file.play === 'making'
            ? 'Making a copy…'
            : null,
);
const reading = ref(false);
const readTranscript = () => setTimeout(() => (reading.value = true));

// A spreadsheet is previewed here, and edited in the Spreadsheets app
const sheetOpen = ref(false);
const openSheet = () => setTimeout(() => (sheetOpen.value = true));

// A sound is played in the same dialog its words are read in
const openIt = () =>
    isSound.value
        ? readTranscript()
        : props.file.sheet
          ? openSheet()
          : emit('open');

const startTranscribing = async () => {
    try {
        await transcribe(props.file.ref_id);
        readTranscript();
    } catch (error) {
        toast.error((error as Error).message);
    }
};

// Once the dialog is closed, the card says how it stands now
const closedTranscript = (isOpen: boolean) =>
    !isOpen && router.reload({ only: ['files'] });

// An SVG is a drawing the model can't read
const similarOffered = computed(
    () =>
        props.findSimilar &&
        props.file.is_image &&
        props.file.mime !== 'image/svg+xml',
);

const icon = computed(() =>
    props.file.sheet
        ? FileSpreadsheet
        : ({
              pdf: FileText,
              doc: FileText,
              audio: FileAudio,
              video: FileVideo,
              archive: FileArchive,
              model: Box,
          }[props.file.kind as string] ?? FileIcon),
);

// Right-clicked, its menu opens there (ItemActions)
const actions = useTemplateRef<InstanceType<typeof ItemActions>>('actions');

// Shared with anyone who has its link (FileShareDialog), as it is now
const sharing = ref(false);
const shared = ref(props.file.shared ?? null);
</script>

<template>
    <div
        class="group bg-card hover:border-primary/40 relative flex overflow-hidden rounded-xl border transition-all hover:shadow-sm"
        :class="{
            'opacity-50': dragging,
            'flex-col': !listed,
            'items-center': listed,
            'border-primary! ring-primary/40 ring-2': chosen,
        }"
        :data-layout="layout ?? 'grid'"
        @contextmenu="actions?.openAt($event)"
    >
        <!-- The tick that chooses it: over the picture, or first in a row -->
        <div
            v-if="$slots.tick"
            :class="listed ? 'shrink-0 pl-2' : 'absolute top-2 left-2 z-10'"
        >
            <slot name="tick" />
        </div>
        <Tip :text="action">
            <button
                type="button"
                class="bg-muted flex items-center justify-center overflow-hidden"
                :class="
                    listed
                        ? 'm-1.5 size-12 shrink-0 rounded-lg'
                        : 'aspect-[4/3]'
                "
                :aria-label="action"
                @click="openIt"
            >
                <!-- Its picture, made once on the server, rather than the
                     video itself fetched for one frame; the video's own
                     first frame if there can be none -->
                <div v-if="file.is_video" class="relative size-full">
                    <img
                        v-if="!posterFailed"
                        :src="poster.url(file.ref_id)"
                        :alt="file.name"
                        loading="lazy"
                        class="size-full bg-black object-cover"
                        data-test="video-poster"
                        @error="posterFailed = true"
                    />
                    <video
                        v-else
                        :src="`${file.url}#t=0.5`"
                        preload="metadata"
                        muted
                        class="size-full bg-black object-cover"
                    />
                    <span
                        v-if="making && !listed"
                        class="absolute bottom-2 left-2 rounded-full bg-black/65 px-2 py-0.5 text-[11px] text-white"
                        data-test="video-making"
                        >{{ making }}</span
                    >
                    <span
                        class="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition-transform group-hover:scale-110"
                        :class="listed ? 'size-6' : 'size-11'"
                    >
                        <Play
                            class="fill-current"
                            :class="listed ? 'size-3' : 'size-5'"
                        />
                    </span>
                </div>
                <!-- Its small copy, made once, not the photo itself -->
                <img
                    v-else-if="file.is_image"
                    :src="thumb.url(file.ref_id)"
                    :alt="file.name"
                    loading="lazy"
                    class="size-full object-cover transition-transform group-hover:scale-[1.02]"
                />
                <component
                    :is="icon"
                    v-else
                    class="text-muted-foreground"
                    :class="listed ? 'size-6' : 'size-10'"
                />
            </button>
        </Tip>

        <div
            class="flex items-center gap-1 py-2 pr-1"
            :class="listed ? 'min-w-0 flex-1 pl-1.5' : 'pl-3'"
        >
            <div class="min-w-0 flex-1">
                <Highlight
                    :text="file.name"
                    :query="query"
                    class="block truncate text-sm font-medium"
                    :title="file.name"
                />
                <p
                    v-if="searching"
                    class="text-muted-foreground truncate text-xs"
                >
                    <Folder class="mr-1 inline size-3 align-[-2px]" />{{
                        file.path ?? 'Drive'
                    }}
                </p>
                <p
                    v-if="listed && making"
                    class="text-muted-foreground text-xs"
                >
                    {{ making }}
                </p>
                <p class="text-muted-foreground text-xs">
                    {{ formatBytes(file.size) }} ·
                    {{ formatRelativeTime(file.created_at) }}
                </p>
                <button
                    v-if="recording && transcriptState"
                    type="button"
                    class="text-muted-foreground hover:text-foreground block truncate text-left text-xs"
                    data-test="transcript-state"
                    @click="readTranscript"
                >
                    <ScrollText class="mr-1 inline size-3 align-[-2px]" />{{
                        transcriptState === 'done'
                            ? file.transcript?.checked
                                ? 'Transcribed, checked'
                                : canChange()
                                  ? 'Transcribed'
                                  : 'Being checked'
                            : transcriptState === 'failed'
                              ? 'Couldn’t transcribe'
                              : transcriptState === 'working'
                                ? `Transcribing ${file.transcript?.progress ?? 0}%`
                                : 'Waiting to transcribe'
                    }}
                </button>
                <p
                    v-if="file.alike !== undefined"
                    class="text-xs"
                    :class="
                        file.same
                            ? 'text-primary font-medium'
                            : 'text-muted-foreground'
                    "
                    data-test="same-picture"
                >
                    {{ Math.round(file.alike * 100) }}% alike{{
                        file.same ? ' · almost the same' : ''
                    }}
                </p>
                <p
                    v-if="file.edited_from"
                    class="text-muted-foreground truncate text-xs"
                    :title="`Edited from ${file.edited_from.name}`"
                    data-test="edited-from"
                >
                    <SlidersHorizontal
                        class="mr-1 inline size-3 align-[-2px]"
                    />Edited from {{ file.edited_from.name }}
                </p>
                <p
                    v-else-if="file.edits_count"
                    class="text-muted-foreground text-xs"
                    data-test="edit-count"
                >
                    <SlidersHorizontal
                        class="mr-1 inline size-3 align-[-2px]"
                    />{{ file.edits_count }} edited
                    {{ file.edits_count === 1 ? 'copy' : 'copies' }}
                </p>
            </div>

            <ItemActions
                ref="actions"
                label="File actions"
                @rename="$emit('rename')"
                @move="$emit('move')"
                @remove="$emit('remove')"
            >
                <DropdownMenuItem @select="openIt">
                    <ExternalLink /> {{ action }}
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="editable"
                    data-test="edit-photo"
                    @select="startEditing"
                >
                    <SlidersHorizontal /> Edit photo
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="mediaEditable"
                    :data-test="isSound ? 'edit-sound' : 'edit-video'"
                    @select="startEditing"
                >
                    <Clapperboard /> {{ isSound ? 'Edit sound' : 'Edit video' }}
                </DropdownMenuItem>
                <!-- A sound's opens with it, from Play -->
                <DropdownMenuItem
                    v-if="recording && transcriptState && !isSound"
                    data-test="read-transcript"
                    @select="readTranscript"
                >
                    <ScrollText /> Transcript
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-else-if="recording && canChange()"
                    data-test="transcribe"
                    @select="startTranscribing"
                >
                    <ScrollText /> Transcribe
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="file.sheet && canChange()"
                    as-child
                    data-test="edit-spreadsheet"
                >
                    <Link :href="sheetRoute.url(file.ref_id)"
                        ><Sheet /> Edit in Spreadsheets</Link
                    >
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="isPdf"
                    data-test="pdf-text-and-pictures"
                    @select="readPdf"
                >
                    <FileText /> Text and pictures
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="similarOffered"
                    data-test="find-similar"
                    @select="$emit('similar')"
                >
                    <ScanSearch /> Find similar
                </DropdownMenuItem>
                <DropdownMenuItem as-child>
                    <a :href="downloadUrl"><Download /> Download</a>
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="canChange()"
                    data-test="share-file"
                    @select="sharing = true"
                >
                    <Link2 /> {{ shared ? 'Shared by link…' : 'Share a link…' }}
                </DropdownMenuItem>
            </ItemActions>
        </div>

        <FileShareDialog
            v-if="sharing"
            v-model:open="sharing"
            :file="{ ...file, shared }"
            @changed="shared = $event ?? null"
        />

        <PdfDialog v-if="readingPdf" v-model:open="readingPdf" :file="file" />

        <SheetPreview v-if="sheetOpen" v-model:open="sheetOpen" :file="file" />

        <TranscriptDialog
            v-if="reading"
            v-model:open="reading"
            :file="file"
            :editable="canChange()"
            :can-transcribe="!!transcribe"
            @update:open="closedTranscript"
        />

        <MediaEditor
            v-if="editing && (file.is_video || isSound)"
            v-model:open="editing"
            :src="file.url"
            @saved="router.reload({ only: ['files'] })"
        />
        <PhotoEditor
            v-else-if="editing"
            v-model:open="editing"
            :src="file.url"
            @saved="router.reload({ only: ['files'] })"
        />
    </div>
</template>

<script setup lang="ts" generic="K extends PickKind = MediaKind">
import {
    Box,
    Code,
    Workflow,
    FileVideo,
    HardDrive,
    ImageUp,
    Link2,
    LoaderCircle,
    Play,
    Search,
} from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import VideoPlayer from '@/components/media/VideoPlayer.vue';
import {
    IMAGE_MIMES,
    VIDEO_MIMES,
    isImageFile,
    isVideoFile,
    listDriveMedia,
    uploadToDrive,
} from '@/lib/drive';
import type { DriveFile, MediaKind, PickKind } from '@/lib/drive';
import { MODEL_EXTENSIONS, isModelFile } from '@/lib/models';
import { cn } from '@/lib/utils';
import { parseYouTube, youTubeThumbnail } from '@/lib/youtube';
import Tip from '@/components/common/Tip.vue';

// What was chosen, whichever way: by then it is just where it lives and its
// name. Picked as "media", each is a picture or a video, as it turned out.
export type PickedMedia<K extends PickKind = MediaKind> = {
    kind: K extends 'media' ? MediaKind : K;
    src: string;
    name: string;
};

const open = defineModel<boolean>('open', { required: true });

const props = withDefaults(
    defineProps<{
        // Pictures, videos that play where they are put, 3D models, or
        // pictures and videos together ("media")
        kind: K;
        // Where the picked image is going, said plainly in the dialog
        destination?: string;
        // A board can take SVG markup or a Mermaid diagram as a drawing; a
        // note writes Mermaid inline already
        allowMarkup?: boolean;
        // A note plays a YouTube link too, in YouTube's player
        youtube?: boolean;
    }>(),
    {
        destination: 'the note',
        allowMarkup: false,
        youtube: false,
    },
);

const emit = defineEmits<{
    (e: 'insert', picked: PickedMedia<K>[]): void;
    (e: 'markup', svg: string): void;
    (e: 'mermaid', source: string): void;
}>();

type Tab = 'upload' | 'drive' | 'link' | 'markup' | 'mermaid';

const video = computed(() => props.kind === 'video');
const model = computed(() => props.kind === 'model');
const media = computed(() => props.kind === 'media');

// What a link is, picking pictures and videos together: told by its ending
const VIDEO_ENDING = /\.(mp4|webm|mov|m4v|ogv|ogg)(?:[?#].*)?$/i;

// Everything the dialog says that depends on what it is picking
const words = computed(() =>
    model.value
        ? {
              title: 'Add 3D model',
              plural: '3D models',
              types: 'STL, GLB, glTF, OBJ, 3MF or PLY',
              accept: MODEL_EXTENSIONS.map((extension) => `.${extension}`),
              accepts: isModelFile,
              example: '',
          }
        : media.value
          ? {
                title: 'Add pictures and videos',
                plural: 'pictures and videos',
                types: 'JPG, PNG, GIF, WebP, AVIF, SVG, MP4, WebM, MOV or Ogg',
                accept: [...IMAGE_MIMES, ...VIDEO_MIMES],
                accepts: (file: File) => isImageFile(file) || isVideoFile(file),
                example: 'https://example.com/picture.png',
            }
          : video.value
            ? {
                  title: 'Add video',
                  plural: 'videos',
                  types: 'MP4, WebM, MOV or Ogg',
                  accept: VIDEO_MIMES,
                  accepts: isVideoFile,
                  example: 'https://example.com/clip.mp4',
              }
            : {
                  title: 'Add image',
                  plural: 'images',
                  types: 'JPG, PNG, GIF, WebP, AVIF or SVG',
                  accept: IMAGE_MIMES,
                  accepts: isImageFile,
                  example: 'https://example.com/picture.png',
              },
);

const tabs = computed(() =>
    [
        {
            id: 'upload' as const,
            label: 'Upload',
            icon: model.value ? Box : video.value ? FileVideo : ImageUp,
        },
        { id: 'drive' as const, label: 'From Drive', icon: HardDrive },
        // A model elsewhere can't be fetched from here: it goes into the Drive first
        ...(model.value
            ? []
            : [{ id: 'link' as const, label: 'Link', icon: Link2 }]),
        ...(props.allowMarkup && !video.value
            ? [
                  { id: 'markup' as const, label: 'SVG', icon: Code },
                  { id: 'mermaid' as const, label: 'Mermaid', icon: Workflow },
              ]
            : []),
    ].filter(Boolean),
);

const tab = ref<Tab>('upload');

// ------------------------------------------------------------- SVG markup
const markup = ref('');

const MARKUP_EXAMPLE =
    '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#6366f1" /></svg>';

const markupIsValid = computed(() => /<svg[\s>]/i.test(markup.value));

// The hint lives here rather than in the template: a literal tag inside a
// template expression reads as markup to the parser
const markupHint = computed(() =>
    markup.value.trim() && !markupIsValid.value
        ? 'That does not look like SVG: it needs an <svg> tag.'
        : 'Paste SVG markup and it is drawn as a picture you can resize.',
);

// ---------------------------------------------------------------- Mermaid
const diagram = ref('');

const DIAGRAM_EXAMPLE = `flowchart TD
    A[Order placed] --> B{In stock?}
    B -- yes --> C[(Warehouse)]
    B -- no --> D[/Back-order/]`;

const insertDiagram = () => {
    if (!diagram.value.trim()) {
        return;
    }

    emit('mermaid', diagram.value);
    open.value = false;
};

const insertMarkup = () => {
    if (!markupIsValid.value) {
        return;
    }

    emit('markup', markup.value);
    open.value = false;
};

const finish = (picked: PickedMedia<K>[]) => {
    if (picked.length) {
        emit('insert', picked);
    }

    open.value = false;
};

// Picked as "media", the file says which it is
const kindOf = (isVideo: boolean) =>
    (media.value
        ? isVideo
            ? 'video'
            : 'image'
        : props.kind) as PickedMedia<K>['kind'];

const pickedFrom = (file: DriveFile): PickedMedia<K> => ({
    kind: kindOf(file.is_video || file.kind === 'video'),
    src: file.url,
    name: file.name,
});

// ------------------------------------------------------------------ Upload
const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(0);
// How much of the file going up now has gone, 0 to 1
const progress = ref(0);
const dragging = ref(false);

const upload = async (files: File[]) => {
    const accepted = files.filter(words.value.accepts);

    if (accepted.length < files.length) {
        toast.error(`Only ${words.value.types} files can be added here.`);
    }

    if (!accepted.length) {
        return;
    }

    uploading.value = accepted.length;
    const picked: PickedMedia<K>[] = [];

    // Sequential, so they land in the order they were chosen
    for (const file of accepted) {
        progress.value = 0;

        try {
            const stored = await uploadToDrive(
                file,
                (fraction) => (progress.value = fraction),
            );
            picked.push(pickedFrom(stored));
        } catch (error) {
            toast.error((error as Error).message);
        } finally {
            uploading.value--;
        }
    }

    finish(picked);
};

const onFilesChosen = (event: Event) => {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    void upload(files);
};

const onDrop = (event: DragEvent) => {
    dragging.value = false;
    void upload(Array.from(event.dataTransfer?.files ?? []));
};

// ------------------------------------------------------------------- Drive
const driveFiles = ref<DriveFile[]>([]);
const loadingDrive = ref(false);
const query = ref('');
const selected = ref<string[]>([]);

const loadDrive = async () => {
    loadingDrive.value = true;

    try {
        driveFiles.value = await listDriveMedia(props.kind, query.value.trim());
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        loadingDrive.value = false;
    }
};

const debouncedLoad = useDebounceFn(loadDrive, 250);
watch(query, () => void debouncedLoad());

const toggle = (file: DriveFile) => {
    selected.value = selected.value.includes(file.ref_id)
        ? selected.value.filter((id) => id !== file.ref_id)
        : [...selected.value, file.ref_id];
};

const insertSelected = () => {
    // Keep the order in which they were clicked
    const byId = new Map(driveFiles.value.map((file) => [file.ref_id, file]));

    finish(
        selected.value
            .map((id) => byId.get(id))
            .filter((file): file is DriveFile => !!file)
            .map(pickedFrom),
    );
};

// -------------------------------------------------------------------- Link
const linkUrl = ref('');
const linkBroken = ref(false);

const linkIsValid = computed(() => {
    try {
        return ['http:', 'https:'].includes(
            new URL(linkUrl.value.trim()).protocol,
        );
    } catch {
        return false;
    }
});

watch(linkUrl, () => (linkBroken.value = false));

// A YouTube link, where one is taken: shown by its picture, not played here
const linkYouTube = computed(() =>
    props.youtube && (video.value || media.value)
        ? parseYouTube(linkUrl.value)
        : null,
);

// A link that plays: any, picking videos; one to a video file or YouTube,
// picking both
const linkVideo = computed(
    () =>
        video.value ||
        (media.value &&
            (!!linkYouTube.value || VIDEO_ENDING.test(linkUrl.value.trim()))),
);

const insertLink = () => {
    if (!linkIsValid.value) {
        return;
    }

    const url = linkUrl.value.trim();
    const name = linkYouTube.value
        ? ''
        : decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');

    finish([{ kind: kindOf(linkVideo.value), src: url, name }]);
};

// Start fresh each time the dialog opens
watch(open, (isOpen) => {
    if (!isOpen) {
        return;
    }

    tab.value = 'upload';
    selected.value = [];
    query.value = '';
    linkUrl.value = '';
    markup.value = '';
    diagram.value = '';
    driveFiles.value = [];
});

watch(tab, (current) => {
    if (current === 'drive' && !driveFiles.value.length) {
        void loadDrive();
    }
});
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-2xl">
            <DialogHeader>
                <DialogTitle>{{ words.title }}</DialogTitle>
                <DialogDescription>
                    Uploads are saved to your Drive. You can also paste or drop
                    {{ words.plural }} straight into {{ destination }}.
                </DialogDescription>
            </DialogHeader>

            <div class="bg-muted inline-flex w-full gap-1 rounded-lg p-1">
                <button
                    v-for="item in tabs"
                    :key="item.id"
                    type="button"
                    :class="
                        cn(
                            'flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                            tab === item.id
                                ? 'bg-background text-foreground shadow-sm'
                                : 'text-muted-foreground hover:text-foreground',
                        )
                    "
                    @click="tab = item.id"
                >
                    <component :is="item.icon" class="size-4" />
                    {{ item.label }}
                </button>
            </div>

            <!-- Upload from this device -->
            <div
                v-if="tab === 'upload'"
                :class="
                    cn(
                        'flex h-64 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed text-center transition-colors',
                        dragging
                            ? 'border-primary bg-primary/5'
                            : 'border-border',
                    )
                "
                @dragover.prevent="dragging = true"
                @dragleave="dragging = false"
                @drop.prevent="onDrop"
            >
                <template v-if="uploading">
                    <LoaderCircle
                        class="text-muted-foreground size-8 animate-spin"
                    />
                    <p class="text-sm tabular-nums">
                        Uploading{{ uploading > 1 ? ` ${uploading}` : '' }}…
                        {{ Math.round(progress * 100) }}%
                    </p>
                </template>
                <template v-else>
                    <component
                        :is="tabs[0].icon"
                        class="text-muted-foreground size-8"
                    />
                    <p class="text-sm font-medium">
                        Drop {{ words.plural }} here
                    </p>
                    <Button
                        type="button"
                        variant="outline"
                        @click="fileInput?.click()"
                    >
                        Choose from computer
                    </Button>
                    <p class="text-muted-foreground text-xs">
                        {{ words.types }} · any size at home, up to 500 MB from
                        outside
                    </p>
                </template>

                <input
                    ref="fileInput"
                    type="file"
                    :accept="words.accept.join(',')"
                    multiple
                    hidden
                    @change="onFilesChosen"
                />
            </div>

            <!-- Pick from Drive -->
            <div v-else-if="tab === 'drive'" class="flex flex-col gap-3">
                <div class="relative">
                    <Search
                        class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                    />
                    <Input
                        v-model="query"
                        :placeholder="`Search your ${words.plural}`"
                        class="pl-9"
                    />
                </div>

                <div class="h-72 overflow-y-auto">
                    <div
                        v-if="loadingDrive && !driveFiles.length"
                        class="flex h-full items-center justify-center"
                    >
                        <LoaderCircle
                            class="text-muted-foreground size-6 animate-spin"
                        />
                    </div>

                    <div
                        v-else-if="!driveFiles.length"
                        class="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 text-sm"
                    >
                        <HardDrive class="size-8" />
                        {{
                            query
                                ? `No ${words.plural} match.`
                                : `No ${words.plural} in your Drive yet.`
                        }}
                    </div>

                    <div v-else class="grid grid-cols-3 gap-2 sm:grid-cols-4">
                        <Tip
                            v-for="file in driveFiles"
                            :key="file.ref_id"
                            :text="file.name"
                        >
                            <button
                                type="button"
                                :class="
                                    cn(
                                        'bg-muted group ring-offset-background relative aspect-square overflow-hidden rounded-md ring-2 ring-offset-2 transition',
                                        selected.includes(file.ref_id)
                                            ? 'ring-primary'
                                            : 'hover:ring-border ring-transparent',
                                    )
                                "
                                :aria-label="file.name"
                                @click="toggle(file)"
                                @dblclick="finish([pickedFrom(file)])"
                            >
                                <!-- A model has no picture of itself: its name, under its mark -->
                                <span
                                    v-if="model"
                                    class="text-muted-foreground flex size-full flex-col items-center justify-center gap-1.5 p-2"
                                >
                                    <Box class="size-7" />
                                    <span
                                        class="line-clamp-2 text-center text-[11px] break-all"
                                        >{{ file.name }}</span
                                    >
                                </span>
                                <!-- A video's first moments stand in for a thumbnail -->
                                <template
                                    v-else-if="
                                        video || (media && file.is_video)
                                    "
                                >
                                    <video
                                        :src="`${file.url}#t=0.5`"
                                        preload="metadata"
                                        muted
                                        class="size-full object-cover"
                                    />
                                    <Play
                                        class="absolute top-1/2 left-1/2 size-7 -translate-x-1/2 -translate-y-1/2 fill-white/90 text-white/90 drop-shadow"
                                    />
                                </template>
                                <img
                                    v-else
                                    :src="file.url"
                                    :alt="file.name"
                                    loading="lazy"
                                    class="size-full object-cover"
                                />
                                <span
                                    v-if="selected.includes(file.ref_id)"
                                    class="bg-primary text-primary-foreground absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full text-xs font-semibold"
                                >
                                    {{ selected.indexOf(file.ref_id) + 1 }}
                                </span>
                                <span
                                    class="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-left text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100"
                                >
                                    {{ file.name }}
                                </span>
                            </button>
                        </Tip>
                    </div>
                </div>

                <div class="flex justify-end">
                    <Button
                        type="button"
                        :disabled="!selected.length"
                        @click="insertSelected"
                    >
                        Insert{{
                            selected.length > 1
                                ? ` ${selected.length} ${words.plural}`
                                : ''
                        }}
                    </Button>
                </div>
            </div>

            <!-- Image from a link -->
            <form
                v-else-if="tab === 'link'"
                class="flex flex-col gap-3"
                @submit.prevent="insertLink"
            >
                <Input
                    v-model="linkUrl"
                    type="url"
                    :placeholder="words.example"
                    autofocus
                />

                <div
                    class="bg-muted flex h-52 items-center justify-center overflow-hidden rounded-lg"
                >
                    <img
                        v-if="linkYouTube"
                        :src="youTubeThumbnail(linkYouTube.video)"
                        alt=""
                        class="max-h-full max-w-full object-contain"
                        data-test="picker-youtube"
                    />
                    <template v-else-if="linkIsValid && !linkBroken">
                        <VideoPlayer
                            v-if="linkVideo"
                            :src="linkUrl.trim()"
                            class="max-h-full w-fit max-w-full"
                            @error="linkBroken = true"
                        />
                        <img
                            v-else
                            :src="linkUrl.trim()"
                            alt=""
                            class="max-h-full max-w-full object-contain"
                            @error="linkBroken = true"
                        />
                    </template>
                    <p
                        v-else
                        class="text-muted-foreground px-6 text-center text-sm"
                    >
                        {{
                            linkBroken
                                ? `That link doesn’t load as ${linkVideo ? 'a video' : 'an image'}.`
                                : `Paste a link to ${media ? (youtube ? 'a picture, a video file or a YouTube video' : 'a picture or a video file') : video ? (youtube ? 'a video file or a YouTube video' : 'a video file') : 'an image'} to preview it.`
                        }}
                    </p>
                </div>

                <p class="text-muted-foreground text-xs">
                    Linked {{ words.plural }} stay on the other site and aren’t
                    copied to your Drive.
                </p>

                <div class="flex justify-end">
                    <Button type="submit" :disabled="!linkIsValid || linkBroken"
                        >Insert</Button
                    >
                </div>
            </form>

            <!-- A Mermaid diagram, which comes in as a picture -->
            <form
                v-else-if="tab === 'mermaid'"
                class="flex flex-col gap-3"
                @submit.prevent="insertDiagram"
            >
                <textarea
                    v-model="diagram"
                    class="border-border bg-background h-48 w-full resize-none rounded-lg border p-3 font-mono text-xs"
                    spellcheck="false"
                    :placeholder="DIAGRAM_EXAMPLE"
                    data-test="mermaid-source"
                />

                <p class="text-muted-foreground text-xs">
                    The diagram is drawn and added as a picture you can move and
                    resize.
                </p>

                <div class="flex justify-end">
                    <Button
                        type="submit"
                        :disabled="!diagram.trim()"
                        data-test="mermaid-add"
                        >Insert</Button
                    >
                </div>
            </form>

            <!-- SVG markup, for somewhere that can hold a drawing -->
            <form
                v-else
                class="flex flex-col gap-3"
                @submit.prevent="insertMarkup"
            >
                <textarea
                    v-model="markup"
                    class="border-border bg-background h-48 w-full resize-none rounded-lg border p-3 font-mono text-xs"
                    spellcheck="false"
                    :placeholder="MARKUP_EXAMPLE"
                    data-test="svg-markup"
                />

                <p
                    class="text-muted-foreground text-xs"
                    data-test="svg-problem"
                >
                    {{ markupHint }}
                </p>

                <div class="flex justify-end">
                    <Button
                        type="submit"
                        :disabled="!markupIsValid"
                        data-test="svg-add"
                        >Insert</Button
                    >
                </div>
            </form>
        </DialogContent>
    </Dialog>
</template>

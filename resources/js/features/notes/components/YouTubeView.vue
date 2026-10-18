<template>
    <node-view-wrapper
        class="youtube-block"
        :class="{ 'is-selected': selected }"
        data-drag-handle
        data-test="note-youtube"
    >
        <!-- /youtube: the link asked for here, and where to start -->
        <form
            v-if="!node.attrs.video"
            v-show="editor.isEditable"
            class="youtube-ask"
            contenteditable="false"
            data-test="note-youtube-ask"
            @submit.prevent="embedAsked"
            @keydown.escape.prevent="dropAsked"
        >
            <SquarePlay
                :size="18"
                class="youtube-ask-icon"
                aria-hidden="true"
            />
            <input
                ref="askInput"
                v-model="askLink"
                class="youtube-ask-link"
                placeholder="Paste a YouTube link"
                spellcheck="false"
                aria-label="YouTube link"
                data-test="note-youtube-link"
            />
            <input
                v-model="askStart"
                class="youtube-ask-start"
                placeholder="Start 0:00"
                aria-label="Starts at (optional)"
                data-test="note-youtube-ask-start"
            />
            <button type="submit" data-test="note-youtube-embed">Embed</button>
            <p v-if="askProblem" class="youtube-ask-problem">
                {{ askProblem }}
            </p>
        </form>
        <template v-else>
            <div class="youtube-frame" contenteditable="false">
                <!-- On paper: its picture, linked to the video -->
                <a
                    v-if="printing"
                    :href="url"
                    class="youtube-thumb"
                    data-test="note-youtube-thumb"
                >
                    <img :src="thumbnail" alt="" />
                    <span class="youtube-play" aria-hidden="true">▶</span>
                </a>
                <!-- YouTube's player that sets no cookies until it plays. It needs
                     its own scripts and origin to play; it may open YouTube in a
                     new tab, and nothing else: no top-level navigation, no forms -->
                <iframe
                    v-else
                    :src="embed"
                    :title="node.attrs.caption || 'YouTube video'"
                    class="youtube-player"
                    loading="lazy"
                    sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                    allow="
                        accelerometer;
                        autoplay;
                        clipboard-write;
                        encrypted-media;
                        gyroscope;
                        picture-in-picture;
                    "
                    referrerpolicy="strict-origin-when-cross-origin"
                    allowfullscreen
                    data-test="note-youtube-frame"
                ></iframe>

                <!-- When to start, and the video on YouTube itself -->
                <div
                    v-if="editor.isEditable"
                    class="youtube-toolbar"
                    @mousedown.stop
                >
                    <label class="youtube-start">
                        <Timer :size="13" aria-hidden="true" />
                        <input
                            v-model="startTyped"
                            placeholder="0:00"
                            aria-label="Starts at"
                            data-test="note-youtube-start"
                            @change="keepStart"
                            @keydown.enter.prevent="keepStart"
                        />
                    </label>
                    <Tip text="Open on YouTube">
                        <a
                            :href="url"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="youtube-btn"
                            aria-label="Open on YouTube"
                        >
                            <ExternalLink :size="14" />
                        </a>
                    </Tip>
                </div>
            </div>

            <input
                v-if="editor.isEditable"
                v-model="captionTyped"
                class="youtube-caption"
                placeholder="Add a caption"
                aria-label="Caption"
                contenteditable="false"
                data-test="note-youtube-caption"
                @change="keepCaption"
                @keydown.enter.prevent="keepCaption"
            />
            <p
                v-else-if="node.attrs.caption"
                class="youtube-caption"
                contenteditable="false"
            >
                {{ node.attrs.caption }}
            </p>

            <!-- On paper, where to watch it -->
            <p class="youtube-print" contenteditable="false">
                ▶ {{ node.attrs.caption || 'YouTube' }}: {{ url }}
            </p>
        </template>
    </node-view-wrapper>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { ExternalLink, SquarePlay, Timer } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import {
    clock,
    fromClock,
    parseYouTube,
    youTubeEmbed,
    youTubeThumbnail,
    youTubeUrl,
} from '@/lib/youtube';

const props = defineProps(nodeViewProps);

// The PDF printer (NotePdf) says so on the page; a player can't print
const printing = document.documentElement.dataset.printStyle !== undefined;

const url = computed(() =>
    youTubeUrl(props.node.attrs.video, props.node.attrs.start),
);
const embed = computed(() =>
    youTubeEmbed(props.node.attrs.video, props.node.attrs.start),
);
const thumbnail = computed(() => youTubeThumbnail(props.node.attrs.video));

// Typed here, kept when the field is left or Enter is pressed
const startTyped = ref(clock(props.node.attrs.start));
const captionTyped = ref(props.node.attrs.caption ?? '');

watch(
    () => props.node.attrs.start,
    (start) => (startTyped.value = clock(start)),
);
watch(
    () => props.node.attrs.caption,
    (caption) => (captionTyped.value = caption ?? ''),
);

const keepStart = () => {
    const start = startTyped.value.trim() ? fromClock(startTyped.value) : null;

    // Something that isn't a time goes back to what it was
    if (start === null && startTyped.value.trim()) {
        startTyped.value = clock(props.node.attrs.start);

        return;
    }

    if (start !== props.node.attrs.start) {
        props.updateAttributes({ start });
    }

    startTyped.value = clock(start);
};

// ---- an empty player (/youtube): asks for its link ----

const askInput = ref<HTMLInputElement>();
const askLink = ref('');
const askStart = ref('');
const askProblem = ref('');

const embedAsked = () => {
    const found = parseYouTube(askLink.value);
    const start = askStart.value.trim() ? fromClock(askStart.value) : null;

    if (!found) {
        askProblem.value = 'That isn’t a link to a YouTube video.';

        return;
    }

    if (askStart.value.trim() && start === null) {
        askProblem.value = 'Write the start as 1:30, or leave it empty.';

        return;
    }

    props.updateAttributes({ video: found.video, start: start ?? found.start });
    props.editor.commands.focus();
};

// Escape takes the empty player away again
const dropAsked = () => {
    props.deleteNode();
    props.editor.commands.focus();
};

// Asked for here: the field is ready to paste into. Only for whoever put it
// in -- the caret is beside it -- not for others editing the note live
onMounted(async () => {
    const at = props.getPos();

    if (
        props.node.attrs.video ||
        !props.editor.isEditable ||
        typeof at !== 'number'
    ) {
        return;
    }

    const { from } = props.editor.state.selection;

    if (from >= at && from <= at + props.node.nodeSize) {
        await nextTick();
        askInput.value?.focus();
    }
});

const keepCaption = () => {
    const caption = captionTyped.value.trim() || null;

    if (caption !== props.node.attrs.caption) {
        props.updateAttributes({ caption });
    }
};
</script>

<style scoped>
.youtube-block {
    margin: 1rem 0;
}

.youtube-ask {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    border: 1px dashed var(--border);
    border-radius: 0.5rem;
    font-size: 13px;
}
.youtube-ask-icon {
    color: var(--muted-foreground);
}
.youtube-ask input {
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--background);
    outline: none;
}
.youtube-ask input:focus {
    border-color: var(--ring);
}
.youtube-ask-link {
    flex: 1 1 12rem;
    min-width: 0;
}
.youtube-ask-start {
    width: 6.5rem;
}
.youtube-ask button {
    height: 30px;
    padding: 0 12px;
    border-radius: 6px;
    background: var(--primary);
    color: var(--primary-foreground);
    font-weight: 500;
    cursor: pointer;
}
.youtube-ask-problem {
    flex-basis: 100%;
    margin: 0;
    font-size: 12px;
    color: var(--destructive);
}
@media print {
    .youtube-ask {
        display: none;
    }
}

.youtube-frame {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 0.5rem;
    overflow: hidden;
    background: #000;
    line-height: 0;
}

.youtube-player,
.youtube-thumb,
.youtube-thumb img {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
}
.youtube-thumb img {
    object-fit: cover;
}
.youtube-play {
    position: absolute;
    inset: 50% auto auto 50%;
    translate: -50% -50%;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 44px;
    border-radius: 12px;
    background: rgb(0 0 0 / 0.65);
    color: #fff;
    font-size: 20px;
    line-height: 1;
}

.is-selected .youtube-frame {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}

.youtube-toolbar {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: 8px;
    background: color-mix(in oklab, var(--popover) 92%, transparent);
    border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.12);
    line-height: 1;
    opacity: 0;
    transition: opacity 120ms ease;
}
.youtube-frame:hover .youtube-toolbar,
.youtube-toolbar:focus-within,
.is-selected .youtube-toolbar {
    opacity: 1;
}
/* No hover on a phone: the tools stay in sight */
@media (hover: none) {
    .youtube-toolbar {
        opacity: 1;
    }
}

.youtube-start {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 4px 0 6px;
    border-radius: 5px;
    color: var(--muted-foreground);
}
.youtube-start input {
    width: 3.75rem;
    background: transparent;
    font-size: 12px;
    color: var(--foreground);
    outline: none;
}

.youtube-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    height: 24px;
    border-radius: 5px;
    color: var(--muted-foreground);
}
.youtube-btn:hover {
    background: var(--accent);
    color: var(--foreground);
}

.youtube-caption {
    display: block;
    width: 100%;
    margin-top: 0.4rem;
    background: transparent;
    font-size: 13px;
    text-align: center;
    color: var(--muted-foreground);
    outline: none;
}
.youtube-caption::placeholder {
    color: transparent;
}
.youtube-block:hover .youtube-caption::placeholder,
.is-selected .youtube-caption::placeholder,
.youtube-caption:focus::placeholder {
    color: color-mix(in oklab, var(--muted-foreground) 60%, transparent);
}

.youtube-print {
    display: none;
}
@media print {
    /* The printer draws its picture; a browser's own print has only the line */
    .youtube-toolbar,
    .youtube-caption,
    .youtube-frame:has(.youtube-player) {
        display: none;
    }
    /* Its picture is a pointer to the video, not worth a page of its own */
    .youtube-frame {
        width: 60%;
        margin: 0 auto;
        break-inside: avoid;
    }
    .youtube-print {
        display: block;
        margin-top: 0.4rem;
        text-align: center;
        font-size: 13px;
        line-height: 1.4;
        word-break: break-all;
    }
    .youtube-frame:has(.youtube-player) ~ .youtube-print {
        margin-top: 0;
        padding: 0.75rem 1rem;
        border: 1px solid var(--border);
        border-radius: 0.5rem;
    }
}
</style>

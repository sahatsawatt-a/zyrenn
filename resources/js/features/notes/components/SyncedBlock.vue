<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import {
    ChevronDown,
    Copy,
    FileText,
    Maximize2,
    RefreshCw,
    Trash2,
    Unlink,
    Unlink2,
} from '@lucide/vue';
import { useEventListener } from '@vueuse/core';
import { TextSelection } from '@tiptap/pm/state';
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import {
    computed,
    inject,
    nextTick,
    onMounted,
    provide,
    ref,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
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
import SyncedBody from '@/features/notes/components/SyncedBody.vue';
import SyncedPicker from '@/features/notes/components/SyncedPicker.vue';
import { linksNote } from '@/features/notes/lib/pageLinks';
import {
    SYNCED_ENTER_EVENT,
    SYNCED_INSIDE,
    SyncedProblem,
    copySynced,
    knownSynced,
    loadSynced,
    makeSynced,
    unsyncEverywhere,
    unsyncHere,
} from '@/features/notes/lib/syncedBlocks';
import type { Synced } from '@/features/notes/lib/syncedBlocks';
import { FIND_OPEN_EVENT } from '@/features/notes/nodes/FindMarks';
import { show } from '@/routes/notes';

// Words shown in several notes at once, edited here as anywhere else they
// are. A frame, and a button saying how many notes it is in, come up with the
// mouse or the caret; until then it reads as the note's own words.
const props = defineProps<NodeViewProps>();

const root = useTemplateRef<{ $el: HTMLElement }>('root');
const body = useTemplateRef<InstanceType<typeof SyncedBody>>('body');
const trouble = computed(() => body.value?.trouble ?? null);
const refId = computed(() => String(props.node.attrs.ref ?? ''));

// The ones it is in: one that is inside itself is said, not drawn for ever
const inside = inject(SYNCED_INSIDE, []);
const round = computed(() => inside.includes(refId.value));
provide(SYNCED_INSIDE, [...inside, refId.value].filter(Boolean));

const synced = shallowRef<Synced | null>(null);
const problem = ref<SyncedProblem | Error | null>(null);

const load = async () => {
    const asked = refId.value;

    if (!asked || round.value || !linksNote.value) {
        return;
    }

    problem.value = null;

    try {
        const answer = await loadSynced(asked);

        if (asked === refId.value) {
            synced.value = answer;
        }
    } catch (thrown) {
        // Once shown, a moment offline doesn't take it away
        if (asked === refId.value && (!synced.value || gone(thrown))) {
            problem.value = thrown as Error;
        }
    }
};

const gone = (thrown: unknown) =>
    thrown instanceof SyncedProblem && [403, 404].includes(thrown.status);

watch(
    refId,
    (now) => {
        synced.value = now ? knownSynced(now) : null;
        void load();
    },
    { immediate: true },
);

const editable = computed(() => props.editor.isEditable);

const said = computed(() => {
    if (round.value) {
        return 'This synced block is inside itself, so it stops here.';
    }

    if (!problem.value) {
        return null;
    }

    const status =
        problem.value instanceof SyncedProblem ? problem.value.status : 0;

    return status === 404
        ? 'This synced block was deleted.'
        : status === 403
          ? 'This synced block is from somewhere you can’t see.'
          : 'This synced block couldn’t be loaded.';
});

const canRetry = computed(() => !!problem.value && !gone(problem.value));

// ---- where it is ----

const others = computed(
    () =>
        synced.value?.used_in.notes.filter(
            (note) => note.ref_id !== linksNote.value,
        ) ?? [],
);
// This note is one of them, though it may only just have been put here
const count = computed(
    () => others.value.length + 1 + (synced.value?.used_in.more ?? 0),
);
const menuOpen = ref(false);

watch(menuOpen, (open) => open && void load());

// ---- the note that holds it ----

const position = () => {
    const pos = props.getPos();

    return typeof pos === 'number' ? pos : null;
};

/** The caret in the note again, on the line above it or below it. */
const leave = (way: 'up' | 'down') => {
    const pos = position();

    if (pos === null) {
        return;
    }

    const { view, schema } = props.editor;
    const tr = view.state.tr;

    if (way === 'up') {
        if (pos === 0) {
            return;
        }

        tr.setSelection(TextSelection.near(tr.doc.resolve(pos), -1));
    } else {
        const after = pos + props.node.nodeSize;

        // Nothing below it yet: a line to carry on writing
        if (!tr.doc.nodeAt(after) && editable.value) {
            tr.insert(after, schema.nodes.paragraph.create());
        }

        tr.setSelection(TextSelection.near(tr.doc.resolve(after), 1));
    }

    view.dispatch(tr.scrollIntoView());
    view.focus();
};

const remove = () => {
    const pos = position();

    if (pos === null) {
        return;
    }

    props.editor
        .chain()
        .focus()
        .deleteRange({ from: pos, to: pos + props.node.nodeSize })
        .run();
};

/** Chosen nothing (/synced, then Escape): a line to write on again. */
const cancel = () => {
    const pos = position();

    if (pos === null) {
        return;
    }

    unsyncHere(props.editor, pos, []);
    props.editor.commands.setTextSelection(pos + 1);
};

const copy = () => {
    if (copySynced(props.editor, props.node)) {
        toast.success('Copied. Paste it in another note to show it there too.');
    } else {
        toast.error('It couldn’t be copied.');
    }
};

const unsync = () => {
    const pos = position();
    const blocks = body.value?.blocks() ?? synced.value?.content?.content ?? [];

    if (pos !== null) {
        unsyncHere(props.editor, pos, blocks);
        toast('Unsynced here. The other notes keep the synced block.');
    }
};

const askingAll = ref(false);
const unsyncing = ref(false);

const unsyncAll = async () => {
    unsyncing.value = true;

    try {
        // What was typed here a moment ago is in every copy
        await body.value?.flush();
        await unsyncEverywhere(refId.value);
        askingAll.value = false;
        toast.success('Unsynced. Each note keeps its own copy.');
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        unsyncing.value = false;
    }
};

// ---- /synced ----

const making = ref(false);

const enterWhenDrawn = async () => {
    await nextTick();
    body.value?.focus('start');
};

const pick = (chosen: string) => {
    props.updateAttributes({ ref: chosen });
    void enterWhenDrawn();
};

const make = async () => {
    making.value = true;

    try {
        pick((await makeSynced([])).ref);
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        making.value = false;
    }
};

// ---- the caret comes in from the note (SyncedNode) ----

onMounted(() =>
    useEventListener(
        () => root.value?.$el,
        SYNCED_ENTER_EVENT,
        (event: Event) =>
            body.value?.focus((event as CustomEvent<'start' | 'end'>).detail),
    ),
);

// Ctrl+F in it looks through the note
const find = () =>
    props.editor.view.dom.dispatchEvent(new CustomEvent(FIND_OPEN_EVENT));
</script>

<template>
    <NodeViewWrapper
        ref="root"
        class="synced-block"
        :class="{ 'is-selected': selected, 'is-open': menuOpen }"
        data-test="synced-block"
        :data-synced-ref="refId"
    >
        <!-- /synced: which one -->
        <div v-if="!refId" data-synced-own>
            <SyncedPicker
                v-if="editable && linksNote"
                :busy="making"
                :inside="inside"
                :chosen="selected"
                @make="make"
                @pick="pick"
                @cancel="cancel"
            />
        </div>

        <div
            v-else-if="said"
            class="synced-said"
            data-synced-own
            data-test="synced-said"
        >
            <Unlink2 class="size-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1">{{ said }}</span>
            <Button v-if="canRetry" size="sm" variant="ghost" @click="load"
                >Try again</Button
            >
            <Button
                v-else-if="editable"
                size="sm"
                variant="ghost"
                @click="remove"
                >Remove</Button
            >
        </div>

        <template v-else-if="synced">
            <div
                class="synced-bar"
                contenteditable="false"
                data-synced-own
                @mousedown.stop
            >
                <span v-if="trouble" class="synced-trouble" role="status">{{
                    trouble
                }}</span>
                <DropdownMenu v-model:open="menuOpen">
                    <DropdownMenuTrigger as-child>
                        <button
                            type="button"
                            class="synced-button"
                            data-test="synced-menu"
                        >
                            <RefreshCw class="size-3" aria-hidden="true" />
                            {{
                                count === 1
                                    ? 'Synced block'
                                    : `Synced in ${count} notes`
                            }}
                            <ChevronDown class="size-3" aria-hidden="true" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        class="max-h-[70vh] w-72 max-w-[calc(100vw-2rem)]"
                    >
                        <DropdownMenuLabel
                            class="text-muted-foreground text-xs font-normal"
                        >
                            {{
                                others.length
                                    ? 'A change here shows in'
                                    : 'In this note only. Copy it into another to show it there too.'
                            }}
                        </DropdownMenuLabel>
                        <DropdownMenuItem
                            v-for="note in others"
                            :key="note.ref_id"
                            as-child
                        >
                            <Link
                                :href="note.url"
                                data-test="synced-note"
                                class="w-full"
                            >
                                <FileText />
                                <span class="truncate">{{
                                    note.title || 'Untitled'
                                }}</span>
                                <span
                                    v-if="note.folder"
                                    class="text-muted-foreground ml-auto truncate text-xs"
                                    >{{ note.folder }}</span
                                >
                            </Link>
                        </DropdownMenuItem>
                        <p
                            v-if="synced.used_in.more"
                            class="text-muted-foreground px-2 py-1 text-xs"
                        >
                            and {{ synced.used_in.more }} you can’t see
                        </p>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            data-test="synced-copy"
                            @select="copy"
                        >
                            <Copy />
                            Copy synced block
                        </DropdownMenuItem>
                        <DropdownMenuItem as-child>
                            <Link :href="show.url(refId)" class="w-full">
                                <Maximize2 />
                                Open on its own page
                            </Link>
                        </DropdownMenuItem>
                        <template v-if="editable">
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                data-test="synced-unsync"
                                @select="unsync"
                            >
                                <Unlink />
                                Unsync in this note
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                v-if="synced.can_unsync_all && count > 1"
                                data-test="synced-unsync-all"
                                @select="askingAll = true"
                            >
                                <Unlink2 />
                                Unsync in all notes…
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                data-test="synced-remove"
                                @select="remove"
                            >
                                <Trash2 />
                                Remove from this note
                            </DropdownMenuItem>
                        </template>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <div
                v-if="synced.from"
                class="synced-from"
                contenteditable="false"
                data-synced-own
                data-test="synced-from"
            >
                <span class="min-w-0 flex-1"
                    >From {{ synced.from }}. Others who read this note may not
                    see it.</span
                >
                <Button
                    v-if="editable"
                    size="sm"
                    variant="ghost"
                    class="h-7"
                    @click="unsync"
                    >Keep a copy instead</Button
                >
            </div>

            <div class="synced-body" data-synced-own>
                <SyncedBody
                    :key="refId"
                    ref="body"
                    :synced="synced"
                    :editable="editable && synced.can_edit"
                    @leave="leave"
                    @find="find"
                />
            </div>

            <Dialog v-model:open="askingAll">
                <DialogContent class="sm:max-w-md" data-synced-own>
                    <DialogHeader>
                        <DialogTitle
                            >Unsync in all {{ count }} notes?</DialogTitle
                        >
                        <DialogDescription>
                            Each note keeps these words as its own. A change in
                            one no longer shows in the others.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            @click="askingAll = false"
                            >Cancel</Button
                        >
                        <Button
                            :disabled="unsyncing"
                            data-test="synced-unsync-all-yes"
                            @click="unsyncAll"
                            >Unsync all</Button
                        >
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </template>

        <!-- On its way: a line's room, so the note doesn't jump -->
        <div v-else class="synced-waiting" aria-hidden="true" />
    </NodeViewWrapper>
</template>

<style scoped>
.synced-block {
    --synced: #e0685a;
    position: relative;
    padding: 0.5rem 0;
    margin: 0.25rem 0;
}

/* The frame, outside the column so the words stay in line with the note's */
.synced-block:has(> .synced-body)::before {
    position: absolute;
    inset: 0 -0.75rem;
    pointer-events: none;
    content: '';
    border: 1.5px solid transparent;
    border-radius: var(--radius-md);
    transition: border-color 120ms ease;
}
.synced-block:hover::before {
    border-color: color-mix(in oklab, var(--synced) 45%, transparent);
}
.synced-block:focus-within::before,
.synced-block.is-open::before,
.synced-block.is-selected::before {
    border-color: var(--synced);
}

.synced-bar {
    position: absolute;
    top: -0.75rem;
    right: 0;
    z-index: 11;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-family: var(--font-sans);
    opacity: 0;
    transition: opacity 120ms ease;
}
.synced-block:hover > .synced-bar,
.synced-block:focus-within > .synced-bar,
.synced-block.is-open > .synced-bar,
.synced-block.is-selected > .synced-bar,
.synced-bar:has(.synced-trouble) {
    opacity: 1;
}

.synced-button,
.synced-trouble {
    display: inline-flex;
    align-items: center;
    gap: 0.3125rem;
    height: 1.5rem;
    padding: 0 0.5rem;
    font-size: 0.75rem;
    line-height: 1;
    white-space: nowrap;
    color: var(--foreground);
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: 999px;
}
.synced-button {
    cursor: pointer;
}
.synced-button:hover {
    background-color: var(--muted);
}
.synced-button svg:first-child {
    color: var(--synced);
}
.synced-trouble {
    color: var(--destructive);
}

.synced-said,
.synced-from {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--muted-foreground);
}
.synced-said {
    min-height: 2.5rem;
    padding: 0.25rem 0.75rem;
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
}

.synced-waiting {
    height: 1.75rem;
}

/* No mouse to bring it up: there, small, all the time */
@media (hover: none) {
    .synced-block::before {
        inset: 0 -0.375rem;
        border-color: color-mix(in oklab, var(--synced) 30%, transparent);
    }
    .synced-bar {
        opacity: 1;
    }
}

@media print {
    .synced-block::before,
    .synced-bar,
    .synced-from {
        display: none;
    }
}
</style>

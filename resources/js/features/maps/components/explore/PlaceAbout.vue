<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { FileText, LoaderCircle, Pencil, Plus, X } from '@lucide/vue';
import { useDebounceFn, useMediaQuery } from '@vueuse/core';
import { nextTick, ref, watch } from 'vue';
import LongText from '@/components/common/LongText.vue';
import PopoverOrSheet from '@/components/common/PopoverOrSheet.vue';
import type { PlaceStore } from '@/features/maps/composables/usePlaceStore';
import type { NoteChoice, SavedPlace } from '@/lib/maps';
import { findNotes } from '@/lib/maps';

// What a saved place is, in a few words, and the notes that say more: pages
// of the same space, opened from here.

const props = defineProps<{
    place: SavedPlace;
    store: PlaceStore;
    editable: boolean;
}>();

/** Longer than this, a description is better off in a note. */
const SHORT = 280;

// ---- the description ----

const writing = ref(false);
const words = ref('');
const box = ref<HTMLTextAreaElement | null>(null);

const write = async () => {
    words.value = props.place.note;
    writing.value = true;
    await nextTick();
    box.value?.focus();
};

const keep = () => {
    if (!writing.value) {
        return;
    }

    writing.value = false;

    if (words.value.trim() !== props.place.note) {
        void props.store.update(props.place.ref_id, {
            note: words.value.trim(),
        });
    }
};

// ---- its notes ----

const choosing = ref(false);
const letters = ref('');
const found = ref<NoteChoice[]>([]);
const looking = ref(false);
let asked = 0;

const look = async () => {
    const mine = ++asked;
    looking.value = true;

    try {
        const { notes } = await findNotes(letters.value);

        if (mine === asked) {
            found.value = notes;
        }
    } catch {
        // Typed on, it asks again
    } finally {
        if (mine === asked) {
            looking.value = false;
        }
    }
};
const lookSoon = useDebounceFn(look, 200);

watch(choosing, (open) => {
    if (open) {
        // The one named as the place is, most often; any other by its letters
        letters.value = props.place.notes.length ? '' : props.place.name;
        found.value = [];
        void look().then(() => {
            if (choosing.value && letters.value && !found.value.length) {
                letters.value = '';
                void look();
            }
        });
    }
});

const linked = (note: NoteChoice) =>
    props.place.notes.some((one) => one.ref_id === note.ref);

const link = (note: NoteChoice) => {
    choosing.value = false;

    if (!linked(note)) {
        void props.store.linkNotes(props.place.ref_id, [
            ...props.place.notes.map((one) => one.ref_id),
            note.ref,
        ]);
    }
};

const unlink = (ref_id: string) =>
    void props.store.linkNotes(
        props.place.ref_id,
        props.place.notes
            .map((one) => one.ref_id)
            .filter((one) => one !== ref_id),
    );

// Another place's card: nothing half done carries over
watch(
    () => props.place.ref_id,
    () => {
        writing.value = false;
        choosing.value = false;
    },
);

const phone = useMediaQuery('(max-width: 767px)');
</script>

<template>
    <section class="space-y-3 text-sm" data-test="place-about">
        <div v-if="writing">
            <textarea
                ref="box"
                v-model="words"
                rows="4"
                maxlength="5000"
                aria-label="Short description"
                class="bg-background focus-visible:ring-ring/50 dark:bg-input/30 w-full resize-none rounded-md border px-2.5 py-2 text-sm outline-none focus-visible:ring-[3px] max-md:text-base"
                placeholder="What it is, in a sentence or two"
                data-test="place-description-box"
                @blur="keep"
                @keydown.esc.stop="box?.blur()"
            />
            <p
                v-if="words.length > SHORT"
                class="text-muted-foreground text-xs"
                data-test="place-description-long"
            >
                {{ words.length }} letters: the rest may be better in a linked
                note.
            </p>
        </div>
        <div
            v-else-if="place.note"
            class="group flex items-start gap-1"
            data-test="place-description"
        >
            <LongText :text="place.note" :lines="3" class="min-w-0 flex-1" />
            <button
                v-if="editable"
                type="button"
                class="text-muted-foreground hover:bg-accent shrink-0 rounded p-1.5 max-md:p-2.5"
                aria-label="Change the description"
                data-test="place-describe"
                @click="write"
            >
                <Pencil class="size-3.5" />
            </button>
        </div>
        <button
            v-else-if="editable"
            type="button"
            class="text-muted-foreground hover:text-foreground flex items-center gap-1.5 max-md:min-h-10"
            data-test="place-describe"
            @click="write"
        >
            <Pencil class="size-3.5" /> Add a short description
        </button>

        <div
            v-if="place.notes.length || editable"
            class="flex flex-wrap items-center gap-1.5"
            data-test="place-notes"
        >
            <span
                v-for="note in place.notes"
                :key="note.ref_id"
                class="flex max-w-full items-center rounded-md border"
                data-test="place-note"
            >
                <Link
                    :href="note.url"
                    class="hover:bg-accent flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 max-md:min-h-10"
                >
                    <FileText class="text-primary size-3.5 shrink-0" />
                    <span class="truncate">{{ note.title || 'Untitled' }}</span>
                </Link>
                <button
                    v-if="editable"
                    type="button"
                    class="text-muted-foreground hover:text-foreground shrink-0 px-1.5 py-1 max-md:min-h-10 max-md:px-2.5"
                    :aria-label="`Unlink ${note.title || 'Untitled'}`"
                    data-test="place-note-unlink"
                    @click="unlink(note.ref_id)"
                >
                    <X class="size-3.5" />
                </button>
            </span>

            <PopoverOrSheet
                v-if="editable && place.notes.length < 10"
                v-model:open="choosing"
                :sheet="phone"
                title="Link a note"
            >
                <button
                    type="button"
                    class="text-muted-foreground hover:bg-accent hover:text-foreground flex items-center gap-1.5 rounded-md border border-dashed px-2 py-1 max-md:min-h-10 max-md:px-3"
                    data-test="place-link-note"
                >
                    <Plus class="size-3.5" /> Link a note
                </button>
                <template #content>
                    <input
                        v-model="letters"
                        type="search"
                        class="bg-background dark:bg-input/30 h-9 w-full rounded-md border px-2.5 text-sm outline-none max-md:h-11 max-md:text-base"
                        placeholder="Find a note by its title"
                        aria-label="Find a note by its title"
                        data-test="place-note-search"
                        @input="lookSoon"
                    />
                    <ul
                        class="mt-2 max-h-64 overflow-y-auto max-md:max-h-[50svh]"
                        data-test="place-note-choices"
                    >
                        <li v-for="note in found" :key="note.ref">
                            <button
                                type="button"
                                class="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm disabled:opacity-50 max-md:min-h-11"
                                :disabled="linked(note)"
                                :data-ref="note.ref"
                                @click="link(note)"
                            >
                                <FileText
                                    class="text-muted-foreground size-4 shrink-0"
                                />
                                <span class="min-w-0 flex-1">
                                    <span class="block truncate">{{
                                        note.title
                                    }}</span>
                                    <span
                                        v-if="note.folder"
                                        class="text-muted-foreground block truncate text-xs"
                                        >{{ note.folder }}</span
                                    >
                                </span>
                            </button>
                        </li>
                        <li
                            v-if="looking && !found.length"
                            class="text-muted-foreground flex items-center gap-2 px-2 py-1.5 text-sm"
                        >
                            <LoaderCircle class="size-4 animate-spin" />
                            Looking…
                        </li>
                        <li
                            v-else-if="!found.length"
                            class="text-muted-foreground px-2 py-1.5 text-sm"
                        >
                            No note here has that in its title.
                        </li>
                    </ul>
                </template>
            </PopoverOrSheet>
        </div>
    </section>
</template>

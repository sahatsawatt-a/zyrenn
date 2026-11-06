<script setup lang="ts">
import { Bookmark, Check, Pencil, Star, Trash2 } from '@lucide/vue';
import { nextTick, ref } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { useSavedViews } from '@/features/tables/composables/useSavedViews';
import type { SavedView } from '@/features/tables/lib/savedViews';

// A table's saved views, one click away and shared with everyone who may see
// it. Beside the title, not with the table's own controls: a project's viewer
// has those switched off, and may still use a view, just not change one.
defineProps<{ editable: boolean }>();

const saved = useSavedViews();
const problem = ref('');
const newName = ref('');
const renaming = ref<string | null>(null);
const renamed = ref('');
const deleting = ref<string | null>(null);
const renameBox = ref<HTMLInputElement[] | null>(null);

// Says why, where it was asked, when the server won't
const attempt = async (doing: () => Promise<void>): Promise<boolean> => {
    problem.value = '';

    try {
        await doing();

        return true;
    } catch (error) {
        problem.value = error instanceof Error ? error.message : String(error);

        return false;
    }
};

const saveNew = async () => {
    const name = newName.value.trim();

    if (name && (await attempt(() => saved.saveNew(name)))) {
        newName.value = '';
    }
};

const startRename = async (view: SavedView) => {
    deleting.value = null;
    renaming.value = view.ref_id;
    renamed.value = view.name;
    await nextTick();
    renameBox.value?.[0]?.select();
};

const rename = async (view: SavedView) => {
    const name = renamed.value.trim();

    if (
        !name ||
        name === view.name ||
        (await attempt(() => saved.change(view, { name })))
    ) {
        renaming.value = null;
    }
};

const field =
    'h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30';
const row =
    'hover:bg-muted flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm';
</script>

<template>
    <Popover v-if="editable || saved.views.value.length">
        <PopoverTrigger as-child>
            <Button
                :variant="saved.active.value ? 'secondary' : 'ghost'"
                size="sm"
                class="max-w-44"
                data-test="saved-views-button"
            >
                <Bookmark />
                <span class="truncate" data-test="saved-views-on">
                    {{ saved.active.value?.name ?? 'Views' }}
                </span>
                <span
                    v-if="saved.changed.value"
                    class="bg-primary size-1.5 shrink-0 rounded-full"
                    title="Changed since it was saved"
                    data-test="saved-view-changed"
                />
            </Button>
        </PopoverTrigger>
        <PopoverContent
            align="end"
            class="flex max-h-(--reka-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] flex-col gap-1 overflow-y-auto p-2"
            data-test="saved-views"
        >
            <button
                type="button"
                :class="row"
                data-test="saved-view-none"
                @click="saved.apply(null)"
            >
                <Check
                    class="size-3.5 shrink-0"
                    :class="saved.active.value ? 'invisible' : ''"
                />
                The whole table
            </button>

            <div
                v-for="view in saved.views.value"
                :key="view.ref_id"
                class="flex items-center gap-0.5"
                data-test="saved-view"
                :data-name="view.name"
            >
                <template v-if="renaming === view.ref_id">
                    <input
                        ref="renameBox"
                        v-model="renamed"
                        type="text"
                        maxlength="120"
                        aria-label="New name"
                        :class="field"
                        data-test="saved-view-rename-box"
                        @keydown.enter.prevent="rename(view)"
                        @keydown.esc.stop.prevent="renaming = null"
                        @blur="rename(view)"
                    />
                </template>
                <template v-else-if="deleting === view.ref_id">
                    <span class="min-w-0 flex-1 truncate px-2 text-sm">
                        Delete “{{ view.name }}” for everyone?
                    </span>
                    <Button
                        variant="destructive"
                        size="sm"
                        data-test="saved-view-delete-yes"
                        @click="attempt(() => saved.remove(view))"
                    >
                        Delete
                    </Button>
                    <Button variant="ghost" size="sm" @click="deleting = null">
                        Keep
                    </Button>
                </template>
                <template v-else>
                    <button
                        type="button"
                        :class="row"
                        data-test="saved-view-use"
                        @click="saved.apply(view)"
                    >
                        <Check
                            class="size-3.5 shrink-0"
                            :class="
                                saved.active.value?.ref_id === view.ref_id
                                    ? ''
                                    : 'invisible'
                            "
                        />
                        <span class="truncate">{{ view.name }}</span>
                        <Star
                            v-if="view.is_default && !editable"
                            class="ml-auto size-3.5 shrink-0 fill-current text-amber-500"
                        />
                    </button>
                    <template v-if="editable">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            :aria-label="
                                view.is_default
                                    ? 'Stop opening the table on this view'
                                    : 'Open the table on this view'
                            "
                            :aria-pressed="view.is_default"
                            :title="
                                view.is_default
                                    ? 'The table opens on this view'
                                    : 'Open the table on this view'
                            "
                            data-test="saved-view-default"
                            @click="
                                attempt(() =>
                                    saved.change(view, {
                                        is_default: !view.is_default,
                                    }),
                                )
                            "
                        >
                            <Star
                                class="size-3.5"
                                :class="
                                    view.is_default
                                        ? 'fill-current text-amber-500'
                                        : ''
                                "
                            />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Rename this view"
                            title="Rename"
                            data-test="saved-view-rename"
                            @click="startRename(view)"
                        >
                            <Pencil class="size-3.5" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Delete this view"
                            title="Delete"
                            data-test="saved-view-delete"
                            @click="
                                renaming = null;
                                deleting = view.ref_id;
                            "
                        >
                            <Trash2 class="size-3.5" />
                        </Button>
                    </template>
                </template>
            </div>

            <template v-if="editable">
                <div class="border-border my-1 border-t" />
                <Button
                    v-if="saved.active.value && saved.changed.value"
                    variant="secondary"
                    size="sm"
                    class="justify-start"
                    data-test="saved-view-update"
                    @click="
                        attempt(() =>
                            saved.change(saved.active.value!, {
                                settings: saved.current.value,
                            }),
                        )
                    "
                >
                    <span class="truncate">
                        Update “{{ saved.active.value.name }}”
                    </span>
                </Button>
                <form
                    class="flex items-center gap-1.5"
                    @submit.prevent="saveNew"
                >
                    <input
                        v-model="newName"
                        type="text"
                        maxlength="120"
                        placeholder="Name what's on screen"
                        aria-label="Name for a new view"
                        :class="field"
                        data-test="saved-view-name"
                    />
                    <Button
                        type="submit"
                        size="sm"
                        :disabled="!newName.trim()"
                        data-test="saved-view-save"
                    >
                        Save
                    </Button>
                </form>
            </template>
            <p
                v-if="problem"
                class="text-destructive px-1 text-xs"
                data-test="saved-view-problem"
            >
                {{ problem }}
            </p>
        </PopoverContent>
    </Popover>
</template>

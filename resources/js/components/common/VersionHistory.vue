<script setup lang="ts">
import { History, Pin, PinOff, RotateCcw, Trash2 } from '@lucide/vue';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@/components/ui/sheet';
import { formatRelativeTime, xsrfToken } from '@/lib/utils';
import type { RouteDefinition } from '@/wayfinder';

// The history of a note or a board, in a sheet at the side: the versions
// taken as it is edited, those pinned to keep, and -- a board's -- those
// kept before a save took a lot away, with what went. Each is pinned,
// deleted, or restored in a click; what it is now is kept first, so a
// restore can be undone the same way.

type Version = {
    ref_id: string;
    title: string;
    pinned: boolean;
    label: string | null;
    // Why it was kept, when a save took a lot away
    reason?: string | null;
    // Who saved it, how and how much it changed -- a note's
    saved?: string | null;
    created_at: string;
};

type Route = { url: string; method: string };

const props = withDefaults(
    defineProps<{
        // Where its versions are listed, pinned, changed, deleted, restored
        routes: {
            index: RouteDefinition<'get'>;
            store: RouteDefinition<'post'>;
            update: (version: string) => Route;
            destroy: (version: string) => Route;
            restore: (version: string) => Route;
        };
        // What it is a history of, for its test hooks: "note", "board"
        thing: string;
        // Flush unsaved edits so a pin or restore sees it as it is on screen
        beforeChange?: () => Promise<boolean>;
        // Among a page's other buttons: on a phone, its icon alone
        compact?: boolean;
    }>(),
    { beforeChange: () => Promise.resolve(true), compact: false },
);

const emit = defineEmits<{ restored: [] }>();

const open = ref(false);
const versions = ref<Version[]>([]);
const loading = ref(false);
const label = ref('');

async function call<T>(route: Route, body?: unknown): Promise<T> {
    const response = await fetch(route.url, {
        method: route.method.toUpperCase(),
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
    }

    return response.status === 204 ? (undefined as T) : response.json();
}

async function load(): Promise<void> {
    loading.value = true;

    try {
        versions.value = (
            await call<{ versions: Version[] }>(props.routes.index)
        ).versions;
    } catch {
        toast.error('Couldn’t load the version history.');
    } finally {
        loading.value = false;
    }
}

watch(open, (isOpen) => {
    if (isOpen) {
        void load();
    }
});

// Pinned versions first, each group newest first (the server sends newest first)
function ordered(list: Version[]): Version[] {
    return [...list.filter((v) => v.pinned), ...list.filter((v) => !v.pinned)];
}

async function pinCurrent(): Promise<void> {
    if (!(await props.beforeChange())) {
        toast.error('Couldn’t save the latest changes.');

        return;
    }

    try {
        await call(props.routes.store, { label: label.value.trim() || null });
        label.value = '';
        await load();
        toast.success('Pinned this version');
    } catch {
        toast.error('Couldn’t pin this version.');
    }
}

async function togglePin(version: Version): Promise<void> {
    try {
        const updated = await call<Version>(
            props.routes.update(version.ref_id),
            { pinned: !version.pinned },
        );
        Object.assign(version, updated);
    } catch {
        toast.error('Couldn’t update this version.');
    }
}

async function remove(version: Version): Promise<void> {
    try {
        await call(props.routes.destroy(version.ref_id));
        versions.value = versions.value.filter((v) => v !== version);
    } catch {
        toast.error('Couldn’t delete this version.');
    }
}

async function restoreVersion(version: Version): Promise<void> {
    if (!(await props.beforeChange())) {
        toast.error('Couldn’t save the latest changes.');

        return;
    }

    try {
        await call(props.routes.restore(version.ref_id));
        open.value = false;
        toast.success('Restored. What it was is kept in History too.');
        emit('restored');
    } catch {
        toast.error('Couldn’t restore this version.');
    }
}
</script>

<template>
    <Sheet v-model:open="open">
        <Tip text="History: earlier versions, to restore">
            <SheetTrigger as-child>
                <Button
                    variant="ghost"
                    size="sm"
                    aria-label="History"
                    :data-test="`${thing}-history`"
                >
                    <History />
                    <span :class="{ 'hidden sm:inline': compact }"
                        >History</span
                    >
                </Button>
            </SheetTrigger>
        </Tip>
        <SheetContent class="flex w-96 flex-col gap-0 sm:max-w-sm">
            <SheetHeader>
                <SheetTitle>Version history</SheetTitle>
                <SheetDescription>
                    Versions are taken as it is edited, and kept before a save
                    takes a lot away at once. Pin one to keep it; unpinned ones
                    are in time replaced by newer ones.
                </SheetDescription>
            </SheetHeader>

            <form class="flex gap-2 px-4 pb-3" @submit.prevent="pinCurrent">
                <input
                    v-model="label"
                    type="text"
                    maxlength="100"
                    placeholder="Label (optional)"
                    aria-label="Label for the pinned version"
                    class="bg-background min-w-0 flex-1 rounded-md border px-3 py-1.5 text-sm outline-none"
                />
                <Button
                    type="submit"
                    size="sm"
                    :data-test="`${thing}-pin-current`"
                >
                    <Pin />
                    Pin now
                </Button>
            </form>

            <ul class="flex-1 space-y-1 overflow-y-auto px-4 pb-4">
                <li
                    v-if="!loading && versions.length === 0"
                    class="text-muted-foreground text-sm"
                >
                    No versions yet.
                </li>
                <li
                    v-for="version in ordered(versions)"
                    :key="version.ref_id"
                    class="flex items-center gap-2 rounded-md border px-3 py-2"
                    :data-test="`${thing}-version`"
                >
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 text-sm">
                            <Pin
                                v-if="version.pinned"
                                class="size-3.5 shrink-0 text-amber-500"
                            />
                            <span class="truncate font-medium">
                                {{
                                    version.label || version.title || 'Untitled'
                                }}
                            </span>
                        </div>
                        <div
                            v-if="version.reason"
                            class="text-xs text-amber-700 dark:text-amber-400"
                            :data-test="`${thing}-version-reason`"
                        >
                            Kept before: {{ version.reason }}
                        </div>
                        <div class="text-muted-foreground text-xs">
                            {{ formatRelativeTime(version.created_at) }}
                            <span
                                v-if="version.saved"
                                :data-test="`${thing}-version-saved`"
                            >
                                · {{ version.saved }}
                            </span>
                        </div>
                    </div>
                    <Tip :text="version.pinned ? 'Unpin' : 'Pin'">
                        <Button
                            variant="ghost"
                            size="icon"
                            class="size-7"
                            :aria-label="version.pinned ? 'Unpin' : 'Pin'"
                            :data-test="`${thing}-version-pin`"
                            @click="togglePin(version)"
                        >
                            <PinOff v-if="version.pinned" />
                            <Pin v-else />
                        </Button>
                    </Tip>
                    <Tip text="Restore">
                        <Button
                            variant="ghost"
                            size="icon"
                            class="size-7"
                            aria-label="Restore this version"
                            :data-test="`${thing}-version-restore`"
                            @click="restoreVersion(version)"
                        >
                            <RotateCcw />
                        </Button>
                    </Tip>
                    <Tip text="Delete">
                        <Button
                            variant="ghost"
                            size="icon"
                            class="size-7"
                            aria-label="Delete this version"
                            @click="remove(version)"
                        >
                            <Trash2 />
                        </Button>
                    </Tip>
                </li>
            </ul>
        </SheetContent>
    </Sheet>
</template>

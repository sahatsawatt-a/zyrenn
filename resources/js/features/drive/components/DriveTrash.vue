<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { CheckCheck, Loader2, RotateCcw, Trash2 } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import SelectionBar from '@/components/common/SelectionBar.vue';
import SelectTick from '@/components/common/SelectTick.vue';
import Tip from '@/components/common/Tip.vue';
import {
    routes as chosenRoutes,
    said,
    sendChosen,
} from '@/features/drive/composables/useDriveSelection';
import { clicked, everything, kept, nothingChosen } from '@/lib/selection';
import type { Chosen } from '@/lib/selection';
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
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@/components/ui/sheet';
import { currentProject, owned } from '@/lib/projects';
import { formatBytes, xsrfToken } from '@/lib/utils';
import {
    empty as ownEmpty,
    forever,
    index as ownIndex,
    restore,
} from '@/routes/drive/trash';
import {
    empty as projectEmpty,
    index as projectIndex,
} from '@/routes/projects/drive/trash';

// What was deleted, waiting a while before its bytes go: looked through, put
// back where it was, or let go of at once when asked.

type Trashed = {
    ref_id: string;
    name: string;
    kind: string;
    size: number;
    deleted_at: string;
    days_left: number;
};

defineProps<{ editable: boolean }>();

const open = ref(false);
const files = ref<Trashed[]>([]);
const days = ref(30);
const bytes = ref(0);
const loading = ref(false);
const busy = ref(false);
// What is about to go for good: one file, those chosen, or everything
const asking = ref<Trashed | 'all' | 'chosen' | null>(null);

// Several chosen at once (#138): put back, or let go of, together
const chosen = ref<Chosen>(nothingChosen());
const order = computed(() => files.value.map((file) => file.ref_id));
watch(order, (now) => (chosen.value = kept(chosen.value, now)));
watch(open, () => (chosen.value = nothingChosen()));

const choose = (ref_id: string, event: MouseEvent) =>
    (chosen.value = clicked(chosen.value, order.value, ref_id, event.shiftKey));

const listUrl = owned(ownIndex, projectIndex);
// owned() makes what lists and adds; this one empties
const emptyUrl = () => {
    const project = currentProject()?.ref_id;

    return project ? projectEmpty.url(project) : ownEmpty.url();
};

const send = async (url: string, method: string) => {
    const response = await fetch(url, {
        method,
        headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
    });
    const answer = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(answer.message ?? 'That didn’t work.');
    }

    return answer;
};

async function load() {
    loading.value = true;

    try {
        const answer = await send(listUrl.url(), 'GET');

        files.value = answer.files;
        days.value = answer.days;
        bytes.value = answer.bytes;
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        loading.value = false;
    }
}

watch(open, (isOpen) => {
    if (isOpen) {
        void load();
    }
});

const gone = (ref_id: string) => {
    const file = files.value.find((one) => one.ref_id === ref_id);

    files.value = files.value.filter((one) => one.ref_id !== ref_id);
    bytes.value = Math.max(0, bytes.value - (file?.size ?? 0));
};

async function putBack(file: Trashed) {
    busy.value = true;

    try {
        await send(restore.url(file.ref_id), 'POST');
        gone(file.ref_id);
        toast.success(`“${file.name}” is back.`);
        router.reload({ only: ['files', 'folders'] });
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        busy.value = false;
    }
}

/** Those chosen out of the trash, with Undo to put them in again. */
async function putBackChosen() {
    busy.value = true;

    try {
        const keys = chosen.value.keys;
        const answer = await sendChosen(chosenRoutes.restore.url(), {
            files: keys,
        });

        keys.forEach(gone);
        chosen.value = nothingChosen();
        said(answer, () => {
            void load();
            router.reload({ only: ['files', 'folders'] });
        });
        router.reload({ only: ['files', 'folders'] });
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        busy.value = false;
    }
}

async function letGo() {
    const what = asking.value;

    asking.value = null;
    busy.value = true;

    try {
        if (what === 'chosen') {
            const keys = chosen.value.keys;
            const answer = await sendChosen(chosenRoutes.forever.url(), {
                files: keys,
            });

            keys.forEach(gone);
            chosen.value = nothingChosen();
            said(answer, () => void load());
        } else if (what === 'all') {
            await send(emptyUrl(), 'DELETE');
            files.value = [];
            bytes.value = 0;
        } else if (what) {
            await send(forever.url(what.ref_id), 'DELETE');
            gone(what.ref_id);
        }
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        busy.value = false;
    }
}

const asked = computed(() =>
    asking.value === 'all'
        ? `Delete all ${files.value.length} for good?`
        : asking.value === 'chosen'
          ? `Delete ${chosen.value.keys.length} for good?`
          : `Delete “${asking.value?.name}” for good?`,
);
</script>

<template>
    <Sheet v-model:open="open">
        <Tip text="Trash: what was deleted, to put back">
            <SheetTrigger as-child>
                <Button
                    variant="outline"
                    aria-label="Trash"
                    data-test="drive-trash"
                >
                    <Trash2 />
                    <span class="max-sm:sr-only">Trash</span>
                </Button>
            </SheetTrigger>
        </Tip>
        <SheetContent class="flex w-96 flex-col gap-0 sm:max-w-sm">
            <SheetHeader>
                <SheetTitle>Trash</SheetTitle>
                <SheetDescription>
                    Deleted files wait here for {{ days }} days. Notes and
                    boards show them again once they’re put back.
                </SheetDescription>
            </SheetHeader>

            <div
                v-if="files.length && editable"
                class="flex items-center justify-between gap-2 px-4 pb-3 text-sm"
            >
                <span class="text-muted-foreground">{{
                    formatBytes(bytes)
                }}</span>
                <Button
                    size="sm"
                    variant="ghost"
                    :disabled="busy"
                    data-test="drive-trash-empty"
                    @click="asking = 'all'"
                >
                    Empty the trash
                </Button>
            </div>

            <ul class="flex-1 space-y-1 overflow-y-auto px-4 pb-4">
                <li
                    v-if="loading && !files.length"
                    class="text-muted-foreground flex items-center gap-2 text-sm"
                >
                    <Loader2 class="size-4 animate-spin" /> Looking…
                </li>
                <li
                    v-else-if="!files.length"
                    class="text-muted-foreground text-sm"
                >
                    Nothing here.
                </li>
                <li
                    v-for="file in files"
                    :key="file.ref_id"
                    class="group flex items-center gap-2 rounded-md border px-3 py-2"
                    :class="{
                        'border-primary bg-primary/5': chosen.keys.includes(
                            file.ref_id,
                        ),
                    }"
                    data-test="drive-trash-file"
                >
                    <SelectTick
                        v-if="editable"
                        class="-ml-1"
                        :chosen="chosen.keys.includes(file.ref_id)"
                        :choosing="chosen.keys.length > 0"
                        :label="`Select “${file.name}”`"
                        @pick="choose(file.ref_id, $event)"
                    />
                    <div class="min-w-0 flex-1 text-sm">
                        <div class="truncate font-medium">{{ file.name }}</div>
                        <div class="text-muted-foreground text-xs">
                            {{ formatBytes(file.size) }} ·
                            {{
                                file.days_left === 1
                                    ? '1 day left'
                                    : `${file.days_left} days left`
                            }}
                        </div>
                    </div>
                    <template v-if="editable">
                        <Tip text="Put back">
                            <Button
                                variant="ghost"
                                size="icon"
                                class="size-7"
                                aria-label="Put back"
                                :disabled="busy"
                                data-test="drive-trash-restore"
                                @click="putBack(file)"
                            >
                                <RotateCcw />
                            </Button>
                        </Tip>
                        <Tip text="Delete for good">
                            <Button
                                variant="ghost"
                                size="icon"
                                class="size-7"
                                aria-label="Delete for good"
                                :disabled="busy"
                                data-test="drive-trash-forever"
                                @click="asking = file"
                            >
                                <Trash2 />
                            </Button>
                        </Tip>
                    </template>
                </li>
            </ul>

            <SelectionBar
                class="pb-3"
                :count="chosen.keys.length"
                @clear="chosen = nothingChosen()"
            >
                <Button
                    v-if="chosen.keys.length < files.length"
                    variant="ghost"
                    size="icon-sm"
                    class="rounded-full"
                    aria-label="Select all"
                    data-test="trash-selection-all"
                    @click="chosen = everything(order)"
                >
                    <CheckCheck />
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    class="rounded-full"
                    :disabled="busy"
                    data-test="trash-selection-restore"
                    @click="putBackChosen"
                >
                    <RotateCcw /> Put back
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    class="text-destructive hover:bg-destructive/10 hover:text-destructive rounded-full"
                    :disabled="busy"
                    data-test="trash-selection-forever"
                    @click="asking = 'chosen'"
                >
                    <Trash2 /> Delete for good
                </Button>
            </SelectionBar>
        </SheetContent>
    </Sheet>

    <Dialog
        :open="asking !== null"
        @update:open="(isOpen) => !isOpen && (asking = null)"
    >
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle>{{ asked }}</DialogTitle>
                <DialogDescription>
                    This can’t be undone. Any note or board showing it will show
                    a gap.
                </DialogDescription>
            </DialogHeader>
            <DialogFooter>
                <Button variant="secondary" @click="asking = null"
                    >Cancel</Button
                >
                <Button
                    variant="destructive"
                    data-test="drive-trash-confirm"
                    @click="letGo"
                    >Delete for good</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

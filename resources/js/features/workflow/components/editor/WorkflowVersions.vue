<script setup lang="ts">
import { Loader2, Milestone } from '@lucide/vue';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Badge } from '@/components/ui/badge';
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
import type { Publishing } from '@/features/workflow/types';
import { formatRelativeTime, xsrfToken } from '@/lib/utils';
import { versions as list } from '@/routes/workflows';
import { draft, live } from '@/routes/workflows/versions';

// Every version published, kept as it was. One that turned out badly is put
// right from here at once: an earlier one runs again and the draft stays as
// it is, or an earlier one comes into the draft to change and publish.

type Version = {
    number: number;
    at: string | null;
    by: string | null;
    steps: number;
    live: boolean;
};

const props = defineProps<{
    refId: string;
    editable: boolean;
    // The draft's revision now, so a newer save by someone else isn't lost
    revision: () => number;
    // Saves what is on screen first
    beforeChange: () => Promise<boolean>;
    publishing: Publishing;
    compact: boolean;
}>();

const emit = defineEmits<{
    live: [publishing: Publishing];
    draft: [revision: number];
}>();

const open = ref(false);
const versions = ref<Version[]>([]);
const loading = ref(false);
const busy = ref(false);
// The one about to replace the draft, asked about first
const replacing = ref<Version | null>(null);

const call = async (url: string, method: string, body?: unknown) => {
    const response = await fetch(url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const answer = await response.json().catch(() => ({}));

    if (!response.ok) {
        const why = (answer.problems ?? [])
            .map((problem: { message: string }) => problem.message)
            .join(' ');

        throw new Error(
            [answer.message ?? 'That didn’t work.', why]
                .filter(Boolean)
                .join(' '),
        );
    }

    return answer;
};

async function load() {
    loading.value = true;

    try {
        versions.value = (await call(list.url(props.refId), 'GET')).versions;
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

async function runThis(version: Version) {
    busy.value = true;

    try {
        const answer = await call(
            live.url({ workflow: props.refId, number: version.number }),
            'POST',
        );

        versions.value = answer.versions;
        emit('live', {
            published: answer.published,
            unpublished_changes: answer.unpublished_changes,
        });
        toast.success(`Version ${version.number} runs from now on.`);
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        busy.value = false;
    }
}

async function intoDraft(version: Version) {
    busy.value = true;
    replacing.value = null;

    try {
        if (!(await props.beforeChange())) {
            toast.error('Couldn’t save the latest changes.');

            return;
        }

        const answer = await call(
            draft.url({ workflow: props.refId, number: version.number }),
            'POST',
            { revision: props.revision() },
        );

        emit('draft', answer.revision);
        open.value = false;
        toast.success(`Version ${version.number} is in the draft.`);
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        busy.value = false;
    }
}

// Only asked when there is something in the draft that isn't kept in a version
const askIntoDraft = (version: Version) => {
    if (props.publishing.unpublished_changes) {
        replacing.value = version;
    } else {
        void intoDraft(version);
    }
};
</script>

<template>
    <Sheet v-model:open="open">
        <Tip text="Versions: what was published, to go back to">
            <SheetTrigger as-child>
                <Button
                    variant="ghost"
                    :size="compact ? 'icon-sm' : 'sm'"
                    aria-label="Versions"
                    data-test="workflow-versions"
                >
                    <Milestone />
                    <template v-if="!compact">Versions</template>
                </Button>
            </SheetTrigger>
        </Tip>
        <SheetContent class="flex w-96 flex-col gap-0 sm:max-w-sm">
            <SheetHeader>
                <SheetTitle>Versions</SheetTitle>
                <SheetDescription>
                    Each publish is kept as it was. Runs under way finish on the
                    version they started with.
                </SheetDescription>
            </SheetHeader>

            <ul class="flex-1 space-y-2 overflow-y-auto px-4 pb-4">
                <li
                    v-if="loading && !versions.length"
                    class="text-muted-foreground flex items-center gap-2 text-sm"
                >
                    <Loader2 class="size-4 animate-spin" /> Looking…
                </li>
                <li
                    v-else-if="!versions.length"
                    class="text-muted-foreground text-sm"
                >
                    Nothing published yet.
                </li>
                <li
                    v-for="version in versions"
                    :key="version.number"
                    class="grid gap-2 rounded-md border px-3 py-2"
                    data-test="workflow-version"
                >
                    <div class="flex flex-wrap items-center gap-2 text-sm">
                        <span class="font-medium"
                            >Version {{ version.number }}</span
                        >
                        <Badge
                            v-if="version.live"
                            variant="secondary"
                            class="font-normal"
                            data-test="workflow-version-live"
                            >Runs now</Badge
                        >
                        <span class="text-muted-foreground w-full text-xs">
                            {{
                                version.at ? formatRelativeTime(version.at) : ''
                            }}
                            <template v-if="version.by">
                                · {{ version.by }}</template
                            >
                            · {{ version.steps }}
                            {{ version.steps === 1 ? 'step' : 'steps' }}
                        </span>
                    </div>
                    <div v-if="editable" class="flex flex-wrap gap-1.5">
                        <Button
                            v-if="!version.live"
                            size="sm"
                            variant="outline"
                            :disabled="busy"
                            data-test="workflow-version-run"
                            @click="runThis(version)"
                        >
                            Run this one
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            :disabled="busy"
                            data-test="workflow-version-draft"
                            @click="askIntoDraft(version)"
                        >
                            Copy to draft
                        </Button>
                    </div>
                </li>
            </ul>
        </SheetContent>
    </Sheet>

    <Dialog
        :open="replacing !== null"
        @update:open="(isOpen) => !isOpen && (replacing = null)"
    >
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle
                    >Replace the draft with version
                    {{ replacing?.number }}?</DialogTitle
                >
                <DialogDescription>
                    The draft has changes that were never published. They’ll be
                    lost. What runs doesn’t change until you publish.
                </DialogDescription>
            </DialogHeader>
            <DialogFooter>
                <Button variant="secondary" @click="replacing = null"
                    >Cancel</Button
                >
                <Button
                    variant="destructive"
                    data-test="workflow-version-replace"
                    @click="intoDraft(replacing!)"
                    >Replace the draft</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

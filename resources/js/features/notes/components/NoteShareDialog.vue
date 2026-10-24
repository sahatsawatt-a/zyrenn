<script setup lang="ts">
import { Check, Copy } from '@lucide/vue';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { copyToClipboard, xsrfToken } from '@/lib/utils';
import share from '@/routes/notes/share';

// A note shared with anyone who has its link, to read: switched on gives the
// link, off stops it working (on again is a new one). Readers answer its
// quizzes and open its reveals; its boards, tables and maps stay private.
const props = defineProps<{ refId: string }>();
const open = defineModel<boolean>('open', { required: true });
const url = defineModel<string | null>('url', { required: true });

const busy = ref(false);
const copied = ref(false);

const turn = async (on: boolean) => {
    busy.value = true;

    try {
        const route = on
            ? share.store(props.refId)
            : share.destroy(props.refId);
        const answer = await fetch(route.url, {
            method: on ? 'POST' : 'DELETE',
            headers: {
                Accept: 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
        });

        if (!answer.ok) {
            throw new Error();
        }

        url.value = ((await answer.json()) as { url: string | null }).url;
    } catch {
        toast.error(on ? 'It could not be shared.' : 'It is still shared.');
    } finally {
        busy.value = false;
    }
};

const copy = async () => {
    if (url.value && (await copyToClipboard(url.value))) {
        copied.value = true;
        setTimeout(() => (copied.value = false), 1500);
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-md" data-test="note-share-dialog">
            <DialogHeader>
                <DialogTitle>Share to read</DialogTitle>
                <DialogDescription>
                    Anyone with the link can read this note without signing in,
                    answer its quizzes and open its reveals. They can't change
                    it, and its boards, tables and maps stay private.
                </DialogDescription>
            </DialogHeader>

            <label class="flex items-center justify-between gap-3 text-sm">
                Anyone with the link can read it
                <Switch
                    :model-value="url !== null"
                    :disabled="busy"
                    data-test="note-share-switch"
                    @update:model-value="turn($event)"
                />
            </label>

            <div v-if="url" class="flex items-center gap-2">
                <input
                    :value="url"
                    readonly
                    aria-label="The link"
                    class="bg-muted min-w-0 flex-1 rounded-md border px-2 py-1.5 font-mono text-xs"
                    data-test="note-share-url"
                    @focus="($event.target as HTMLInputElement).select()"
                />
                <Button
                    size="sm"
                    variant="outline"
                    data-test="note-share-copy"
                    @click="copy"
                >
                    <Check v-if="copied" />
                    <Copy v-else />
                    {{ copied ? 'Copied' : 'Copy' }}
                </Button>
            </div>
            <p v-if="url" class="text-muted-foreground text-xs">
                Switched off, this link stops working; on again, it is a new
                one.
            </p>
        </DialogContent>
    </Dialog>
</template>

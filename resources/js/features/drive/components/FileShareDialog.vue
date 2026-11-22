<script setup lang="ts">
import { Check, Copy, Link2, Link2Off } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import ShareByEmail from '@/components/common/ShareByEmail.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { DriveFile } from '@/lib/drive';
import { copyToClipboard, xsrfToken } from '@/lib/utils';
import * as email from '@/routes/drive/files/email';
import { destroy, store } from '@/routes/drive/files/share';

// A file shared with anyone who has its link (Drive\DriveShareController):
// for a day, a week, a month or with no end. Its link stays the same while
// it is shared; stopped, it stops working. Or sent by email, attached or by
// that link (ShareByEmail).
const open = defineModel<boolean>('open', { required: true });
const props = defineProps<{ file: DriveFile }>();
const emit = defineEmits<{ changed: [shared: DriveFile['shared']] }>();

const LASTS = [
    { value: '1d', label: 'For a day' },
    { value: '7d', label: 'For a week' },
    { value: '30d', label: 'For a month' },
    { value: 'always', label: 'With no end' },
];

const shared = ref(props.file.shared ?? null);
const lasts = ref('7d');
const busy = ref(false);
const copied = ref(false);

watch(open, (now) => now && (shared.value = props.file.shared ?? null));

const until = computed(() => {
    if (!shared.value) {
        return '';
    }

    if (!shared.value.until) {
        return 'Anyone with the link can open it, with no end.';
    }

    const at = new Date(shared.value.until).toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
    });

    return shared.value.ended
        ? `Its link ended ${at}. Share it again to open it once more.`
        : `Anyone with the link can open it until ${at}.`;
});

async function ask(url: string, method: string, body?: object) {
    busy.value = true;

    try {
        const answer = await fetch(url, {
            method,
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: body ? JSON.stringify(body) : undefined,
        });

        if (!answer.ok) {
            throw new Error();
        }

        shared.value = (await answer.json()).shared;
        emit('changed', shared.value);
    } catch {
        toast.error('That didn’t work. Try again.');
    } finally {
        busy.value = false;
    }
}

const share = () =>
    ask(store(props.file.ref_id).url, 'POST', { for: lasts.value });
const stop = () => ask(destroy(props.file.ref_id).url, 'DELETE');

// Sent by its link: shared now, if it wasn't
function sent(answer: { shared?: DriveFile['shared'] }) {
    if (answer.shared !== undefined) {
        shared.value = answer.shared ?? null;
        emit('changed', shared.value);
    }
}

async function copy() {
    if (shared.value) {
        await copyToClipboard(shared.value.url);
        copied.value = true;
        setTimeout(() => (copied.value = false), 1500);
    }
}
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-md" data-test="file-share">
            <DialogHeader>
                <DialogTitle>Share</DialogTitle>
                <DialogDescription class="truncate">{{
                    file.name
                }}</DialogDescription>
            </DialogHeader>

            <div v-if="shared" class="grid gap-2">
                <div class="flex items-center gap-2">
                    <input
                        :value="shared.url"
                        readonly
                        aria-label="Its link"
                        class="border-input bg-muted/40 h-8 min-w-0 flex-1 rounded-md border px-2 font-mono text-xs"
                        data-test="file-share-url"
                        @focus="($event.target as HTMLInputElement).select()"
                    />
                    <Button
                        size="sm"
                        variant="outline"
                        data-test="file-share-copy"
                        @click="copy"
                    >
                        <Check v-if="copied" /><Copy v-else />
                        {{ copied ? 'Copied' : 'Copy' }}
                    </Button>
                </div>
                <p
                    class="text-xs"
                    :class="
                        shared.ended
                            ? 'text-destructive'
                            : 'text-muted-foreground'
                    "
                    data-test="file-share-until"
                >
                    {{ until }}
                </p>
            </div>
            <p v-else class="text-muted-foreground text-sm">
                Anyone with the link will be able to open it, without signing
                in, for as long as you choose.
            </p>

            <div class="flex flex-wrap items-center gap-2">
                <Select v-model="lasts">
                    <SelectTrigger
                        size="sm"
                        class="w-40 text-xs"
                        aria-label="How long the link lasts"
                        data-test="file-share-lasts"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in LASTS"
                            :key="one.value"
                            :value="one.value"
                            class="text-xs"
                            >{{ one.label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Button
                    size="sm"
                    :disabled="busy"
                    data-test="file-share-make"
                    @click="share"
                >
                    <Link2 /> {{ shared ? 'Keep it for this long' : 'Share' }}
                </Button>
                <Button
                    v-if="shared"
                    size="sm"
                    variant="ghost"
                    class="text-destructive ml-auto"
                    :disabled="busy"
                    data-test="file-share-stop"
                    @click="stop"
                >
                    <Link2Off /> Stop sharing
                </Button>
            </div>

            <ShareByEmail
                :senders="email.senders(file.ref_id)"
                :send="email.send(file.ref_id)"
                attachable
                :lasts="lasts"
                :linked="!!shared && !shared.ended"
                test="file-share"
                @sent="sent"
            />
        </DialogContent>
    </Dialog>
</template>

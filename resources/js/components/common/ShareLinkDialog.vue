<script setup lang="ts">
import { Check, Copy } from '@lucide/vue';
import { ref } from 'vue';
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
import { Switch } from '@/components/ui/switch';
import { copyToClipboard, xsrfToken } from '@/lib/utils';

// Something shared with anyone who has its link -- a note to read, an
// exercise to do: switched on gives the link, off stops it working (on again
// is a new one). What it is and what they may do with it is said by whoever
// uses it; the calls that switch it are theirs (each answers with the url).
const props = defineProps<{
    title: string;
    description: string;
    // Beside the switch: "Anyone with the link can read it"
    label: string;
    on: { url: string };
    off: { url: string };
    // The data-test names' start: `${test}-dialog`, `-switch`, `-url`, `-copy`
    test: string;
    // Its link sent by email, once it is shared (ShareByEmail)
    email?: { senders: { url: string }; send: { url: string } };
}>();
const open = defineModel<boolean>('open', { required: true });
const url = defineModel<string | null>('url', { required: true });

const busy = ref(false);
const copied = ref(false);

const turn = async (on: boolean) => {
    busy.value = true;

    try {
        const answer = await fetch(on ? props.on.url : props.off.url, {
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
        <DialogContent class="sm:max-w-md" :data-test="`${test}-dialog`">
            <DialogHeader>
                <DialogTitle>{{ title }}</DialogTitle>
                <DialogDescription>{{ description }}</DialogDescription>
            </DialogHeader>

            <label class="flex items-center justify-between gap-3 text-sm">
                {{ label }}
                <Switch
                    :model-value="url !== null"
                    :disabled="busy"
                    :data-test="`${test}-switch`"
                    @update:model-value="turn($event)"
                />
            </label>

            <!-- What only some kinds ask, once it is shared -->
            <slot v-if="url" />

            <div v-if="url" class="flex items-center gap-2">
                <input
                    :value="url"
                    readonly
                    aria-label="The link"
                    class="bg-muted min-w-0 flex-1 rounded-md border px-2 py-1.5 font-mono text-xs"
                    :data-test="`${test}-url`"
                    @focus="($event.target as HTMLInputElement).select()"
                />
                <Button
                    size="sm"
                    variant="outline"
                    :data-test="`${test}-copy`"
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

            <ShareByEmail
                v-if="url && email"
                :senders="email.senders"
                :send="email.send"
                :test="test"
            />
        </DialogContent>
    </Dialog>
</template>

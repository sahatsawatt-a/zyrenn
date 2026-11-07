<script setup lang="ts">
import { ChevronDown, ChevronRight, Download } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { download } from '@/routes/chats';

// The room's messages as a Markdown file to keep, its times in this
// browser's zone. Which days, and -- in a customer's chat -- whether the
// team's notes go in too, wait folded until wanted.

const props = defineProps<{ room: string; customer: boolean }>();

const choosing = ref(false);
const from = ref('');
const to = ref('');
const notes = ref(true);

const zone = (() => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
        return undefined;
    }
})();

const backwards = computed(() =>
    Boolean(from.value && to.value && to.value < from.value),
);

const href = computed(
    () =>
        download(props.room, {
            query: {
                ...(zone ? { zone } : {}),
                ...(choosing.value && from.value ? { from: from.value } : {}),
                ...(choosing.value && to.value ? { to: to.value } : {}),
                ...(choosing.value && props.customer && !notes.value
                    ? { notes: 0 }
                    : {}),
            },
        }).url,
);
</script>

<template>
    <section data-chat-download>
        <h3
            class="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase"
        >
            Keep a copy
        </h3>
        <div class="flex items-center gap-1">
            <Button
                v-if="!backwards"
                as="a"
                :href="href"
                download
                variant="outline"
                size="sm"
                data-test="chat-download"
            >
                <Download />
                Download the chat
            </Button>
            <Button v-else variant="outline" size="sm" disabled>
                <Download />
                Download the chat
            </Button>
            <Button
                variant="ghost"
                size="sm"
                class="text-muted-foreground"
                :aria-expanded="choosing"
                data-test="chat-download-choose"
                @click="choosing = !choosing"
            >
                <ChevronDown v-if="choosing" />
                <ChevronRight v-else />
                Choose
            </Button>
        </div>
        <p class="text-muted-foreground mt-1.5 text-xs">
            Its messages as a Markdown file (.md), by day, with who said each
            and when.
        </p>

        <div
            v-if="choosing"
            class="mt-3 space-y-3"
            data-test="chat-download-options"
        >
            <div class="grid grid-cols-2 gap-2">
                <div class="space-y-1">
                    <Label for="chat-download-from" class="text-xs">From</Label>
                    <Input
                        id="chat-download-from"
                        v-model="from"
                        type="date"
                        class="h-8"
                        data-test="chat-download-from"
                    />
                </div>
                <div class="space-y-1">
                    <Label for="chat-download-to" class="text-xs">To</Label>
                    <Input
                        id="chat-download-to"
                        v-model="to"
                        type="date"
                        class="h-8"
                        data-test="chat-download-to"
                    />
                </div>
            </div>
            <p v-if="backwards" class="text-destructive text-xs">
                The last day comes before the first.
            </p>
            <p v-else class="text-muted-foreground text-xs">
                Leave either empty for from the start or up to now.
            </p>
            <Label
                v-if="customer"
                class="flex items-center gap-2 text-sm font-normal"
            >
                <Checkbox
                    :model-value="notes"
                    data-test="chat-download-notes"
                    @update:model-value="notes = $event === true"
                />
                With the team's notes
            </Label>
        </div>
    </section>
</template>

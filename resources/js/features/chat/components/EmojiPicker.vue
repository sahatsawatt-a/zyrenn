<script setup lang="ts">
import { Smile } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import EmojiGrid from '@/components/common/EmojiGrid.vue';
import Tip from '@/components/common/Tip.vue';

// Emoji to put in a message. It stays open while several are chosen; what is
// chosen goes where the message's cursor was.

defineProps<{ disabled?: boolean }>();

const emit = defineEmits<{ pick: [emoji: string]; closed: [] }>();

function opened(open: boolean) {
    if (!open) {
        emit('closed');
    }
}
</script>

<template>
    <Tip text="Add an emoji">
        <span class="inline-flex">
            <Popover @update:open="opened">
                <PopoverTrigger as-child>
                    <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Add an emoji"
                        :disabled="disabled"
                        data-chat-emoji
                    >
                        <Smile />
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    side="top"
                    class="w-[min(19rem,calc(100vw-2rem))] p-2"
                    data-chat-emoji-picker
                >
                    <EmojiGrid @pick="emit('pick', $event)" />
                </PopoverContent>
            </Popover>
        </span>
    </Tip>
</template>

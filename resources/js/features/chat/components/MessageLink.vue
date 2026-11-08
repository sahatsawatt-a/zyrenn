<script setup lang="ts">
import { Link2 } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { copyMessageLink } from '../messageLink';

// A link to one message: opened, the room scrolls back to it and lights it
// up (chats/Show.vue's ?message=). Out of sight until the message is pointed at.

const props = defineProps<{ id: number }>();

const copy = () => copyMessageLink(props.id);
</script>

<template>
    <Tip text="Copy a link to this message">
        <button
            type="button"
            class="text-muted-foreground hover:text-foreground shrink-0 rounded-md p-1 opacity-0 group-hover:opacity-100 focus:opacity-100"
            aria-label="Copy a link to this message"
            data-test="chat-message-link"
            @click="copy"
        >
            <Link2 class="size-4" />
        </button>
    </Tip>
</template>

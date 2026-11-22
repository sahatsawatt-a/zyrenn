<script setup lang="ts">
import ShareLinkDialog from '@/components/common/ShareLinkDialog.vue';
import * as email from '@/routes/notes/email';
import share from '@/routes/notes/share';

// A note shared with anyone who has its link, to read: switched on gives the
// link, off stops it working (on again is a new one). Readers answer its
// quizzes and open its reveals; its boards, tables and maps stay private.
const props = defineProps<{ refId: string }>();
const open = defineModel<boolean>('open', { required: true });
const url = defineModel<string | null>('url', { required: true });
</script>

<template>
    <ShareLinkDialog
        v-model:open="open"
        v-model:url="url"
        title="Share to read"
        description="Anyone with the link can read this note without signing in, answer its quizzes and open its reveals. They can't change it, and its boards, tables and maps stay private."
        label="Anyone with the link can read it"
        :on="share.store(props.refId)"
        :off="share.destroy(props.refId)"
        test="note-share"
        :email="{
            senders: email.senders(props.refId),
            send: email.send(props.refId),
        }"
    />
</template>

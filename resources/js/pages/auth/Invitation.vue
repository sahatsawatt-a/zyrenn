<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import { Button } from '@/components/ui/button';
import { forgetDocuments } from '@/lib/keptDocuments';
import { dashboard, logout } from '@/routes';

// A project invitation's link that can't join whoever opened it: used or
// run out, or opened by someone signed in with another address (#72)
defineProps<{
    state: 'gone' | 'other';
    email?: string;
    signedInAs?: string;
    project?: string;
}>();

// Signed out, the same link is opened again: sign-up (or sign-in) with its
// address, and into the project
const signOutAndJoin = () => {
    const link = window.location.href;

    void forgetDocuments();
    router.post(logout(), {}, { onFinish: () => window.location.assign(link) });
};

defineOptions({
    layout: {
        title: 'Project invitation',
        description: '',
    },
});
</script>

<template>
    <Head title="Project invitation" />

    <div
        v-if="state === 'gone'"
        class="flex flex-col gap-4 text-center"
        data-test="invitation-gone"
    >
        <p class="text-sm">
            This invitation has been used, taken back, or has run out. Ask
            whoever invited you to send it again.
        </p>
        <Button as-child variant="outline">
            <Link :href="dashboard()">Go to Zyrenn</Link>
        </Button>
    </div>

    <div
        v-else
        class="flex flex-col gap-4 text-center"
        data-test="invitation-other"
    >
        <p class="text-sm">
            This invitation to <span class="font-medium">{{ project }}</span> is
            for {{ email }}, and you're signed in as {{ signedInAs }}.
        </p>
        <Button data-test="invitation-switch" @click="signOutAndJoin">
            Sign out, and join with {{ email }}
        </Button>
    </div>
</template>

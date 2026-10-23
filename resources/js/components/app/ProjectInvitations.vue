<script setup lang="ts">
import { Link, router, usePage } from '@inertiajs/vue3';
import { Copy, MailCheck, Plus, RotateCw, X } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { copyToClipboard, formatRelativeTime } from '@/lib/utils';
import * as invitationRoutes from '@/routes/projects/invitations';
import { show as showWorkflow } from '@/routes/workflows';

// The Members page's invitations (#72): what became of the last one asked
// -- its link, to copy when nothing sent it -- those waiting on someone to
// make an account, each sent again or taken back, and which of the
// project's workflows sends them. The app sends no mail itself.

export type Invitation = {
    ref_id: string;
    email: string;
    role: string;
    expires_at: string;
    sent_at: string | null;
    sent_run: string | null;
};

type Workflow = { ref_id: string; title: string };

const props = defineProps<{
    project: string;
    invitations: Invitation[];
    inviteWorkflow: Workflow | null;
    workflows: Workflow[];
    // Whether one may make a workflow here, for the one to start from
    canMake: boolean;
}>();

// What the last invite came to, from the answer to it
type Invited = {
    email: string;
    added: boolean;
    link: string;
    sent: string | null;
    unsent: string | null;
};

const page = usePage();
const invited = computed(() => {
    const value = page.flash?.invited as Invited | undefined;

    return value && typeof value.link === 'string' ? value : null;
});

const NONE = '__none__';
const saving = { preserveScroll: true, preserveState: true };

const chooseWorkflow = (workflow: string) =>
    router.put(
        invitationRoutes.workflow.url(props.project),
        { workflow: workflow === NONE ? null : workflow },
        saving,
    );

const startFromSample = () =>
    router.post(invitationRoutes.sample.url(props.project), {}, saving);

const resend = (invitation: Invitation) =>
    router.post(
        invitationRoutes.resend.url({
            project: props.project,
            invitation: invitation.ref_id,
        }),
        {},
        saving,
    );

const cancelling = ref<string | null>(null);

const cancel = (invitation: Invitation) => {
    cancelling.value = invitation.ref_id;
    router.delete(
        invitationRoutes.destroy.url({
            project: props.project,
            invitation: invitation.ref_id,
        }),
        { ...saving, onFinish: () => (cancelling.value = null) },
    );
};

const copy = async (link: string) => {
    await copyToClipboard(link);
    toast.success('Link copied');
};

const days = (until: string) =>
    Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 86400000));
</script>

<template>
    <div class="flex flex-col gap-3" data-test="invitations">
        <!-- The last one asked: sent, or its link to send by hand -->
        <div
            v-if="invited && !invited.added"
            class="bg-muted/60 flex flex-col gap-2 rounded-xl border p-3"
            data-test="invited"
        >
            <p class="text-sm">
                <template v-if="invited.sent"
                    ><MailCheck class="mr-1 inline size-4 text-emerald-600" />
                    Sent to {{ invited.email }} by
                    {{ inviteWorkflow?.title ?? 'its workflow' }}.</template
                >
                <template v-else>{{ invited.unsent }}</template>
            </p>
            <div class="flex items-center gap-2">
                <code
                    class="bg-background min-w-0 flex-1 truncate rounded-md border px-2 py-1 text-xs"
                    data-test="invited-link"
                    >{{ invited.link }}</code
                >
                <Button
                    size="sm"
                    variant="outline"
                    data-test="invited-copy"
                    @click="copy(invited.link)"
                >
                    <Copy /> Copy link
                </Button>
            </div>
            <p class="text-muted-foreground text-xs">
                It works once, for {{ invited.email }}, for a week.
            </p>
        </div>

        <!-- Waiting on someone to make an account -->
        <ul
            v-if="invitations.length"
            class="divide-border bg-card divide-y rounded-xl border"
        >
            <li
                v-for="invitation in invitations"
                :key="invitation.ref_id"
                class="flex items-center gap-3 px-4 py-3"
                data-test="invitation"
                :data-email="invitation.email"
            >
                <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium">
                        {{ invitation.email }}
                    </p>
                    <p class="text-muted-foreground truncate text-xs">
                        Invited as {{ invitation.role }} ·
                        {{
                            invitation.sent_at
                                ? `sent ${formatRelativeTime(invitation.sent_at)}`
                                : 'not sent by a workflow'
                        }}
                        · {{ days(invitation.expires_at) }}
                        {{ days(invitation.expires_at) === 1 ? 'day' : 'days' }}
                        left
                    </p>
                </div>
                <Tip text="Send it again, with a new link for another week">
                    <Button
                        variant="ghost"
                        size="icon"
                        class="size-8"
                        :aria-label="`Send the invitation to ${invitation.email} again`"
                        data-test="invitation-resend"
                        @click="resend(invitation)"
                    >
                        <RotateCw />
                    </Button>
                </Tip>
                <Tip text="Take the invitation back">
                    <Button
                        variant="ghost"
                        size="icon"
                        class="size-8"
                        :aria-label="`Take back the invitation to ${invitation.email}`"
                        :disabled="cancelling === invitation.ref_id"
                        data-test="invitation-cancel"
                        @click="cancel(invitation)"
                    >
                        <X />
                    </Button>
                </Tip>
            </li>
        </ul>

        <!-- What sends them -->
        <div class="flex flex-col gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
                <span class="w-full text-sm sm:w-auto"
                    >Send invitations with</span
                >
                <Select
                    :model-value="inviteWorkflow?.ref_id ?? NONE"
                    @update:model-value="chooseWorkflow(String($event))"
                >
                    <SelectTrigger
                        size="sm"
                        class="w-full sm:w-64"
                        aria-label="The workflow that sends invitations"
                        data-test="invite-workflow"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem :value="NONE"
                            >Nothing: I send the link myself</SelectItem
                        >
                        <SelectSeparator v-if="workflows.length" />
                        <SelectItem
                            v-for="workflow in workflows"
                            :key="workflow.ref_id"
                            :value="workflow.ref_id"
                            >{{ workflow.title }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Button
                    v-if="canMake && !inviteWorkflow"
                    size="sm"
                    variant="outline"
                    data-test="invite-workflow-sample"
                    @click="startFromSample"
                >
                    <Plus /> One to start from
                </Button>
                <Link
                    v-else-if="inviteWorkflow"
                    :href="showWorkflow(inviteWorkflow.ref_id)"
                    class="text-muted-foreground text-xs underline underline-offset-2"
                    >Open it</Link
                >
            </div>
            <p class="text-muted-foreground text-xs">
                A workflow of the project's that begins "When someone is
                invited", published. It sends the link to someone without an
                account, and a word to someone added who has one.
            </p>
        </div>
    </div>
</template>

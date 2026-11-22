<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { Mail, Send } from '@lucide/vue';
import { computed, onMounted, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { xsrfToken } from '@/lib/utils';

// Something shared, sent to someone by email from a mail server of the
// sender's -- their "Email (SMTP)" connections, and the project's when it is
// a project's (Support/Sharing/ShareByEmail). With one it is the one; with
// more they choose, and the last chosen is kept. A Drive file may go attached
// or by its link (`attachable`); the rest go by their link.
type Sender = { ref_id: string; name: string; from: string; project: boolean };
type Answer = {
    sent: string[];
    from: string;
    // A Drive file sent by its link: shared now, as it is
    shared?: { url: string; until: string | null; ended: boolean } | null;
};

const props = defineProps<{
    senders: { url: string };
    send: { url: string };
    // A Drive file: attached, or by its link (shared for `lasts` if it isn't)
    attachable?: boolean;
    lasts?: string;
    // Its link already works: nothing is shared by sending it
    linked?: boolean;
    // The data-test names' start: `${test}-email`, `-email-to`, `-email-send`…
    test: string;
}>();
const emit = defineEmits<{ sent: [answer: Answer] }>();

const KEPT = 'zyrenn:share-email-from';

const loaded = ref(false);
const list = ref<Sender[]>([]);
const addUrl = ref('');
const canAttach = ref(true);
const mostAttachedMb = ref(15);

const from = ref('');
const to = ref('');
const subject = ref('');
// What it is headed when the subject is left empty, said by the server
const usualSubject = ref('');
const message = ref('');
const how = ref<'attach' | 'link'>('attach');
const busy = ref(false);
const problem = ref('');

const only = computed(() => (list.value.length === 1 ? list.value[0] : null));
const label = (one: Sender) =>
    one.name === one.from || !one.from ? one.name : `${one.name} · ${one.from}`;

onMounted(async () => {
    try {
        const answer = await fetch(props.senders.url, {
            headers: { Accept: 'application/json' },
        });

        if (!answer.ok) {
            throw new Error();
        }

        const got = await answer.json();
        list.value = got.senders;
        addUrl.value = got.add_url;
        usualSubject.value = got.subject ?? '';
        canAttach.value = got.attach ?? true;
        mostAttachedMb.value = got.most_attached_mb ?? 15;
        how.value = props.attachable && canAttach.value ? 'attach' : 'link';

        const kept = localStorage.getItem(KEPT);
        from.value =
            list.value.find((one) => one.ref_id === kept)?.ref_id ??
            list.value[0]?.ref_id ??
            '';
    } catch {
        list.value = [];
    } finally {
        loaded.value = true;
    }
});

async function go() {
    problem.value = '';
    busy.value = true;

    try {
        const answer = await fetch(props.send.url, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({
                from: from.value || null,
                to: to.value,
                subject: subject.value.trim() || null,
                message: message.value || null,
                ...(props.attachable
                    ? { how: how.value, for: props.lasts }
                    : {}),
            }),
        });
        const got = await answer.json().catch(() => ({}));

        if (!answer.ok) {
            const first = Object.values(
                (got.errors ?? {}) as Record<string, string[]>,
            )[0]?.[0];
            problem.value =
                first ??
                (answer.status === 429
                    ? 'That’s a lot of email at once. Wait a minute and try again.'
                    : 'It could not be sent. Try again.');

            return;
        }

        localStorage.setItem(KEPT, got.from);
        toast.success(`Sent to ${(got.sent as string[]).join(', ')}`);
        to.value = '';
        subject.value = '';
        message.value = '';
        emit('sent', got as Answer);
    } catch {
        problem.value = 'It could not be sent. Try again.';
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <div
        v-if="loaded"
        class="grid gap-2 border-t pt-3"
        :data-test="`${test}-email`"
    >
        <p class="flex items-center gap-1.5 text-sm font-medium">
            <Mail class="size-4" /> Send by email
        </p>

        <p
            v-if="list.length === 0"
            class="text-muted-foreground text-xs"
            :data-test="`${test}-email-none`"
        >
            To send it by email,
            <Link :href="addUrl" class="text-foreground underline"
                >add an “Email (SMTP)” connection</Link
            >.
        </p>

        <form v-else class="grid gap-2" @submit.prevent="go">
            <p
                v-if="only"
                class="text-muted-foreground truncate text-xs"
                :data-test="`${test}-email-from`"
            >
                From {{ label(only) }}
            </p>
            <Select v-else v-model="from">
                <SelectTrigger
                    size="sm"
                    class="w-full text-xs"
                    aria-label="Send from"
                    :data-test="`${test}-email-from`"
                >
                    <SelectValue placeholder="Send from" />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in list"
                        :key="one.ref_id"
                        :value="one.ref_id"
                        class="text-xs"
                        >{{ label(one)
                        }}{{ one.project ? ' (project)' : '' }}</SelectItem
                    >
                </SelectContent>
            </Select>

            <Input
                v-model="to"
                type="text"
                inputmode="email"
                autocomplete="email"
                placeholder="To: ada@example.com, bo@example.com"
                aria-label="Send to"
                class="h-8 text-sm"
                :data-test="`${test}-email-to`"
            />

            <Input
                v-model="subject"
                type="text"
                maxlength="200"
                :placeholder="
                    usualSubject ? `Subject: ${usualSubject}` : 'Subject'
                "
                aria-label="Subject"
                class="h-8 text-sm"
                :data-test="`${test}-email-subject`"
            />

            <div
                v-if="attachable"
                class="flex gap-1 text-xs"
                role="radiogroup"
                aria-label="Send it"
            >
                <Button
                    type="button"
                    size="sm"
                    :variant="how === 'attach' ? 'secondary' : 'ghost'"
                    :disabled="!canAttach"
                    role="radio"
                    :aria-checked="how === 'attach'"
                    :title="
                        canAttach
                            ? undefined
                            : `Larger than ${mostAttachedMb} MB: send its link`
                    "
                    :data-test="`${test}-email-attach`"
                    @click="how = 'attach'"
                    >The file attached</Button
                >
                <Button
                    type="button"
                    size="sm"
                    :variant="how === 'link' ? 'secondary' : 'ghost'"
                    role="radio"
                    :aria-checked="how === 'link'"
                    :data-test="`${test}-email-link`"
                    @click="how = 'link'"
                    >Its link</Button
                >
            </div>

            <textarea
                v-model="message"
                rows="2"
                placeholder="A message (if you like)"
                aria-label="A message"
                class="border-input placeholder:text-muted-foreground min-h-14 rounded-md border bg-transparent px-3 py-1.5 text-sm"
                :data-test="`${test}-email-message`"
            />

            <p
                v-if="problem"
                class="text-destructive text-xs"
                :data-test="`${test}-email-problem`"
            >
                {{ problem }}
            </p>

            <div class="flex items-center gap-2">
                <p
                    v-if="attachable && how === 'link' && !linked"
                    class="text-muted-foreground flex-1 text-xs"
                >
                    Not shared yet? Sending shares its link for the time chosen
                    above.
                </p>
                <Button
                    type="submit"
                    size="sm"
                    class="ml-auto"
                    :disabled="busy || !to.trim() || (!only && !from)"
                    :data-test="`${test}-email-send`"
                >
                    <Send /> {{ busy ? 'Sending…' : 'Send' }}
                </Button>
            </div>
        </form>
    </div>
</template>

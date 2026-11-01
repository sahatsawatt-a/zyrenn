import { usePage } from '@inertiajs/vue3';
import type { JSONContent } from '@tiptap/vue-3';
import { ref, watch } from 'vue';
import type { Ref } from 'vue';
import { ask } from '@/features/browser/http';
import type { Ticket } from '@/features/tickets/tickets';
import { activity as activityRoute } from '@/routes/projects/tickets';

// What has happened to a ticket, read when it opens and again whenever it
// changes: its activity, the requests it answers, its discussion's size and
// latest word, and its description drawn as a document.

export type TicketLine = {
    kind: string;
    who: string | null;
    text: string;
    at: string | null;
};

export type TicketRequest = { code: string; said: string; url: string };

export type TicketLatest = TicketLine & { doc: JSONContent | null };

export function useTicketActivity(open: Ref<boolean>, ticket: () => Ticket) {
    const page = usePage();
    const lines = ref<TicketLine[]>([]);
    const requests = ref<TicketRequest[]>([]);
    const messages = ref(0);
    // The latest thing said in its discussion, where updates on it go
    const latest = ref<TicketLatest | null>(null);
    const doc = ref<Record<string, unknown> | null>(null);
    // The editor takes what it shows once: a new description is a new editor
    const docs = ref(0);

    const readMore = async () => {
        const more = await ask<{
            activity: TicketLine[];
            requests: TicketRequest[];
            messages: number;
            latest: TicketLatest | null;
            doc: Record<string, unknown>;
        }>(activityRoute([page.props.project!.ref_id, ticket().ref_id])).catch(
            () => null,
        );

        if (more) {
            lines.value = more.activity;
            requests.value = more.requests;
            messages.value = more.messages;
            latest.value = more.latest;
            doc.value = more.doc;
            docs.value++;
        }
    };

    watch(
        () => [open.value, ticket().ref_id, ticket().updated_at],
        () => {
            if (open.value) {
                void readMore();
            }
        },
        { immediate: true },
    );

    // Another ticket's description is not this one's
    watch(
        () => ticket().ref_id,
        () => (doc.value = null),
    );

    return { lines, requests, messages, latest, doc, docs };
}

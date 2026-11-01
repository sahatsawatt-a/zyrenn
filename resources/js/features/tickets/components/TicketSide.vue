<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { MessagesSquare } from '@lucide/vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import { Button } from '@/components/ui/button';
import UpdateCard from '@/features/chat/components/UpdateCard.vue';
import type {
    TicketLatest,
    TicketRequest,
} from '@/features/tickets/composables/useTicketActivity';
import { NOBODY } from '@/features/tickets/composables/useTicketFacts';
import type { TicketFact } from '@/features/tickets/composables/useTicketFacts';
import type { SaveTicket } from '@/features/tickets/composables/useTicketSave';
import { PRIORITIES, STATUSES } from '@/features/tickets/tickets';
import type { Ticket } from '@/features/tickets/tickets';
import { formatRelativeTime } from '@/lib/utils';
import { show as showChat } from '@/routes/chats';
import TicketCheckCard from './TicketCheckCard.vue';
import TicketCodeField from './TicketCodeField.vue';
import TicketPick from './TicketPick.vue';

// Beside an open ticket, on a wide screen: its facts, each changed in one
// click; the code it was found and fixed in; when it was filed and where it
// was asked for; its browser check; and its discussion, with the latest
// word said there.

defineProps<{
    ticket: Ticket;
    units: string[];
    assignees: { value: string; label: string }[];
    canChange: boolean;
    saving: boolean;
    errors: Record<string, string>;
    requests: TicketRequest[];
    messages: number;
    latest: TicketLatest | null;
    hasCheck: boolean;
}>();

const emit = defineEmits<{
    set: [fact: TicketFact, value: string];
    save: Parameters<SaveTicket>;
    discuss: [];
}>();
</script>

<template>
    <aside
        class="bg-muted/30 space-y-5 border-l px-5 py-5"
        data-test="ticket-side"
    >
        <dl class="grid gap-3 text-sm">
            <div class="ticket-field">
                <dt>Status</dt>
                <dd>
                    <TicketPick
                        :model-value="ticket.status"
                        :options="STATUSES"
                        label="Status"
                        :disabled="!canChange"
                        data-test="ticket-status"
                        @update:model-value="emit('set', 'status', $event)"
                    />
                </dd>
            </div>
            <div class="ticket-field">
                <dt>Priority</dt>
                <dd>
                    <TicketPick
                        :model-value="ticket.priority"
                        :options="PRIORITIES"
                        label="Priority"
                        :disabled="!canChange"
                        data-test="ticket-priority"
                        @update:model-value="emit('set', 'priority', $event)"
                    />
                </dd>
            </div>
            <div class="ticket-field">
                <dt>Given to</dt>
                <dd>
                    <TicketPick
                        :model-value="String(ticket.assigned_to?.id ?? NOBODY)"
                        :options="assignees"
                        label="Given to"
                        :disabled="!canChange"
                        data-test="ticket-assignee"
                        @update:model-value="emit('set', 'owner', $event)"
                    />
                </dd>
            </div>
            <div class="ticket-field">
                <dt>Part</dt>
                <dd>
                    <PickOrAdd
                        :model-value="ticket.unit"
                        :options="units"
                        label="Part"
                        placeholder="Which part it is about"
                        add-label="New part"
                        :max-length="64"
                        clearable
                        :disabled="!canChange"
                        data-test="ticket-unit"
                        @update:model-value="emit('set', 'part', $event)"
                    />
                </dd>
            </div>
            <TicketCodeField
                :ticket="ticket"
                :can-change="canChange"
                :saving="saving"
                :errors="errors"
                @save="(changes, done) => emit('save', changes, 'Saved', done)"
            />
            <div class="ticket-field">
                <dt>Filed</dt>
                <dd class="text-muted-foreground">
                    {{ formatRelativeTime(ticket.created_at) }}
                    <template v-if="ticket.created_by"
                        >by {{ ticket.created_by.name }}</template
                    >
                </dd>
            </div>
            <div v-if="ticket.asked_in || requests.length" class="ticket-field">
                <dt>Asked in</dt>
                <dd class="grid gap-1">
                    <Link
                        v-if="ticket.asked_in"
                        :href="showChat(ticket.asked_in.ref_id)"
                        class="text-primary truncate hover:underline"
                        data-test="ticket-asked-in"
                        >{{ ticket.asked_in.title }}</Link
                    >
                    <Link
                        v-for="one in requests"
                        :key="one.code"
                        :href="one.url"
                        class="min-w-0 truncate"
                        :title="one.said"
                    >
                        <span class="text-primary font-medium">{{
                            one.code
                        }}</span>
                        <span class="text-muted-foreground">
                            · “{{ one.said }}”</span
                        >
                    </Link>
                </dd>
            </div>
        </dl>

        <section v-if="hasCheck || ticket.check?.gone">
            <h3 class="ticket-h">Browser check</h3>
            <TicketCheckCard :ticket="ticket" :can-change="canChange" named />
        </section>

        <Button
            variant="outline"
            class="w-full"
            data-test="ticket-discuss"
            @click="emit('discuss')"
        >
            <MessagesSquare />
            {{ ticket.chat ? 'Open chat' : 'Discuss' }}
            <span v-if="messages" class="text-muted-foreground"
                >· {{ messages }}
                {{ messages === 1 ? 'message' : 'messages' }}</span
            >
        </Button>
        <!-- Where it has got to, said in its discussion -->
        <UpdateCard
            v-if="latest"
            :who="latest.who ?? 'Someone'"
            :at="latest.at"
            :doc="latest.doc"
            :text="latest.text.replace(`${latest.who}: `, '')"
            compact
            class="-mt-2"
            data-test="ticket-latest"
        />
    </aside>
</template>

<style scoped>
.ticket-field {
    display: grid;
    gap: 0.25rem;
}

.ticket-field dt {
    color: var(--muted-foreground);
    font-size: 0.75rem;
    font-weight: 500;
}
</style>

<script setup lang="ts">
import SearchField from '@/components/common/SearchField.vue';
import { Head, router, setLayoutProps, usePage } from '@inertiajs/vue3';
import {
    Columns3,
    Download,
    List,
    Plus,
    Search,
    Ticket as TicketIcon,
} from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import { computed, onMounted, ref, watch, watchEffect } from 'vue';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import MediaViewer from '@/components/media/MediaViewer.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import TicketBoard from '@/features/tickets/components/TicketBoard.vue';
import TicketDialog from '@/features/tickets/components/TicketDialog.vue';
import TicketList from '@/features/tickets/components/TicketList.vue';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import TicketReasonDialog from '@/features/tickets/components/TicketReasonDialog.vue';
import TicketView from '@/features/tickets/components/TicketView.vue';
import Tip from '@/components/common/Tip.vue';
import { ticketsCsv } from '@/features/tickets/lib/export';
import { ORDERS, hasIt, inOrder } from '@/features/tickets/lib/listing';
import { downloadCsv } from '@/lib/csv';
import type { TicketOrder, Who } from '@/features/tickets/lib/listing';
import { REASONS, TYPES, UNITS } from '@/features/tickets/tickets';
import type {
    Ticket,
    TicketDraft,
    TicketPerson,
    TicketStatus,
    TicketSuite,
    TicketType,
} from '@/features/tickets/tickets';
import { canChange } from '@/lib/projects';
import { chat, destroy, store, update } from '@/routes/projects/tickets';
import { index as projectTickets } from '@/routes/projects/tickets';

const props = defineProps<{
    tickets: Ticket[];
    // Everyone in the project: who a ticket can be given to
    people: TicketPerson[];
    // The project's browser checks, for a bug to name the one that makes it happen
    suites: TicketSuite[];
}>();

const page = usePage();
const project = computed(() => page.props.project!);

// Others, MCP and browser checks file and move tickets too: the list follows
useSpaceChanges(['tickets'], ['tickets']);

// Its name in the bar at the top, as every page has
watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            {
                title: 'Tickets',
                href: projectTickets(project.value.ref_id).url,
            },
        ],
    }),
);
const changes = computed(() => canChange());

// ------------------------------------------------------------------ Looking
// A list or a board: how a person likes to read them, so it is remembered
const view = useLocalStorage<'list' | 'board'>('tickets.view', 'list');

const kind = ref<'all' | TicketType>('all');
const unit = ref('');
const search = ref('');
// Who has them, and the order they come in: that order is how a person likes it, so kept
const who = ref<Who>('anyone');
const order = useLocalStorage<TicketOrder>('tickets.order', 'newest');
const me = computed<number | null>(() => page.props.auth.user?.id ?? null);

const kinds = computed(() => {
    const left = (type?: TicketType) =>
        props.tickets.filter(
            (ticket) =>
                (!type || ticket.type === type) && ticket.closed_at === null,
        ).length;

    const of = (type: TicketType, label: string) => ({
        value: type,
        label,
        count: left(type),
        icon: TYPES[type].icon,
        tone: TYPES[type].tone,
        test: `tickets-${type}`,
    });

    return [
        {
            value: 'all' as const,
            label: 'All',
            count: left(),
            test: 'tickets-all',
        },
        of('bug', 'Bugs'),
        of('feature', 'Features'),
    ];
});

const VIEWS = [
    {
        value: 'list' as const,
        title: 'As a list',
        icon: List,
        test: 'tickets-as-list',
    },
    {
        value: 'board' as const,
        title: 'As a board',
        icon: Columns3,
        test: 'tickets-as-board',
    },
];

// The parts tickets here are about already
const unitsUsed = computed(() =>
    [
        ...new Set(props.tickets.map((ticket) => ticket.unit).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b)),
);

// "Every part" is a choice like the rest, under a name no part would have
const EVERY = '__every__';

const units = computed(() => [
    { value: EVERY, label: 'Every part' },
    ...unitsUsed.value.map((one) => ({ value: one, label: one })),
]);

// Offered once somebody has a ticket: before that, there is no one to pick
const anyAssigned = computed(() =>
    props.tickets.some((ticket) => ticket.assigned_to !== null),
);

const whoOptions = computed(() => [
    { value: 'anyone', label: 'Anyone has it' },
    { value: 'me', label: 'Mine' },
    { value: 'nobody', label: 'Nobody has it' },
    ...props.people
        .filter((person) => person.id !== me.value)
        .map((person) => ({
            value: `person:${person.id}`,
            label: person.name,
        })),
]);

const shown = computed(() => {
    const words = search.value.trim().toLowerCase();

    return inOrder(
        props.tickets.filter(
            (ticket) =>
                (kind.value === 'all' || ticket.type === kind.value) &&
                (!unit.value || ticket.unit === unit.value) &&
                hasIt(ticket, who.value, me.value) &&
                (!words ||
                    `#${ticket.number} ${ticket.title} ${ticket.body} ${ticket.unit}`
                        .toLowerCase()
                        .includes(words)),
        ),
        order.value,
    );
});

// The tickets shown, in the order shown, as a spreadsheet file
const download = () =>
    downloadCsv(
        `${project.value.name} tickets`,
        ticketsCsv(
            shown.value,
            (ticket) =>
                new URL(
                    projectTickets(project.value.ref_id, {
                        query: { ticket: ticket.number },
                    }).url,
                    window.location.origin,
                ).href,
        ),
    );

// A unit nobody uses any more is not a filter to be stuck on
watch(unitsUsed, (units) => {
    if (unit.value && !units.includes(unit.value)) {
        unit.value = '';
    }
});

// ------------------------------------------------------------------ The form
const editing = ref(false);
const openRef = ref<string | null>(null);
const errors = ref<Record<string, string>>({});
const busy = ref(false);

const openTicket = computed(
    () =>
        props.tickets.find((ticket) => ticket.ref_id === openRef.value) ?? null,
);

// The page's address names the ticket that is open, so it can be passed on
const address = (number: number | null) => {
    const url = new URL(window.location.href);

    if (number === null) {
        url.searchParams.delete('ticket');
    } else {
        url.searchParams.set('ticket', String(number));
    }

    window.history.replaceState(window.history.state, '', url);
};

const start = () => {
    openRef.value = null;
    errors.value = {};
    editing.value = true;
};

const show = (ticket: Ticket) => {
    openRef.value = ticket.ref_id;
    errors.value = {};
    editing.value = true;
    address(ticket.number);
};

watch(editing, (now) => {
    if (!now) {
        address(null);
    }
});

onMounted(() => {
    const asked = Number(
        new URL(window.location.href).searchParams.get('ticket'),
    );
    const ticket = props.tickets.find((one) => one.number === asked);

    if (ticket) {
        show(ticket);
    }
});

const sending = {
    preserveScroll: true,
    onStart: () => (busy.value = true),
    onFinish: () => (busy.value = false),
    onError: (problems: Record<string, string>) => (errors.value = problems),
};

const save = (draft: TicketDraft) => {
    const ticket = openTicket.value;

    if (ticket) {
        router.patch(update([project.value.ref_id, ticket.ref_id]).url, draft, {
            ...sending,
            onSuccess: () => (editing.value = false),
        });

        return;
    }

    // A new ticket is open: its status is not the form's to say
    const { status: _status, ...filed } = draft;

    router.post(store(project.value.ref_id).url, filed, {
        ...sending,
        onSuccess: () => (editing.value = false),
    });
};

// On hold or won't do is asked why first; the rest move as they are dropped
const moving = ref<{ ticket: Ticket; status: TicketStatus } | null>(null);
const asking = ref(false);
const reasonError = ref('');

const move = (ticket: Ticket, status: TicketStatus, reason?: string) =>
    router.patch(
        update([project.value.ref_id, ticket.ref_id]).url,
        reason === undefined ? { status } : { status, reason },
        {
            preserveScroll: true,
            onStart: () => (busy.value = true),
            onFinish: () => (busy.value = false),
            onSuccess: () => (asking.value = false),
            onError: (problems) =>
                (reasonError.value = problems.reason ?? problems.status ?? ''),
        },
    );

const setStatus = (ticket: Ticket, status: TicketStatus) => {
    if (!REASONS[status]) {
        move(ticket, status);

        return;
    }

    moving.value = { ticket, status };
    reasonError.value = '';
    asking.value = true;
};

const discuss = () => {
    const ticket = openTicket.value;

    if (ticket) {
        router.post(chat([project.value.ref_id, ticket.ref_id]).url);
    }
};

// ------------------------------------------------------------------ Deleting
const deleting = ref(false);

const remove = () => {
    const ticket = openTicket.value;

    if (!ticket) {
        return;
    }

    router.delete(destroy([project.value.ref_id, ticket.ref_id]).url, {
        ...sending,
        onSuccess: () => {
            deleting.value = false;
            editing.value = false;
        },
    });
};
</script>

<template>
    <Head :title="`Tickets · ${project.name}`" />

    <div class="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
        <PageHeader
            :icon="TicketIcon"
            title="Tickets"
            :description="`What ${project.name} has been asked to fix, or to add.`"
        >
            <Button v-if="changes" data-test="new-ticket" @click="start">
                <Plus /> New ticket
            </Button>
        </PageHeader>

        <template v-if="tickets.length">
            <div class="flex flex-wrap items-center gap-2">
                <SegmentTabs v-model="kind" :options="kinds" />

                <TicketPick
                    v-if="unitsUsed.length > 1"
                    :model-value="unit || EVERY"
                    :options="units"
                    label="Part"
                    class="w-auto max-w-40"
                    data-test="tickets-unit"
                    @update:model-value="unit = $event === EVERY ? '' : $event"
                />

                <TicketPick
                    v-if="anyAssigned"
                    :model-value="who"
                    :options="whoOptions"
                    label="Who has it"
                    class="w-auto max-w-44"
                    data-test="tickets-who"
                    @update:model-value="who = $event as Who"
                />

                <TicketPick
                    :model-value="order"
                    :options="ORDERS"
                    label="Order"
                    class="w-auto max-w-52"
                    data-test="tickets-order"
                    @update:model-value="order = $event as TicketOrder"
                />

                <SearchField
                    v-model="search"
                    class="min-w-32 flex-1"
                    placeholder="Search tickets"
                    data-test="tickets-search"
                />

                <SegmentTabs v-model="view" :options="VIEWS" label="View" />

                <Tip text="Download the tickets shown (.csv)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="!shown.length"
                        aria-label="Download the tickets shown"
                        data-test="tickets-download"
                        @click="download"
                    >
                        <Download />
                    </Button>
                </Tip>
            </div>

            <p
                v-if="!shown.length"
                class="text-muted-foreground py-10 text-center text-sm"
            >
                No ticket matches that.
            </p>
            <TicketBoard
                v-else-if="view === 'board'"
                :tickets="shown"
                :can-change="changes"
                @open="show"
                @status="setStatus"
            />
            <TicketList
                v-else
                :tickets="shown"
                :can-change="changes"
                @open="show"
                @status="setStatus"
            />
        </template>

        <EmptyState v-else :icon="TicketIcon" title="No tickets yet">
            <p class="text-muted-foreground text-sm">
                A bug to fix or a feature to add: file it here, and follow it
                until it is done.
            </p>
        </EmptyState>

        <!-- A ticket filed is read and changed in place; a new one is a form -->
        <TicketView
            v-if="openTicket"
            v-model:open="editing"
            :ticket="openTicket"
            :people="people"
            :units="[...new Set([...unitsUsed, ...UNITS])]"
            :suites="suites"
            :can-change="changes"
            @remove="deleting = true"
            @discuss="discuss"
        />
        <TicketDialog
            v-else
            v-model:open="editing"
            :ticket="openTicket"
            :type="kind === 'all' ? 'bug' : kind"
            :people="people"
            :units="[...new Set([...unitsUsed, ...UNITS])]"
            :suites="suites"
            :can-change="changes"
            :errors="errors"
            :busy="busy"
            @save="save"
            @remove="deleting = true"
            @discuss="discuss"
        />

        <TicketReasonDialog
            v-model:open="asking"
            :ticket="moving?.ticket ?? null"
            :status="moving?.status ?? 'on_hold'"
            :error="reasonError"
            :busy="busy"
            @confirm="moving && move(moving.ticket, moving.status, $event)"
        />

        <DeleteDialog
            v-if="openTicket"
            v-model:open="deleting"
            :name="`#${openTicket.number} ${openTicket.title}`"
            description="The ticket is deleted for everyone in the project. A chat it was discussed in stays."
            :busy="busy"
            @confirm="remove"
        />

        <MediaViewer />
    </div>
</template>

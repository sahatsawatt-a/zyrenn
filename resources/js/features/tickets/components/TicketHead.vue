<script setup lang="ts">
import {
    ArrowLeftRight,
    ChevronsUp,
    Ellipsis,
    Link2,
    Trash2,
    X,
} from '@lucide/vue';
import { computed, nextTick, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getInitials } from '@/composables/useInitials';
import type { TicketFact } from '@/features/tickets/composables/useTicketFacts';
import type { SaveTicket } from '@/features/tickets/composables/useTicketSave';
import {
    PRIORITIES,
    STATUSES,
    TYPES,
    statusOf,
} from '@/features/tickets/tickets';
import type { Ticket } from '@/features/tickets/tickets';

// The top of an open ticket: what it is, its title (changed where it is
// written), what more can be done with it, and where it stands -- each fact
// a chip, one click to change. On a phone a chip opens a sheet of choices.

const props = defineProps<{
    ticket: Ticket;
    canChange: boolean;
    phone: boolean;
}>();

const emit = defineEmits<{
    save: Parameters<SaveTicket>;
    set: [fact: TicketFact, value: string];
    sheet: [fact: TicketFact];
    remove: [];
    close: [];
}>();

const kind = computed(() => TYPES[props.ticket.type]);
const status = computed(() => statusOf(props.ticket.status));

// ------------------------------------------------------------------- Title
const editingTitle = ref(false);
const title = ref('');
const titleInput = ref<HTMLInputElement | null>(null);

const editTitle = async () => {
    if (!props.canChange) {
        return;
    }

    title.value = props.ticket.title;
    editingTitle.value = true;
    await nextTick();
    titleInput.value?.focus();
    titleInput.value?.select();
};

const keepTitle = () => {
    const now = title.value.trim();
    editingTitle.value = false;

    if (now && now !== props.ticket.title) {
        emit('save', { title: now }, 'Title changed');
    }
};

// A fresh title each time it opens on another ticket
watch(
    () => props.ticket.ref_id,
    () => (editingTitle.value = false),
);

// ------------------------------------------------------------------- Other
const turn = () => {
    const to = props.ticket.type === 'bug' ? 'feature' : 'bug';

    emit('save', { type: to }, `Now a ${TYPES[to].label.toLowerCase()}`);
};

const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('ticket', String(props.ticket.number));

    try {
        await navigator.clipboard.writeText(url.toString());
        toast.success('Link copied');
    } catch {
        toast.error('The link could not be copied.');
    }
};
</script>

<template>
    <div class="flex items-start gap-2.5">
        <component
            :is="kind.icon"
            class="mt-1 size-5 shrink-0"
            :class="kind.tone"
            :aria-label="kind.label"
        />
        <input
            v-if="editingTitle"
            ref="titleInput"
            v-model="title"
            maxlength="200"
            aria-label="Title"
            class="border-input bg-background min-w-0 flex-1 rounded-md border px-2 py-1 text-lg font-semibold"
            data-test="ticket-title-input"
            @keydown.enter.prevent="keepTitle"
            @keydown.esc.stop.prevent="editingTitle = false"
            @blur="keepTitle"
        />
        <DialogTitle
            v-else
            as="h2"
            class="min-w-0 flex-1 text-lg leading-snug font-semibold break-words"
            :class="{
                'hover:bg-muted/60 -mx-1 cursor-text rounded px-1': canChange,
            }"
            :tabindex="canChange ? 0 : -1"
            data-test="ticket-title"
            @click="editTitle"
            @keydown.enter.prevent="editTitle"
        >
            <span class="text-muted-foreground font-normal tabular-nums"
                >#{{ ticket.number }}</span
            >
            {{ ticket.title }}
        </DialogTitle>
        <DialogDescription class="sr-only">
            A {{ kind.label.toLowerCase() }}, {{ status.label }}
        </DialogDescription>

        <Tip text="More">
            <span class="inline-flex">
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="More"
                            data-test="ticket-more"
                        >
                            <Ellipsis />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem
                            v-if="canChange"
                            data-test="ticket-turn"
                            @select="turn"
                        >
                            <ArrowLeftRight />
                            Turn into a
                            {{ ticket.type === 'bug' ? 'feature' : 'bug' }}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            data-test="ticket-copy-link"
                            @select="copyLink"
                        >
                            <Link2 /> Copy link
                        </DropdownMenuItem>
                        <template v-if="canChange">
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant="destructive"
                                data-test="ticket-delete"
                                @select="emit('remove')"
                            >
                                <Trash2 /> Delete ticket…
                            </DropdownMenuItem>
                        </template>
                    </DropdownMenuContent>
                </DropdownMenu>
            </span>
        </Tip>
        <Tip text="Close">
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close"
                data-test="ticket-close"
                @click="emit('close')"
            >
                <X />
            </Button>
        </Tip>
    </div>

    <!-- Where it stands: one click to change each -->
    <div class="mt-2 flex flex-wrap items-center gap-1.5 pl-7.5">
        <template v-if="phone">
            <button
                type="button"
                class="ticket-chip"
                :disabled="!canChange"
                data-test="ticket-status-chip"
                @click="emit('sheet', 'status')"
            >
                <component
                    :is="status.icon"
                    class="size-3.5"
                    :class="status.tone"
                />
                {{ status.label }}
            </button>
        </template>
        <span v-else class="inline-flex">
            <DropdownMenu>
                <DropdownMenuTrigger as-child :disabled="!canChange">
                    <button
                        type="button"
                        class="ticket-chip"
                        data-test="ticket-status-chip"
                    >
                        <component
                            :is="status.icon"
                            class="size-3.5"
                            :class="status.tone"
                        />
                        {{ status.label }}
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem
                        v-for="one in STATUSES"
                        :key="one.value"
                        :data-status="one.value"
                        @select="emit('set', 'status', one.value)"
                    >
                        <component :is="one.icon" :class="one.tone" />
                        {{ one.label }}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </span>
        <button
            type="button"
            class="ticket-chip"
            :class="{
                'text-rose-600 dark:text-rose-400': ticket.priority === 'high',
            }"
            :disabled="!canChange"
            data-test="ticket-priority-chip"
            @click="phone ? emit('sheet', 'priority') : undefined"
        >
            <ChevronsUp v-if="ticket.priority === 'high'" class="size-3.5" />
            {{ PRIORITIES.find((one) => one.value === ticket.priority)?.label }}
        </button>
        <button
            v-if="ticket.unit || phone"
            type="button"
            class="ticket-chip"
            :disabled="!canChange"
            data-test="ticket-part-chip"
            @click="phone ? emit('sheet', 'part') : undefined"
        >
            {{ ticket.unit || 'No part' }}
        </button>
        <button
            v-if="phone"
            type="button"
            class="ticket-chip"
            :disabled="!canChange"
            data-test="ticket-owner-chip"
            @click="emit('sheet', 'owner')"
        >
            <span
                v-if="ticket.assigned_to"
                class="bg-primary/15 text-primary grid size-4 place-items-center rounded-full text-[8px] font-bold"
                >{{ getInitials(ticket.assigned_to.name) }}</span
            >
            {{ ticket.assigned_to?.name ?? 'Nobody yet' }}
        </button>
    </div>
</template>

<style scoped>
.ticket-chip {
    display: inline-flex;
    height: 1.625rem;
    align-items: center;
    gap: 0.375rem;
    padding: 0 0.625rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--background);
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
}

.ticket-chip:hover:not(:disabled) {
    background: var(--muted);
}

.ticket-chip:disabled {
    cursor: default;
}
</style>

<script setup lang="ts">
import { getInitials } from '@/composables/useInitials';
import type { TicketLine } from '@/features/tickets/composables/useTicketActivity';
import { formatRelativeTime } from '@/lib/utils';

// What has happened to a ticket, a line each: who, what and how long ago.
defineProps<{ lines: TicketLine[] }>();
</script>

<template>
    <section data-test="ticket-activity">
        <h3 class="ticket-h">Activity</h3>
        <ul class="space-y-2.5">
            <li
                v-for="(line, at) in lines"
                :key="at"
                class="flex items-start gap-2.5 text-sm"
            >
                <span
                    class="bg-muted text-muted-foreground mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold"
                    >{{ line.who ? getInitials(line.who) : '·' }}</span
                >
                <span class="min-w-0 break-words">
                    {{ line.text }}
                    <span v-if="line.at" class="text-muted-foreground text-xs"
                        >· {{ formatRelativeTime(line.at) }}</span
                    >
                </span>
            </li>
        </ul>
    </section>
</template>

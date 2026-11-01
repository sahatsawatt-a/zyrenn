<script setup lang="ts">
import { MessagesSquare, Play } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed, ref } from 'vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useTicketActivity } from '@/features/tickets/composables/useTicketActivity';
import { useTicketFacts } from '@/features/tickets/composables/useTicketFacts';
import type { TicketFact } from '@/features/tickets/composables/useTicketFacts';
import { useTicketMedia } from '@/features/tickets/composables/useTicketMedia';
import { useTicketSave } from '@/features/tickets/composables/useTicketSave';
import type {
    Ticket,
    TicketPerson,
    TicketSuite,
} from '@/features/tickets/tickets';
import TicketActivity from './TicketActivity.vue';
import TicketCheckCard from './TicketCheckCard.vue';
import TicketCodeField from './TicketCodeField.vue';
import TicketDescription from './TicketDescription.vue';
import TicketFactSheet from './TicketFactSheet.vue';
import TicketGallery from './TicketGallery.vue';
import TicketHead from './TicketHead.vue';
import TicketReasonAsk from './TicketReasonAsk.vue';
import TicketSide from './TicketSide.vue';
import TicketSteps from './TicketSteps.vue';

// A ticket, to read first and change in place: what it is and where it
// stands at the top; what goes wrong (or what is needed), how to make it
// happen again, its pictures and what has happened to it; and beside them
// the facts that change in one click and keep themselves, its browser check
// and its chat. Nothing waits for a Save. On a phone, one column: the facts
// as chips that open a sheet, and Discuss and Run along the foot.
const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    ticket: Ticket;
    people: TicketPerson[];
    units: string[];
    suites: TicketSuite[];
    canChange: boolean;
}>();

const emit = defineEmits<{ remove: []; discuss: [] }>();

const phone = useMediaQuery('(max-width: 640px)');

const { errors, saving, save } = useTicketSave(() => props.ticket);
const { asking, asks, assignees, set, setStatus, keepReason } = useTicketFacts(
    props,
    save,
);
const { picking, pickKind, pick, showMedia, addMedia, takeOff } =
    useTicketMedia(props, save);
const { lines, requests, messages, latest, doc, docs } = useTicketActivity(
    open,
    () => props.ticket,
);

// On a phone the facts open a sheet of their choices
const sheet = ref<TicketFact | null>(null);

const phoneCheck = ref<InstanceType<typeof TicketCheckCard> | null>(null);
const hasCheck = computed(
    () => !!props.ticket.check && !props.ticket.check.gone,
);
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:rounded-none max-sm:border-0 sm:max-w-[960px]"
            :show-close-button="false"
            data-test="ticket-view"
            @open-auto-focus.prevent
        >
            <!-- ------------------------------------------------------ Head -->
            <header class="border-b px-5 pt-4 pb-3 sm:px-6">
                <TicketHead
                    :ticket="ticket"
                    :can-change="canChange"
                    :phone="phone"
                    @save="save"
                    @set="set"
                    @sheet="sheet = $event"
                    @remove="emit('remove')"
                    @close="open = false"
                />
                <!-- What it waits on, or why not: asked in place -->
                <TicketReasonAsk
                    :key="asks"
                    :ticket="ticket"
                    :asking="asking"
                    :can-change="canChange"
                    :saving="saving"
                    :error="errors.reason"
                    @keep="keepReason"
                    @cancel="asking = null"
                    @change="setStatus(ticket.status)"
                />
            </header>

            <!-- ------------------------------------------------------ Body -->
            <div
                class="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_280px]"
            >
                <div class="ticket-main space-y-6 px-5 py-5 sm:px-6">
                    <TicketDescription
                        :ticket="ticket"
                        :can-change="canChange"
                        :saving="saving"
                        :doc="doc"
                        :docs="docs"
                        @save="save"
                    />
                    <TicketSteps
                        v-if="ticket.type === 'bug'"
                        :ticket="ticket"
                        :suites="suites"
                        :can-change="canChange"
                        :saving="saving"
                        :errors="errors"
                        @save="save"
                    />
                    <TicketGallery
                        :ticket="ticket"
                        :can-change="canChange"
                        @show="showMedia"
                        @take-off="takeOff"
                        @add="pick"
                    />

                    <!-- On a phone the check is in the page -->
                    <section v-if="phone && hasCheck">
                        <h3 class="ticket-h">Browser check</h3>
                        <TicketCheckCard
                            ref="phoneCheck"
                            :ticket="ticket"
                            :can-change="canChange"
                            named
                        />
                    </section>

                    <!-- On a phone, with no side for it: the code it was found and fixed in -->
                    <dl v-if="phone" class="text-sm">
                        <TicketCodeField
                            :ticket="ticket"
                            :can-change="canChange"
                            :saving="saving"
                            :errors="errors"
                            @save="
                                (changes, done) => save(changes, 'Saved', done)
                            "
                        />
                    </dl>

                    <TicketActivity :lines="lines" />
                </div>

                <!-- ------------------------------------------------- Side -->
                <TicketSide
                    v-if="!phone"
                    :ticket="ticket"
                    :units="units"
                    :assignees="assignees"
                    :can-change="canChange"
                    :saving="saving"
                    :errors="errors"
                    :requests="requests"
                    :messages="messages"
                    :latest="latest"
                    :has-check="hasCheck"
                    @set="set"
                    @save="save"
                    @discuss="emit('discuss')"
                />
            </div>

            <!-- On a phone, what one does most, along the foot -->
            <footer
                v-if="phone"
                class="flex gap-2 border-t px-4 py-3"
                data-test="ticket-foot"
            >
                <Button
                    variant="outline"
                    class="flex-1"
                    data-test="ticket-discuss"
                    @click="emit('discuss')"
                >
                    <MessagesSquare /> Discuss
                    <span v-if="messages" class="text-muted-foreground"
                        >· {{ messages }}</span
                    >
                </Button>
                <Button
                    v-if="hasCheck && canChange"
                    class="flex-1"
                    :disabled="phoneCheck?.going || phoneCheck?.starting"
                    data-test="ticket-run-foot"
                    @click="phoneCheck?.runIt()"
                >
                    <Play /> Run the check
                </Button>
            </footer>
        </DialogContent>
    </Dialog>

    <!-- A phone's facts: their choices, from the foot of the screen -->
    <TicketFactSheet
        v-model:fact="sheet"
        :ticket="ticket"
        :units="units"
        :assignees="assignees"
        @set="set"
    />

    <MediaPickerDialog
        v-model:open="picking"
        :kind="pickKind"
        destination="the ticket"
        @insert="addMedia"
    />
</template>

<style scoped>
/* A section's heading, and the Edit beside it: the same in every section,
   the side's too */
:deep(.ticket-h) {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.625rem;
    color: var(--muted-foreground);
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
}

:deep(.ticket-act) {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
    color: var(--primary);
    font-size: 0.75rem;
    font-weight: 500;
    letter-spacing: 0;
    text-transform: none;
}

:deep(.ticket-act:hover) {
    text-decoration: underline;
}
</style>

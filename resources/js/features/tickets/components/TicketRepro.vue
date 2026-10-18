<script setup lang="ts">
import { ChevronDown, Plus, X } from '@lucide/vue';
import { computed, nextTick, ref, watch } from 'vue';
import InputError from '@/components/common/InputError.vue';
import { Button } from '@/components/ui/button';
import Tip from '@/components/common/Tip.vue';
import { Label } from '@/components/ui/label';
import { saysRepro } from '@/features/tickets/tickets';
import type {
    Ticket,
    TicketDraft,
    TicketSuite,
} from '@/features/tickets/tickets';
import TicketCheckCard from './TicketCheckCard.vue';
import TicketPick from './TicketPick.vue';

// How to make a bug happen again -- folded away until somebody says: the
// steps, what should happen and what does, and one of the project's browser
// checks that does them. Run from here, the check says whether the bug still
// happens: a check passes once it is fixed. `inline`: open, with no fold, as
// the ticket's own page edits it in place.
const repro = defineModel<TicketDraft['repro']>('repro', { required: true });
const check = defineModel<TicketDraft['check']>('check', { required: true });

const props = defineProps<{
    // The ticket as filed; none while it is new
    ticket: Ticket | null;
    suites: TicketSuite[];
    canChange: boolean;
    errors: Record<string, string>;
    inline?: boolean;
}>();

const unfolded = ref(props.inline === true);

// Open from the start when there is something in it
watch(
    () => props.ticket?.ref_id,
    () =>
        (unfolded.value =
            props.inline ||
            saysRepro(props.ticket?.repro) ||
            !!props.ticket?.check),
    { immediate: true },
);

const said = computed(() => saysRepro(repro.value) || !!check.value);

// ------------------------------------------------------------------- Steps
const stepList = ref<HTMLOListElement | null>(null);

const addStep = async (after = repro.value.steps.length - 1) => {
    repro.value.steps.splice(after + 1, 0, '');
    await nextTick();
    stepList.value
        ?.querySelectorAll<HTMLInputElement>('input')
        [after + 1]?.focus();
};

const unfold = () => {
    unfolded.value = true;

    if (!repro.value.steps.length && props.canChange) {
        void addStep();
    }
};

// ------------------------------------------------------------------- Check
// "No check" is a choice like the rest, under a name no check would have
const NONE = '__none__';

const checkOptions = computed(() => [
    { value: NONE, label: 'No check' },
    ...props.suites.flatMap((suite) =>
        suite.checks.map((one) => ({
            value: `${suite.ref_id}/${one.id}`,
            label: `${suite.title} · ${one.title}`,
        })),
    ),
]);

const chosen = computed(() =>
    check.value ? `${check.value.suite}/${check.value.check}` : NONE,
);

const choose = (value: string) => {
    const [suite, one] = value.split('/');
    check.value = value === NONE ? null : { suite, check: one };
};

// The check as filed: only that one runs, so a change is saved first
const filed = computed(() =>
    props.ticket?.check && !props.ticket.check.gone ? props.ticket.check : null,
);

const unsaved = computed(
    () =>
        !!check.value &&
        (filed.value?.suite !== check.value.suite ||
            filed.value?.check !== check.value.check),
);
</script>

<template>
    <div class="grid gap-2" data-test="ticket-repro">
        <button
            v-if="!inline"
            type="button"
            class="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1.5 text-sm font-medium"
            :aria-expanded="unfolded"
            data-test="ticket-repro-toggle"
            @click="unfolded ? (unfolded = false) : unfold()"
        >
            <ChevronDown
                class="size-4 transition-transform"
                :class="{ '-rotate-90': !unfolded }"
            />
            How to make it happen again
            <span
                v-if="!unfolded && said"
                class="bg-muted rounded px-1.5 text-xs"
                >{{ repro.steps.filter((step) => step.trim()).length }} steps{{
                    check ? ' · a check' : ''
                }}</span
            >
            <span v-else-if="!unfolded" class="text-xs font-normal"
                >(optional)</span
            >
        </button>

        <div
            v-if="unfolded"
            class="space-y-4"
            :class="{ 'bg-muted/40 rounded-lg border p-3': !inline }"
        >
            <!-- The steps, numbered as they are said -->
            <div class="grid gap-2">
                <Label>Steps</Label>
                <ol ref="stepList" class="space-y-1.5">
                    <li
                        v-for="(_, at) in repro.steps"
                        :key="at"
                        class="flex items-center gap-2"
                    >
                        <span
                            class="text-muted-foreground w-5 shrink-0 text-right text-xs tabular-nums"
                            >{{ at + 1 }}.</span
                        >
                        <input
                            v-model="repro.steps[at]"
                            maxlength="500"
                            class="bg-background dark:bg-input/30 border-input h-8 min-w-0 flex-1 rounded-md border px-2.5 text-sm"
                            :placeholder="
                                at === 0 ? 'e.g. Open a board' : 'And then…'
                            "
                            :aria-label="`Step ${at + 1}`"
                            data-test="ticket-repro-step"
                            @keydown.enter.prevent="addStep(at)"
                        />
                        <Tip v-if="canChange" :text="`Take step ${at + 1} out`">
                            <button
                                type="button"
                                class="text-muted-foreground hover:text-foreground"
                                :aria-label="`Take step ${at + 1} out`"
                                @click="repro.steps.splice(at, 1)"
                            >
                                <X class="size-4" />
                            </button>
                        </Tip>
                    </li>
                </ol>
                <Button
                    v-if="canChange && repro.steps.length < 30"
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="w-fit"
                    data-test="ticket-repro-add"
                    @click="addStep()"
                >
                    <Plus /> Add a step
                </Button>
                <p
                    v-else-if="!repro.steps.length"
                    class="text-muted-foreground text-sm"
                >
                    None
                </p>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
                <div class="grid gap-2">
                    <Label for="ticket-expected">Should happen</Label>
                    <textarea
                        id="ticket-expected"
                        v-model="repro.expected"
                        rows="2"
                        maxlength="2000"
                        class="bg-background dark:bg-input/30 border-input w-full rounded-md border px-3 py-2 text-sm"
                        placeholder="e.g. The shape stays still"
                        data-test="ticket-repro-expected"
                    />
                </div>
                <div class="grid gap-2">
                    <Label for="ticket-happens">Happens instead</Label>
                    <textarea
                        id="ticket-happens"
                        v-model="repro.happens"
                        rows="2"
                        maxlength="2000"
                        class="bg-background dark:bg-input/30 border-input w-full rounded-md border px-3 py-2 text-sm"
                        placeholder="e.g. It shakes while resized"
                        data-test="ticket-repro-happens"
                    />
                </div>
            </div>
            <InputError :message="errors.repro" />

            <!-- A browser check that does it: run, it says if it still happens -->
            <div v-if="suites.length || check" class="grid gap-2">
                <Label for="ticket-check">Browser check</Label>
                <TicketPick
                    id="ticket-check"
                    :model-value="chosen"
                    :options="checkOptions"
                    label="Browser check"
                    :disabled="!canChange"
                    data-test="ticket-check"
                    @update:model-value="choose"
                />
                <p class="text-muted-foreground text-xs">
                    One that does these steps and passes once it is fixed.
                </p>
                <InputError :message="errors.check" />

                <TicketCheckCard
                    v-if="ticket && !unsaved && !inline"
                    :ticket="ticket"
                    :can-change="canChange"
                />
                <p
                    v-if="unsaved && ticket"
                    class="text-muted-foreground text-xs"
                >
                    Save to run it from here.
                </p>
            </div>
        </div>
    </div>
</template>

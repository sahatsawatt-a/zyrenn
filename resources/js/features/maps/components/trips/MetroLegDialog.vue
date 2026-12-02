<script setup lang="ts">
import { LoaderCircle, TramFront } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import MetroSteps from '@/features/maps/components/MetroSteps.vue';
import type { MetroLeg, MetroRoute } from '@/features/maps/lib/metro';
import { metroRoute } from '@/features/maps/lib/metro';
import { formatDuration } from '@/features/maps/lib/format';
import type { LegOverride } from '@/features/maps/lib/trip';

// A trip's leg by metro: the route worked out on our server -- the walk to a
// station, each ride, the changes, the exit -- and, for an editor, put in as
// the leg: Metro, its minutes, and the route as its note.

const props = defineProps<{
    from: { name: string; lat: number; lng: number };
    to: { name: string; lat: number; lng: number };
    editable: boolean;
    /** What the leg costs already, kept when the route is put in. */
    cost: number;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ use: [leg: LegOverride] }>();

const found = ref<MetroRoute | null>(null);
const loading = ref(false);
const fetchingCity = ref(false);
const error = ref('');
let pending: AbortController | null = null;

watch(
    open,
    async (now) => {
        pending?.abort();

        if (!now) {
            return;
        }

        found.value = null;
        error.value = '';
        loading.value = true;
        fetchingCity.value = false;
        pending = new AbortController();
        const signal = pending.signal;

        try {
            const answer = await metroRoute(
                [props.from, props.to],
                signal,
                () => (fetchingCity.value = true),
            );

            if (answer.state === 'ready') {
                found.value = answer;
            } else {
                error.value =
                    answer.message ?? 'No metro route between these places.';
            }
        } catch (thrown) {
            if ((thrown as Error).name !== 'AbortError') {
                error.value = (thrown as Error).message;
            }
        } finally {
            if (!signal.aborted) {
                loading.value = false;
            }
        }
    },
    { immediate: true },
);

onBeforeUnmount(() => pending?.abort());

/** The leg's note: the whole route, or -- past what a note holds -- its rides. */
const noteOf = (leg: MetroLeg) => {
    if (leg.note.length <= 200) {
        return leg.note;
    }

    const rides = leg.steps.flatMap((step) =>
        step.kind === 'ride' ? [`${step.line.label} to ${step.to.name}`] : [],
    );
    const out = leg.steps.findLast((step) => step.kind === 'walk');
    const exit = out?.kind === 'walk' && out.exit ? `; exit ${out.exit}` : '';

    return `${rides.join(', ')}${exit}`.slice(0, 200);
};

const leg = computed(() => found.value?.legs[0] ?? null);

const use = () => {
    if (leg.value) {
        emit('use', {
            mode: 'metro',
            minutes: leg.value.minutes,
            cost: props.cost,
            note: noteOf(leg.value),
        });
        open.value = false;
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[85svh] flex-col gap-0 p-0 sm:max-w-md"
            data-test="metro-leg"
        >
            <DialogHeader class="border-b p-4">
                <DialogTitle class="flex items-center gap-2">
                    <TramFront class="size-4" /> By metro
                </DialogTitle>
                <DialogDescription>
                    {{ props.from.name }} → {{ props.to.name }}
                </DialogDescription>
            </DialogHeader>

            <div class="min-h-0 flex-1 overflow-y-auto">
                <p
                    v-if="loading"
                    class="text-muted-foreground flex items-center gap-2 p-4 text-sm"
                >
                    <LoaderCircle class="size-4 animate-spin" />
                    <template v-if="fetchingCity">
                        Getting this city’s metro from OpenStreetMap -- the
                        first time takes up to a minute…
                    </template>
                    <template v-else>Finding the way…</template>
                </p>
                <p v-else-if="error" class="text-destructive p-4 text-sm">
                    {{ error }}
                </p>
                <template v-else-if="found && leg">
                    <div class="border-b px-4 py-3">
                        <span class="text-xl font-semibold">{{
                            formatDuration(found.minutes * 60)
                        }}</span>
                        <span
                            v-if="found.walk_minutes <= found.minutes"
                            class="text-muted-foreground ml-2 text-sm"
                        >
                            walking is quicker:
                            {{ formatDuration(found.walk_minutes * 60) }}
                        </span>
                    </div>
                    <MetroSteps :route="found" />
                </template>
            </div>

            <DialogFooter class="border-t p-3">
                <p
                    class="text-muted-foreground mr-auto self-center text-[11px]"
                >
                    Times are estimates, not timetables.
                </p>
                <Button variant="ghost" @click="open = false">Close</Button>
                <Button
                    v-if="props.editable"
                    :disabled="!leg"
                    data-test="metro-use"
                    @click="use"
                >
                    Use for this leg
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

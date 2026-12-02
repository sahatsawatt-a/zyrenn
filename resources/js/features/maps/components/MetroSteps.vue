<script setup lang="ts">
import { ArrowRightLeft, DoorOpen, Footprints } from '@lucide/vue';
import { computed } from 'vue';
import type { MetroRoute, MetroStep } from '@/features/maps/lib/metro';
import { bothNames } from '@/features/maps/lib/metro';

// A metro route a step at a time: the walk to a station's entrance, each ride
// in its line's colour with which way and how many stops, the changes, and
// the exit to leave by. Directions and a trip's leg both show it.

const props = defineProps<{
    route: MetroRoute;
    /** Each stop on the way's name, to head the legs after the first. */
    stops?: string[];
    /** The step shown alone on the map, by its place in the whole route. */
    picked?: number | null;
}>();
const emit = defineEmits<{
    focus: [at: [number, number]];
    /** A step pressed: shown alone on the map; pressed again, the whole route. */
    pick: [step: number | null];
}>();

/** Where each leg's steps start in the whole route's list. */
const offsets = computed(() =>
    props.route.legs.map((_, at) =>
        props.route.legs
            .slice(0, at)
            .reduce((sum, leg) => sum + leg.steps.length, 0),
    ),
);

const where = (step: MetroStep): [number, number] | null => {
    if (step.kind === 'ride') {
        return step.path[0] ?? null;
    }

    return 'line' in step && step.line
        ? (step.line[step.line.length - 1] ?? null)
        : null;
};

const focus = (step: MetroStep, index: number) => {
    const at = where(step);

    if (at) {
        emit('focus', at);
    }

    emit('pick', props.picked === index ? null : index);
};

const plural = (count: number, word: string) =>
    `${count} ${word}${count === 1 ? '' : 's'}`;
</script>

<template>
    <ol class="text-sm" data-test="metro-steps">
        <template v-for="(leg, at) in props.route.legs" :key="at">
            <li
                v-if="at > 0"
                class="text-muted-foreground bg-muted/40 border-b px-4 py-1.5 text-xs font-medium"
            >
                Then to {{ props.stops?.[at] ?? `stop ${at + 1}` }}
            </li>
            <li
                v-for="(step, index) in leg.steps"
                :key="`${at}-${index}`"
                class="hover:bg-accent flex cursor-pointer gap-3 border-b px-4 py-2.5"
                :class="{
                    'bg-accent': props.picked === offsets[at] + index,
                }"
                :aria-current="props.picked === offsets[at] + index"
                :data-test="`metro-step-${step.kind}`"
                @click="focus(step, offsets[at] + index)"
            >
                <template v-if="step.kind === 'ride'">
                    <span
                        class="mt-0.5 h-auto w-1.5 shrink-0 self-stretch rounded-full"
                        :style="{ background: step.line.colour }"
                    />
                    <div class="min-w-0 flex-1">
                        <div
                            class="flex flex-wrap items-center gap-x-2 gap-y-1"
                        >
                            <span
                                class="rounded px-1.5 py-0.5 text-xs font-semibold text-white"
                                :style="{ background: step.line.colour }"
                                data-test="metro-line"
                                >{{ step.line.label }}</span
                            >
                            <span class="text-muted-foreground text-xs"
                                >towards {{ step.towards }}</span
                            >
                        </div>
                        <div class="mt-1">
                            {{ bothNames(step.from) }} →
                            {{ bothNames(step.to) }}
                        </div>
                        <div class="text-muted-foreground text-xs">
                            {{ plural(step.stops, 'stop') }} ·
                            {{ step.minutes }} min
                        </div>
                    </div>
                </template>

                <template v-else-if="step.kind === 'change'">
                    <ArrowRightLeft
                        class="text-muted-foreground mt-0.5 size-4 shrink-0"
                    />
                    <span class="flex-1"
                        >Change at {{ bothNames(step.station) }}</span
                    >
                    <span class="text-muted-foreground shrink-0 text-xs"
                        >~{{ step.minutes }} min</span
                    >
                </template>

                <template v-else-if="step.kind === 'transfer'">
                    <Footprints
                        class="text-muted-foreground mt-0.5 size-4 shrink-0"
                    />
                    <span class="flex-1"
                        >Walk to {{ bothNames(step.station) }} to change</span
                    >
                    <span class="text-muted-foreground shrink-0 text-xs"
                        >{{ step.minutes }} min · {{ step.metres }} m</span
                    >
                </template>

                <template v-else>
                    <component
                        :is="step.to_station ? Footprints : DoorOpen"
                        class="text-muted-foreground mt-0.5 size-4 shrink-0"
                    />
                    <span class="flex-1">
                        <template v-if="step.to_station">
                            Walk to {{ bothNames(step.station)
                            }}{{ step.exit ? `, entrance ${step.exit}` : '' }}
                        </template>
                        <template v-else>
                            Leave {{ step.station.name
                            }}{{ step.exit ? ` by exit ${step.exit}` : '' }}
                            and walk
                        </template>
                    </span>
                    <span class="text-muted-foreground shrink-0 text-xs"
                        >{{ step.minutes }} min · {{ step.metres }} m</span
                    >
                </template>
            </li>
        </template>
    </ol>
</template>

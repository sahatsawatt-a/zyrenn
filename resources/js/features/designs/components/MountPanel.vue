<script setup lang="ts">
import { Magnet, Wrench } from '@lucide/vue';
import { computed, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { DesignPlan } from '../composables/useDesign';
import type { Fastening, Placed } from '../system/mounts';
import { fastenAt, metricFor, placedMounts, snapTo } from '../system/mounts';

// A library part's mounting points (#152), on the part picked: fastened in
// one go -- standoffs under a board's holes, screws into them, a screw and
// nut through -- each sized to its hole; or the part snapped so one of its
// mounts meets another part's.
const props = defineProps<{ plan: DesignPlan; name: string }>();

const part = computed(() =>
    props.plan.worked.value.parts.find((each) => each.name === props.name),
);
const mine = computed(() => (part.value ? placedMounts(part.value) : []));
const down = computed(() =>
    mine.value.filter((m) => m.kind === 'hole' && m.way[2] < -0.9),
);
const up = computed(() =>
    mine.value.filter(
        (m) => (m.kind === 'hole' || m.kind === 'thread') && m.way[2] > 0.9,
    ),
);
const holes = computed(() => mine.value.filter((m) => m.kind === 'hole'));

const LENGTHS: Record<Fastening, number[]> = {
    standoffs: [6, 10, 15, 20, 25],
    screws: [6, 8, 10, 12, 16],
    through: [8, 10, 12, 16, 20],
};
const length = ref<Record<Fastening, number>>({
    standoffs: 10,
    screws: 6,
    through: 10,
});
const size = (mounts: Placed[]) =>
    mounts[0] ? `M${metricFor(mounts[0])}` : '';

const fasten = (how: Fastening, mounts: Placed[]) => {
    const { source, names } = fastenAt(
        props.plan.source.value,
        mounts,
        how,
        length.value[how],
    );
    props.plan.source.value = source;

    if (names[0]) {
        props.plan.select(names[0]);
    }
};

// ---- snapped onto another part ----

const key = (m: Placed) => `${m.part}|${m.copy}|${m.name}`;
const others = computed(() =>
    props.plan.worked.value.parts
        .filter((each) => each.name !== props.name)
        .flatMap((each) => placedMounts(each)),
);
const myMount = ref('');
const target = ref('');
const myOptions = computed(() =>
    mine.value
        .filter((m) => m.copy === 0)
        .map((m) => ({ value: key(m), label: m.name })),
);
const targetOptions = computed(() =>
    others.value.map((m) => ({
        value: key(m),
        label: `${m.part}${m.copy ? ` (${m.copy + 1})` : ''} · ${m.name}`,
    })),
);
const snap = () => {
    const from = mine.value.find(
        (m) => key(m) === (myMount.value || key(mine.value[0])),
    );
    const to = others.value.find((m) => key(m) === target.value);

    if (from && to && part.value) {
        props.plan.source.value = snapTo(
            props.plan.source.value,
            part.value,
            from,
            to,
        );
    }
};
</script>

<template>
    <section v-if="mine.length" class="space-y-2" data-test="part-mounts">
        <h3 class="panel-heading">Fasten</h3>
        <div
            v-for="(row, how) in {
                standoffs: down,
                screws: up,
                through: holes,
            }"
            v-show="row.length"
            :key="how"
            class="space-y-1"
        >
            <div class="flex flex-wrap items-center gap-1">
                <Button
                    size="sm"
                    variant="outline"
                    class="gap-1.5"
                    :data-test="`part-fasten-${how}`"
                    @click="fasten(how as Fastening, row)"
                >
                    <Wrench class="size-3.5" />
                    {{
                        how === 'standoffs'
                            ? `Standoffs under (${row.length})`
                            : how === 'screws'
                              ? `Screws in (${row.length})`
                              : `Screw and nut through (${row.length})`
                    }}
                </Button>
                <span class="text-muted-foreground text-xs"
                    >{{ size(row) }} ×</span
                >
                <button
                    v-for="mm in LENGTHS[how as Fastening]"
                    :key="mm"
                    type="button"
                    class="min-h-8 rounded border px-1.5 text-xs tabular-nums"
                    :class="
                        length[how as Fastening] === mm
                            ? 'bg-primary text-primary-foreground border-transparent'
                            : 'hover:bg-accent'
                    "
                    :aria-pressed="length[how as Fastening] === mm"
                    :aria-label="`${mm} mm long`"
                    @click="length[how as Fastening] = mm"
                >
                    {{ mm }}
                </button>
            </div>
        </div>

        <template v-if="targetOptions.length">
            <h3 class="panel-heading pt-1">Snap to</h3>
            <div class="space-y-1.5">
                <TicketPick
                    v-if="myOptions.length > 1"
                    v-model="myMount"
                    compact
                    label="Its mount"
                    :placeholder="myOptions[0]?.label"
                    :options="myOptions"
                />
                <div class="flex items-center gap-1.5">
                    <TicketPick
                        v-model="target"
                        compact
                        label="Onto"
                        placeholder="Onto another part's mount"
                        :options="targetOptions"
                        data-test="part-snap-target"
                    />
                    <Tip text="Move it so the two mounts meet">
                        <Button
                            size="sm"
                            variant="outline"
                            class="gap-1.5"
                            :disabled="!target"
                            data-test="part-snap"
                            @click="snap"
                        >
                            <Magnet class="size-3.5" /> Snap
                        </Button>
                    </Tip>
                </div>
            </div>
        </template>
    </section>
</template>

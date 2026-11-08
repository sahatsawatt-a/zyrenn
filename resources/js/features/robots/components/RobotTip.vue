<script setup lang="ts">
import { Crosshair, KeyRound, Plus } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { freeName } from '@/features/designs/lang/edit';
import { setRobotLine, writeTip } from '@/features/designs/lang/robotEdit';
import { chainOf, tipAt } from '../ik';
import type { Vec3 } from '../rig';
import type { Robot } from '../useRobot';

// An arm moved by its tip (#164): where its tip is, typed or dragged in the
// view, and the joints that carry it set to get it there, within their
// ends -- or as near as they can. What the joints are then can be keyed in
// a move. A design with none is offered one where its arm ends.
const props = defineProps<{
    robot: Robot;
    source: string;
    units: string;
    editable: boolean;
}>();
const emit = defineEmits<{ write: [source: string]; key: [] }>();

const tips = computed(() => props.robot.rig.value.tips);
const chosen = ref<string>('');
watch(
    tips,
    (list) => {
        if (!list.some((tip) => tip.name === chosen.value)) {
            chosen.value = list[0]?.name ?? '';
        }
    },
    { immediate: true },
);
const tip = computed(() =>
    tips.value.find((each) => each.name === chosen.value),
);

/** Where it is now, as the joints are: live while it moves. */
const now = computed<Vec3 | null>(() =>
    tip.value
        ? tipAt(props.robot.rig.value, tip.value, props.robot.joints.value)
        : null,
);

const round = (n: number) => Math.round(n * 10) / 10;
// The three as typed; given to it when one is changed
const typed = ref<[string, string, string]>(['', '', '']);
const editing = ref(false);
watch(
    now,
    (at) => {
        if (at && !editing.value) {
            typed.value = at.map((n) => String(round(n))) as [
                string,
                string,
                string,
            ];
        }
    },
    { immediate: true },
);

const send = () => {
    const at = typed.value.map(Number);

    if (tip.value && at.every(Number.isFinite)) {
        props.robot.reachTip(tip.value.name, at as Vec3);
    }
};

const goal = computed(() =>
    props.robot.tipGoal.value?.name === chosen.value
        ? props.robot.tipGoal.value
        : null,
);

const carried = computed(() =>
    tip.value
        ? chainOf(props.robot.rig.value, tip.value.on).map((j) => j.name)
        : [],
);

/**
 * A tip where its arm ends: on the joint furthest out, at the far end of
 * what that joint carries, away from where it turns.
 */
const addTip = () => {
    const rig = props.robot.rig.value;
    const depth = (name: string | null): number => chainOf(rig, name).length;
    const last = rig.joints
        .filter((joint) => joint.kind !== 'wheel')
        .reduce<string | null>(
            (best, joint) =>
                depth(joint.name) >= depth(best) ? joint.name : best,
            null,
        );

    if (!last) {
        return;
    }

    const joint = rig.joints.find((each) => each.name === last)!;
    const box = props.robot.bodies.value?.built.get(last)?.box;
    let at: Vec3 = joint.at;

    if (box) {
        const middle = box.min.map((n, i) => (n + box.max[i]) / 2) as Vec3;
        const half = box.min.map((n, i) => (box.max[i] - n) / 2);
        const away = middle.map((n, i) => n - joint.at[i]);
        const long = Math.hypot(...away) || 1;
        const way = away.map((n) => n / long);
        // As far as the box goes that way
        const reach = way.reduce((sum, n, i) => sum + Math.abs(n) * half[i], 0);
        at = middle.map((n, i) => n + way[i] * reach) as Vec3;
    }

    const name = freeName(props.source, 'tip');
    emit(
        'write',
        setRobotLine(
            props.source,
            name,
            writeTip({
                name,
                at: at.map((n) => String(round(n))) as [string, string, string],
                on: last,
            }),
        ),
    );
};

const canAdd = computed(
    () =>
        props.editable &&
        props.robot.rig.value.joints.some((joint) => joint.kind !== 'wheel'),
);
</script>

<template>
    <div class="space-y-2.5" data-test="robot-tip">
        <template v-if="tip">
            <div v-if="tips.length > 1" class="flex flex-wrap gap-1">
                <Button
                    v-for="each in tips"
                    :key="each.name"
                    size="sm"
                    :variant="each.name === chosen ? 'secondary' : 'ghost'"
                    @click="chosen = each.name"
                >
                    {{ each.name }}
                </Button>
            </div>

            <div class="grid grid-cols-3 gap-1.5">
                <label
                    v-for="(axis, i) in ['x', 'y', 'z']"
                    :key="axis"
                    class="grid gap-1 text-xs"
                >
                    <span class="text-muted-foreground"
                        >{{ axis }} ({{ units }})</span
                    >
                    <Input
                        v-model="typed[i]"
                        inputmode="decimal"
                        class="h-8 tabular-nums"
                        :aria-label="`${tip.name} ${axis}`"
                        :data-test="`robot-tip-${axis}`"
                        @focus="editing = true"
                        @blur="editing = false"
                        @keydown.enter="send"
                        @change="send"
                    />
                </label>
            </div>

            <p
                v-if="goal"
                class="text-xs"
                :class="
                    goal.reached
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                "
                data-test="robot-tip-reached"
            >
                {{
                    goal.reached
                        ? 'There.'
                        : `As near as it gets: ${round(goal.off)} ${units} off, its joints at their ends or out of reach.`
                }}
            </p>
            <p
                v-else
                class="text-muted-foreground flex items-center gap-1 text-xs"
            >
                <Crosshair class="size-3.5" /> Or drag the orange point in the
                view. {{ carried.join(', ') }} follow.
            </p>

            <Tip
                v-if="editable"
                text="What the joints are now, as a key in a move"
            >
                <Button
                    size="sm"
                    variant="outline"
                    data-test="robot-tip-key"
                    @click="emit('key')"
                >
                    <KeyRound /> Key it
                </Button>
            </Tip>
        </template>

        <div v-else class="space-y-2">
            <p class="text-muted-foreground text-xs">
                Say where its tip is, then type or drag where it should go: the
                joints that carry it follow, within their ends.
            </p>
            <Button
                v-if="canAdd"
                size="sm"
                variant="outline"
                data-test="robot-tip-add"
                @click="addTip"
            >
                <Plus /> Add a tip where it ends
            </Button>
        </div>
    </div>
</template>

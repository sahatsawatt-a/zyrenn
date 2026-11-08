<script setup lang="ts">
import { Pause, Pencil, Play, Plus, Repeat } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { keyed, sorted } from '@/features/animation/timeline';
import type { Tracks } from '@/features/animation/timeline';
import { movedKey, withoutKey } from '@/features/animation/timelineView';
import { freeName } from '@/features/designs/lang/edit';
import { setRobotLine, writeMove } from '@/features/designs/lang/robotEdit';
import LabTimeline from '@/features/lab/components/LabTimeline.vue';
import type { Robot } from '../useRobot';

// A robot's moves: each played, once or round and round; one opened on the
// Lab's timeline (#141) to key its joints where the sliders put them, drag
// its keys and take them out. What is keyed is written into the text as the
// move's line, so the text stays what the robot is.
const props = defineProps<{
    robot: Robot;
    source: string;
    editable: boolean;
}>();
const emit = defineEmits<{ write: [source: string] }>();

const editing = ref<string | null>(null);
const draft = ref<Tracks>({});
const length = ref(3);
const at = ref(0);
const chosen = ref<{ track: string; at: number } | null>(null);
/** The joint a key goes on: picked by its row, else every joint. */
const row = ref<string | null>(null);

const moves = computed(() => props.robot.rig.value.moves);

const open = (name: string) => {
    const move = moves.value.find((each) => each.name === name);
    editing.value = name;
    draft.value = structuredClone(move?.tracks ?? {});
    length.value = Math.max(1, Math.ceil(move?.length ?? 3));
    at.value = 0;
    chosen.value = null;
};

/** A new move, its joints keyed at rest at 0 s. */
const add = () => {
    const name = freeName(props.source, 'move');
    const rest = Object.fromEntries(
        props.robot.rig.value.joints.map((joint) => [
            joint.name,
            [{ at: 0, value: props.robot.targets.value[joint.name] ?? 0 }],
        ]),
    );
    emit('write', setRobotLine(props.source, name, writeMove(name, rest)));
    editing.value = name;
    draft.value = rest;
    length.value = 3;
    at.value = 0;
};

/** The draft written into the text, as the move's line. */
const save = () => {
    if (editing.value && props.editable) {
        emit(
            'write',
            setRobotLine(
                props.source,
                editing.value,
                writeMove(editing.value, draft.value),
            ),
        );
    }
};

/** Where the sliders have the joints, keyed now: on the row picked, or all. */
const keyHere = () => {
    const names = row.value
        ? [row.value]
        : props.robot.rig.value.joints.map((joint) => joint.name);

    for (const name of names) {
        draft.value = keyed(
            draft.value,
            name,
            at.value,
            props.robot.targets.value[name] ?? 0,
        );
    }

    save();
};

/**
 * What the joints are now, keyed (#164): in the move open, where its
 * playhead is; with none open, a new move begun from here.
 */
const keyNow = () => (editing.value ? keyHere() : add());

defineExpose({ keyNow });

// Seeking poses it there, as the move has it
watch(at, (time) => {
    if (editing.value && !props.robot.playing.value) {
        const set: Record<string, number> = {};

        for (const [name, keys] of Object.entries(draft.value)) {
            if (keys.length) {
                const list = sorted(keys);
                set[name] =
                    list.findLast((key) => key.at <= time + 1e-6)?.value ??
                    list[0].value;
            }
        }

        props.robot.setJoints(set);
    }
});

const playOrStop = (name: string) =>
    props.robot.playing.value?.name === name
        ? props.robot.stop()
        : props.robot.play(name);
</script>

<template>
    <div class="space-y-2" data-test="robot-moves">
        <ul class="space-y-1">
            <li
                v-for="move in moves"
                :key="move.name"
                class="flex items-center gap-1.5"
                :data-test="`robot-move-${move.name}`"
            >
                <Tip
                    :text="
                        robot.playing.value?.name === move.name
                            ? 'Stop'
                            : 'Play'
                    "
                >
                    <Button
                        variant="outline"
                        size="icon-sm"
                        :aria-label="`${robot.playing.value?.name === move.name ? 'Stop' : 'Play'} ${move.name}`"
                        :data-test="`robot-play-${move.name}`"
                        @click="playOrStop(move.name)"
                    >
                        <Pause v-if="robot.playing.value?.name === move.name" />
                        <Play v-else />
                    </Button>
                </Tip>
                <span class="min-w-0 flex-1 truncate text-sm">{{
                    move.name
                }}</span>
                <span class="text-muted-foreground text-xs tabular-nums"
                    >{{ move.length.toFixed(1) }} s</span
                >
                <Tip v-if="editable" text="Key it on the timeline">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :aria-label="`Edit ${move.name}`"
                        :aria-pressed="editing === move.name"
                        @click="
                            editing === move.name
                                ? (editing = null)
                                : open(move.name)
                        "
                    >
                        <Pencil />
                    </Button>
                </Tip>
            </li>
        </ul>
        <div class="flex items-center gap-1.5">
            <Tip text="Play a move again and again">
                <Button
                    variant="ghost"
                    size="sm"
                    class="gap-1.5"
                    :aria-pressed="robot.looping.value"
                    :class="{ 'bg-accent': robot.looping.value }"
                    @click="robot.looping.value = !robot.looping.value"
                >
                    <Repeat class="size-4" /> Loop
                </Button>
            </Tip>
            <Button
                v-if="editable && robot.rig.value.joints.length"
                variant="ghost"
                size="sm"
                class="ml-auto gap-1.5"
                data-test="robot-move-add"
                @click="add"
            >
                <Plus class="size-4" /> New move
            </Button>
        </div>

        <div v-if="editing" class="space-y-2 rounded-md border p-2">
            <div class="flex items-center gap-2 text-xs">
                <span class="font-medium">{{ editing }}</span>
                <span class="text-muted-foreground">
                    Set the sliders, then key
                    {{ row ? row : 'every joint' }} at {{ at.toFixed(2) }} s.
                </span>
            </div>
            <LabTimeline
                :tracks="draft"
                :time="at"
                :length="length"
                :chosen="chosen"
                @update:length="(seconds) => (length = seconds)"
                @seek="(time) => (at = time)"
                @choose="
                    (key) => {
                        chosen = key;
                        at = key.at;
                        row = key.track;
                    }
                "
                @track="(track) => (row = row === track ? null : track)"
                @move="
                    (change) => {
                        draft = movedKey(
                            draft,
                            change.track,
                            change.from,
                            change.to,
                        );
                        save();
                    }
                "
                @delete="
                    (key) => {
                        draft = withoutKey(draft, key.track, key.at);
                        chosen = null;
                        save();
                    }
                "
                @toggle-play="playOrStop(editing)"
            />
            <div class="flex gap-1.5">
                <Button size="sm" data-test="robot-key" @click="keyHere">
                    Key {{ row ?? 'all' }} here
                </Button>
                <Button size="sm" variant="ghost" @click="editing = null">
                    Done
                </Button>
            </div>
        </div>
    </div>
</template>

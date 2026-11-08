<script setup lang="ts">
import type { GestureRecognizer } from '@mediapipe/tasks-vision';
import { Camera, CameraOff, Circle, Square } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { freeName } from '@/features/designs/lang/edit';
import { setRobotLine, writeMove } from '@/features/designs/lang/robotEdit';
import type { Point } from '@/features/lab/live/hands';
import { shown } from '@/features/lab/live/hands';
import { useCamera } from '@/features/lab/live/useCamera';
import { gripsOf, handOf, HandDrive, Recorder } from '../handDrive';
import { chainOf, tipAt } from '../ik';
import type { Robot } from '../useRobot';

// The arm driven by your hand (#164): the camera follows one hand, in this
// browser; its tip follows the hand -- right and left, up and down, nearer
// and further -- and a pinch closes the gripper. Recorded, what it did is
// kept as a move. The hand model is loaded only when the camera is started.
const props = defineProps<{
    robot: Robot;
    source: string;
    units: string;
    editable: boolean;
}>();
const emit = defineEmits<{ write: [source: string] }>();

const camera = useCamera({ facing: 'user', width: 640, height: 480 });
const video = ref<HTMLVideoElement | null>(null);

const tip = computed(() => props.robot.rig.value.tips[0] ?? null);
const grips = computed(() =>
    tip.value ? gripsOf(props.robot.rig.value, tip.value) : [],
);
const carried = computed(() =>
    tip.value
        ? chainOf(props.robot.rig.value, tip.value.on).map(
              (joint) => joint.name,
          )
        : [],
);

const loading = ref(false);
const failed = ref<string | null>(null);
const seen = ref(false);
const pinch = ref(false);
let recognizer: GestureRecognizer | null = null;
let drive: HandDrive | null = null;
let frame = 0;
let lastTime = -1;
let lostAt = 0;

/** A whole picture's width, in the design's units: about 30 cm. */
const reach = computed(() => 300 / (props.robot.rig.value.mm || 1));

const follow = () => {
    const v = video.value;

    if (
        v &&
        recognizer &&
        v.readyState >= 2 &&
        v.currentTime !== lastTime &&
        tip.value
    ) {
        lastTime = v.currentTime;
        const now = performance.now();
        const result = recognizer.recognizeForVideo(v, now);
        const points = result.landmarks?.[0] as Point[] | undefined;

        if (points?.length) {
            lostAt = 0;
            seen.value = true;
            const hand = handOf(shown(points, true), pinch.value);
            pinch.value = hand.pinch;
            drive ??= new HandDrive(reach.value);
            const at = drive.follow(
                hand,
                tipAt(
                    props.robot.rig.value,
                    tip.value,
                    props.robot.targets.value,
                ),
            );
            props.robot.reachTip(tip.value.name, at);
            props.robot.setJoints(
                Object.fromEntries(
                    grips.value.map((grip) => [
                        grip.name,
                        hand.pinch ? grip.closed : grip.open,
                    ]),
                ),
            );
        } else if (seen.value) {
            // Gone a moment: kept a little, then it starts afresh when seen again
            lostAt ||= now;

            if (now - lostAt > 400) {
                seen.value = false;
                drive?.lose();
            }
        }
    }

    // Kept the whole time it records, a hand in the picture or not
    record(performance.now());
    frame = requestAnimationFrame(follow);
};

watch(
    () => camera.stream.value,
    async (stream) => {
        if (video.value) {
            video.value.srcObject = stream;
        }

        cancelAnimationFrame(frame);
        seen.value = false;
        drive = null;

        if (!stream) {
            stopRecording(false);

            return;
        }

        if (!recognizer) {
            loading.value = true;
            failed.value = null;

            try {
                // Loaded only now: a page with an arm needn't carry it
                const { makeHandRecognizer } =
                    await import('@/features/lab/live/handModel');
                recognizer = (await makeHandRecognizer(1)).recognizer;
            } catch (error) {
                failed.value = `The hand model could not be loaded: ${(error as Error).message}`;
                camera.stop();

                return;
            } finally {
                loading.value = false;
            }
        }

        frame = requestAnimationFrame(follow);
    },
);

// ---- recorded as a move ----

const recorder = ref<Recorder | null>(null);
const recorded = ref(0);
const moving = () =>
    Object.fromEntries(
        [...carried.value, ...grips.value.map((grip) => grip.name)].map(
            (name) => [name, props.robot.targets.value[name] ?? 0],
        ),
    );

function record(now: number) {
    if (recorder.value) {
        recorder.value.add(now, moving());
        // A quarter second at a time: the button's words don't jump about each frame
        recorded.value = Math.floor(recorder.value.seconds(now) * 4) / 4;
    }
}

const startRecording = () => {
    const now = performance.now();
    recorder.value = new Recorder(now);
    recorder.value.add(now, moving());
    recorded.value = 0;
};

function stopRecording(keep = true) {
    const was = recorder.value;
    recorder.value = null;

    if (!was || !keep || !props.editable) {
        return;
    }

    const tracks = was.finish(performance.now(), moving());
    const name = freeName(props.source, 'hand_move');
    emit('write', setRobotLine(props.source, name, writeMove(name, tracks)));
}

onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    camera.stop();
    recognizer?.close();
    recognizer = null;
});
</script>

<template>
    <div class="space-y-2.5" data-test="robot-hands">
        <p class="text-muted-foreground text-xs">
            Its tip follows your hand: right and left, up and down, nearer and
            further.
            <template v-if="grips.length">
                A pinch closes
                {{ grips.map((grip) => grip.name).join(' and ') }}.
            </template>
            Followed in this browser; nothing is sent anywhere.
        </p>

        <div class="flex flex-wrap items-center gap-2">
            <Button
                v-if="!camera.stream.value"
                size="sm"
                variant="outline"
                :disabled="camera.starting.value || loading || !tip"
                data-test="robot-hands-start"
                @click="camera.start()"
            >
                <Spinner v-if="camera.starting.value || loading" />
                <Camera v-else />
                Follow my hand
            </Button>
            <template v-else>
                <Button
                    size="sm"
                    variant="ghost"
                    data-test="robot-hands-stop"
                    @click="camera.stop()"
                >
                    <CameraOff /> Stop
                </Button>
                <Button
                    v-if="editable && !recorder"
                    size="sm"
                    variant="outline"
                    data-test="robot-hands-record"
                    @click="startRecording"
                >
                    <Circle class="text-destructive" /> Record a move
                </Button>
                <Button
                    v-else-if="editable"
                    size="sm"
                    variant="outline"
                    data-test="robot-hands-keep"
                    @click="stopRecording()"
                >
                    <Square /> Keep it
                    <span class="inline-block w-12 text-left tabular-nums"
                        >{{ recorded.toFixed(1) }} s</span
                    >
                </Button>
            </template>
        </div>

        <p
            v-if="camera.problem.value || failed"
            class="text-destructive text-xs"
            role="alert"
        >
            {{ camera.problem.value ?? failed }}
        </p>

        <div
            v-show="camera.stream.value"
            class="relative w-40 overflow-hidden rounded-md border bg-black"
        >
            <video
                ref="video"
                class="block h-auto w-full -scale-x-100"
                autoplay
                muted
                playsinline
            />
            <span
                class="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white"
                data-test="robot-hands-state"
            >
                {{
                    loading
                        ? 'Loading the hand model…'
                        : seen
                          ? pinch
                              ? 'Hand: pinching'
                              : 'Hand: following'
                          : 'Show your hand'
                }}
            </span>
        </div>
    </div>
</template>

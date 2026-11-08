<script setup lang="ts">
import { LoaderCircle, OctagonX, Power } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { move as moveRoute, stop as stopRoute } from '@/routes/things';
import { thingCall } from './things';
import type { Thing, ThingPart } from './things';

// A thing's outputs as controls (#172), at the top of its Live tab: a
// slider for each servo (a 360° one, and a motor, a speed with stop in the
// middle), a switch for a relay, LED or output; each move for 1, 3, 5 or
// 10 s, then back to rest by itself, never past the part's own longest;
// and a big Stop all that always works -- through the app, not the page's
// own link. As move-thing and stop-thing over MCP.

const props = defineProps<{
    thing: Thing;
    canManage: boolean;
    // Where its outputs said they are, last
    joints: Record<string, number>;
}>();

const MOVED = ['servo', 'motor', 'relay', 'led', 'output'];
const FOR = [1, 3, 5, 10];

type Control = {
    part: ThingPart;
    kind: 'angle' | 'speed' | 'switch' | 'share';
    low: number;
    high: number;
    step: number;
    rest: number;
    most: number;
};

const controls = computed<Control[]>(() =>
    props.thing.parts
        .filter((part) => MOVED.includes(part.kind))
        .map((part) => {
            const s = part.settings;
            const spins =
                part.kind === 'motor' ||
                (part.kind === 'servo' && s.turn === '360');
            const kind: Control['kind'] =
                part.kind === 'servo' && !spins
                    ? 'angle'
                    : spins
                      ? 'speed'
                      : s.pwm
                        ? 'share'
                        : 'switch';

            return {
                part,
                kind,
                low: kind === 'speed' ? -1 : 0,
                high: kind === 'angle' ? 180 : 1,
                step: kind === 'angle' ? 1 : 0.05,
                rest: Number(s.rest ?? 0),
                most: Math.min(
                    Number(s.most_on ?? 3),
                    Number(props.thing.settings.most_on_cap ?? 10),
                ),
            };
        }),
);

// ---- each control's value: where it was put, until its time is up
const forSeconds = ref('3');
const put = ref<Record<string, number>>({});
const until = ref<Record<string, number>>({});
const said = ref('');
const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 250);
onBeforeUnmount(() => clearInterval(tick));

const valueOf = (control: Control) =>
    (until.value[control.part.name] ?? 0) > now.value
        ? (put.value[control.part.name] ?? control.rest)
        : (props.joints[control.part.name] ?? control.rest);
const leftOf = (control: Control) =>
    Math.max(
        0,
        Math.ceil(((until.value[control.part.name] ?? 0) - now.value) / 1000),
    );

async function move(control: Control, value: number) {
    said.value = '';
    const name = control.part.name;
    const asked = Number(forSeconds.value);
    const got = await thingCall<{ part: string; value: number; for: number }>(
        moveRoute(props.thing.ref_id),
        { part: name, value, for: asked },
    );

    if (typeof got === 'string') {
        said.value = got;

        return;
    }

    put.value = { ...put.value, [name]: got.value };
    now.value = Date.now();
    until.value = { ...until.value, [name]: now.value + got.for * 1000 };
}

const words = (control: Control, value: number) =>
    control.kind === 'angle'
        ? `${Math.round(value)}°`
        : control.kind === 'speed'
          ? value === 0
              ? 'stopped'
              : `${value > 0 ? '→' : '←'} ${Math.round(Math.abs(value) * 100)}%`
          : control.kind === 'share'
            ? `${Math.round(value * 100)}%`
            : value >= 0.5
              ? 'On'
              : 'Off';

// ---- Stop all, through the app: works whether or not the page's link does
const stopping = ref(false);
const stopped = ref(false);

async function stopAll() {
    stopping.value = true;
    said.value = '';

    const got = await thingCall<{ stopped: boolean }>(
        stopRoute(props.thing.ref_id),
    );

    stopping.value = false;

    if (typeof got === 'string') {
        said.value = got;

        return;
    }

    until.value = {};
    stopped.value = true;
    setTimeout(() => (stopped.value = false), 1500);
}
</script>

<template>
    <section v-if="canManage" class="grid gap-3" data-test="thing-controls">
        <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-medium">Move it</h3>
            <div
                v-if="controls.length"
                class="text-muted-foreground flex items-center gap-1.5 text-xs"
            >
                for
                <Select v-model="forSeconds">
                    <SelectTrigger
                        size="sm"
                        class="h-7 w-20"
                        aria-label="How long each move lasts"
                        data-test="thing-control-for"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="seconds in FOR"
                            :key="seconds"
                            :value="String(seconds)"
                            >{{ seconds }} s</SelectItem
                        >
                    </SelectContent>
                </Select>
                then back to rest
            </div>
            <Button
                variant="destructive"
                class="ml-auto h-10 px-5 text-base font-semibold"
                data-test="thing-stop-all"
                :disabled="stopping"
                @click="stopAll"
            >
                <LoaderCircle v-if="stopping" class="animate-spin" />
                <OctagonX v-else class="size-5" />
                {{ stopped ? 'Stopped' : 'Stop all' }}
            </Button>
        </div>

        <ul v-if="controls.length" class="grid gap-2 sm:grid-cols-2">
            <li
                v-for="control in controls"
                :key="control.part.name"
                class="grid gap-2 rounded-lg border p-3"
                data-test="thing-control"
                :data-name="control.part.name"
            >
                <div class="flex items-center gap-2 text-sm">
                    <span class="font-mono">{{ control.part.name }}</span>
                    <span
                        class="ml-auto font-semibold tabular-nums"
                        data-test="thing-control-value"
                        >{{ words(control, valueOf(control)) }}</span
                    >
                    <span
                        v-if="leftOf(control)"
                        class="text-muted-foreground text-xs tabular-nums"
                        >{{ leftOf(control) }} s</span
                    >
                </div>

                <!-- A relay, LED or output: on for a while, or off -->
                <div v-if="control.kind === 'switch'" class="flex gap-2">
                    <Button
                        size="sm"
                        :variant="
                            valueOf(control) >= 0.5 ? 'default' : 'outline'
                        "
                        data-test="thing-control-on"
                        @click="move(control, 1)"
                    >
                        <Power /> On
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        data-test="thing-control-off"
                        @click="move(control, 0)"
                    >
                        Off
                    </Button>
                </div>

                <!-- A servo's angle, a speed with stop in the middle, a share of on -->
                <template v-else>
                    <input
                        type="range"
                        class="accent-primary w-full"
                        :min="control.low"
                        :max="control.high"
                        :step="control.step"
                        :value="valueOf(control)"
                        :aria-label="`Move ${control.part.name}`"
                        data-test="thing-control-slider"
                        @change="
                            move(
                                control,
                                Number(
                                    ($event.target as HTMLInputElement).value,
                                ),
                            )
                        "
                    />
                    <div
                        class="text-muted-foreground flex justify-between text-[11px]"
                    >
                        <span>{{ words(control, control.low) }}</span>
                        <button
                            v-if="control.kind === 'speed'"
                            type="button"
                            class="hover:text-foreground underline-offset-2 hover:underline"
                            @click="move(control, 0)"
                        >
                            stop
                        </button>
                        <span>{{ words(control, control.high) }}</span>
                    </div>
                </template>
            </li>
        </ul>
        <p v-else class="text-muted-foreground text-sm">
            Nothing that moves is wired to it yet: add its servos, relays and
            motors on Wired to it.
        </p>

        <p
            v-if="said"
            class="text-destructive text-sm"
            data-test="thing-control-said"
        >
            {{ said }}
        </p>
    </section>
</template>

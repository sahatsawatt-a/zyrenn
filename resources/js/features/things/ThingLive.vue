<script setup lang="ts">
import { Check, Send, Trash2 } from '@lucide/vue';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
} from 'vue';
import Tip from '@/components/common/Tip.vue';
import JsonField from '@/components/formula/JsonField.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { FromRobot } from '@/features/things/link';
import { thingLink } from '@/features/things/mqttLink';
import type { ThingLink } from '@/features/things/mqttLink';
import { calibrated, namesOf } from '@/features/things/calibrate';
import { readingsFor } from '@/features/things/readings';
import ThingControls from '@/features/things/ThingControls.vue';
import ThingGraphs from '@/features/things/ThingGraphs.vue';
import ThingHistory from '@/features/things/ThingHistory.vue';
import { oneLine } from '@/features/things/things';
import type { BrokerInfo, Thing } from '@/features/things/things';

// A thing live (its Live tab, #178): what it says as it says it, each number
// a graph (#167), the messages as said folded away, and a box to tell it
// something -- the same messages the control panel sends. Joined to the
// broker while it is shown.

const props = defineProps<{
    thing: Thing;
    broker: BrokerInfo;
    // May move its outputs and stop them (through the app, #172)
    canManage?: boolean;
}>();
/** What it says as it says it, and how its link stands: for the page round it. */
const emit = defineEmits<{
    heard: [message: unknown];
    state: [state: string];
}>();

// ---------------------------------------------------------------- Live
type Heard = { at: Date; message: FromRobot };

const MOST_HEARD = 50;
const heard = ref<Heard[]>([]);
// Every number it says, for the graphs (#167), kept while this page is
// open: closed and opened again, they go on. Bumped as each is heard
const readings = shallowRef(readingsFor(props.thing.ref_id));
const version = ref(0);

// Each reading as its parts name it, made real by their calibration (#172)
const names = computed(() => namesOf(props.thing.parts));

/** Its readings; new, what it last said before, shown greyed till it speaks. */
function seed() {
    readings.value = readingsFor(props.thing.ref_id);
    readings.value.real = (path, raw) => {
        const named = names.value.get(path);

        return named ? calibrated(raw, named.calibration) : raw;
    };

    if (!readings.value.series.size && props.thing.last_message) {
        readings.value.add(
            props.thing.last_message,
            props.thing.last_seen_at
                ? Date.parse(props.thing.last_seen_at)
                : Date.now(),
        );
    }

    version.value++;
}
// Where its outputs said they are, last
const lastJoints = ref<Record<string, number>>(
    (props.thing.last_message as { joints?: Record<string, number> } | null)
        ?.joints ?? {},
);
const link = shallowRef<ThingLink | null>(null);
let stopHearing: (() => void) | null = null;
const linkState = computed(() => link.value?.state.value ?? 'closed');
const linkProblem = computed(() => link.value?.problem.value ?? '');
const canTell = computed(() => link.value?.canTell.value ?? false);

function connect() {
    disconnect();

    if (!props.broker.on) {
        return;
    }

    seed();
    link.value = thingLink(props.thing.ref_id);
    stopHearing = link.value.listen((message) => {
        heard.value = [{ at: new Date(), message }, ...heard.value].slice(
            0,
            MOST_HEARD,
        );
        readings.value.add(message, Date.now());

        if (message.joints && typeof message.joints === 'object') {
            lastJoints.value = message.joints as Record<string, number>;
        }

        version.value++;
        emit('heard', message);
    });
}

function disconnect() {
    stopHearing?.();
    stopHearing = null;
    link.value?.close();
    link.value = null;
}

onBeforeUnmount(disconnect);

const stateWords = computed(
    () =>
        ({
            connecting: 'Joining the broker…',
            open: 'Listening',
            closed: 'Not listening',
            error: linkProblem.value || 'Can’t reach the broker',
        })[linkState.value],
);

const time = (at: Date) =>
    at.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });

// ---------------------------------------------------------------- Send
// What it moves, by name: offered under "set" as the message is filled in
const DRIVEN = ['servo', 'motor', 'relay', 'led', 'output'];
const driven = computed(() =>
    props.thing.parts
        .filter((part) => DRIVEN.includes(part.kind))
        .map((part) => part.name),
);
// What its sketch understands at the top of a message
const TELLS = ['set', 'for', 'stop', 'test'];
const draft = ref(
    JSON.stringify({ set: { [driven.value[0] ?? 'arm']: 90 } }, null, 4),
);
const draftProblem = ref('');
const sent = ref(false);

function send() {
    draftProblem.value = '';

    let message: unknown;

    try {
        message = JSON.parse(draft.value);
    } catch {
        draftProblem.value = 'That isn’t JSON: {"set": {"arm": 90}}, say.';

        return;
    }

    if (!message || typeof message !== 'object' || Array.isArray(message)) {
        draftProblem.value = 'Send a JSON object: {"set": {"arm": 90}}, say.';

        return;
    }

    link.value?.send(message as Record<string, unknown>);
    sent.value = true;
    setTimeout(() => (sent.value = false), 1200);
}

onMounted(connect);

watch(
    () => props.thing.ref_id,
    () => {
        heard.value = [];
        connect();
    },
);

watch(linkState, (state) => emit('state', state), { immediate: true });
</script>

<template>
    <div class="grid gap-6">
        <!-- Its outputs, each its own control, and Stop all (#172) -->
        <ThingControls
            :thing="thing"
            :can-manage="!!canManage"
            :joints="lastJoints"
        />

        <!-- What it says -->
        <section class="grid gap-2">
            <div class="flex items-center gap-2">
                <span
                    class="size-2 shrink-0 rounded-full"
                    :class="{
                        'bg-emerald-500': linkState === 'open',
                        'bg-amber-500': linkState === 'connecting',
                        'bg-destructive': linkState === 'error',
                        'bg-muted-foreground': linkState === 'closed',
                    }"
                />
                <h3 class="text-sm font-medium">What it says</h3>
                <span
                    class="text-muted-foreground min-w-0 flex-1 truncate text-xs"
                    data-test="thing-link-state"
                    >{{
                        broker.on ? stateWords : 'No broker on this machine yet'
                    }}</span
                >
                <Tip v-if="heard.length" text="Clear the messages">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Clear the messages"
                        @click="
                            heard = [];
                            readings.clear();
                            version++;
                        "
                    >
                        <Trash2 />
                    </Button>
                </Tip>
            </div>
            <ThingGraphs
                v-if="broker.on"
                :readings="readings"
                :version="version"
                :thing-ref="thing.ref_id"
                :names="names"
            />
            <details v-if="heard.length" class="group" data-test="thing-raw">
                <summary
                    class="text-muted-foreground hover:text-foreground cursor-pointer text-xs select-none"
                >
                    The messages as said ({{ heard.length }})
                </summary>
                <ul
                    class="bg-muted/50 mt-2 max-h-72 divide-y overflow-y-auto rounded-lg border font-mono text-[11px]"
                    data-test="thing-heard"
                >
                    <li
                        v-for="(line, at) in heard"
                        :key="at"
                        class="flex gap-2 px-2 py-1"
                    >
                        <span class="text-muted-foreground shrink-0">{{
                            time(line.at)
                        }}</span>
                        <span class="min-w-0 break-all">{{
                            oneLine(line.message, 400)
                        }}</span>
                    </li>
                </ul>
            </details>
            <p
                v-if="!heard.length && !thing.last_message"
                class="text-muted-foreground text-sm"
            >
                Nothing yet.
                <template v-if="thing.last_message">
                    Last it said:
                    <code class="text-xs break-all">{{
                        oneLine(thing.last_message)
                    }}</code>
                </template>
            </p>
        </section>

        <!-- Its readings over days (#173) -->
        <ThingHistory :thing="thing" />

        <!-- Tell it something, as a message of its own: folded, the controls first -->
        <details v-if="canTell" class="group" data-test="thing-tell">
            <summary
                class="text-muted-foreground hover:text-foreground cursor-pointer text-xs select-none"
            >
                Tell it a message of your own (JSON)
            </summary>
            <form class="mt-2 grid gap-2" @submit.prevent="send">
                <Label for="thing-send" class="sr-only">Tell it</Label>
                <!-- Filled in as rows, its parts offered by name under "set" -->
                <JsonField
                    v-model="draft"
                    :names="TELLS"
                    :inner="{ set: driven }"
                    test="thing-tell-json"
                >
                    <textarea
                        id="thing-send"
                        v-model="draft"
                        rows="4"
                        spellcheck="false"
                        class="border-input bg-background focus-visible:ring-ring/50 rounded-md border px-3 py-2 font-mono text-xs outline-none focus-visible:ring-[3px]"
                        data-test="thing-send-text"
                    />
                </JsonField>
                <p v-if="draftProblem" class="text-destructive text-sm">
                    {{ draftProblem }}
                </p>
                <div class="flex items-center gap-2">
                    <Button
                        type="submit"
                        size="sm"
                        :disabled="linkState !== 'open'"
                        data-test="thing-send"
                    >
                        <Check v-if="sent" />
                        <Send v-else />
                        {{ sent ? 'Sent' : 'Send' }}
                    </Button>
                    <span class="text-muted-foreground text-xs"
                        >"set" moves joints by name: degrees, mm, or a wheel's
                        speed -1 to 1.</span
                    >
                </div>
            </form>
        </details>
    </div>
</template>

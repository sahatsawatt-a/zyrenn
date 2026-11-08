<script setup lang="ts">
import {
    CircleCheck,
    CircleX,
    FlaskConical,
    LoaderCircle,
    Square,
} from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { formatRelativeTime } from '@/lib/utils';
import { tests as testsRoute } from '@/routes/things';
import { store as storeTest, stop as stopTest } from '@/routes/things/tests';
import { thingCall } from './things';
import type { Thing } from './things';

// A guided test for each of a thing's parts (#171), on its Wired to it tab:
// each part's last result; Test (or Test all) begins one -- what to do now,
// how long is left, what it has seen -- ended by what the thing says or by
// its time; moving a part asks first (water, for a pump); a failure says
// its likely cause.

type Step = { key: string; say: string; seconds: number };
type Run = {
    id: string;
    part: string;
    kind: string;
    state: 'running' | 'passed' | 'failed' | 'stopped';
    step: number;
    steps: Step[];
    until?: string;
    moves: boolean;
    said?: string;
    started_at: string;
    ended_at?: string;
    values?: Record<string, Record<string, unknown>>;
};
type Tests = {
    running: Run | null;
    next: string[];
    last: Record<string, Run>;
    runs: Run[];
    plans: Record<string, { steps: Step[]; moves: boolean; water: boolean }>;
    now: string;
};

const props = defineProps<{ thing: Thing; canManage: boolean }>();

const tests = ref<Tests | null>(null);
const said = ref('');
const asking = ref(false);
// The server's clock against this one's, for the time left
let skew = 0;

async function load() {
    const got = await thingCall<Tests>(testsRoute(props.thing.ref_id));

    if (typeof got === 'string') {
        said.value = got;

        return;
    }

    skew = Date.parse(got.now) - Date.now();
    tests.value = got;
}

// While one runs, asked again often; otherwise now and then
let timer: ReturnType<typeof setTimeout> | null = null;

function again() {
    timer = setTimeout(
        async () => {
            if (document.visibilityState === 'visible') {
                await load();
            }

            again();
        },
        tests.value?.running ? 600 : 15_000,
    );
}

onMounted(async () => {
    await load();
    again();
});
onBeforeUnmount(() => timer && clearTimeout(timer));

// A tick for the time left
const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 250);
onBeforeUnmount(() => clearInterval(tick));

const running = computed(() => tests.value?.running ?? null);
const left = computed(() =>
    running.value?.until
        ? Math.max(
              0,
              Math.ceil(
                  (Date.parse(running.value.until) - skew - now.value) / 1000,
              ),
          )
        : 0,
);

// ---- begun: moving one asks first
const confirming = ref<string[] | null>(null);
const water = computed(() =>
    (confirming.value ?? []).some((name) => tests.value?.plans[name]?.water),
);

function test(names: string[]) {
    const moves = names.some((name) => tests.value?.plans[name]?.moves);

    if (moves) {
        confirming.value = names;
    } else {
        void begin(names, false);
    }
}

async function begin(names: string[], ready: boolean) {
    confirming.value = null;
    asking.value = true;
    said.value = '';

    const got = await thingCall<Tests>(storeTest(props.thing.ref_id), {
        parts: names,
        ready,
    });

    asking.value = false;

    if (typeof got === 'string') {
        said.value = got;
    } else {
        tests.value = got;
        if (timer) {
            clearTimeout(timer);
        }

        again();
    }
}

async function stop() {
    const got = await thingCall<Tests>(stopTest(props.thing.ref_id));

    if (typeof got !== 'string') {
        tests.value = got;
    }
}

// What it has seen in the step running, in a few words
const seenNow = computed(() => {
    const run = running.value;
    const values = run?.values?.[run.steps[run.step]?.key];

    if (!values) {
        return '';
    }

    return Object.entries(values)
        .filter(([key]) => key !== 'full')
        .map(
            ([key, value]) =>
                `${key.replace('_', ' ')} ${JSON.stringify(value)}`,
        )
        .join(' · ');
});

watch(
    () => props.thing.parts.map((part) => part.name).join(','),
    () => void load(),
);
</script>

<template>
    <section class="grid gap-3" data-test="thing-tests">
        <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-semibold">Tests</h2>
            <Button
                v-if="canManage && thing.parts.length"
                variant="outline"
                size="sm"
                class="ml-auto"
                data-test="thing-test-all"
                :disabled="!!running || asking"
                @click="test(thing.parts.map((part) => part.name))"
            >
                <FlaskConical /> Test all
            </Button>
        </div>

        <!-- The one running: what to do now -->
        <div
            v-if="running"
            class="border-primary/40 bg-primary/5 grid gap-2 rounded-lg border p-3"
            data-test="thing-test-running"
            :data-part="running.part"
        >
            <div class="flex items-center gap-2">
                <LoaderCircle class="text-primary size-4 animate-spin" />
                <span class="font-mono text-sm">{{ running.part }}</span>
                <span
                    v-if="running.steps.length > 1"
                    class="text-muted-foreground text-xs"
                    >step {{ running.step + 1 }} of
                    {{ running.steps.length }}</span
                >
                <span
                    class="ml-auto text-sm tabular-nums"
                    data-test="thing-test-left"
                    >{{ left }} s</span
                >
            </div>
            <p class="text-base font-medium" data-test="thing-test-say">
                {{ running.steps[running.step]?.say }}
            </p>
            <p v-if="seenNow" class="text-muted-foreground text-xs">
                Seen: {{ seenNow }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
                <Button
                    v-if="canManage"
                    variant="outline"
                    size="sm"
                    data-test="thing-test-stop"
                    @click="stop"
                >
                    <Square /> Stop
                </Button>
                <span
                    v-if="tests?.next.length"
                    class="text-muted-foreground text-xs"
                    >Then: {{ tests.next.join(', ') }}</span
                >
            </div>
        </div>

        <p
            v-if="said"
            class="text-destructive text-sm"
            data-test="thing-test-said"
        >
            {{ said }}
        </p>

        <!-- Each part's last result -->
        <ul v-if="thing.parts.length" class="grid gap-1.5">
            <li
                v-for="part in thing.parts"
                :key="part.name"
                class="flex items-start gap-2 rounded-lg border px-3 py-2"
                data-test="thing-test"
                :data-name="part.name"
                :data-state="tests?.last[part.name]?.state ?? 'none'"
            >
                <CircleCheck
                    v-if="tests?.last[part.name]?.state === 'passed'"
                    class="mt-0.5 size-4 shrink-0 text-emerald-600"
                />
                <CircleX
                    v-else-if="tests?.last[part.name]?.state === 'failed'"
                    class="text-destructive mt-0.5 size-4 shrink-0"
                />
                <span
                    v-else
                    class="border-muted-foreground/40 mt-0.5 size-4 shrink-0 rounded-full border"
                />
                <div class="min-w-0 flex-1">
                    <p class="text-sm">
                        <span class="font-mono">{{ part.name }}</span>
                        <span
                            v-if="tests?.last[part.name]?.ended_at"
                            class="text-muted-foreground text-xs"
                        >
                            ·
                            {{
                                formatRelativeTime(
                                    tests.last[part.name].ended_at!,
                                )
                            }}</span
                        >
                    </p>
                    <p
                        class="text-muted-foreground text-xs break-words"
                        data-test="thing-test-result"
                    >
                        {{
                            tests?.last[part.name]?.said ??
                            tests?.plans[part.name]?.steps
                                .map((step) => step.say)
                                .join(' ') ??
                            ''
                        }}
                    </p>
                </div>
                <Button
                    v-if="canManage"
                    variant="ghost"
                    size="sm"
                    data-test="thing-test-one"
                    :disabled="!!running || asking"
                    @click="test([part.name])"
                >
                    Test
                </Button>
            </li>
        </ul>
        <p v-else class="text-muted-foreground text-sm">
            Add its parts above, then test each one here.
        </p>
    </section>

    <Dialog
        :open="!!confirming"
        @update:open="(open) => !open && (confirming = null)"
    >
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle>{{
                    water ? 'Water is involved' : 'It will move'
                }}</DialogTitle>
                <DialogDescription>
                    {{
                        water
                            ? 'Put the pump’s outlet in a pot or a cup first. It runs for 3 s at most, then stops.'
                            : 'Make sure what it moves is clear of hands and things. Every move is a few seconds, then back to rest.'
                    }}
                </DialogDescription>
            </DialogHeader>
            <DialogFooter>
                <Button variant="secondary" @click="confirming = null"
                    >Cancel</Button
                >
                <Button
                    data-test="thing-test-ready"
                    @click="begin(confirming ?? [], true)"
                    >It’s ready</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

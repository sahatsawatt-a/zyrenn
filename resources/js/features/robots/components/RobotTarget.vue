<script setup lang="ts">
import { Cable, RadioTower } from '@lucide/vue';
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { Link } from '@/features/things/link';
import type { Thing } from '@/features/things/things';
import { owned } from '@/lib/projects';
import { index as projectThingsIndex } from '@/routes/projects/things';
import { index as thingsIndex } from '@/routes/things';
import type { Robot } from '../useRobot';

// What the panel drives besides the 3D (#147, #148): nothing more, a thing
// on the broker, or a board on USB. Whatever the sliders, keys and moves set
// is sent to it as {"set": {...}}; with "Follow it" the 3D takes where the
// real one says its joints are, so it shows what the real robot does.
const props = defineProps<{ robot: Robot }>();

type Target = 'twin' | 'thing' | 'usb';
const target = ref<Target>('twin');
const TARGETS = [
    { value: 'twin', label: 'Only the 3D' },
    { value: 'thing', label: 'A thing (MQTT)' },
    { value: 'usb', label: 'A board on USB' },
];
const usbOk = typeof navigator !== 'undefined' && 'serial' in navigator;

const link = shallowRef<Link | null>(null);
const things = ref<Thing[]>([]);
const thing = ref('');
const follow = ref(false);
const heard = ref('');
let stopHearing: (() => void) | null = null;

const letGo = () => {
    stopHearing?.();
    stopHearing = null;
    link.value?.close();
    link.value = null;
    heard.value = '';
};

const listen = (made: Link) => {
    link.value = made;
    stopHearing = made.listen((message) => {
        heard.value = JSON.stringify(message).slice(0, 160);

        if (follow.value && message.joints) {
            props.robot.setJoints(message.joints);
        }
    });
};

watch(target, async (now) => {
    letGo();

    if (now === 'thing' && !things.value.length) {
        const answer = await fetch(
            owned(thingsIndex, projectThingsIndex).url(),
            {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            },
        );
        things.value = answer.ok ? (await answer.json()).things : [];
    }
});

watch(thing, async (ref) => {
    letGo();

    if (ref) {
        const { thingLink } = await import('@/features/things/mqttLink');
        listen(thingLink(ref));
    }
});

const plugIn = async () => {
    letGo();

    try {
        const { usbLink } = await import('@/features/things/serialLink');
        listen(await usbLink());
    } catch {
        // No port chosen: nothing to say
    }
};

// What is set, sent on -- at most 20 times a second
let last = '';
let timer = 0;
watch(
    props.robot.targets,
    () => {
        if (!link.value || timer) {
            return;
        }

        timer = window.setTimeout(() => {
            timer = 0;
            const set = props.robot.targets.value;
            const said = JSON.stringify(set);

            if (link.value && said !== last) {
                last = said;
                link.value.send({ set });
            }
        }, 50);
    },
    { deep: true },
);

onBeforeUnmount(() => {
    clearTimeout(timer);
    letGo();
});
</script>

<template>
    <div class="space-y-2 text-xs" data-test="robot-target">
        <TicketPick
            v-model="target"
            compact
            label="Drive"
            :options="TARGETS.filter((each) => each.value !== 'usb' || usbOk)"
            data-test="robot-target-pick"
        />
        <TicketPick
            v-if="target === 'thing'"
            v-model="thing"
            compact
            label="Which thing"
            :placeholder="
                things.length
                    ? 'Pick a thing'
                    : 'No things yet: make one in Things'
            "
            :options="
                things.map((each) => ({
                    value: each.ref_id,
                    label: `${each.name}${each.online ? ' · on' : ''}`,
                }))
            "
        />
        <Button
            v-if="target === 'usb'"
            variant="outline"
            size="sm"
            class="gap-1.5"
            @click="plugIn"
        >
            <Cable class="size-4" /> Choose the board
        </Button>
        <div v-if="link" class="space-y-1">
            <p class="flex items-center gap-1.5">
                <RadioTower class="size-3.5" />
                <span
                    :class="
                        link.state.value === 'error' ? 'text-destructive' : ''
                    "
                >
                    {{
                        link.state.value === 'open'
                            ? 'Connected: what you set goes to it too.'
                            : link.state.value === 'connecting'
                              ? 'Connecting…'
                              : link.problem.value || 'Not connected.'
                    }}
                </span>
            </p>
            <label class="flex items-center gap-2">
                <Switch v-model="follow" aria-label="Follow it" />
                Follow it: the 3D shows where the real one says it is
            </label>
            <p
                v-if="heard"
                class="text-muted-foreground truncate font-mono"
                data-test="robot-target-heard"
            >
                {{ heard }}
            </p>
        </div>
    </div>
</template>

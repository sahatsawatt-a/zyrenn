<script setup lang="ts">
import {
    ChevronDown,
    CircleCheck,
    CircleDashed,
    CircleX,
    Clapperboard,
    Copy,
    EllipsisVertical,
    FlaskConical,
    Monitor,
    MousePointerClick,
    Play,
    Smartphone,
    Tablet,
    TabletSmartphone,
    Trash2,
} from '@lucide/vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import DeviceChoice from '../../DeviceChoice.vue';
import { ask } from '../../http';
import StepsEditor from '../../StepsEditor.vue';
import type { Step } from '../../steps';
import { took } from '../../time';
import { SIZES as SCREEN_SIZES } from '../../types';
import type { Check, Limits, Look, Size, Suite } from '../../types';

// One check of a suite: how it did last time, its name and steps in a line,
// and what can be done with it -- built on by clicking, tested, tried,
// filmed, copied, taken away; opened, where it is done (a screen or a
// device), whom it starts signed in as, and its steps.

const props = defineProps<{
    check: Check;
    suite: Suite;
    canChange: boolean;
    limits: Limits;
    // Whether checks can be done on the server's Android devices
    devices?: boolean;
    // Opened, to change
    open: boolean;
    // A run being asked for, or going: none is started meanwhile
    busy: boolean;
}>();
const emit = defineEmits<{
    toggle: [];
    build: [];
    run: [kind: 'test' | 'demo', trial: boolean];
    copy: [];
    remove: [];
    change: [];
}>();

// How it did the last time it ran, in words
const lastTime = computed(() => {
    const latest = props.suite.latest[props.check.id];

    return latest
        ? latest.ok
            ? 'Passed last time'
            : 'Failed last time'
        : 'Not run yet';
});

const SIZE_ICONS = { desktop: Monitor, tablet: Tablet, phone: Smartphone };
const iconOf = (check: Check) =>
    check.device ? TabletSmartphone : SIZE_ICONS[check.size ?? 'desktop'];

// Where a check is done: on a screen size in the browser, or on a device
const DEVICE = 'device';

function doneOn(check: Check, where: string) {
    if (where === DEVICE) {
        check.device ??= 'any';

        // A new check's empty first page has no use on a device
        if (
            check.steps.length === 1 &&
            check.steps[0].do === 'open' &&
            !/^https?:\/\/[^/\s]+/.test(check.steps[0].url ?? '')
        ) {
            check.steps = [{ do: 'launch', text: '' }];
        }
    } else {
        delete check.device;
        delete check.log_tag;
        check.size = where as Size;
    }

    emit('change');
}

// The page some steps lead to, and what is on it: for picking a step's
// thing -- on a device, its screen as it is now
const lookSteps = (
    steps: Step[],
    title = '',
    size: Size = 'desktop',
    device: string | null = null,
) =>
    ask<Look>(
        { url: props.suite.urls.look, method: 'post' },
        {
            title,
            steps: steps.length ? steps : [{ do: 'shot' }],
            size,
            ...(device ? { device } : {}),
        },
    );
const lookAt = (check: Check, upto: number) =>
    lookSteps(
        check.steps.slice(0, upto),
        check.title,
        check.size,
        check.device ?? null,
    );

// --------------------------------------------------------- Signing in
// In a suite that signs in once a run, each check starts as its first
// sign-in, as another, or signed out; a sign-in's own check starts out
const SIGNED_OUT = '-';

/** Whom this check signs in as, when it is one of the suite's sign-ins. */
const signsInAs = (check: Check) =>
    (props.suite.sign_ins ?? [])
        .filter((one) => one.check === check.id)
        .map((one) => one.name)
        .join(', ');

const startsAs = (check: Check) =>
    check.fresh
        ? SIGNED_OUT
        : (check.as ?? props.suite.sign_ins[0]?.name ?? SIGNED_OUT);

function startAs(check: Check, whom: string) {
    const first = props.suite.sign_ins[0]?.name;

    check.fresh = whom === SIGNED_OUT ? true : undefined;
    check.as = whom === SIGNED_OUT || whom === first ? undefined : whom;
    emit('change');
}
</script>

<template>
    <li data-test="check">
        <div class="flex items-center gap-2 px-3 py-2">
            <Tip :text="lastTime">
                <span class="shrink-0" :aria-label="lastTime">
                    <CircleCheck
                        v-if="suite.latest[check.id]?.ok"
                        class="size-4 text-emerald-600"
                    />
                    <CircleX
                        v-else-if="suite.latest[check.id]"
                        class="size-4 text-red-600"
                    />
                    <CircleDashed v-else class="text-muted-foreground size-4" />
                </span>
            </Tip>
            <button
                type="button"
                class="min-w-0 flex-1 text-left"
                :aria-expanded="open"
                data-test="check-toggle"
                @click="emit('toggle')"
            >
                <span class="block truncate text-sm font-medium">{{
                    check.title || 'Untitled'
                }}</span>
                <span
                    class="text-muted-foreground flex items-center gap-1.5 text-xs"
                >
                    <component :is="iconOf(check)" class="size-3" />
                    {{ check.steps.length }}
                    {{ check.steps.length === 1 ? 'step' : 'steps' }}
                    <template v-if="suite.latest[check.id]"
                        >· {{ took(suite.latest[check.id].took) }}</template
                    >
                </span>
            </button>
            <Tip v-if="canChange" text="Add steps by clicking on the page">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    class="hidden sm:inline-flex"
                    aria-label="Add steps by clicking on the page"
                    data-test="check-build"
                    @click="emit('build')"
                >
                    <MousePointerClick />
                </Button>
            </Tip>
            <Tip v-if="canChange" text="Test only this check">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Test only this check"
                    :disabled="busy"
                    data-test="check-run-one"
                    @click="emit('run', 'test', false)"
                >
                    <Play />
                </Button>
            </Tip>
            <!-- While it is being written: tried, and kept nowhere -->
            <Tip
                v-if="canChange"
                text="Try this check, keeping nothing: not in the runs or health, no tickets, nothing in the Drive"
            >
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Try this check, keeping nothing"
                    :disabled="busy"
                    data-test="check-try"
                    @click="emit('run', 'test', true)"
                >
                    <FlaskConical />
                </Button>
            </Tip>
            <Tip v-if="canChange" text="More for this check">
                <span class="inline-flex">
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="More for this check"
                                data-test="check-menu"
                            >
                                <EllipsisVertical />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                class="sm:hidden"
                                @select="emit('build')"
                                ><MousePointerClick /> Add steps by
                                clicking</DropdownMenuItem
                            >
                            <DropdownMenuItem
                                @select="emit('run', 'demo', false)"
                                ><Clapperboard /> Demo video of this
                                one</DropdownMenuItem
                            >
                            <DropdownMenuItem @select="emit('copy')"
                                ><Copy /> Duplicate</DropdownMenuItem
                            >
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant="destructive"
                                data-test="check-remove"
                                @select="emit('remove')"
                                ><Trash2 /> Remove</DropdownMenuItem
                            >
                        </DropdownMenuContent>
                    </DropdownMenu>
                </span>
            </Tip>
            <ChevronDown
                class="text-muted-foreground hidden size-4 shrink-0 cursor-pointer transition-transform sm:block"
                :class="{ 'rotate-180': open }"
                @click="emit('toggle')"
            />
        </div>

        <div v-if="open" class="space-y-2 border-t px-3 pt-3 pb-3">
            <div class="flex flex-wrap gap-2">
                <Input
                    v-model="check.title"
                    :readonly="!canChange"
                    aria-label="The check's name"
                    class="h-8 min-w-0 flex-1 basis-48"
                    data-test="check-title"
                    @update:model-value="emit('change')"
                />
                <Select
                    :model-value="
                        check.device ? DEVICE : (check.size ?? 'desktop')
                    "
                    :disabled="!canChange"
                    @update:model-value="doneOn(check, String($event))"
                >
                    <SelectTrigger
                        class="w-40 shrink-0"
                        size="sm"
                        aria-label="The screen it is done on"
                        data-test="check-size"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(label, value) in SCREEN_SIZES"
                            :key="value"
                            :value="value"
                            >{{ label }}</SelectItem
                        >
                        <SelectItem
                            v-if="devices || check.device"
                            :value="DEVICE"
                            data-test="check-on-device"
                            >Android device</SelectItem
                        >
                    </SelectContent>
                </Select>
                <DeviceChoice
                    v-if="check.device && devices"
                    :check="check"
                    :readonly="!canChange"
                    @change="emit('change')"
                />
                <!-- Whom it starts signed in as, in a suite that signs in -->
                <p
                    v-if="!check.device && signsInAs(check)"
                    class="text-muted-foreground flex h-8 items-center text-xs"
                    data-test="check-signs-in"
                >
                    Signs in as
                    {{ signsInAs(check) }}
                </p>
                <Select
                    v-else-if="!check.device && suite.sign_ins.length"
                    :model-value="startsAs(check)"
                    :disabled="!canChange"
                    @update:model-value="startAs(check, String($event))"
                >
                    <SelectTrigger
                        class="w-44 shrink-0"
                        size="sm"
                        aria-label="Whom it starts signed in as"
                        data-test="check-starts-as"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in suite.sign_ins"
                            :key="one.name"
                            :value="one.name"
                            >Signed in as {{ one.name }}</SelectItem
                        >
                        <SelectItem :value="SIGNED_OUT">Signed out</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <StepsEditor
                :steps="check.steps"
                :readonly="!canChange"
                :look="(upto) => lookAt(check, upto)"
                :step-limit="
                    Math.min(
                        suite.limits.step ?? limits.default.step,
                        limits.most.step,
                    )
                "
                :step-most="limits.most.step"
                :device="!!check.device"
                @change="emit('change')"
            />
        </div>
    </li>
</template>

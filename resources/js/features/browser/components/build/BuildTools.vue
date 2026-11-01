<script setup lang="ts">
import {
    ArrowLeft,
    AtSign,
    Camera,
    ChevronDown,
    CornerDownLeft,
    Eye,
    EyeOff,
    Keyboard,
    Move,
    MousePointer2,
    MousePointerClick,
    MoveDown,
    Undo2,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { DEVICE_KEYS, KEYS } from '../../steps';
import type { Step } from '../../steps';
import type { Look } from '../../types';

// Above the page while a check is built by clicking: what a click on the page
// does, and the steps of no thing on it -- a key, scrolling, going back, what
// should be gone, what the address has, a picture -- and taking the last back.

const mode = defineModel<'click' | 'hover' | 'see' | 'drag'>('mode', {
    required: true,
});
// What should be gone, written: kept while the dialog is, though not added
const goneText = defineModel<string>('goneText', { required: true });

const props = defineProps<{
    // On a device (its serial or model), rather than a page
    onDevice: string | null;
    // What the browser is doing now, in words
    doing: string | null;
    pageId: string | null;
    page: Look | null;
    // How many steps there are so far
    count: number;
    // Does a step on the page, and says whether it worked and was kept
    attempt: (step: Step) => Promise<boolean>;
}>();
const emit = defineEmits<{ picture: []; undo: [] }>();

// ------------------------------------------------------------ Steps of no thing
// Written rather than picked: what should be gone, what the address has
const goneOpen = ref(false);
const addressText = ref('');
const addressOpen = ref(false);

watch(addressOpen, (now) => {
    if (now && props.page) {
        try {
            addressText.value = new URL(props.page.url).pathname;
        } catch {
            addressText.value = '';
        }
    }
});

async function expectGone() {
    const target = goneText.value.trim();

    if (target && (await props.attempt({ do: 'gone', target }))) {
        goneText.value = '';
        goneOpen.value = false;
    }
}

async function expectAddress() {
    const text = addressText.value.trim();

    if (text && (await props.attempt({ do: 'address', text }))) {
        addressOpen.value = false;
    }
}

// On a device: a tap, or expecting to see
const shownModes = computed(() =>
    props.onDevice
        ? MODES.filter(
              (one) => one.value === 'click' || one.value === 'see',
          ).map((one) =>
              one.value === 'click'
                  ? {
                        ...one,
                        label: 'Tap',
                        title: 'A tap on the screen taps it on the device',
                    }
                  : one,
          )
        : MODES,
);

const MODES = [
    {
        value: 'click' as const,
        label: 'Click',
        icon: MousePointerClick,
        title: 'A click on the page clicks it there',
        test: 'build-click',
    },
    {
        value: 'hover' as const,
        label: 'Point at',
        icon: MousePointer2,
        title: 'A click on the page holds the pointer over it: a menu that opens on its own',
        test: 'build-hover',
    },
    {
        value: 'drag' as const,
        label: 'Drag',
        icon: Move,
        title: 'Click what to drag, then what to drop it onto',
        test: 'build-drag',
    },
    {
        value: 'see' as const,
        label: 'Expect to see',
        icon: Eye,
        title: 'A click on the page makes a step that it must be there',
        test: 'build-see',
    },
];
</script>

<template>
    <div class="flex flex-wrap items-center gap-2">
        <SegmentTabs
            v-model="mode"
            :options="shownModes"
            label="A click on the page"
        />
        <div class="bg-border hidden h-6 w-px sm:block" />
        <div class="flex">
            <Tip text="Press Enter">
                <Button
                    variant="outline"
                    size="sm"
                    class="rounded-r-none"
                    :disabled="!!doing || !pageId"
                    data-test="build-enter"
                    @click="attempt({ do: 'press', key: 'Enter' })"
                >
                    <CornerDownLeft /> Enter
                </Button>
            </Tip>
            <Tip text="Press another key">
                <span class="inline-flex">
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button
                                variant="outline"
                                size="sm"
                                class="rounded-l-none border-l-0 px-1.5"
                                :disabled="!!doing || !pageId"
                                aria-label="Press another key"
                                data-test="build-key"
                            >
                                <ChevronDown />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                            <DropdownMenuItem
                                v-for="key in onDevice ? DEVICE_KEYS : KEYS"
                                :key="key"
                                @select="attempt({ do: 'press', key })"
                                ><Keyboard /> Press {{ key }}</DropdownMenuItem
                            >
                        </DropdownMenuContent>
                    </DropdownMenu>
                </span>
            </Tip>
        </div>
        <Tip v-if="onDevice" text="Scroll a screen down">
            <Button
                variant="outline"
                size="sm"
                :disabled="!!doing || !pageId"
                data-test="build-scroll"
                @click="attempt({ do: 'scroll' })"
            >
                <MoveDown /> Scroll
            </Button>
        </Tip>
        <Tip
            :text="
                onDevice
                    ? 'Go back, as the device’s back button does'
                    : 'Go back to the page before'
            "
        >
            <Button
                variant="outline"
                size="sm"
                :disabled="!!doing || !pageId"
                data-test="build-back"
                @click="attempt({ do: 'back' })"
            >
                <ArrowLeft /> Back
            </Button>
        </Tip>
        <Tip text="Expect something not to be on the page: an error, a spinner">
            <span class="inline-flex">
                <Popover v-model:open="goneOpen">
                    <PopoverTrigger as-child>
                        <Button
                            variant="outline"
                            size="sm"
                            :disabled="!!doing || !pageId"
                            data-test="build-gone"
                        >
                            <EyeOff /> Expect gone
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent class="w-72" align="start">
                        <form class="space-y-2" @submit.prevent="expectGone">
                            <p class="text-sm font-medium">Expect not to see</p>
                            <Input
                                v-model="goneText"
                                placeholder="An error, “Loading…”"
                                class="h-8"
                                data-test="build-gone-text"
                            />
                            <Button
                                type="submit"
                                size="sm"
                                class="w-full"
                                :disabled="!goneText.trim() || !!doing"
                                >Add</Button
                            >
                        </form>
                    </PopoverContent>
                </Popover>
            </span>
        </Tip>
        <Tip
            v-if="!onDevice"
            text="Expect the page's address to have some words in it"
        >
            <span class="inline-flex">
                <Popover v-model:open="addressOpen">
                    <PopoverTrigger as-child>
                        <Button
                            variant="outline"
                            size="sm"
                            :disabled="!!doing || !pageId"
                            data-test="build-address-check"
                        >
                            <AtSign /> Expect address
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent class="w-72" align="start">
                        <form class="space-y-2" @submit.prevent="expectAddress">
                            <p class="text-sm font-medium">
                                Expect the address to have
                            </p>
                            <Input
                                v-model="addressText"
                                placeholder="/thank-you"
                                class="h-8 font-mono text-xs"
                                data-test="build-address-text"
                            />
                            <Button
                                type="submit"
                                size="sm"
                                class="w-full"
                                :disabled="!addressText.trim() || !!doing"
                                >Add</Button
                            >
                        </form>
                    </PopoverContent>
                </Popover>
            </span>
        </Tip>
        <Tip text="Take a picture of the page here">
            <Button
                variant="outline"
                size="sm"
                :disabled="!!doing"
                data-test="build-shot"
                @click="emit('picture')"
            >
                <Camera /> Picture
            </Button>
        </Tip>
        <Button
            variant="ghost"
            size="sm"
            :disabled="!!doing || count <= (onDevice ? 0 : 1)"
            data-test="build-undo"
            @click="emit('undo')"
        >
            <Undo2 /> Undo
        </Button>
    </div>
</template>

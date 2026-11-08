<script setup lang="ts">
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import {
    Activity,
    BellRing,
    Cable,
    FileCode2,
    Pencil,
    RadioTower,
} from '@lucide/vue';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    watch,
    watchEffect,
} from 'vue';
import NameDialog from '@/components/common/NameDialog.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import type { Segment } from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import ThingAlerts from '@/features/things/ThingAlerts.vue';
import ThingLive from '@/features/things/ThingLive.vue';
import ThingParts from '@/features/things/ThingParts.vue';
import ThingProgram from '@/features/things/ThingProgram.vue';
import ThingTests from '@/features/things/ThingTests.vue';
import type {
    BrokerInfo,
    Thing,
    ThingCatalogue,
} from '@/features/things/things';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import { formatRelativeTime } from '@/lib/utils';
import { update } from '@/routes/things';

// One thing on a page of its own (#178): its name, whether it is on, its
// board, and room for Stop all at the top; below, a tab for each side of it
// -- Live (its readings as they come), Wired to it (its parts, #168),
// Program (how it logs in, its sketch) -- the one open kept in the address
// (?tab=wired). The rest of the workbench comes in as tabs of its own.

const props = defineProps<{
    thing: Thing;
    broker: BrokerInfo;
    catalogue: ThingCatalogue;
    can: { manage: boolean };
    urls: { list: string };
}>();

watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            { title: 'Things', href: props.urls.list },
            { title: props.thing.name, href: '' },
        ],
    }),
);

type Tab = 'live' | 'wired' | 'program' | 'alerts';

const TABS: Segment<Tab>[] = [
    { value: 'live', label: 'Live', icon: Activity, test: 'thing-tab-live' },
    {
        value: 'wired',
        label: 'Wired to it',
        icon: Cable,
        test: 'thing-tab-wired',
    },
    {
        value: 'program',
        label: 'Program',
        icon: FileCode2,
        test: 'thing-tab-program',
    },
    // Its simple alerts (#173)
    {
        value: 'alerts',
        label: 'Alerts',
        icon: BellRing,
        test: 'thing-tab-alerts',
    },
];

const asked = new URLSearchParams(
    typeof window === 'undefined' ? '' : window.location.search,
).get('tab');
const tab = ref<Tab>(
    TABS.some((each) => each.value === asked) ? (asked as Tab) : 'live',
);

// The tab kept in the address, so a link opens on it
watch(tab, (now) => {
    const url = new URL(window.location.href);

    if (now === 'live') {
        url.searchParams.delete('tab');
    } else {
        url.searchParams.set('tab', now);
    }

    window.history.replaceState(window.history.state, '', url);
});

// ---- whether it is on: from the page, at once as it changes (ListChanged), kept
// fresh, and from its link
// Asked again behind the person's back -- its news, a moment after opening, every
// 15 s -- only when nothing is open: a menu, a list to pick from or a dialog
// would be closed by the redraw. The next one catches up
function freshen() {
    if (
        document.visibilityState === 'visible' &&
        !document.querySelector(
            '[role="listbox"], [role="menu"], [role="dialog"]',
        )
    ) {
        router.reload({ only: ['thing'] });
    }
}

useSpaceChanges(['things'], freshen);
const linked = ref('closed');
let fresh: ReturnType<typeof setInterval> | null = null;

// A thing that came on or went off while this page was opening -- its news
// broadcast before the page was listening -- is caught a moment after
let opening: ReturnType<typeof setTimeout> | null = null;

onMounted(() => {
    opening = setTimeout(freshen, 2000);
    fresh = setInterval(freshen, 15_000);
});
onBeforeUnmount(() => opening && clearTimeout(opening));
onBeforeUnmount(() => fresh && clearInterval(fresh));

const seen = computed(() =>
    props.thing.online
        ? 'On now'
        : props.thing.last_seen_at
          ? `Seen ${formatRelativeTime(props.thing.last_seen_at)}`
          : 'Not seen yet',
);
const boardName = computed(() =>
    props.thing.settings.board === 'uno' ? 'Arduino Uno' : 'ESP32 DevKit',
);

// ---- renamed in place
const renaming = ref(false);

function rename(name: string) {
    router.patch(
        update(props.thing.ref_id).url,
        { name },
        {
            preserveScroll: true,
            onSuccess: () => (renaming.value = false),
        },
    );
}
</script>

<template>
    <Head :title="thing.name" />

    <div
        class="mx-auto grid w-full max-w-4xl gap-4 p-4 md:p-6"
        data-test="thing-page"
    >
        <!-- Its name, whether it is on, its board; Stop all comes here (#172) -->
        <header class="flex flex-wrap items-center gap-3">
            <span
                class="bg-primary/10 text-primary relative flex size-10 shrink-0 items-center justify-center rounded-lg"
            >
                <RadioTower class="size-5" />
                <span
                    class="ring-background absolute -top-0.5 -right-0.5 size-3 rounded-full ring-2"
                    :class="
                        thing.online
                            ? 'bg-emerald-500'
                            : 'bg-muted-foreground/40'
                    "
                    data-test="thing-online"
                    :data-online="thing.online"
                />
            </span>
            <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1">
                    <h1
                        class="truncate text-lg font-semibold"
                        data-test="thing-name"
                    >
                        {{ thing.name }}
                    </h1>
                    <Tip v-if="can.manage" text="Rename it">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Rename it"
                            data-test="thing-rename"
                            @click="renaming = true"
                        >
                            <Pencil />
                        </Button>
                    </Tip>
                </div>
                <p
                    class="text-muted-foreground truncate text-xs"
                    data-test="thing-seen"
                >
                    {{ seen }} · {{ boardName }} · {{ thing.ref_id }}
                </p>
            </div>
        </header>

        <!-- Its sides: a menu on a phone, tabs where there is room -->
        <Select v-model="tab">
            <SelectTrigger
                class="sm:hidden"
                aria-label="Side of it"
                data-test="thing-tab-menu"
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="each in TABS"
                    :key="each.value"
                    :value="each.value"
                    >{{ each.label }}</SelectItem
                >
            </SelectContent>
        </Select>
        <!-- (its own CSS says how it shows: hidden from round it, on a phone) -->
        <div class="max-sm:hidden">
            <SegmentTabs v-model="tab" :options="TABS" label="Thing" />
        </div>

        <!-- Live stays joined while another tab is open: its graphs go on -->
        <section v-show="tab === 'live'" data-test="thing-live">
            <ThingLive
                :thing="thing"
                :broker="broker"
                :can-manage="can.manage"
                @state="linked = $event"
            />
        </section>

        <section
            v-if="tab === 'wired'"
            class="grid gap-6"
            data-test="thing-wired"
        >
            <ThingParts
                :thing="thing"
                :catalogue="catalogue"
                :can-manage="can.manage"
                @saved="router.reload({ only: ['thing'] })"
            />
            <!-- Each part's guided test, and its last result (#171) -->
            <ThingTests :thing="thing" :can-manage="can.manage" />
        </section>

        <section v-if="tab === 'alerts'" data-test="thing-alerts-tab">
            <ThingAlerts :thing="thing" :can-manage="can.manage" />
        </section>

        <section v-if="tab === 'program'" data-test="thing-program">
            <ThingProgram :thing="thing" :can-manage="can.manage" />
        </section>
    </div>

    <NameDialog
        v-model:open="renaming"
        title="Rename"
        submit-label="Rename"
        :initial="thing.name"
        @submit="rename"
    />
</template>

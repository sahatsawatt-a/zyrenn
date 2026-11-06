<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import type { SongContent } from '../../lib/song';
import type { StudioPlan } from '../../composables/useStudio';
import BusInspector from './BusInspector.vue';
import MasterPanel from './MasterPanel.vue';
import MixerView from './MixerView.vue';
import SoundCheckPanel from './SoundCheckPanel.vue';
import TrackInspector from './TrackInspector.vue';

// The studio for making a song with every control. The same three views on any
// screen, each laid out for it: on a computer, the panel stays beside what it is
// about; on a tablet it slides in over the side; on a phone it takes the screen
// and the console becomes a list of cards.

const props = defineProps<{
    content: SongContent;
    studio: StudioPlan;
    selected: string | null;
    editable: boolean;
}>();

const emit = defineEmits<{ select: [id: string] }>();

type View = 'arrange' | 'mixer' | 'check';

const view = ref<View>('mixer');
const panel = ref<'track' | 'master' | 'bus'>('track');
const busOpen = ref<string | null>(null);
const sheetOpen = ref(false);

const phone = useMediaQuery('(max-width: 640px)');
const roomy = useMediaQuery('(min-width: 1180px)');

const track = computed(
    () => props.content.tracks.find((one) => one.id === props.selected) ?? null,
);

// A track picked anywhere, Arrange too, is what the panel is about
watch(
    () => props.selected,
    () => (panel.value = 'track'),
);

/** A track picked in Arrange, the one already chosen too. */
const pick = (id: string) => {
    emit('select', id);
    panel.value = 'track';
};

const open = (id: string) => {
    emit('select', id);
    panel.value = 'track';
    view.value = view.value === 'check' ? 'mixer' : view.value;
    sheetOpen.value = !roomy.value;
};

const openMaster = () => {
    panel.value = 'master';
    sheetOpen.value = !roomy.value;
};

const openBus = (id: string) => {
    busOpen.value = id;
    panel.value = 'bus';
    sheetOpen.value = !roomy.value;
};

const bus = computed(
    () => props.content.buses?.find((one) => one.id === busOpen.value) ?? null,
);

const title = computed(() =>
    panel.value === 'master'
        ? 'Master'
        : panel.value === 'bus'
          ? (bus.value?.name ?? 'Bus')
          : (track.value?.name ?? 'Track'),
);
</script>

<template>
    <div
        class="flex flex-col gap-3 [&_.app-range]:touch-pan-y"
        data-test="music-studio"
    >
        <SegmentTabs
            v-model="view"
            :options="[
                {
                    value: 'arrange',
                    label: 'Arrange',
                    test: 'music-view-arrange',
                },
                { value: 'mixer', label: 'Mixer', test: 'music-view-mixer' },
                {
                    value: 'check',
                    label: 'Sound check',
                    test: 'music-view-check',
                },
            ]"
            label="What to work on"
        />

        <div class="flex items-start gap-3">
            <div class="min-w-0 flex-1">
                <MixerView
                    v-if="view === 'mixer'"
                    :content="content"
                    :studio="studio"
                    :selected="selected"
                    :panel="panel"
                    :editable="editable"
                    :phone="phone"
                    @pick="open"
                    :bus-open="busOpen"
                    @master="openMaster"
                    @bus="openBus"
                />
                <SoundCheckPanel
                    v-else-if="view === 'check'"
                    :content="content"
                    :studio="studio"
                    :editable="editable"
                    @track="open"
                />
                <div v-else class="flex flex-col gap-3">
                    <slot name="arrange" :select="pick" />
                </div>
            </div>

            <!-- A computer: it stays beside the work -->
            <aside
                v-if="roomy && view !== 'check'"
                class="bg-card sticky top-3 max-h-[calc(100vh-1.5rem)] w-80 shrink-0 overflow-y-auto rounded-lg border p-3"
                data-test="music-side-panel"
            >
                <h2 class="mb-3 text-sm font-semibold">{{ title }}</h2>
                <MasterPanel
                    v-if="panel === 'master'"
                    :studio="studio.studio"
                    :playing="studio.playing.value"
                    :content="content"
                    :editable="editable"
                />
                <BusInspector
                    v-else-if="panel === 'bus' && bus"
                    :key="bus.id"
                    :bus="bus"
                    :content="content"
                    :editable="editable"
                    :studio="studio.studio"
                    :playing="studio.playing.value"
                    @gone="openMaster"
                />
                <TrackInspector
                    v-else-if="track"
                    :studio="studio.studio"
                    :playing="studio.playing.value"
                    :key="track.id"
                    :track="track"
                    :content="content"
                    :editable="editable"
                />
                <p v-else class="text-muted-foreground text-sm">
                    Pick a track to see all of its sound.
                </p>
            </aside>
        </div>

        <!-- A tablet or a phone: it comes in over the work when asked for -->
        <Sheet v-if="!roomy" v-model:open="sheetOpen">
            <SheetContent
                :side="phone ? 'bottom' : 'right'"
                class="[&_.app-range]:touch-pan-y [&>button:last-child]:p-2"
                :class="phone ? 'h-[90dvh]' : 'w-96 sm:max-w-96'"
                data-test="music-sheet"
                @open-auto-focus.prevent
            >
                <SheetHeader>
                    <SheetTitle>{{ title }}</SheetTitle>
                    <SheetDescription class="sr-only">
                        All of its sound.
                    </SheetDescription>
                </SheetHeader>
                <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                    <MasterPanel
                        v-if="panel === 'master'"
                        :studio="studio.studio"
                        :playing="studio.playing.value"
                        :content="content"
                        :editable="editable"
                    />
                    <BusInspector
                        v-else-if="panel === 'bus' && bus"
                        :key="bus.id"
                        :bus="bus"
                        :content="content"
                        :editable="editable"
                        :studio="studio.studio"
                        :playing="studio.playing.value"
                        @gone="openMaster"
                    />
                    <TrackInspector
                        v-else-if="track"
                        :studio="studio.studio"
                        :playing="studio.playing.value"
                        :key="track.id"
                        :track="track"
                        :content="content"
                        :editable="editable"
                    />
                </div>
            </SheetContent>
        </Sheet>
    </div>
</template>

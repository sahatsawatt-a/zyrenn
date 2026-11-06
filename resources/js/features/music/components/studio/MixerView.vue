<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { SlidersHorizontal } from '@lucide/vue';
import { hasEq, masterLevel } from '../../lib/mix';
import { newId } from '../../lib/song';
import type { SongContent, Track } from '../../lib/song';
import type { StudioPlan } from '../../composables/useStudio';
import LevelMeter from './LevelMeter.vue';
import VerticalFader from './VerticalFader.vue';

// Every track's level side by side. On a computer or a tablet, a console of
// channels standing up, sideways if there are many; on a phone, a card each one
// above the other, with the fader across, as a thumb reaches it.

const props = defineProps<{
    content: SongContent;
    studio: StudioPlan;
    selected: string | null;
    panel: 'track' | 'master' | 'bus';
    busOpen?: string | null;
    editable: boolean;
    phone: boolean;
}>();

const emit = defineEmits<{
    pick: [id: string];
    master: [];
    bus: [id: string];
}>();

const db = (value: number) => `${value > 0 ? '+' : ''}${value} dB`;
const playing = computed(() => props.studio.playing.value);

/** What it has on it, short enough to sit under its name. */
const onIt = (track: Track) =>
    [
        hasEq(track) || track.chain?.eq?.on ? 'EQ' : '',
        track.chain?.comp?.on ? 'Comp' : '',
        (track.comp ?? 0) > 0 ? 'Comp' : '',
        (track.duck ?? 0) > 0 ? 'Duck' : '',
        track.levels?.length ? 'Drawn' : '',
    ].filter(Boolean);

const buses = computed(() => props.content.buses ?? []);

const addBus = () => {
    const at = buses.value.length + 1;
    const bus = {
        id: newId(),
        name: `Bus ${at}`,
        volume: 0,
        pan: 0,
    };

    props.content.buses = [...buses.value, bus];
    emit('bus', bus.id);
};

const isOn = (track: Track) =>
    props.panel === 'track' && props.selected === track.id;
</script>

<template>
    <!-- A phone: cards -->
    <div
        v-if="phone"
        class="grid gap-2"
        data-test="music-mixer"
        data-look="cards"
    >
        <div
            v-for="track in content.tracks"
            :key="track.id"
            class="bg-card grid gap-2 rounded-lg border p-3"
            data-test="music-channel"
        >
            <div class="flex items-center gap-1">
                <button
                    type="button"
                    class="min-w-0 flex-1 truncate text-left text-sm font-medium"
                    data-test="music-channel-open"
                    @click="emit('pick', track.id)"
                >
                    {{ track.name || 'Untitled' }}
                </button>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-pressed="track.mute"
                    aria-label="Mute"
                    :class="
                        track.mute ? 'bg-destructive/15 text-destructive' : ''
                    "
                    :disabled="!editable"
                    data-test="music-channel-mute"
                    @click="track.mute = !track.mute"
                >
                    M
                </Button>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-pressed="track.solo"
                    aria-label="Solo"
                    :class="track.solo ? 'bg-primary/15 text-primary' : ''"
                    :disabled="!editable"
                    data-test="music-channel-solo"
                    @click="track.solo = !track.solo"
                >
                    S
                </Button>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="All its sound"
                    data-test="music-channel-settings"
                    @click="emit('pick', track.id)"
                >
                    <SlidersHorizontal />
                </Button>
            </div>
            <LevelMeter
                :read="() => studio.studio.trackLevel(track.id)"
                :playing="playing"
            />
            <RangeField
                v-model="track.volume"
                :label="`${track.name} loudness`"
                :min="-40"
                :max="6"
                :step="0.5"
                :format="db"
                :disabled="!editable"
            />
            <p v-if="onIt(track).length" class="text-muted-foreground text-xs">
                {{ onIt(track).join(' · ') }}
            </p>
        </div>
        <div
            v-for="bus in buses"
            :key="bus.id"
            class="bg-muted/40 grid gap-2 rounded-lg border p-3"
            data-test="music-bus"
        >
            <button
                type="button"
                class="text-left text-sm font-medium"
                data-test="music-bus-open"
                @click="emit('bus', bus.id)"
            >
                {{ bus.name }}
            </button>
            <LevelMeter
                :read="() => studio.studio.busLevel(bus.id)"
                :playing="playing"
            />
            <RangeField
                v-model="bus.volume"
                :label="`${bus.name} loudness`"
                :min="-40"
                :max="6"
                :step="0.5"
                :format="db"
                :disabled="!editable"
            />
        </div>
        <Button
            v-if="editable"
            variant="outline"
            size="sm"
            data-test="music-add-bus"
            @click="addBus"
        >
            Add a bus
        </Button>
        <button
            type="button"
            class="bg-card grid gap-2 rounded-lg border p-3 text-left"
            data-test="music-master-open"
            @click="emit('master')"
        >
            <span class="flex items-center justify-between text-sm font-medium">
                Master
                <span class="text-muted-foreground font-normal">
                    {{ db(masterLevel(content)) }}
                </span>
            </span>
            <LevelMeter
                :read="() => studio.studio.masterLevelNow()"
                :playing="playing"
            />
        </button>
    </div>

    <!-- A computer or a tablet: a console -->
    <div
        v-else
        class="bg-card flex gap-px overflow-x-auto rounded-lg border p-2"
        data-test="music-mixer"
        data-look="console"
    >
        <div
            v-for="track in content.tracks"
            :key="track.id"
            class="grid h-80 w-24 shrink-0 grid-rows-[auto_1fr_auto_auto] gap-2 rounded-md p-2"
            :class="isOn(track) ? 'bg-accent' : ''"
            data-test="music-channel"
        >
            <button
                type="button"
                class="min-w-0 truncate text-center text-xs font-medium"
                :title="track.name"
                data-test="music-channel-open"
                @click="emit('pick', track.id)"
            >
                {{ track.name || 'Untitled' }}
            </button>
            <div class="flex min-h-0 justify-center gap-2">
                <LevelMeter
                    vertical
                    :read="() => studio.studio.trackLevel(track.id)"
                    :playing="playing"
                />
                <VerticalFader
                    v-model="track.volume"
                    :label="`${track.name} loudness`"
                    :disabled="!editable"
                />
            </div>
            <p class="text-muted-foreground text-center text-xs tabular-nums">
                {{ db(track.volume) }}
            </p>
            <div class="flex justify-center gap-1">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-pressed="track.mute"
                    aria-label="Mute"
                    :class="
                        track.mute ? 'bg-destructive/15 text-destructive' : ''
                    "
                    :disabled="!editable"
                    data-test="music-channel-mute"
                    @click="track.mute = !track.mute"
                >
                    M
                </Button>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-pressed="track.solo"
                    aria-label="Solo"
                    :class="track.solo ? 'bg-primary/15 text-primary' : ''"
                    :disabled="!editable"
                    data-test="music-channel-solo"
                    @click="track.solo = !track.solo"
                >
                    S
                </Button>
            </div>
        </div>
        <div
            v-for="bus in buses"
            :key="bus.id"
            class="grid h-80 w-24 shrink-0 grid-rows-[auto_1fr_auto_auto] gap-2 rounded-md p-2"
            :class="
                panel === 'bus' && busOpen === bus.id
                    ? 'bg-accent'
                    : 'bg-muted/40'
            "
            data-test="music-bus"
        >
            <button
                type="button"
                class="min-w-0 truncate text-center text-xs font-medium"
                :title="bus.name"
                data-test="music-bus-open"
                @click="emit('bus', bus.id)"
            >
                {{ bus.name }}
            </button>
            <div class="flex min-h-0 justify-center gap-2">
                <LevelMeter
                    vertical
                    :read="() => studio.studio.busLevel(bus.id)"
                    :playing="playing"
                />
                <VerticalFader
                    v-model="bus.volume"
                    :label="`${bus.name} loudness`"
                    :disabled="!editable"
                />
            </div>
            <p class="text-muted-foreground text-center text-xs tabular-nums">
                {{ db(bus.volume) }}
            </p>
            <div class="flex justify-center gap-1">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-pressed="Boolean(bus.mute)"
                    aria-label="Mute"
                    :class="
                        bus.mute ? 'bg-destructive/15 text-destructive' : ''
                    "
                    :disabled="!editable"
                    @click="bus.mute = !bus.mute"
                >
                    M
                </Button>
            </div>
        </div>
        <div
            class="border-border ml-1 grid h-80 w-24 shrink-0 grid-rows-[auto_1fr_auto_2rem] gap-2 rounded-md border-l p-2"
            :class="panel === 'master' ? 'bg-accent' : ''"
        >
            <button
                type="button"
                class="text-center text-xs font-medium"
                data-test="music-master-open"
                @click="emit('master')"
            >
                Master
            </button>
            <div class="flex min-h-0 justify-center gap-2">
                <LevelMeter
                    vertical
                    :read="() => studio.studio.masterLevelNow()"
                    :playing="playing"
                />
                <VerticalFader
                    :model-value="masterLevel(content)"
                    label="Whole song"
                    :min="-24"
                    :max="12"
                    :disabled="!editable"
                    @update:model-value="content.master = $event"
                />
            </div>
            <p class="text-muted-foreground text-center text-xs tabular-nums">
                {{ db(masterLevel(content)) }}
            </p>
            <!-- Where a channel has its M and S: the faders line up -->
            <span />
        </div>
        <Button
            v-if="editable"
            variant="outline"
            size="sm"
            class="ml-2 shrink-0 self-start"
            data-test="music-add-bus"
            @click="addBus"
        >
            Add a bus
        </Button>
    </div>
</template>

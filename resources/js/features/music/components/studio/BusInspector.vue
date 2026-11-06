<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Studio } from '../../engine/studio';
import type { Bus, SongContent } from '../../lib/song';
import MasterChainControls from './MasterChainControls.vue';

// A bus: tracks mixed together, or a copy of them worked on apart.

const props = defineProps<{
    bus: Bus;
    content: SongContent;
    editable: boolean;
    studio?: Studio;
    playing?: boolean;
}>();

const emit = defineEmits<{ gone: [] }>();

const db = (value: number) => `${value > 0 ? '+' : ''}${value} dB`;
const side = (value: number) =>
    value === 0
        ? 'Middle'
        : `${Math.round(Math.abs(value) * 100)}% ${value < 0 ? 'left' : 'right'}`;

// Those going to it go to the master, and nothing sends to it any more
const remove = () => {
    for (const track of props.content.tracks) {
        if (track.output === props.bus.id) {
            track.output = undefined;
        }

        track.sends = track.sends?.filter((send) => send.bus !== props.bus.id);
    }

    props.content.buses = (props.content.buses ?? []).filter(
        (one) => one.id !== props.bus.id,
    );
    emit('gone');
};
</script>

<template>
    <div class="grid gap-4" data-test="music-bus-inspector">
        <div class="grid gap-1">
            <Label :for="`studio-bus-${bus.id}`">Name</Label>
            <Input
                :id="`studio-bus-${bus.id}`"
                v-model="bus.name"
                :disabled="!editable"
                data-test="music-bus-name"
            />
        </div>
        <section class="grid gap-2">
            <div class="grid gap-1">
                <Label>Loudness</Label>
                <RangeField
                    v-model="bus.volume"
                    label="Loudness"
                    :min="-60"
                    :max="6"
                    :step="0.5"
                    :format="db"
                    :disabled="!editable"
                />
            </div>
            <div class="grid gap-1">
                <Label>Left or right</Label>
                <RangeField
                    v-model="bus.pan"
                    label="Left or right"
                    :min="-1"
                    :max="1"
                    :step="0.05"
                    :format="side"
                    :disabled="!editable"
                />
            </div>
        </section>
        <p class="text-muted-foreground text-xs">
            Open a track to send it here, or to make this where it goes.
        </p>
        <MasterChainControls
            :holder="bus"
            field="chain"
            :editable="editable"
            :playing="Boolean(playing)"
            :reading="studio ? () => studio!.busTaken(bus.id) : undefined"
            :keys="
                content.tracks.map((one) => ({ id: one.id, name: one.name }))
            "
        />
        <Button
            v-if="editable"
            variant="outline"
            size="sm"
            data-test="music-bus-delete"
            @click="remove"
        >
            Remove this bus
        </Button>
    </div>
</template>

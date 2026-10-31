<script setup lang="ts">
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import LightTint from './LightTint.vue';
import type { Live, Motion, Tint } from './motion';
import { shines, tints } from './motion';
import PartModel from './PartModel.vue';
import RoomLights from './RoomLights.vue';
import SeeItWork from './SeeItWork.vue';

// A part in 3D as large as the window lets it be: turned and looked round
// close up, from a picked breadboard part or the Parts page. What it is rated
// for, if given, beside it on a wide screen and under it on a narrow one.
// What moves in it shown working at a click; on a circuit, as it is there.
// What shines seen with the room's lights out.
defineProps<{
    title: string;
    about?: string;
    source: string;
    motion?: Motion[];
    live?: Live;
}>();

const open = defineModel<boolean>('open', { required: true });
const playing = defineModel<boolean>('playing', { default: false });
const lightsOut = defineModel<boolean>('lightsOut', { default: false });
const tint = defineModel<Tint>('tint', { default: 'warm' });
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-3 p-4 sm:max-w-[calc(100vw-4rem)] sm:p-5 lg:max-w-6xl"
            data-test="part-model-dialog"
        >
            <DialogHeader class="pr-8">
                <DialogTitle>{{ title }}</DialogTitle>
                <DialogDescription v-if="about">{{ about }}</DialogDescription>
            </DialogHeader>
            <div
                class="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row"
                :class="{
                    'overflow-y-auto lg:overflow-visible': $slots.default,
                }"
            >
                <div
                    class="relative min-h-64 flex-1 overflow-hidden rounded-md border"
                    data-test="part-model-dialog-view"
                >
                    <PartModel
                        :source="source"
                        :motion="motion"
                        :playing="playing"
                        :live="live"
                        :lights-out="lightsOut"
                        :tint="tint"
                    />
                    <div
                        v-if="motion?.length"
                        class="absolute top-2 right-2 flex gap-1"
                    >
                        <LightTint v-if="tints(motion)" v-model="tint" />
                        <RoomLights v-if="shines(motion)" v-model="lightsOut" />
                        <SeeItWork v-model="playing" />
                    </div>
                </div>
                <div v-if="$slots.default" class="lg:w-72 lg:overflow-y-auto">
                    <slot />
                </div>
            </div>
        </DialogContent>
    </Dialog>
</template>

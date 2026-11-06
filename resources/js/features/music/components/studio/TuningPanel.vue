<script setup lang="ts">
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { TUNING_PRESETS, readScala } from '../../lib/perform';
import type { SongContent } from '../../lib/song';

// How the song's keys are tuned: where A is, and a scale other than twelve equal
// notes, from a list or a Scala (.scl) file. Drums aren't tuned.

const props = defineProps<{ content: SongContent; editable: boolean }>();

const CUSTOM = 'file';

const a4 = computed({
    get: () => props.content.tuning?.a4 ?? 440,
    set: (value: number) => {
        props.content.tuning = {
            ...props.content.tuning,
            a4: value === 440 ? undefined : value,
        };
    },
});

const picked = computed({
    get: () => {
        const name = props.content.tuning?.name;

        if (!name) {
            return 'equal';
        }

        return (
            TUNING_PRESETS.find((one) => one.tuning?.name === name)?.key ??
            CUSTOM
        );
    },
    set: (key: string) => {
        const preset = TUNING_PRESETS.find((one) => one.key === key);

        if (preset) {
            const a4Now = props.content.tuning?.a4;

            props.content.tuning =
                preset.tuning || a4Now
                    ? { ...preset.tuning, a4: a4Now }
                    : undefined;
        }
    },
});

const file = ref<HTMLInputElement | null>(null);

const readFile = async (event: Event) => {
    const chosen = (event.target as HTMLInputElement).files?.[0];

    if (!chosen) {
        return;
    }

    const read = readScala(await chosen.text());

    if (!read) {
        toast.error('That couldn’t be read as a Scala (.scl) tuning.');

        return;
    }

    props.content.tuning = {
        a4: props.content.tuning?.a4,
        root: 60,
        white: read.cents.length === 7,
        ...read,
    };
};
</script>

<template>
    <section class="grid gap-1.5 border-t pt-3" data-test="music-tuning">
        <Label>Tuning</Label>
        <Select v-model="picked" :disabled="!editable">
            <SelectTrigger class="w-full" data-test="music-tuning-pick">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="one in TUNING_PRESETS"
                    :key="one.key"
                    :value="one.key"
                >
                    {{ one.label }}
                </SelectItem>
                <SelectItem v-if="picked === CUSTOM" :value="CUSTOM">
                    {{ content.tuning?.name }}
                </SelectItem>
            </SelectContent>
        </Select>
        <div class="grid gap-0.5">
            <span class="text-muted-foreground text-xs">A above middle C</span>
            <RangeField
                v-model="a4"
                label="A above middle C"
                :min="400"
                :max="480"
                :step="1"
                :format="(value) => `${value} Hz`"
                :disabled="!editable"
                data-test="music-tuning-a4"
            />
        </div>
        <template v-if="editable">
            <input
                ref="file"
                type="file"
                accept=".scl"
                class="hidden"
                data-test="music-tuning-file"
                @change="readFile"
            />
            <Button variant="outline" size="sm" @click="file?.click()">
                Use a Scala (.scl) file
            </Button>
        </template>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
    AUDIO_BITRATES,
    CRF,
    FRAME_RATES,
    PRESETS,
    setExport,
} from '@/lib/mediaEdit';
import type { Codec, MediaEdit } from '@/lib/mediaEdit';
import MediaExpertFold from './MediaExpertFold.vue';

// How the result is encoded: its codec, a constant quality or a bitrate, how
// long the encoder takes, its frame rate, its sound's bitrate, and whether it
// is tagged BT.709. Set nothing and it is made as ever. Its size is the Frame
// tool's. Below whichever tool is open, because it is of the whole edit.

defineProps<{ isVideo: boolean }>();
const edit = defineModel<MediaEdit>('edit', { required: true });

const settings = computed(() => edit.value.export ?? {});
const codec = computed<Codec>(() => settings.value.codec ?? 'h264');
const crf = computed(() => CRF[codec.value]);
const byBitrate = computed(() => settings.value.bitrate !== undefined);

function setCodec(now: Codec) {
    setExport(edit.value, 'codec', now === 'h264' ? null : now);

    // Its scale is another: a CRF set stays within it
    if (settings.value.crf !== undefined) {
        setExport(
            edit.value,
            'crf',
            Math.min(
                CRF[now].most,
                Math.max(CRF[now].least, settings.value.crf),
            ),
        );
    }
}

function setMode(mode: string) {
    if (mode === 'bitrate') {
        setExport(edit.value, 'crf', null);
        setExport(edit.value, 'bitrate', 4000);
    } else {
        setExport(edit.value, 'bitrate', null);
    }
}

function setBitrate(value: string | number) {
    const kbps = Math.round(Number(value));

    if (kbps >= 100 && kbps <= 200000) {
        setExport(edit.value, 'bitrate', kbps);
    }
}

const slow = computed(() =>
    ['slow', 'slower', 'veryslow'].includes(settings.value.preset ?? ''),
);

const hint = computed(() => {
    const set = settings.value;

    return (
        [
            set.codec === 'hevc' ? 'H.265' : null,
            set.bitrate ? `${set.bitrate} kbps` : null,
            set.crf ? `CRF ${set.crf}` : null,
        ]
            .filter(Boolean)
            .join(' · ') || undefined
    );
});
</script>

<template>
    <MediaExpertFold name="export" title="Expert: export" :hint="hint">
        <div class="space-y-2 text-sm" data-test="video-export">
            <template v-if="isVideo">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-muted-foreground text-xs">Codec</span>
                    <Select
                        :model-value="codec"
                        @update:model-value="setCodec($event as Codec)"
                    >
                        <SelectTrigger
                            size="sm"
                            class="w-36"
                            aria-label="Codec"
                            data-test="video-export-codec"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="h264">H.264</SelectItem>
                            <SelectItem value="hevc">H.265 (HEVC)</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <p
                    v-if="codec === 'hevc'"
                    class="text-muted-foreground text-xs"
                >
                    Smaller, and slower to make. Whoever's browser can't play it
                    is shown an H.264 copy made beside it.
                </p>
                <div class="flex items-center justify-between gap-2">
                    <span class="text-muted-foreground text-xs"
                        >Quality by</span
                    >
                    <Select
                        :model-value="byBitrate ? 'bitrate' : 'crf'"
                        @update:model-value="setMode(String($event))"
                    >
                        <SelectTrigger
                            size="sm"
                            class="w-36"
                            aria-label="Quality by"
                            data-test="video-export-mode"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="crf">CRF</SelectItem>
                            <SelectItem value="bitrate">Bitrate</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <label v-if="!byBitrate" class="block space-y-0.5">
                    <span class="text-muted-foreground text-xs"
                        >CRF, lower is better and larger</span
                    >
                    <RangeField
                        :model-value="settings.crf ?? crf.as"
                        label="CRF"
                        :min="crf.least"
                        :max="crf.most"
                        :step="1"
                        data-test="video-export-crf"
                        @update:model-value="setExport(edit, 'crf', $event)"
                    />
                </label>
                <label v-else class="block space-y-0.5">
                    <span class="text-muted-foreground text-xs"
                        >Bitrate (kbps)</span
                    >
                    <Input
                        :model-value="settings.bitrate"
                        type="number"
                        min="100"
                        max="200000"
                        step="100"
                        class="h-8"
                        data-test="video-export-bitrate"
                        @change="
                            setBitrate(
                                ($event.target as HTMLInputElement).value,
                            )
                        "
                    />
                </label>
                <div class="flex items-center justify-between gap-2">
                    <span class="text-muted-foreground text-xs">Preset</span>
                    <Select
                        :model-value="settings.preset ?? 'veryfast'"
                        @update:model-value="
                            setExport(edit, 'preset', String($event))
                        "
                    >
                        <SelectTrigger
                            size="sm"
                            class="w-36"
                            aria-label="Preset"
                            data-test="video-export-preset"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="preset in PRESETS"
                                :key="preset"
                                :value="preset"
                                >{{ preset }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </div>
                <p v-if="slow" class="text-muted-foreground text-xs">
                    Slow to make: H.265 at veryslow took about 30 times the
                    video's length here, and an edit may take 30 minutes at
                    most.
                </p>
                <div class="flex items-center justify-between gap-2">
                    <span class="text-muted-foreground text-xs"
                        >Frame rate</span
                    >
                    <Select
                        :model-value="String(settings.fps ?? 0)"
                        @update:model-value="
                            setExport(edit, 'fps', Number($event) || null)
                        "
                    >
                        <SelectTrigger
                            size="sm"
                            class="w-36"
                            aria-label="Frame rate"
                            data-test="video-export-fps"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="0">As the source</SelectItem>
                            <SelectItem
                                v-for="rate in FRAME_RATES"
                                :key="rate"
                                :value="String(rate)"
                                >{{ rate }} fps</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </div>
            </template>
            <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground text-xs">Sound bitrate</span>
                <Select
                    :model-value="String(settings.audio_bitrate ?? 160)"
                    @update:model-value="
                        setExport(edit, 'audio_bitrate', Number($event))
                    "
                >
                    <SelectTrigger
                        size="sm"
                        class="w-36"
                        aria-label="Sound bitrate"
                        data-test="video-export-audio"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="rate in AUDIO_BITRATES"
                            :key="rate"
                            :value="String(rate)"
                            >{{ rate }} kbps</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>
            <label v-if="isVideo" class="flex items-center gap-2 text-xs">
                <Switch
                    :model-value="!!settings.bt709"
                    data-test="video-export-bt709"
                    @update:model-value="
                        setExport(edit, 'bt709', $event ? true : null)
                    "
                />
                Colour tagged BT.709
            </label>
        </div>
    </MediaExpertFold>
</template>

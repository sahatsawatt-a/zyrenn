<script setup lang="ts">
import { Camera, CameraOff, Image as ImageIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type { LabPick } from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';
import LiveFixes from '@/features/lab/live/LiveFixes.vue';
import LiveLine from '@/features/lab/live/LiveLine.vue';
import type { Line } from '@/features/lab/live/LiveLine.vue';
import LiveReading from '@/features/lab/live/LiveReading.vue';
import type {
    Colour,
    Reading,
    Rgb,
    Taught,
} from '@/features/lab/live/resistor';
import { said } from '@/features/lab/live/said';
import { useBandReader } from '@/features/lab/live/useBandReader';
import { useCamera } from '@/features/lab/live/useCamera';
import { useTaught } from '@/features/lab/live/useTaught';
import { copyToClipboard } from '@/lib/utils';

// Live (camera): a resistor's colour bands read as it is held to the camera,
// or in a photo. All of it happens in the browser -- nothing is sent, and the
// GPU is left alone.

type Source = 'camera' | 'photo';

const source = ref<Source>('camera');
const camera = useCamera();
const photo = ref<LabPick | null>(null);
const video = ref<HTMLVideoElement | null>(null);
const picture = ref<HTMLImageElement | null>(null);
// The picture's own size, in pixels
const size = ref({ width: 0, height: 0 });

const { balance, taught, teach, forget } = useTaught();

// Drawn along the resistor end to end, as fractions of the picture
const line = ref<Line>({
    a: { x: 0.3, y: 0.5 },
    b: { x: 0.7, y: 0.5 },
});

const {
    found,
    readings,
    strip,
    shown,
    reversed,
    steady,
    holding,
    look,
    startLooking,
    stopLooking,
} = useBandReader({ source, video, picture, size, line, balance, taught });

watch(
    () => camera.stream.value,
    (stream) => {
        if (video.value) {
            video.value.srcObject = stream;
        }

        if (stream) {
            startLooking();
        } else {
            stopLooking();
        }
    },
);

const videoReady = () => {
    size.value = {
        width: video.value!.videoWidth,
        height: video.value!.videoHeight,
    };
};

const pictureReady = () => {
    size.value = {
        width: picture.value!.naturalWidth,
        height: picture.value!.naturalHeight,
    };
    look();
};

watch(source, (next) => {
    if (next === 'photo') {
        camera.stop();
    }
});

// --------------------------------------------------- What it says
/** The colour band i of the line (in the line's own order) was read as. */
const bandColour = (i: number): Colour | null => {
    const reading = shown.value;

    if (!reading) {
        return null;
    }

    return reading.colours[
        reading.reversed ? reading.colours.length - 1 - i : i
    ];
};

// Where along the line each band was found
const marks = computed(() =>
    (found.value?.bands ?? []).map((band, i) => ({
        along: (band.from + band.to) / 2,
        colour: bandColour(i),
    })),
);

/** A band said to be another colour: that colour, in this light, is what the band looks like. */
const correct = (rgb: Rgb, colour: Colour) => teach([{ colour, rgb }]);

/** Another reading chosen: each band it reads differently is taught. */
const choose = (other: Reading) => {
    const bands = found.value?.bands ?? [];

    teach(
        other.colours
            .map((colour, i) => ({
                colour,
                rgb: bands[other.reversed ? bands.length - 1 - i : i]?.colour,
            }))
            .filter(
                (one, i): one is Taught =>
                    !!one.rgb && shown.value?.colours[i] !== one.colour,
            ),
    );
    reversed.value = other.reversed;
};

const flip = () => {
    reversed.value = !(shown.value?.reversed ?? false);
};

const copy = async () => {
    if (shown.value) {
        await copyToClipboard(said(shown.value));
        toast.success('Copied');
    }
};

const SOURCES = [
    {
        value: 'camera' as const,
        label: 'Camera',
        icon: Camera,
        test: 'live-camera',
    },
    {
        value: 'photo' as const,
        label: 'A photo',
        icon: ImageIcon,
        test: 'live-photo',
    },
];
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Reads a resistor’s colour bands. Hold it to the camera, or give a
            photo, and draw a line along it from end to end. Your browser does
            the reading; nothing is sent.
        </p>

        <div class="flex flex-wrap items-center gap-3">
            <SegmentTabs v-model="source" :options="SOURCES" label="From" />

            <template v-if="source === 'camera'">
                <Select
                    v-if="camera.devices.value.length > 1"
                    :model-value="camera.chosen.value"
                    @update:model-value="camera.start(String($event))"
                >
                    <SelectTrigger class="w-full sm:w-56" aria-label="Camera">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in camera.devices.value"
                            :key="one.id"
                            :value="one.id"
                            >{{ one.label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Button
                    v-if="camera.stream.value"
                    variant="outline"
                    data-test="live-stop"
                    @click="camera.stop()"
                >
                    <CameraOff /> Stop
                </Button>
                <Button
                    v-else
                    :disabled="camera.starting.value"
                    data-test="live-start"
                    @click="camera.start()"
                >
                    <Spinner v-if="camera.starting.value" />
                    <Camera v-else />
                    Start the camera
                </Button>
            </template>
        </div>

        <p
            v-if="source === 'camera' && camera.problem.value"
            class="text-destructive text-sm"
        >
            {{ camera.problem.value }}
        </p>

        <LabFile
            v-if="source === 'photo'"
            v-model="photo"
            label="A photo of a resistor"
            accept="image/*"
            :kinds="['image']"
        />

        <div
            v-show="
                (source === 'camera' && camera.stream.value) ||
                (source === 'photo' && photo)
            "
            class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]"
        >
            <div
                class="relative self-start overflow-hidden rounded-md border bg-black"
            >
                <video
                    v-if="source === 'camera'"
                    ref="video"
                    class="block h-auto w-full"
                    autoplay
                    muted
                    playsinline
                    @loadedmetadata="videoReady"
                />
                <img
                    v-else-if="photo"
                    ref="picture"
                    :src="photo.url"
                    alt=""
                    class="block h-auto w-full"
                    @load="pictureReady"
                />
                <LiveLine
                    v-if="size.width"
                    v-model="line"
                    :size="size"
                    :marks="marks"
                    @drawn="reversed = null"
                />
            </div>

            <div class="flex flex-col gap-4" data-test="live-reading">
                <LiveReading
                    v-model:holding="holding"
                    :shown="shown"
                    :found="found"
                    :steady="steady"
                    :camera="source === 'camera'"
                    @correct="correct"
                    @flip="flip"
                    @copy="copy"
                />
                <LiveFixes
                    v-model:balance="balance"
                    :shown="shown"
                    :readings="readings"
                    :strip="strip"
                    :found="found"
                    :taught="taught.length"
                    @choose="choose"
                    @forget="forget"
                />
            </div>
        </div>
    </div>
</template>

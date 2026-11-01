import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import type {
    Balance,
    Found,
    Point,
    Reading,
    Rgb,
    Taught,
} from '@/features/lab/live/resistor';
import {
    alongLine,
    averageOf,
    findBands,
    readBands,
    Steady,
} from '@/features/lab/live/resistor';
import { keyOf } from '@/features/lab/live/said';

// The Live tab's reading: the line looked at in what is shown -- a photo
// once, or the camera eight times a second, where what most of the last
// frames agree on is shown.

export function useBandReader({
    source,
    video,
    picture,
    size,
    line,
    balance,
    taught,
}: {
    source: Ref<'camera' | 'photo'>;
    video: Ref<HTMLVideoElement | null>;
    picture: Ref<HTMLImageElement | null>;
    // The picture's own size, in pixels
    size: Ref<{ width: number; height: number }>;
    // As fractions of the picture
    line: Ref<{ a: Point; b: Point }>;
    balance: Ref<Balance>;
    taught: Ref<Taught[]>;
}) {
    const found = shallowRef<Found | null>(null);
    const readings = shallowRef<Reading[]>([]);
    const strip = shallowRef<Rgb[]>([]);
    const shown = shallowRef<Reading | null>(null);
    const steady = ref(false);
    // Read from one end, once told: null lets the bands' spacing say
    const reversed = ref<boolean | null>(null);
    const holding = ref(false);
    const steadiness = new Steady();

    const inPixels = (p: Point): Point => ({
        x: p.x * size.value.width,
        y: p.y * size.value.height,
    });

    let canvas: HTMLCanvasElement | null = null;
    let small: HTMLCanvasElement | null = null;

    /** Reads the line in what is shown now: one frame of the camera, or the photo. */
    const look = () => {
        const shownNow =
            source.value === 'camera' ? video.value : picture.value;
        const { width, height } = size.value;

        if (!shownNow || !width || !height) {
            return;
        }

        const [a, b] = [inPixels(line.value.a), inPixels(line.value.b)];
        const reach = Math.hypot(b.x - a.x, b.y - a.y) / 12 + 2;
        const left = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
        const top = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
        const across =
            Math.min(width, Math.ceil(Math.max(a.x, b.x) + reach)) - left;
        const down =
            Math.min(height, Math.ceil(Math.max(a.y, b.y) + reach)) - top;

        canvas ??= document.createElement('canvas');
        canvas.width = across;
        canvas.height = down;

        const context = canvas.getContext('2d', { willReadFrequently: true })!;

        context.drawImage(
            shownNow,
            left,
            top,
            across,
            down,
            0,
            0,
            across,
            down,
        );

        const pixels = {
            data: context.getImageData(0, 0, across, down).data,
            width: across,
            height: down,
            left,
            top,
        };

        let average: Rgb | undefined;

        if (balance.value === 'picture') {
            small ??= Object.assign(document.createElement('canvas'), {
                width: 48,
                height: 27,
            });

            const tiny = small.getContext('2d', { willReadFrequently: true })!;

            tiny.drawImage(shownNow, 0, 0, 48, 27);
            average = averageOf({
                data: tiny.getImageData(0, 0, 48, 27).data,
                width: 48,
                height: 27,
            });
        }

        strip.value = alongLine(pixels, a, b);
        found.value = findBands(strip.value, balance.value, average);
        readings.value = found.value
            ? readBands(found.value, taught.value)
            : [];

        const best =
            readings.value.find(
                (one) =>
                    reversed.value === null || one.reversed === reversed.value,
            ) ?? null;

        if (source.value === 'photo') {
            shown.value = best;
            steady.value = !!best;

            return;
        }

        // The camera: what most of the last frames agree on
        const verdict = steadiness.add(best ? keyOf(best) : null);

        steady.value = verdict.steady;

        if (verdict.key === null) {
            shown.value = null;
        } else if (best && keyOf(best) === verdict.key) {
            shown.value = best;
        }
    };

    // The camera is read eight times a second: enough to follow a hand, and light on the laptop
    const EVERY = 125;
    let timer: number | null = null;

    const stopLooking = () => {
        if (timer !== null) {
            window.clearInterval(timer);
            timer = null;
        }
    };

    const startLooking = () => {
        stopLooking();
        steadiness.clear();
        timer = window.setInterval(() => {
            if (!holding.value && video.value?.readyState === 4) {
                look();
            }
        }, EVERY);
    };

    onBeforeUnmount(stopLooking);

    watch(source, () => {
        shown.value = null;
        found.value = null;
    });

    // A new line, light or colour is read again at once in a photo; on the camera the next frame does it
    watch([line, balance, taught, reversed], () => {
        if (source.value === 'photo') {
            look();
        } else {
            steadiness.clear();
        }
    });

    return {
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
    };
}

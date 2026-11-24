import { useIntervalFn } from '@vueuse/core';
import { computed, ref } from 'vue';

// A timed try's clock, counted down from what the server says is left --
// the server's clock, so reloading gains nothing. setClock() starts it again
// from a new answer; at nought, `timeUp` is asked each tick until it is done.
export function useTryClock(
    seconds: number | null | undefined,
    done: () => boolean,
    timeUp: () => void,
) {
    const secondsLeft = ref<number | null>(null);
    let endsAt = 0;

    const setClock = (seconds: number | null | undefined) => {
        secondsLeft.value = seconds ?? null;
        endsAt =
            seconds === null || seconds === undefined
                ? 0
                : performance.now() + seconds * 1000;
    };

    setClock(seconds);

    useIntervalFn(() => {
        if (secondsLeft.value === null || done()) {
            return;
        }

        secondsLeft.value = Math.max(
            0,
            Math.ceil((endsAt - performance.now()) / 1000),
        );

        if (secondsLeft.value === 0) {
            timeUp();
        }
    }, 500);

    const clock = computed(() => {
        const seconds = secondsLeft.value ?? 0;
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const tens = (value: number) => String(value).padStart(2, '0');

        return hours
            ? `${hours}:${tens(minutes)}:${tens(seconds % 60)}`
            : `${minutes}:${tens(seconds % 60)}`;
    });

    return { secondsLeft, setClock, clock };
}

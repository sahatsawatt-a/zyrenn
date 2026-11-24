import { ref } from 'vue';
import type { Ref } from 'vue';

// A player's timeline under the pointer, for the video and the sound player
// alike: where the pointer is on it, and a press that drags the time along,
// paused while held and playing again after if it was.

export function useScrubBar(player: {
    length: Ref<number>;
    seek: (seconds: number) => void;
    play: () => unknown;
    pause: () => unknown;
    paused: () => boolean;
    // Told each move: the moment under the pointer and how far along the bar it is (px)
    moved?: (at: number, x: number) => void;
}) {
    const bar = ref<HTMLDivElement | null>(null);
    const scrubbing = ref(false);
    const hoverAt = ref<number | null>(null);
    let wasPlaying = false;

    const fraction = (x: number) => {
        const box = bar.value!.getBoundingClientRect();

        return Math.min(1, Math.max(0, (x - box.left) / box.width));
    };

    function barMove(event: PointerEvent) {
        if (!player.length.value || !bar.value) return;

        const at = fraction(event.clientX) * player.length.value;
        hoverAt.value = at;
        player.moved?.(
            at,
            event.clientX - bar.value.getBoundingClientRect().left,
        );

        if (scrubbing.value) player.seek(at);
    }

    function barDown(event: PointerEvent) {
        if (!player.length.value) return;

        scrubbing.value = true;
        wasPlaying = !player.paused();
        void player.pause();
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        player.seek(fraction(event.clientX) * player.length.value);
    }

    function barUp() {
        if (!scrubbing.value) return;

        scrubbing.value = false;

        if (wasPlaying) void player.play();
    }

    return { bar, scrubbing, hoverAt, barMove, barDown, barUp };
}

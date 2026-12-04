<script setup lang="ts">
import { ChevronDown, ChevronUp } from '@lucide/vue';
import {
    useElementSize,
    useEventListener,
    useMediaQuery,
    useParentElement,
} from '@vueuse/core';
import { computed, ref } from 'vue';
import type { Rest } from '@/features/maps/lib/sheet';
import { restAfter, restsAt } from '@/features/maps/lib/sheet';

// The panel over a map-first page: a card floating top-left on a wide
// screen, a sheet from the bottom on a phone. Folded, it keeps only its
// header, and the map has the room. On a phone it is pulled by its top
// between three heights: folded, half the page, and nearly all of it.

const folded = defineModel<boolean>('folded', { default: false });
/** On a phone: over nearly all of the page. */
const tall = defineModel<boolean>('tall', { default: false });

const phone = useMediaQuery('(max-width: 767px)');
const panel = ref<HTMLElement | null>(null);
const top = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const { height } = useElementSize(panel, undefined, { box: 'border-box' });
const { height: topHeight } = useElementSize(top, undefined, {
    box: 'border-box',
});
const { height: room } = useElementSize(useParentElement(panel));

const heights = computed<Record<Rest, number>>(() => ({
    peek: topHeight.value,
    half: Math.max(topHeight.value + 120, room.value * 0.56),
    full: room.value - 8,
}));
const rest = computed<Rest>({
    get: () => (folded.value ? 'peek' : tall.value ? 'full' : 'half'),
    set: (now) => {
        folded.value = now === 'peek';
        tall.value = now === 'full';
    },
});

// ---- pulled ----

/** How tall it is while a finger holds it. */
const held = ref<number | null>(null);
let from: { y: number; x: number; height: number } | null = null;
// Where the finger was in the last moment: how fast it is going when let go
let trail: { y: number; at: number }[] = [];
const MOMENT = 100;
// The press that ends a pull isn't one on what is under it
let pulled = false;

const hold = (event: PointerEvent) => {
    pulled = false;

    if (
        phone.value &&
        event.isPrimary &&
        !(event.target as HTMLElement).closest('input, textarea')
    ) {
        from = {
            x: event.clientX,
            y: event.clientY,
            height: panel.value?.offsetHeight ?? 0,
        };
        trail = [{ y: event.clientY, at: event.timeStamp }];
    }
};

const pull = (event: PointerEvent) => {
    if (!from) {
        return;
    }

    const up = from.y - event.clientY;

    if (held.value === null) {
        if (
            Math.abs(up) < 6 ||
            Math.abs(up) < Math.abs(from.x - event.clientX)
        ) {
            return;
        }

        pulled = true;
    }

    trail.push({ y: event.clientY, at: event.timeStamp });
    held.value = Math.min(
        heights.value.full,
        Math.max(heights.value.peek, from.height + up),
    );
};

const letGo = (event: PointerEvent) => {
    if (held.value !== null) {
        // Held still before it was let go, it isn't thrown -- nor taken away
        // by the browser, which says no place for it
        const first =
            event.type === 'pointerup'
                ? trail.find((one) => event.timeStamp - one.at <= MOMENT)
                : undefined;
        const speed = first
            ? (first.y - event.clientY) /
              Math.max(1, event.timeStamp - first.at)
            : 0;
        rest.value = restsAt(held.value, speed, heights.value);
    }

    from = null;
    held.value = null;
};

// Wherever the pointer goes while it holds the sheet
useEventListener(window, 'pointermove', pull);
useEventListener(window, ['pointerup', 'pointercancel'], letGo);

const pressed = (event: MouseEvent) => {
    if (pulled) {
        event.stopPropagation();
        event.preventDefault();
        pulled = false;
    }
};

/** Writing in it, with a keyboard over half the page, it needs the rest. */
const writing = (event: FocusEvent) => {
    if (
        phone.value &&
        (event.target as HTMLElement).matches(
            'textarea, input:not([type=checkbox], [type=radio])',
        )
    ) {
        tall.value = true;
    }
};

/**
 * How much of the foot of the page it covers at rest, for what is brought
 * into view on the map: nothing on a wide screen.
 */
const covers = () =>
    phone.value
        ? Math.min(
              heights.value[folded.value ? 'peek' : 'half'],
              topHeight.value + (body.value?.scrollHeight ?? 0),
          )
        : 0;

/** Back to the top of what is in it. */
const toTop = () => body.value?.scrollTo(0, 0);

defineExpose({ covers, height, toTop });
</script>

<template>
    <section
        ref="panel"
        class="bg-background/95 supports-[backdrop-filter]:bg-background/85 max-md:supports-[backdrop-filter]:bg-background/95 absolute z-20 flex flex-col overflow-hidden border shadow-xl backdrop-blur max-md:inset-x-0 max-md:bottom-0 max-md:rounded-t-2xl max-md:border-x-0 max-md:border-b-0 md:top-3 md:left-3 md:w-[400px] md:rounded-xl"
        :class="[
            folded
                ? 'max-md:max-h-[4.5rem]'
                : 'max-md:max-h-[56%] md:max-h-[calc(100%-1.5rem)]',
            held === null &&
                'motion-reduce:transition-none max-md:transition-[max-height] max-md:duration-250 max-md:ease-out',
        ]"
        :style="
            phone && topHeight
                ? { maxHeight: `${held ?? heights[rest]}px` }
                : undefined
        "
        data-test="map-panel"
        :data-rest="rest"
    >
        <div
            ref="top"
            class="shrink-0 max-md:touch-pan-x max-md:select-none"
            data-test="panel-top"
            @pointerdown="hold"
            @click.capture="pressed"
        >
            <!-- On a phone, the bar to pull it up or down -->
            <button
                type="button"
                class="flex w-full cursor-grab justify-center pt-2 pb-1 md:hidden"
                :aria-label="
                    {
                        peek: 'Open the panel',
                        half: 'Make the panel taller',
                        full: 'Fold the panel',
                    }[rest]
                "
                data-test="panel-grip"
                @click="rest = restAfter(rest)"
            >
                <span class="bg-muted-foreground/40 h-1.5 w-10 rounded-full" />
            </button>

            <header
                class="flex items-start gap-2 border-b px-4 py-3 max-md:pt-1.5 max-md:pb-2"
            >
                <div class="min-w-0 flex-1">
                    <slot name="header" />
                </div>
                <button
                    type="button"
                    class="text-muted-foreground hover:bg-accent hidden rounded-md p-1 md:block"
                    :aria-label="folded ? 'Unfold the panel' : 'Fold the panel'"
                    data-test="fold-panel"
                    @click="folded = !folded"
                >
                    <ChevronDown v-if="folded" class="size-4" />
                    <ChevronUp v-else class="size-4" />
                </button>
            </header>
        </div>

        <div
            v-show="phone || !folded"
            ref="body"
            class="min-h-0 flex-1 overflow-y-auto overscroll-contain max-md:pb-[env(safe-area-inset-bottom)]"
            :inert="phone && folded && held === null"
            @focusin="writing"
        >
            <slot />
        </div>
    </section>
</template>

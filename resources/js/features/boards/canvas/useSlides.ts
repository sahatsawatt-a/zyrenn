import { useDebounceFn } from '@vueuse/core';
import Konva from 'konva';
import { computed, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import type { Deck } from '../deck/deck';
import { groupKeys } from '../model/layers';
import { isAcross } from '../model/slides';
import type { Across } from '../model/slides';
import type { useBoard } from './useBoard';

type Slides = {
    board: ReturnType<typeof useBoard>;
    deck: () => Deck | null;
    /** The deck changed: what the page keeps. */
    setDeck: (deck: Deck | null) => void;
    presenting: Ref<boolean>;
    /** Everything in view again, once the slides have moved. */
    fitAll: (options: { animate: boolean }) => void;
};

/**
 * The editor's slides (BoardCanvas): laid out in order, once or kept so, and
 * the slide one selected item is on, with what its animations are called.
 */
export function useSlides({
    board,
    deck,
    setDeck,
    presenting,
    fitAll,
}: Slides) {
    // How the slides are kept laid out (the deck's "arranged"); null when not
    const keptArranged = computed<Across | null>(() => {
        const arranged = deck()?.arranged;

        return isAcross(arranged) ? arranged : null;
    });

    const arrangeSlides = (across: Across) => {
        if (board.arrange(across)) {
            fitAll({ animate: true });
        } else {
            toast('The slides are laid out that way already');
        }
    };

    const keepArranged = (across: Across | null) => {
        const { arranged: _was, ...kept } = deck() ?? {};

        setDeck(across ? { ...kept, arranged: across } : kept);

        if (across) {
            arrangeSlides(across);
        }
    };

    // Kept arranged: laid out again a moment after the board changes -- a slide
    // added, taken away, grown -- as part of that change, never mid-drag
    const keepLaidOut = useDebounceFn(() => {
        const across = keptArranged.value;

        if (!across || presenting.value) {
            return;
        }

        if (Konva.isDragging()) {
            void keepLaidOut();

            return;
        }

        board.arrange(across, { quietly: true });
    }, 500);

    watch(
        () => board.revision.value,
        () => keptArranged.value && void keepLaidOut(),
    );

    // The slide one selected item is on, for animating it there
    const selectedSlide = computed(() => {
        const [one, more] = board.selected.value;

        if (!one || more || one.kind === 'frame') {
            return null;
        }

        const home = groupKeys(board.items.value).get(one.id);

        return board.frames.value.find((frame) => frame.id === home) ?? null;
    });

    /** What an item is called in a slide's list of animations. */
    const nameOf = (id: string) => {
        const item = board.items.value.find((one) => one.id === id);
        const words = item?.text
            ?.split('\n')[0]
            ?.replace(/[*_`#]/g, '')
            .trim();

        return item ? words || item.kind : 'Deleted item';
    };

    return { keptArranged, arrangeSlides, keepArranged, selectedSlide, nameOf };
}

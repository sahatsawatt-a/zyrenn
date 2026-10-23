import { router } from '@inertiajs/vue3';
import { toast } from 'vue-sonner';
import { layOut } from '@/features/boards/circuit/layout';
import { parseCircuit } from '@/features/boards/circuit/parse';
import type { Item } from '@/features/boards/model/items';
import { owned } from '@/lib/projects';
import { store as boardStore } from '@/routes/boards';
import { store } from '@/routes/circuits';
import { store as projectBoardStore } from '@/routes/projects/boards';
import { store as projectStore } from '@/routes/projects/circuits';
import type { Built } from './fromDiagram';
import { diagramText } from './toDiagram';

/**
 * A new circuit, in the space this page is in, of a diagram built on a
 * breadboard (fromDiagram.ts), opened once it is made. Says which parts had
 * nothing to stand for them, and when there was no room at all.
 */
export const buildCircuit = (
    built: Built | { error: string } | null,
    title: string,
    done?: () => void,
) => {
    if (!built || 'error' in built) {
        toast.error(
            built?.error ?? 'There is not room for it on a breadboard.',
        );
        done?.();

        return;
    }

    if (built.left.length) {
        toast.info(
            `Left out, with nothing on a breadboard to stand for ${
                built.left.length === 1 ? 'it' : 'them'
            }: ${built.left.join(', ')}.`,
        );
    }

    if (built.unpowered?.length) {
        toast.warning(
            `Nothing gives ${built.unpowered.join(' or ')}: put a battery's + on the + rail, or wire an Uno's 5V to it.`,
        );
    }

    router.post(
        owned(store, projectStore).url(),
        { title, items: built.items },
        // A board page opening a circuit is a page of its own: its canvas
        // must not carry the board it was on over
        { preserveState: false, onFinish: () => done?.() },
    );
};

/**
 * A breadboard drawn as its diagram, on a new board in the space this page
 * is in: each part as its symbol, wired as the breadboard joins them, laid
 * out as a note's circuit is. Opened once it is made.
 */
export const drawDiagram = (
    items: Item[],
    title: string,
    done?: () => void,
) => {
    const read = parseCircuit(diagramText(items));

    if (!read.ok) {
        toast.error(`Couldn't draw it: ${read.error}`);
        done?.();

        return;
    }

    router.post(
        owned(boardStore, projectBoardStore).url(),
        { title, items: layOut(read.circuit) },
        { preserveState: false, onFinish: () => done?.() },
    );
};

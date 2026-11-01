import { computed, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { partsBreak } from '@/features/circuits/breaking';
import type { Change } from '@/features/circuits/fixes';
import { laidOutAgain } from '@/features/circuits/layOutAgain';
import { netHoverOn, useNetHover } from '@/features/circuits/netHover';
import { symbolOf } from '../circuit/symbols';
import type { useBoardCircuit } from '../circuit/useBoardCircuit';
import { isConnector } from '../model/items';
import type { Item } from '../model/items';
import type { useBoard } from './useBoard';
import type { useCamera } from './useCamera';

type CircuitEditing = {
    board: ReturnType<typeof useBoard>;
    camera: ReturnType<typeof useCamera>;
    bench: ReturnType<typeof useBoardCircuit>['bench'];
    /** Whether the board is a circuit (features/circuits). */
    circuit: () => boolean;
    presenting: Ref<boolean>;
    /** Where the pointer is on the board, for the net it is over. */
    pointer: Ref<{ x: number; y: number } | null>;
    connectorPath: (item: Item) => number[];
};

/**
 * A circuit in the editor (BoardCanvas, features/circuits): the breadboard
 * part picked, what the bench changes on the board -- laid out again, a
 * sketch kept, a fix made, parts broken -- and how its wires are painted:
 * red where in danger, faded off the net the pointer is on.
 */
export function useCircuitEditing({
    board,
    camera,
    bench,
    circuit,
    presenting,
    pointer,
    connectorPath,
}: CircuitEditing) {
    // The one breadboard part picked, to see in 3D
    const partPicked = computed(() => {
        const [one, ...more] = board.selected.value;
        const symbol = one && !more.length ? symbolOf(one.symbol) : undefined;

        return circuit() && symbol?.real ? one : null;
    });

    // Parts drawn as they look keep their true size, their legs a hole's pitch
    // apart: turned only by quarters, never stretched off the holes
    const realOnly = computed(
        () =>
            board.selected.value.length > 0 &&
            board.selected.value.every((item) => !!symbolOf(item.symbol)?.real),
    );

    // A circuit built from a diagram, laid out again from it: one step, undone
    // as one
    const layOutAgain = () => {
        const again = laidOutAgain(board.items.value);

        if ('error' in again) {
            toast.error(again.error);

            return;
        }

        board.swap(again.remove, again.placed);
        toast.success('Laid out again from its diagram.', {
            action: { label: 'Undo', onClick: () => board.undo() },
        });
    };

    /** A sketch kept on its Uno, as its notes: undone like any change. */
    const keepSketch = (id: string, text: string) => {
        const uno = board.byId.value.get(id);

        if (uno && uno.notes !== text) {
            board.commit();
            uno.notes = text;
        }
    };

    // A fix the bench worked out, made: each item it changes, as one step to undo
    const fixIt = (change: Change) => {
        const found = change.edits.filter((edit) =>
            board.byId.value.has(edit.item),
        );

        if (!found.length) {
            return;
        }

        board.commit();

        for (const edit of found) {
            const item = board.byId.value.get(edit.item)!;
            Object.assign(item, edit.patch);

            // A new part in its place: nothing broken left to keep
            if (item.broken && !item.broken.length) {
                delete item.broken;
            }
        }

        toast.success(`${change.label}: done.`, {
            action: { label: 'Undo', onClick: () => board.undo() },
        });
    };

    // What the bench pushed past what it survives, broken: kept on each part, so
    // it stays so -- after a reload, for everyone on the board -- until replaced
    watch([() => bench.value?.breaks, partsBreak], ([breaks]) => {
        if (!partsBreak.value || !breaks?.length) {
            return;
        }

        const fresh = breaks.filter(
            (one) =>
                !board.byId.value.get(one.item)?.broken?.includes(one.what),
        );

        if (!fresh.length) {
            return;
        }

        board.commit();

        for (const one of fresh) {
            const item = board.byId.value.get(one.item);

            if (item) {
                item.broken = [...(item.broken ?? []), one.what];
            }
        }
    });

    // On a breadboard, run: a wire on a pin in danger -- asked for too much, a
    // battery shorted -- glows red along its length, while it lasts
    const endsInDanger = computed(() => {
        const ends = new Set<string>();

        for (const [id, reading] of bench.value?.parts ?? []) {
            for (const trouble of reading.trouble ?? []) {
                if (trouble.level === 'danger') {
                    ends.add(`${id}:${trouble.pin ?? '*'}`);
                }
            }
        }

        return ends;
    });
    const inDanger = (item: Item) =>
        isConnector(item) &&
        [item.from, item.to].some(
            (end) =>
                !!end?.item &&
                (endsInDanger.value.has(`${end.item}:${end.pin}`) ||
                    endsInDanger.value.has(`${end.item}:*`)),
        );

    // In a circuit, the net the pointer is on -- a wire, a leg, a hole -- lit:
    // its holes ringed, the other wires faded, so where one goes is plain
    const litNet = useNetHover(
        board.items,
        computed(() =>
            circuit() && !presenting.value && netHoverOn.value
                ? pointer.value
                : null,
        ),
        (item) => connectorPath(item),
        camera.scale,
    );

    /** An item as it is painted in a circuit: glowing in danger, or faded off the lit net. */
    const circuitLook = (item: Item): Item =>
        endsInDanger.value.size && inDanger(item)
            ? { ...item, glow: '#dc2626', glowSize: 18 }
            : litNet.value?.wires.size &&
                isConnector(item) &&
                !litNet.value.wires.has(item.id)
              ? { ...item, opacity: 0.2 }
              : item;

    return {
        partPicked,
        realOnly,
        layOutAgain,
        keepSketch,
        fixIt,
        litNet,
        circuitLook,
    };
}

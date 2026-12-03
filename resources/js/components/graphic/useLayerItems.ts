import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { IMAGE_MIMES, savePhotoPart } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import {
    changed,
    copyOf,
    MOST_LAYERS,
    newPicture,
    newShape,
    newText,
} from '@/lib/graphic/layers';
import type { Layer, Layers, ShapeKind } from '@/lib/graphic/layers';

/**
 * The layers over a picture, as a list to work on: added, changed, copied,
 * moved up or down, taken away -- each change told (`settle`) once it is
 * whole, for undo. What the list, the chosen layer's settings and the
 * editor's menus all do it by.
 */
export function useLayerItems(options: {
    items: Ref<Layer[]>;
    chosen: Ref<string | null>;
    /** The size layers are placed in. */
    size: () => Layers['size'];
    settle: () => void;
}) {
    const { items, chosen, size, settle } = options;

    const layer = computed(() =>
        items.value.find((each) => each.id === chosen.value),
    );
    /** Top first, as the list shows them. */
    const listed = computed(() => [...items.value].reverse());
    const full = computed(() => items.value.length >= MOST_LAYERS);

    /** One layer changed; `whole` when the change is whole (not each step of a slider). */
    const change = (id: string, patch: Partial<Layer>, whole = true) => {
        items.value = items.value.map((each) =>
            each.id === id ? changed(each, patch) : each,
        );

        if (whole) {
            settle();
        }
    };
    const changeChosen = (patch: Partial<Layer>, whole = true) =>
        layer.value && change(layer.value.id, patch, whole);

    const add = (made: Layer) => {
        if (full.value) {
            toast.error(`A photo holds at most ${MOST_LAYERS} layers.`);

            return;
        }

        items.value = [...items.value, made];
        chosen.value = made.id;
        settle();
    };

    const addText = () => add(newText(size()));
    const addShape = (kind: ShapeKind) => add(newShape(size(), kind));
    const addFromDrive = (file: DriveFile) =>
        add(newPicture(size(), `/drive/files/${file.ref_id}`, file.name));

    const uploading = ref(false);

    /** A picture from the computer, kept in the Drive first: layers point at the Drive. */
    const upload = async (file: File) => {
        if (!IMAGE_MIMES.includes(file.type)) {
            toast.error(`${file.name} isn’t a picture.`);

            return;
        }

        uploading.value = true;

        try {
            addFromDrive(await savePhotoPart(file, file.name));
        } catch (thrown) {
            toast.error((thrown as Error).message);
        } finally {
            uploading.value = false;
        }
    };

    const remove = (id: string) => {
        items.value = items.value.filter((each) => each.id !== id);

        if (chosen.value === id) {
            chosen.value = null;
        }

        settle();
    };

    const duplicate = (id: string) => {
        const at = items.value.findIndex((each) => each.id === id);

        if (at < 0 || full.value) {
            return;
        }

        const made = copyOf(items.value[at], size());
        items.value = [
            ...items.value.slice(0, at + 1),
            made,
            ...items.value.slice(at + 1),
        ];
        chosen.value = made.id;
        settle();
    };

    /** Higher (towards the top) or lower in the stack. */
    const move = (id: string, by: 1 | -1) => {
        const at = items.value.findIndex((each) => each.id === id);
        const to = at + by;

        if (at < 0 || to < 0 || to >= items.value.length) {
            return;
        }

        const now = [...items.value];
        [now[at], now[to]] = [now[to], now[at]];
        items.value = now;
        settle();
    };

    return {
        layer,
        listed,
        full,
        change,
        changeChosen,
        addText,
        addShape,
        addFromDrive,
        upload,
        uploading,
        remove,
        duplicate,
        move,
    };
}

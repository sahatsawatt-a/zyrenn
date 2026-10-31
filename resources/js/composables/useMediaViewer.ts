import { computed, ref, shallowRef } from 'vue';

export type ViewerItem =
    // `edit` is given where whoever opened it may change the picture: it is
    // handed the picture the photo editor made, to put in the old one's place
    | {
          type: 'image';
          src: string;
          alt?: string;
          edit?: (picture: EditedPicture) => void;
      }
    // Played, not zoomed; `start` picks up where a smaller player left off;
    // `making`: a copy every browser plays is still being made of it
    | {
          type: 'video';
          src: string;
          title?: string;
          start?: number;
          making?: boolean;
      }
    // Turned and zoomed by its own controls; its name says its format
    | { type: 'model'; src: string; title: string }
    // Already-rendered markup, e.g. a Mermaid diagram, with a way to keep it
    // as a picture when whoever opened it can make one
    | { type: 'svg'; svg: string; title?: string; save?: SaveImage };

/** A picture the photo editor made: where it is, and how big. */
export type EditedPicture = { src: string; width: number; height: number };

export type SaveImage = {
    /** Whether the Drive of wherever the page is will take it. */
    drive: boolean;
    run: (type: 'png' | 'svg', to: 'download' | 'drive') => Promise<void>;
};

// One viewer for the whole page, so any block can open it
const items = shallowRef<ViewerItem[]>([]);
const index = ref(0);

export function useMediaViewer() {
    const isOpen = computed(() => items.value.length > 0);
    const current = computed<ViewerItem | undefined>(
        () => items.value[index.value],
    );

    const open = (list: ViewerItem[], start = 0) => {
        items.value = list;
        index.value = Math.min(Math.max(start, 0), list.length - 1);
    };

    const close = () => {
        items.value = [];
        index.value = 0;
    };

    const step = (delta: number) => {
        const count = items.value.length;

        if (count > 1) {
            index.value = (index.value + delta + count) % count;
        }
    };

    /** The picture shown put in place of the one there, edited. */
    const replace = (at: number, src: string) => {
        items.value = items.value.map((item, each) =>
            each === at && item.type === 'image' ? { ...item, src } : item,
        );
    };

    return { items, index, isOpen, current, open, close, step, replace };
}

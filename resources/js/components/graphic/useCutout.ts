import { usePage } from '@inertiajs/vue3';
import { onScopeDispose, ref } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { photoCutout } from '@/lib/drive';
import { loadPicture } from '@/lib/graphic/fabric';
import type { Layers } from '@/lib/graphic/layers';
import {
    combine,
    isEmpty,
    maskOf,
    maskOfGrey,
    maskToCanvas,
} from '@/lib/graphic/selection';

/** The largest side a photo is sent at: the model looks at 1024 across. */
const SENT_SIDE = 1536;
/** Asked again this often while the graphics card is taken, and for how long. */
const ASK_AGAIN = 3_000;
const GIVE_UP = 120_000;

const canvasBlob = (canvas: HTMLCanvasElement, type: string) =>
    new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
            (blob) =>
                blob
                    ? resolve(blob)
                    : reject(new Error('The picture couldn’t be made.')),
            type,
            0.92,
        ),
    );

/**
 * A photo's background removed in the photo editor: the photo as developed is
 * sent to the model on this machine (docker/cutout), and what it says to keep
 * becomes the photo's mask -- so the photo itself stays whole, undo takes it
 * back, the eraser and "Show again" touch it up, and what was hidden before
 * stays hidden. While the graphics card is taken it waits, says so, and can
 * be stopped. The mask is the page's (`blob:`) until the photo is saved
 * (usePaint.keepPainted).
 */
export function useCutout(options: {
    base: Ref<HTMLCanvasElement | null>;
    layers: Ref<Layers | null>;
    setLayers: (layers: Layers) => void;
    record: (name?: string) => void;
    /** What says how the photo lies -- its crop and turns: the same, the same mask fits. */
    lie?: () => string;
    /** Once every stroke is kept: one still being kept would be lost. */
    idle: () => Promise<void>;
}) {
    /** This machine has the model. */
    const on = usePage().props.cutOut === true;
    const busy = ref(false);
    /** What it waits for, while it does. */
    const waiting = ref('');
    let asking: AbortController | null = null;

    const stop = () => asking?.abort();
    onScopeDispose(stop);

    const rest = (signal: AbortSignal) =>
        new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, ASK_AGAIN);
            signal.addEventListener('abort', () => {
                clearTimeout(timer);
                resolve();
            });
        });

    /** What to keep of the photo, asked until the card is free for it. */
    const ask = async (photo: Blob, signal: AbortSignal) => {
        const began = Date.now();

        while (true) {
            const said = await photoCutout(photo, signal);

            if ('kept' in said) {
                return said.kept;
            }

            if (Date.now() - began > GIVE_UP) {
                throw new Error(`${said.waiting}. Try again in a while.`);
            }

            waiting.value = said.waiting;
            await rest(signal);
            signal.throwIfAborted();
        }
    };

    const remove = async () => {
        const base = options.base.value;

        if (!base || busy.value) {
            return;
        }

        const lie = options.lie?.() ?? '';
        const mine = new AbortController();
        asking = mine;
        busy.value = true;

        try {
            const scale = Math.min(
                1,
                SENT_SIDE / Math.max(base.width, base.height),
            );
            const sent = document.createElement('canvas');
            sent.width = Math.max(1, Math.round(base.width * scale));
            sent.height = Math.max(1, Math.round(base.height * scale));
            const context = sent.getContext('2d')!;
            // A see-through picture on white, as the model has no see-through
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, sent.width, sent.height);
            context.drawImage(base, 0, 0, sent.width, sent.height);

            const picture = await createImageBitmap(
                await ask(await canvasBlob(sent, 'image/jpeg'), mine.signal),
            );
            const kept = maskOfGrey(picture, base.width, base.height);
            picture.close();

            if (isEmpty(kept) || !kept.data.some((value) => value > 127)) {
                toast.message('Nothing stood out from the background.');

                return;
            }

            await options.idle();
            const layers = options.layers.value;
            const had = layers?.photoMask;
            const before = had
                ? maskOf(await loadPicture(had), base.width, base.height)
                : null;
            const made = maskToCanvas(
                before ? combine(before, kept, 'intersect') : kept,
            );
            const src = URL.createObjectURL(
                await canvasBlob(made, 'image/png'),
            );
            mine.signal.throwIfAborted();

            // Cropped or turned meanwhile: the mask is of the photo as it was
            const now = options.base.value;

            if (
                !options.layers.value ||
                (now !== base &&
                    (!options.lie ||
                        options.lie() !== lie ||
                        now?.width !== base.width ||
                        now?.height !== base.height))
            ) {
                URL.revokeObjectURL(src);
                toast.message(
                    'The photo changed while its background was being removed. Try again.',
                );

                return;
            }

            options.setLayers({ ...options.layers.value, photoMask: src });
            options.record('Removed the background');
        } catch (thrown) {
            if (!mine.signal.aborted) {
                toast.error((thrown as Error).message);
            }
        } finally {
            if (asking === mine) {
                asking = null;
                busy.value = false;
                waiting.value = '';
            }
        }
    };

    return { on, busy, waiting, remove, stop };
}

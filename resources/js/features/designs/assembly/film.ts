// A 3D stage filmed as it plays (#156): each frame the stage draws is
// copied onto a canvas of the same size with words along its foot -- the
// step being done -- and that canvas recorded as WebM, as the Lab films its
// 3D (LabAnimation's "Video of 3D"). Filmed in real time, as it plays.

export type Filming = {
    /** The canvas the stage draws on. */
    source: () => HTMLCanvasElement | null;
    /** How long it plays, seconds. */
    length: number;
    /** Put it as it is at a time, and ask for it to be drawn. */
    show: (at: number) => void;
    /** The words at a time; "" for none. */
    caption: (at: number) => string;
    fps?: number;
};

const nextFrame = () =>
    new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** The WebM a browser records here, the clearest first. */
export const webmType = () =>
    ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(
        (type) =>
            typeof MediaRecorder !== 'undefined' &&
            MediaRecorder.isTypeSupported(type),
    ) ?? null;

export async function film({
    source,
    length,
    show,
    caption,
    fps = 30,
}: Filming): Promise<Blob> {
    const type = webmType();
    const from = source();

    if (!type || !from) {
        throw new Error('This browser can’t film a video.');
    }

    // Even sizes: some players refuse odd ones
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, from.width - (from.width % 2));
    canvas.height = Math.max(2, from.height - (from.height % 2));
    const context = canvas.getContext('2d')!;
    const recorder = new MediaRecorder(canvas.captureStream(fps), {
        mimeType: type,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const stopped = new Promise<void>(
        (resolve) => (recorder.onstop = () => resolve()),
    );

    const copy = (at: number) => {
        const stage = source();

        if (stage) {
            context.drawImage(stage, 0, 0, canvas.width, canvas.height);
        }

        const words = caption(at);

        if (words) {
            const size = Math.max(14, Math.round(canvas.height * 0.045));
            const band = size * 2.2;
            context.fillStyle = 'rgba(15, 23, 42, 0.62)';
            context.fillRect(0, canvas.height - band, canvas.width, band);
            context.fillStyle = '#ffffff';
            context.font = `600 ${size}px system-ui, sans-serif`;
            context.textBaseline = 'middle';
            context.fillText(
                words,
                size,
                canvas.height - band / 2,
                canvas.width - size * 2,
            );
        }
    };

    // In pieces, so what is filmed is kept as it goes
    recorder.start(250);
    const began = performance.now();

    try {
        for (;;) {
            const at = Math.min(length, (performance.now() - began) / 1000);
            show(at);
            // The stage draws in this frame, before this: then it is copied
            await nextFrame();
            copy(at);

            if (at >= length) {
                break;
            }
        }
    } finally {
        recorder.stop();
        await stopped;
    }

    return new Blob(chunks, { type: 'video/webm' });
}

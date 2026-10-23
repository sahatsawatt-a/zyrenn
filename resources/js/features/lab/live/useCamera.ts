import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { holdAppUpdate } from '@/lib/appUpdates';

export type CameraDevice = { id: string; label: string };

/**
 * A camera on this device, for the Live tab: which there are, one started
 * into a stream, and stopped again when the page is left. A browser gives
 * the camera only to a page at https or localhost; on a phone the one on the
 * back is taken unless another is chosen.
 */
export function useCamera({
    facing = 'environment',
    width = 1920,
    height = 1080,
}: {
    // Which way the camera looks when none is chosen: away (a resistor) or at the person (hands)
    facing?: 'environment' | 'user';
    width?: number;
    height?: number;
} = {}) {
    const supported =
        typeof navigator !== 'undefined' &&
        !!navigator.mediaDevices?.getUserMedia;
    const stream = shallowRef<MediaStream | null>(null);
    const devices = ref<CameraDevice[]>([]);
    const chosen = ref<string>('');
    const starting = ref(false);
    const problem = ref<string | null>(null);

    // Their names come only once the camera has been allowed
    const list = async () => {
        const all = await navigator.mediaDevices.enumerateDevices();

        devices.value = all
            .filter((one) => one.kind === 'videoinput')
            .map((one, i) => ({
                id: one.deviceId,
                label: one.label || `Camera ${i + 1}`,
            }));
    };

    const stop = () => {
        stream.value?.getTracks().forEach((track) => track.stop());
        stream.value = null;
    };

    const start = async (id = chosen.value) => {
        if (!supported) {
            problem.value =
                'This browser gives the camera only to a page at https or localhost.';

            return;
        }

        stop();
        starting.value = true;
        problem.value = null;

        try {
            stream.value = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: {
                    ...(id
                        ? { deviceId: { exact: id } }
                        : { facingMode: { ideal: facing } }),
                    // Bands are thin: as many pixels as the camera has, up to full HD
                    width: { ideal: width },
                    height: { ideal: height },
                },
            });
            chosen.value =
                stream.value.getVideoTracks()[0]?.getSettings().deviceId ?? id;
            await list();
        } catch (error) {
            const name = (error as DOMException).name;

            problem.value =
                name === 'NotAllowedError'
                    ? 'The camera wasn’t allowed. Allow it in the address bar, then start again.'
                    : name === 'NotFoundError'
                      ? 'No camera was found.'
                      : name === 'NotReadableError'
                        ? 'The camera is in use by another app.'
                        : (error as Error).message;
        } finally {
            starting.value = false;
        }
    };

    // A camera on is someone watching: an update waits, not reloading it away
    // (its picture is muted, so it is not the playing video that would hold it)
    const release = holdAppUpdate(() => stream.value !== null);

    onBeforeUnmount(() => {
        stop();
        release();
    });

    return {
        supported,
        stream,
        devices,
        chosen,
        starting,
        problem,
        start,
        stop,
    };
}

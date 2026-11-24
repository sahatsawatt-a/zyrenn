import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Ref } from 'vue';

// The video player full screen and picture-in-picture: the whole player full
// screen where the browser lets it, the video alone on an iPhone; and whether
// it is full screen now, for the player to fill the screen.

export function useFullscreen(
    root: Ref<HTMLDivElement | null>,
    video: Ref<HTMLVideoElement | null>,
) {
    const full = ref(false);

    const canPip = computed(
        () =>
            typeof document !== 'undefined' &&
            'pictureInPictureEnabled' in document &&
            document.pictureInPictureEnabled,
    );

    async function toggleFull() {
        const el = root.value;

        if (!el) return;

        if (document.fullscreenElement) {
            await document.exitFullscreen().catch(() => {});

            return;
        }

        const own = () =>
            (
                video.value as HTMLVideoElement & {
                    webkitEnterFullscreen?: () => void;
                }
            )?.webkitEnterFullscreen?.();

        if (document.fullscreenEnabled && el.requestFullscreen) {
            await el.requestFullscreen().catch(own);

            // A phone held upright turns a wide video on its side to fill the
            // screen; a desktop has no lock, and says so
            const v = video.value;
            const orientation = screen.orientation as ScreenOrientation & {
                lock?: (to: string) => Promise<void>;
            };

            if (
                document.fullscreenElement &&
                v &&
                v.videoWidth > v.videoHeight
            ) {
                await orientation.lock?.('landscape').catch(() => {});
            }
        } else {
            // An iPhone: only the video itself goes fullscreen, with its own controls
            own();
        }
    }

    async function togglePip() {
        if (!video.value) return;

        if (document.pictureInPictureElement) {
            await document.exitPictureInPicture().catch(() => {});
        } else {
            await video.value.requestPictureInPicture().catch(() => {});
        }
    }

    function onFullChange() {
        full.value = document.fullscreenElement === root.value;

        if (!document.fullscreenElement) screen.orientation?.unlock?.();
    }

    onMounted(() =>
        document.addEventListener('fullscreenchange', onFullChange),
    );
    onBeforeUnmount(() =>
        document.removeEventListener('fullscreenchange', onFullChange),
    );

    return { full, canPip, toggleFull, togglePip };
}

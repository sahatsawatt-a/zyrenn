import { FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { ref, shallowRef } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { fromFace, fromPose, thinned } from '@/features/animation/capture';
import type { Tracks } from '@/features/animation/timeline';
import { useCamera } from '@/features/lab/live/useCamera';

// Acting the Lab's animation out in front of the camera: the body and face
// models read the person in the picture, the lifelike person follows at once
// (draw3d), and a recording becomes keys on the timeline.
export function useActing(scene: {
    tracks: Ref<Tracks>;
    at: Ref<number>;
    duration: Ref<number>;
    look: Ref<'lifelike' | 'drawn'>;
    draw3d: () => void;
}) {
    const { tracks, at, duration, look, draw3d } = scene;

    const POSE_MODEL = '/models/pose/pose_landmarker_full.task';
    const POSE_FROM =
        'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';
    const FACE_MODEL = '/models/face/face_landmarker.task';
    const FACE_FROM =
        'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task';
    // How far a recorded key may stray from the line between its neighbours
    const WITHIN: Record<string, number> = {
        jaw: 0.04,
        smile: 0.04,
        eyes: 0.15,
        brows: 0.04,
        x: 3,
    };

    const lens = useCamera({ facing: 'user', width: 1280, height: 720 });
    const video = ref<HTMLVideoElement | null>(null);
    const acting = ref(false);
    const mirror = ref(true);
    const actNote = ref('');
    const countdown = ref(0);
    const takingIt = ref(false);
    const live = shallowRef<Record<string, number> | null>(null);
    const liveFace = shallowRef<ReturnType<typeof fromFace> | null>(null);
    let poser: PoseLandmarker | null = null;
    let facer: FaceLandmarker | null = null;
    let shown = -1;
    let began = 0;
    let taken: Record<string, { at: number; value: number }[]> = {};

    const models = async () => {
        if (poser && facer) {
            return;
        }

        const files = {
            wasmLoaderPath: wasmLoader,
            wasmBinaryPath: wasmBinary,
        };
        const here = (url: string) =>
            fetch(url, { method: 'HEAD' })
                .then((answer) => answer.ok)
                .catch(() => false);
        const [poseAt, faceAt] = [
            (await here(POSE_MODEL)) ? POSE_MODEL : POSE_FROM,
            (await here(FACE_MODEL)) ? FACE_MODEL : FACE_FROM,
        ];
        const make = (delegate: 'GPU' | 'CPU') =>
            Promise.all([
                PoseLandmarker.createFromOptions(files, {
                    baseOptions: { modelAssetPath: poseAt, delegate },
                    runningMode: 'VIDEO',
                    numPoses: 1,
                }),
                FaceLandmarker.createFromOptions(files, {
                    baseOptions: { modelAssetPath: faceAt, delegate },
                    runningMode: 'VIDEO',
                    numFaces: 1,
                    outputFaceBlendshapes: true,
                }),
            ]);

        // The graphics card where the browser lends it, else the processor
        [poser, facer] = await make('GPU').catch(() => make('CPU'));
    };

    // Each joint eased toward what is seen, so the picture's jitter doesn't shake it
    const eased = (
        was: Record<string, number> | null,
        seen: Record<string, number>,
    ) =>
        Object.fromEntries(
            Object.entries(seen).map(([key, value]) => [
                key,
                was?.[key] === undefined
                    ? value
                    : was[key] * 0.45 + value * 0.55,
            ]),
        );

    const follow = () => {
        if (!acting.value) {
            return;
        }

        requestAnimationFrame(follow);
        const picture = video.value;

        if (
            !picture ||
            picture.readyState < 2 ||
            picture.currentTime === shown
        ) {
            return;
        }

        shown = picture.currentTime;
        const time = performance.now();
        const body = poser!.detectForVideo(picture, time);
        const face = facer!.detectForVideo(picture, time);

        if (body.worldLandmarks[0]) {
            const read = fromPose(
                body.worldLandmarks[0],
                body.landmarks[0],
                mirror.value,
            );

            live.value = eased(live.value, read.joints);
            actNote.value = read.seen.legs
                ? 'Following your body and face.'
                : 'Following your arms and face; step back to show your legs too.';
        } else {
            actNote.value = 'No one in the picture yet.';
        }

        const shapes = face.faceBlendshapes?.[0]?.categories;

        liveFace.value = shapes ? fromFace(shapes) : null;

        if (takingIt.value) {
            const when = (time - began) / 1000;

            if (when >= duration.value) {
                keepTake();
            } else {
                at.value = when;

                for (const [key, value] of Object.entries({
                    ...live.value,
                    ...liveFace.value,
                })) {
                    (taken[key] ??= []).push({ at: when, value });
                }
            }
        }

        draw3d();
    };

    const act = async () => {
        look.value = 'lifelike';
        actNote.value = 'Opening the camera…';
        await lens.start();

        if (!lens.stream.value || !video.value) {
            actNote.value = lens.problem.value ?? 'No camera could be opened.';

            return;
        }

        video.value.srcObject = lens.stream.value;
        await video.value.play().catch(() => {});
        actNote.value = 'Bringing in the body and face models…';

        try {
            await models();
        } catch (error) {
            actNote.value = `The models couldn’t be loaded: ${(error as Error).message}`;

            return;
        }

        acting.value = true;
        follow();
    };

    const stopActing = () => {
        acting.value = false;
        takingIt.value = false;
        countdown.value = 0;
        lens.stop();

        if (video.value) {
            video.value.srcObject = null;
        }

        live.value = null;
        liveFace.value = null;
        actNote.value = '';
        draw3d();
    };

    // Three, two, one, then four seconds of it
    const takeIt = () => {
        countdown.value = 3;
        const tick = () => {
            countdown.value--;

            if (countdown.value > 0) {
                setTimeout(tick, 1000);
            } else {
                taken = {};
                began = performance.now();
                takingIt.value = true;
            }
        };

        setTimeout(tick, 1000);
    };

    // What was taken, thinned to keys, in the place of those tracks
    const keepTake = () => {
        takingIt.value = false;
        const kept: Tracks = {};
        let count = 0;

        for (const [key, samples] of Object.entries(taken)) {
            kept[key] = thinned(samples, WITHIN[key] ?? 1.5);
            count += kept[key].length;
        }

        tracks.value = { ...tracks.value, ...kept };
        stopActing();
        at.value = 0;
        toast.success(
            `Taken: ${count} keys on ${Object.keys(kept).length} tracks. Press Play to see it.`,
        );
    };

    return {
        video,
        acting,
        mirror,
        actNote,
        countdown,
        takingIt,
        live,
        liveFace,
        act,
        stopActing,
        takeIt,
    };
}

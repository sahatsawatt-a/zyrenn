// MediaPipe's hand model, made ready in this browser: on its graphics card
// when it lends one, else on the processor. Shared by the Lab's Hands tab
// and a robot driven by hand (#164); nothing is sent anywhere.
import { GestureRecognizer } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

// The model, kept on this server once fetched; MediaPipe's own address when it is not
const MODEL = '/models/hands/gesture_recognizer.task';
const MODEL_FROM =
    'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

export async function makeHandRecognizer(
    hands = 2,
): Promise<{ recognizer: GestureRecognizer; on: 'GPU' | 'CPU' }> {
    const files = {
        wasmLoaderPath: wasmLoader,
        wasmBinaryPath: wasmBinary,
    };
    const here = await fetch(MODEL, { method: 'HEAD' })
        .then((answer) => answer.ok)
        .catch(() => false);
    const make = (delegate: 'GPU' | 'CPU') =>
        GestureRecognizer.createFromOptions(files, {
            baseOptions: {
                modelAssetPath: here ? MODEL : MODEL_FROM,
                delegate,
            },
            runningMode: 'VIDEO',
            numHands: hands,
            // Looser than MediaPipe's 0.5: a hand turned or blurred by moving is kept, not lost
            minHandDetectionConfidence: 0.35,
            minHandPresenceConfidence: 0.35,
            minTrackingConfidence: 0.35,
        });

    // The graphics card where the browser lends it, else the processor
    return make('GPU')
        .then((recognizer) => ({ recognizer, on: 'GPU' as const }))
        .catch(() =>
            make('CPU').then((recognizer) => ({
                recognizer,
                on: 'CPU' as const,
            })),
        );
}

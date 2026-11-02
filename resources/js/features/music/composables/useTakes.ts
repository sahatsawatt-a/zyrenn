import { onBeforeUnmount, ref, shallowReactive, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import {
    guessRoundTrip,
    keepRoundTrip,
    keptRoundTrip,
} from '../engine/calibrate';
import type { RoundTrip } from '../engine/calibrate';
import { Mic, bufferOf } from '../engine/recorder';
import type { Studio } from '../engine/studio';
import type { Heard } from '../engine/studio';
import { toWav } from '../engine/wav';
import { newId } from '../lib/song';
import { beatAt } from '../lib/tempo';
import type { SongContent } from '../lib/song';
import { uploadToDrive } from '@/lib/drive';

// Recording sound into an audio track: the input chosen and opened (asked
// for once), heard through the page only when asked, and each take placed
// where it was played along with the song -- its first sample's time on the
// audio clock, moved back by the device's round trip (calibrate.ts) -- then
// saved to the Drive as a WAV and put on the track. A take that began
// before the song (in the count-in) starts at the song's start.

const INPUT_KEY = 'zyrenn.music.input';

/** Takes shorter than this are taken for nothing recorded. */
const SHORTEST = 0.2;

export function useTakes(
    studio: Studio,
    content: Ref<SongContent>,
    name: () => string,
) {
    const mic = new Mic(studio.master);
    const opened = ref(false);
    const inputs = ref<{ id: string; name: string }[]>([]);
    const input = ref(read(INPUT_KEY) ?? '');
    const hearing = ref(false);
    const roundTrip = ref<RoundTrip>(
        keptRoundTrip() ?? { seconds: 0, how: 'guess' },
    );
    // Each recording's length and loudness along it, by Drive file
    const heard = shallowReactive(new Map<string, Heard>());
    // Takes being saved to the Drive: where they will go
    const saving = ref<
        { id: number; track: string; at: number; length: number }[]
    >([]);
    let savingId = 0;

    studio.onHeard = (file, info) => heard.set(file, info);

    /** The input, opened; false when it may not be. */
    const open = async (): Promise<boolean> => {
        if (opened.value) {
            return true;
        }

        try {
            await mic.openInput(input.value);
        } catch {
            // The device asked for is gone: any will do
            try {
                await mic.openInput('');
            } catch (error) {
                toast.error(
                    (error as Error).name === 'NotAllowedError'
                        ? 'The microphone was not allowed. Allow it in the browser’s address bar.'
                        : 'No microphone or input could be opened.',
                );

                return false;
            }
        }

        opened.value = true;
        input.value = mic.device;
        inputs.value = await Mic.devices();
        mic.hear(hearing.value);

        if (roundTrip.value.how === 'guess') {
            roundTrip.value = guessRoundTrip(mic);
        }

        return true;
    };

    const choose = async (device: string) => {
        input.value = device;
        write(INPUT_KEY, device);
        opened.value = false;
        await open();
    };

    watch(hearing, (on) => mic.hear(on));

    const measured = (trip: RoundTrip) => {
        roundTrip.value = trip;
        keepRoundTrip(trip);
    };

    // ---- a take ----
    let started: { track: string; songStart: number; from: number } | null =
        null;

    /**
     * Recording begins, the song starting at `songStart` on the audio
     * clock, `from` seconds into it.
     */
    const start = (track: string, songStart: number, from = 0) => {
        started = { track, songStart, from };
        mic.record();
    };

    /** Recording ends: the take placed, saved and put on its track. */
    const finish = async () => {
        if (!started) {
            return;
        }

        const { track: id, songStart, from: offset } = started;
        started = null;
        const recorded = await mic.stop();
        // Where its first sample was played, in the song's seconds
        let from =
            recorded.start - roundTrip.value.seconds - songStart + offset;
        let cut = from < 0 ? Math.round(-from * recorded.rate) : 0;

        if (!recorded.timed) {
            console.warn(
                'A take had no start from the audio thread: placed by when recording began.',
            );
        }

        if (recorded.samples.length < SHORTEST * recorded.rate) {
            console.warn(
                `A take was dropped: ${recorded.samples.length} samples.`,
            );
            toast.info('Nothing was recorded.');

            return;
        }

        // All of it before the song by the clock: kept whole, from where recording began
        if (cut >= recorded.samples.length - SHORTEST * recorded.rate) {
            console.warn(
                `A take placed ${from.toFixed(2)} s before the song was kept from its start.`,
            );
            from = offset;
            cut = 0;
        }

        const at = Math.max(0, from);
        const sound = bufferOf(recorded, cut);

        const pending = {
            id: ++savingId,
            track: id,
            at: beatAt(content.value, at),
            length: sound.duration,
        };
        saving.value = [...saving.value, pending];

        try {
            const track = content.value.tracks.find((one) => one.id === id);
            const n = (track?.takes?.length ?? 0) + 1;
            const file = await uploadToDrive(
                toWav(
                    sound,
                    `${name()} - ${track?.name ?? 'Recording'} ${n}.wav`,
                ),
            );
            studio.keep(file.ref_id, sound);
            track?.takes?.push({
                id: newId(track.takes.map((take) => take.id)),
                file: file.ref_id,
                at: Math.round(pending.at * 1000) / 1000,
                offset: 0,
                length: Math.round(sound.duration * 1000) / 1000,
                gain: 0,
            });
        } catch (error) {
            toast.error(
                (error as Error).message || 'The take could not be saved.',
            );
        } finally {
            saving.value = saving.value.filter((one) => one.id !== pending.id);
        }
    };

    onBeforeUnmount(() => mic.dispose());

    return {
        mic,
        opened,
        inputs,
        input,
        hearing,
        roundTrip,
        heard,
        saving,
        open,
        choose,
        measured,
        start,
        finish,
        recordingTake: () => started !== null,
    };
}

function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Storage blocked: chosen again next time
    }
}

export type TakesPlan = ReturnType<typeof useTakes>;

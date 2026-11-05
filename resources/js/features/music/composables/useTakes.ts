import { useEventListener, useIntervalFn } from '@vueuse/core';
import { computed, onBeforeUnmount, ref, shallowReactive, watch } from 'vue';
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
import { isBuiltInMic, runawayWatch } from '../lib/micSafety';
import { newId } from '../lib/song';
import { beatAt, secondsAt } from '../lib/tempo';
import type { SongContent } from '../lib/song';
import { uploadToDrive } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';

// Recording sound into an audio track: the input chosen and opened (asked
// for once), heard through the page only when asked, and each take placed
// where it was played along with the song -- its first sample's time on the
// audio clock, moved back by the device's round trip (calibrate.ts) -- then
// saved to the Drive as a WAV and put on the track. A take that began
// before the song (in the count-in) starts at the song's start.

const INPUT_KEY = 'zyrenn.music.input';

/** Takes shorter than this are taken for nothing recorded. */
const SHORTEST = 0.2;

/** The most bars a song may have (SongContent). */
const MOST_BARS = 256;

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

    // The input in use, as the browser calls it
    const inputName = ref('');
    const onBuiltInMic = computed(() => isBuiltInMic(inputName.value));
    // Hearing a built-in microphone waits for this: "I'm on headphones"
    const askingToHear = ref(false);
    let headphonesFor = '';

    const nameOf = (id: string) =>
        inputs.value.find((one) => one.id === id)?.name ?? 'Your input';

    /**
     * The input, opened; false when it may not be. Recording takes only the
     * input chosen: when that is gone another is opened to choose from, and
     * nothing records until the next press.
     */
    const open = async (forRecording = false): Promise<boolean> => {
        if (opened.value) {
            return true;
        }

        const wanted = input.value;
        const wantedName = wanted ? nameOf(wanted) : '';
        let replaced = false;

        try {
            await mic.openInput(wanted);
        } catch {
            // The device asked for is gone: another, said so below
            try {
                await mic.openInput('');
                replaced = Boolean(wanted);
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
        inputName.value = mic.deviceName;
        inputs.value = await Mic.devices();

        // Never straight onto a built-in microphone without being told it is safe
        if (hearing.value && !mayHear()) {
            hearing.value = false;
        }

        mic.hear(hearing.value);

        if (roundTrip.value.how === 'guess') {
            roundTrip.value = guessRoundTrip(mic);
        }

        if (replaced) {
            toast.warning(
                `${wantedName} isn’t connected. Now using ${mic.deviceName}.${forRecording ? ' Check it, then press Record again.' : ''}`,
            );

            if (forRecording) {
                return false;
            }
        }

        return true;
    };

    const choose = async (device: string) => {
        input.value = device;
        write(INPUT_KEY, device);
        opened.value = false;
        await open();
    };

    const mayHear = () => !onBuiltInMic.value || headphonesFor === mic.device;

    /** Hear the input or not; a built-in microphone is asked about first. */
    const setHearing = (on: boolean) => {
        if (on && !mayHear()) {
            askingToHear.value = true;

            return;
        }

        hearing.value = on;
    };

    const hearOnHeadphones = () => {
        headphonesFor = mic.device;
        askingToHear.value = false;
        hearing.value = true;
    };

    watch(hearing, (on) => mic.hear(on));

    // An input staying very loud while it is heard is feeding back: off at once
    const READING_SECONDS = 0.1;
    let isRunaway = runawayWatch(false, READING_SECONDS);

    watch(onBuiltInMic, (builtIn) => {
        isRunaway = runawayWatch(builtIn, READING_SECONDS);
    });
    watch(hearing, () => {
        isRunaway = runawayWatch(onBuiltInMic.value, READING_SECONDS);
    });
    useIntervalFn(() => {
        if (hearing.value && isRunaway(mic.inputLevel())) {
            hearing.value = false;
            toast.warning(
                'Hear yourself was turned off: the input stayed very loud, which can mean it’s feeding back. Use headphones, or turn the speakers down.',
            );
        }
    }, READING_SECONDS * 1000);

    // The input gone: nothing carries on, on some other microphone, unasked
    let onLost: (() => void) | null = null;

    const lost = () => {
        const name = nameOf(mic.device);
        const wasRecording = started !== null;

        hearing.value = false;
        opened.value = false;
        inputName.value = '';
        // Stops the song, which keeps the take as far as it got
        if (wasRecording) {
            onLost?.();
        }
        void (async () => {
            await finishing;
            mic.close();
        })();

        toast.error(
            wasRecording
                ? `${name} went away, so recording stopped. What was heard until then is kept. Connect it, or choose another input.`
                : `${name} went away. Connect it, or choose another input.`,
            { duration: 10000 },
        );
    };

    mic.onLost = lost;

    // Not every system ends the stream when a device is unplugged
    if (navigator.mediaDevices) {
        useEventListener(navigator.mediaDevices, 'devicechange', async () => {
            const there = await Mic.devices();

            inputs.value = opened.value ? there : inputs.value;

            if (opened.value && !there.some((one) => one.id === mic.device)) {
                lost();
            }
        });
    }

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

    let finishing: Promise<void> = Promise.resolve();

    /** Recording ends: the take placed, saved and put on its track. */
    const finish = (): Promise<void> => {
        finishing = finishTake();

        return finishing;
    };

    const finishTake = async () => {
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

    /**
     * A sound file put on a track from a beat on, as a take: moved, trimmed,
     * mixed and exported like one recorded. The song is made longer to hold
     * it, as far as a song can go. `target` is the track, or makes it once the
     * sound is known to be good, so a failure leaves no empty layer behind.
     */
    const addSound = async (
        target: string | (() => string),
        source: File | DriveFile,
        from: number,
    ) => {
        const pending = {
            id: ++savingId,
            track: typeof target === 'string' ? target : '',
            at: from,
            length: 0,
        };
        saving.value = [...saving.value, pending];

        try {
            const isFile = source instanceof File;
            let sound: AudioBuffer;

            try {
                sound = isFile
                    ? await studio.decode(await source.arrayBuffer())
                    : await studio.buffer(source.ref_id);
            } catch {
                toast.error(
                    `“${source.name}” couldn’t be read as sound. Try an MP3, WAV, M4A or FLAC file.`,
                );

                return;
            }

            pending.length = sound.duration;
            saving.value = [...saving.value];
            const file = isFile ? await uploadToDrive(source) : source;
            studio.keep(file.ref_id, sound);
            const song = content.value;
            const id = typeof target === 'string' ? target : target();
            const track = song.tracks.find((one) => one.id === id);

            if (!track) {
                return;
            }

            const start = secondsAt(song, from);
            const fits = beatAt(song, start + sound.duration);
            const bars = Math.ceil(fits / song.beats - 1e-6);

            if (bars > song.bars) {
                song.bars = Math.min(MOST_BARS, bars);
            }

            // What a song this long can't reach is left out
            const end = secondsAt(song, song.bars * song.beats);
            const length = Math.min(sound.duration, end - start);

            (track.takes ??= []).push({
                id: newId(track.takes?.map((take) => take.id)),
                file: file.ref_id,
                at: Math.round(from * 1000) / 1000,
                offset: 0,
                length: Math.round(length * 1000) / 1000,
                gain: 0,
            });

            if (bars > MOST_BARS) {
                toast.warning(
                    `“${source.name}” is longer than a song can be, so its end is left out.`,
                );
            } else {
                toast.success(`“${source.name}” is on ${track.name}.`);
            }
        } catch (error) {
            toast.error(
                (error as Error).message || 'The sound could not be added.',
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
        inputName,
        askingToHear,
        setHearing,
        hearOnHeadphones,
        whenLost: (told: () => void) => (onLost = told),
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
        addSound,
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

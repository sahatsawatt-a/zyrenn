import { useEventListener, useLocalStorage, useRafFn } from '@vueuse/core';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { follow } from '../engine/audioContext';
import { Studio } from '../engine/studio';
import * as Tone from 'tone';
import { clickDb } from '../lib/clickLevel';
import { barBeat, songBeats, standingInMessage } from '../lib/song';
import { secondsAt } from '../lib/tempo';
import type { Note, SongContent, Track } from '../lib/song';
import { useTakes } from './useTakes';
import { show as driveFile } from '@/routes/drive/files';

// The studio's sound, joined to the song open here: kept in step with it as
// it changes, played and stopped, the place in it followed, and what is
// played -- on the screen, the computer's keys or a MIDI keyboard -- heard
// at once on the chosen track and, while recording, written into it where
// the player heard the song. An audio track records the input instead
// (useTakes), the song played once through rather than round.

/** The computer's keys as a piano: the middle row white, the top row black. */
const PIANO_KEYS: Record<string, number> = {
    a: 0,
    w: 1,
    s: 2,
    e: 3,
    d: 4,
    f: 5,
    t: 6,
    g: 7,
    y: 8,
    h: 9,
    u: 10,
    j: 11,
    k: 12,
    o: 13,
    l: 14,
    p: 15,
    ';': 16,
};

/** The same keys as drums. */
const DRUM_KEYS: Record<string, number> = {
    a: 36,
    s: 38,
    d: 39,
    f: 42,
    g: 46,
    h: 45,
    j: 48,
    k: 50,
    l: 49,
    ';': 51,
};

/** Notes shorter than this, recorded, are kept this long. */
const SHORTEST = 0.05;

export function useStudio(
    content: Ref<SongContent>,
    selected: Ref<string | null>,
    editable: boolean,
    name: () => string,
) {
    const studio = new Studio((file) => driveFile.url(file));
    const takes = useTakes(studio, content, name);
    const playing = ref(false);
    const recording = ref(false);
    // Bars of clicks before recording: 0 for none; how a person likes it, so kept
    const countIn = useLocalStorage<number>('music.countIn', 1);
    // How loud the clicks are against the song: a step in dB, kept the same way
    const clickLevel = useLocalStorage<number>('music.clickLevel', 0);
    watch(clickLevel, (db) => studio.clickLevel(clickDb(db)), {
        immediate: true,
    });
    // Where the song is, as its bar and beat read: changed once a beat, not
    // each frame, so nothing else on the page redraws as it plays; what
    // moves each frame (Playhead) asks now() itself
    const position = ref('1.1');
    const octave = ref(4);
    const awake = ref(false);
    const latency = shallowRef(studio.latency());
    // Keys held now, on screen and off, by pitch
    const held = ref(new Set<number>());

    const track = computed<Track | null>(
        () =>
            content.value.tracks.find((one) => one.id === selected.value) ??
            null,
    );

    // ---- in step with the song ----
    let syncing = 0;
    watch(
        content,
        () => {
            cancelAnimationFrame(syncing);
            syncing = requestAnimationFrame(() => studio.sync(content.value));
        },
        { deep: true, immediate: true },
    );

    /** Sound on, the first time anything is played. */
    const wake = async () => {
        if (!studio.running) {
            await studio.wake();
        }

        awake.value = true;
        latency.value = studio.latency();
    };

    // Said once each: a song's sound changing with no word looks like a bug
    const warned = new Set<string>();
    const warnOfStandIns = () => {
        const fresh = studio.standingIn().filter((one) => !warned.has(one));

        if (fresh.length) {
            fresh.forEach((one) => warned.add(one));
            toast.warning(standingInMessage([...new Set(fresh)]), {
                duration: 10000,
            });
        }
    };

    // ---- playing ----
    /** Play from a beat; the time on the audio clock the song starts at. */
    const play = async (from = 0) => {
        await wake();
        studio.sync(content.value);
        // The sampled instruments' notes, the first time
        await studio.ready();
        warnOfStandIns();
        studio.counting = recording.value;
        const start = studio.play(
            from,
            recording.value
                ? Math.max(
                      0,
                      Math.min(4, Math.round(Number(countIn.value) || 0)),
                  )
                : 0,
        );
        playing.value = true;

        return start;
    };

    const stop = () => {
        // Keys still down while recording are kept as far as they got
        [...pending.keys()].forEach((p) => up(p));
        studio.stop();
        studio.counting = false;
        playing.value = false;
        recording.value = false;
        paused.value = null;
        // Back where Play starts, to play the same part again
        position.value = barBeat(startAt.value, content.value.beats);

        // A take: kept, and the song goes round again
        if (takes.recordingTake()) {
            void takes.finish();
        }

        if (!studio.looping) {
            studio.looping = true;
            studio.sync(content.value);
        }
    };

    // The input gone mid-take: stopped, keeping the take as far as it got
    takes.whenLost(stop);

    // Where it was paused, in beats; null when not paused
    const paused = ref<number | null>(null);

    /**
     * Holds the place: Play carries on from it. A take being recorded ends,
     * as with Stop.
     */
    const pause = () => {
        if (!playing.value) {
            return;
        }

        if (recording.value) {
            stop();

            return;
        }

        const at = studio.heardBeat() % songBeats(content.value);
        studio.stop();
        playing.value = false;
        paused.value = at;
        position.value = barBeat(at, content.value.beats);
    };

    /** Play: on from where it was paused, else from where Play starts. */
    const resume = () => {
        const from = paused.value ?? startAt.value;
        paused.value = null;
        void play(from);
    };

    // Space: play and pause
    const toggle = () => (playing.value ? pause() : resume());

    // Where Play starts: a bar picked on a ruler, or the start
    const startAt = ref(0);

    // Bars it goes round, picked by dragging across a ruler; null for all
    const loop = ref<[number, number] | null>(null);

    /** Goes round `[from, to]` beats, starting there; null for the whole song. */
    const loopRange = (range: [number, number] | null) => {
        loop.value = range;
        studio.range = range;
        studio.sync(content.value);

        if (range) {
            seek(range[0]);
        }
    };

    /** Play from `beat` on: at once if playing, else the next time. */
    const seek = (beat: number) => {
        startAt.value = Math.max(
            0,
            Math.min(beat, songBeats(content.value) - 1),
        );
        paused.value = null;
        position.value = barBeat(startAt.value, content.value.beats);

        if (playing.value && !recording.value) {
            studio.stop();
            playing.value = false;
            void play(startAt.value);
        }
    };

    /** Recording: from the start, after a bar of clicks when count-in is on. */
    const record = async () => {
        if (!editable || !track.value) {
            toast.info('Choose a track to record into.');

            return;
        }

        if (playing.value) {
            stop();
        }

        if (track.value.kind === 'audio') {
            const id = track.value.id;

            if (!(await takes.open(true))) {
                return;
            }

            // Once through: a take is as long as the song
            studio.looping = false;
            recording.value = true;
            const from = startAt.value;
            takes.start(id, await play(from), secondsAt(content.value, from));

            return;
        }

        recording.value = true;
        await play(startAt.value);
    };

    useRafFn(() => {
        if (!playing.value) {
            return;
        }

        const now = studio.beat();
        const length = songBeats(content.value);

        // A take stops at the song's end
        if (!studio.looping && now >= length) {
            stop();

            return;
        }

        const at = barBeat(studio.heardBeat() % length, content.value.beats);

        if (at !== position.value) {
            position.value = at;
        }
    });

    /**
     * Where the song is as it is heard now, in beats from its start -- the
     * sound takes the device's output latency to reach the ear, a lot over
     * Bluetooth -- or where Play starts when stopped.
     */
    const now = () =>
        playing.value
            ? studio.heardBeat() % songBeats(content.value)
            : (paused.value ?? startAt.value);

    // ---- what is played ----
    // A key held while recording: where it began, in the song as heard
    const pending = new Map<number, { t: number; v: number; track: string }>();
    // Keys pressed while the page's sound wakes, not yet heard
    const waking = new Set<number>();

    const down = async (p: number, velocity = 0.8) => {
        if (
            !track.value ||
            track.value.kind === 'audio' ||
            track.value.kind === 'noise'
        ) {
            return;
        }

        if (!studio.running) {
            waking.add(p);
            await wake();
            // The first touch woke the sound: the track may not be built yet
            studio.sync(content.value);

            // Let go while the sound woke: heard, briefly, and not held
            if (!waking.delete(p)) {
                studio.down(track.value.id, p, velocity);
                setTimeout(
                    () => track.value && studio.up(track.value.id, p),
                    120,
                );

                return;
            }
        }

        studio.down(track.value.id, p, velocity);
        held.value = new Set([...held.value, p]);

        if (recording.value && playing.value) {
            pending.set(p, {
                t: studio.heardBeat() % songBeats(content.value),
                v: velocity,
                track: track.value.id,
            });
        }
    };

    const up = (p: number) => {
        // Still waking the sound: it will be let go as soon as it is heard
        if (waking.delete(p)) {
            return;
        }

        const id = track.value?.id;

        if (id) {
            studio.up(id, p);
        }

        const next = new Set(held.value);
        next.delete(p);
        held.value = next;

        const begun = pending.get(p);
        pending.delete(p);

        if (!begun) {
            return;
        }

        const length = songBeats(content.value);
        let end = studio.heardBeat() % length;

        // Held over the end of the loop: kept to the end
        if (end < begun.t) {
            end = length;
        }

        const into = content.value.tracks.find((one) => one.id === begun.track);
        const note: Note = {
            p,
            t: round(begun.t),
            d: round(
                into?.kind === 'drums'
                    ? 0.25
                    : Math.max(SHORTEST, end - begun.t),
            ),
            v: round(begun.v),
        };

        into?.notes?.push(note);
    };

    // ---- the computer's keys ----
    const typing = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;

        return (
            !!target?.closest(
                'input, textarea, select, [contenteditable="true"]',
            ) ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
        );
    };

    const keyPitch = (key: string): number | null => {
        if (track.value?.kind === 'drums') {
            return DRUM_KEYS[key] ?? null;
        }

        const step = PIANO_KEYS[key];

        return step === undefined ? null : (octave.value + 1) * 12 + step;
    };

    // Which pitch each held key began, should the octave change while held
    const keysDown = new Map<string, number>();

    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
        if (typing(event) || event.repeat) {
            return;
        }

        const key = event.key.toLowerCase();

        if (key === ' ') {
            event.preventDefault();
            toggle();

            return;
        }

        // Esc stops -- unless it is closing a dialog or a menu
        if (
            key === 'escape' &&
            (playing.value || paused.value !== null) &&
            !document.querySelector('[role="dialog"], [role="menu"]')
        ) {
            stop();

            return;
        }

        if (key === 'z' || key === 'x') {
            octave.value = Math.min(
                7,
                Math.max(1, octave.value + (key === 'x' ? 1 : -1)),
            );

            return;
        }

        const p = keyPitch(key);

        if (p !== null) {
            event.preventDefault();
            keysDown.set(key, p);
            void down(p);
        }
    });

    useEventListener(window, 'keyup', (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        const p = keysDown.get(key);

        if (p !== undefined) {
            keysDown.delete(key);
            up(p);
        }
    });

    // ---- a MIDI keyboard ----
    const midi = ref<string[]>([]);
    let access: MIDIAccess | null = null;

    const listen = () => {
        if (!access) {
            return;
        }

        const names: string[] = [];

        access.inputs.forEach((input) => {
            names.push(input.name ?? 'MIDI keyboard');
            input.onmidimessage = (message) => {
                const [status, data1, data2] = message.data ?? [];
                const kind = status & 0xf0;

                if (kind === 0x90 && data2 > 0) {
                    void down(data1, data2 / 127);
                } else if (kind === 0x80 || (kind === 0x90 && data2 === 0)) {
                    up(data1);
                }
            };
        });

        midi.value = names;
    };

    const connectMidi = async () => {
        if (!('requestMIDIAccess' in navigator)) {
            toast.info(
                'This browser can’t use a MIDI keyboard. Chrome, Edge or Opera can.',
            );

            return;
        }

        try {
            access = await navigator.requestMIDIAccess();
            access.onstatechange = listen;
            listen();
            toast.success(
                midi.value.length
                    ? `Listening to ${midi.value.join(', ')}.`
                    : 'No MIDI keyboard found yet. Plug one in.',
            );
        } catch {
            toast.error('MIDI was not allowed.');
        }
    };

    // ---- the computer's output changing under it ----
    // Headphones in or out, the sound system restarted: on to the output
    // there is now, said once it is back
    const reconnect = async () => {
        if (!awake.value) {
            return;
        }

        const back = await follow();
        latency.value = studio.latency();

        if (back) {
            toast.info('Sound output changed: reconnected.');
        } else {
            toast.warning('The sound output went away. Tap Play to wake it.');
        }
    };

    if (navigator.mediaDevices) {
        useEventListener(
            navigator.mediaDevices,
            'devicechange',
            () => void reconnect(),
        );
    }

    const raw = Tone.getContext().rawContext as unknown as EventTarget & {
        state: string;
    };
    // The output failing (Chrome says so), or the sound stopped while playing
    useEventListener(raw, 'error', () => void reconnect());
    useEventListener(raw, 'statechange', () => {
        if (playing.value && raw.state !== 'running') {
            void reconnect();
        }
    });

    onBeforeUnmount(() => {
        cancelAnimationFrame(syncing);
        access?.inputs.forEach((input) => (input.onmidimessage = null));
        studio.dispose();
    });

    return {
        studio,
        takes,
        playing,
        paused,
        pause,
        resume,
        recording,
        countIn,
        clickLevel,
        position,
        now,
        startAt,
        seek,
        loop,
        loopRange,
        octave,
        awake,
        latency,
        held,
        track,
        play,
        stop,
        toggle,
        record,
        down,
        up,
        midi,
        connectMidi,
        wake,
    };
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export type StudioPlan = ReturnType<typeof useStudio>;

import * as Tone from 'tone';

// The page's audio context: made once, as the sound mode chosen in the
// studio says, before any instrument; and pointed again at whatever the
// computer's output is now (follow()).

/**
 * How far ahead the song's notes are scheduled, in seconds: room for the
 * page to be busy a moment without a note coming late. Keys played live
 * never wait on it (Tone.immediate), nor do notes recorded, which are
 * placed by the audio clock.
 */
const LOOK_AHEAD = 0.1;

/**
 * How the page's sound is set up, chosen in the studio and kept for the
 * device: "smooth", the default, works the sound in larger pieces and
 * schedules further ahead, so a busy computer doesn't crackle; "quick" the
 * smallest pieces, for playing keys live. Recordings land on the beat
 * either way: they are placed by the delay the device reports.
 */
export type SoundMode = 'smooth' | 'quick';

const MODE_KEY = 'zyrenn.music.mode';

export function soundMode(): SoundMode {
    try {
        return localStorage.getItem(MODE_KEY) === 'quick' ? 'quick' : 'smooth';
    } catch {
        return 'smooth';
    }
}

/** Kept for the next time the page opens; the sound is made then. */
export function keepSoundMode(mode: SoundMode): void {
    try {
        localStorage.setItem(MODE_KEY, mode);
    } catch {
        // Storage blocked: smooth, as ever
    }
}

let ready = false;

/**
 * The page's audio context, made once as the sound mode says -- before any
 * instrument, which would otherwise make the default one.
 */
export function context(): void {
    if (ready) {
        return;
    }

    ready = true;
    const quick = soundMode() === 'quick';
    // The browser's own context, so it can be pointed at another output
    // (follow()) -- Tone works on it as on its own
    Tone.setContext(
        new Tone.Context({
            context: new AudioContext({
                latencyHint: quick ? 'interactive' : 'playback',
            }),
            lookAhead: quick ? LOOK_AHEAD : 0.2,
        }),
    );
}

/**
 * Sound going on to whatever is the computer's output now. When headphones
 * are plugged in or out, or the sound system restarts, a page's sound can
 * be left on an output that is gone, silent, while other pages carry on;
 * this points it at the current default again and wakes it. True when it
 * is running after.
 */
export async function follow(): Promise<boolean> {
    const raw = Tone.getContext().rawContext as AudioContext & {
        setSinkId?: (id: string) => Promise<void>;
    };

    try {
        await raw.setSinkId?.('');
    } catch {
        // Not offered by this browser, or the output still settling
    }

    if (raw.state !== 'running') {
        await raw.resume().catch(() => {});
    }

    return raw.state === 'running';
}

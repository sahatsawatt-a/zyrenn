import type { SongContent } from '../lib/song';
import { songBeats } from '../lib/song';
import { Studio } from './studio';

// Songs played somewhere other than their own page -- a note's block --
// one at a time: the page has one audio clock and one Transport, so a
// second song starting stops the first. Played once through, then let go.

type Playing = { studio: Studio; frame: number; done: () => void };

let playing: Playing | null = null;

/** Stops whatever song a block is playing. */
export function stopSong(): void {
    if (!playing) {
        return;
    }

    const { studio, frame, done } = playing;
    playing = null;
    cancelAnimationFrame(frame);
    studio.dispose();
    done();
}

/**
 * Plays `song` from beat `from` (its start unless said): `at` told where it
 * is, as a fraction, each frame; `done` once it has ended or been stopped.
 */
export async function playSong(
    song: SongContent,
    srcOf: (file: string) => string,
    at: (fraction: number) => void,
    done: () => void,
    from = 0,
): Promise<void> {
    stopSong();

    const studio = new Studio(srcOf);
    studio.looping = false;
    await studio.wake();
    studio.sync(song);
    // Its takes loaded before it starts, so none comes in late
    await Promise.all(
        song.tracks.flatMap((track) =>
            (track.takes ?? []).map((take) =>
                studio.buffer(take.file).catch(() => null),
            ),
        ),
    );
    studio.sync(song);
    await studio.ready();
    studio.play(from);

    const length = songBeats(song);
    const self: Playing = { studio, frame: 0, done };
    playing = self;

    const follow = () => {
        if (playing !== self) {
            return;
        }

        if (studio.beat() >= length) {
            stopSong();

            return;
        }

        // Where it is as it is heard
        at(Math.max(0, studio.heardBeat() / length));
        self.frame = requestAnimationFrame(follow);
    };

    self.frame = requestAnimationFrame(follow);
}

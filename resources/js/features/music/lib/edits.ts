import type { Note, SongContent } from './song';

// Changes made to a whole song at once. Its sections -- "Intro", "Verse",
// "Chorus" -- each from a bar, and bars copied to another place: on every
// track or those named, as many times over as asked, what was in the bars
// copied onto replaced, the song made longer if they go past its end.
// App\Support\Music\SongContent::copy does the same for MCP.

export type Section = { bar: number; name: string };

/** The sections in bar order, each name tidy, none past the song's end. */
export function tidySections(sections: Section[], bars: number): Section[] {
    return sections
        .map((section) => ({
            bar: Math.max(1, Math.min(bars, Math.round(section.bar))),
            name: section.name.trim().slice(0, 40),
        }))
        .filter((section) => section.name !== '')
        .sort((a, b) => a.bar - b.bar);
}

/** The bars a section runs over: from its bar to the next one's, or the end. */
export function sectionRange(
    sections: Section[],
    at: number,
    bars: number,
): [number, number] {
    const sorted = [...sections].sort((a, b) => a.bar - b.bar);
    const next = sorted[at + 1]?.bar ?? bars + 1;

    return [sorted[at].bar, next - 1];
}

/**
 * Bars `from` to `to` (from 1, both in) copied to bar `target`, `times`
 * over one after another, on `tracks` (ids; all when left out).
 */
export function copyBars(
    content: SongContent,
    from: number,
    to: number,
    target: number,
    times = 1,
    tracks?: string[],
): void {
    const { beats } = content;
    const length = (to - from + 1) * beats;
    const start = (from - 1) * beats;
    const end = to * beats;
    const round = (value: number) => Math.round(value * 1000) / 1000;

    for (const track of content.tracks) {
        if (tracks && !tracks.includes(track.id)) {
            continue;
        }

        for (let n = 0; n < times; n++) {
            const shift = (target - from) * beats + n * length;
            const into: [number, number] = [start + shift, end + shift];

            if (track.notes) {
                const copied = track.notes
                    .filter((note) => note.t >= start && note.t < end)
                    .map((note) => ({ ...note, t: round(note.t + shift) }));
                track.notes = [
                    ...track.notes.filter(
                        (note) => note.t < into[0] || note.t >= into[1],
                    ),
                    ...copied,
                ];
            }

            if (track.takes) {
                const copied = track.takes
                    .filter((take) => take.at >= start && take.at < end)
                    .map((take, i) => ({
                        ...take,
                        id: `${take.id}c${n}${i}`.slice(0, 40),
                        at: round(take.at + shift),
                    }));
                track.takes = [
                    ...track.takes.filter(
                        (take) => take.at < into[0] || take.at >= into[1],
                    ),
                    ...copied,
                ];
            }
        }
    }

    // Made long enough for the last copy
    content.bars = Math.max(content.bars, target + (to - from + 1) * times - 1);
}

/**
 * Notes loosened as a player would play them: each a little early or late
 * (up to `timing` of a thirty-second) and a little louder or softer (up to
 * `loudness` of a quarter) -- never out of the bar it is in, so a downbeat
 * isn't pulled into the bar before, nor past the song's end. As
 * App\Support\Music\SongContent::humanize.
 */
export function humanize(
    notes: Note[],
    beats: number,
    bars: number,
    timing = 0.5,
    loudness = 0.5,
): Note[] {
    const wobble = (most: number) => (Math.random() * 2 - 1) * most;
    const round = (value: number) => Math.round(value * 10000) / 10000;

    return notes.map((note) => {
        const start = Math.floor(note.t / beats) * beats;
        const end = Math.min(start + beats, bars * beats) - 0.001;

        return {
            ...note,
            t: round(
                Math.max(start, Math.min(end, note.t + wobble(0.125 * timing))),
            ),
            v: round(
                Math.max(0.05, Math.min(1, note.v + wobble(0.25 * loudness))),
            ),
        };
    });
}

import { accentOf, flatDrums } from './patterns';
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

/** At full, how far a note is from its place, in ms (one standard deviation). */
const TIMING_MS = 15;
/** At full, how far from its strength, of 1. */
const LOUDNESS = 0.12;
/** Notes closer than this, in ms, are one gesture and lean together. */
const TOGETHER_MS = 40;
/** How much more loosely a drum is played than a cymbal, by General MIDI drum. */
const LOOSER: Record<number, number> = { 36: 1.2, 38: 1.4 };

/** A number around 0, usually within 1 of it either way. */
function bell(random: () => number): number {
    return (
        Math.sqrt(-2 * Math.log(1 - random())) *
        Math.cos(2 * Math.PI * random())
    );
}

/**
 * Notes loosened as a player would play them, measured from 13 hours of real
 * drummers (the Groove MIDI Dataset). Half of a note's lean carries over from
 * the note before and half is its own, which gives the correlation they show:
 * 0.45 from one hit to the next, fading over a bar or two. Listeners hear that
 * as more precise than the same amount of plain randomness. In ms, so a slow
 * song isn't looser than a fast one; a chord or a strum leans as one, so a
 * strum's strings keep their order. At
 * `timing` 1 it is as loose as those drummers; never out of the bar it is in.
 * A drum with every hit as strong as the last gets their accents too. As
 * App\Support\Music\SongContent::humanize.
 */
export function humanize(
    notes: Note[],
    beats: number,
    bars: number,
    timing = 0.5,
    loudness = 0.5,
    tempo: number | ((beat: number) => number) = 120,
    drums = false,
    random: () => number = Math.random,
): Note[] {
    const round = (value: number) => Math.round(value * 10000) / 10000;
    const flat = drums ? flatDrums(notes) : new Set<number>();
    const bpmAt = (beat: number) =>
        typeof tempo === 'number' ? tempo : tempo(beat);
    const leans = new Map<number, number>();
    const struck = new Map<number, number>();
    let drift = 0;
    let lean = 0;
    let last = -Infinity;

    for (const note of notes) {
        struck.set(note.t, (struck.get(note.t) ?? 0) + 1);
    }

    for (const t of [...struck.keys()].sort((a, b) => a - b)) {
        // Close enough to be one gesture: a strum, a flam
        if (((t - last) * 60000) / bpmAt(t) >= TOGETHER_MS) {
            drift = 0.9 * drift + Math.sqrt(1 - 0.81) * bell(random);
            lean = Math.SQRT1_2 * drift + Math.SQRT1_2 * bell(random);
        }

        leans.set(t, lean);
        last = t;
    }

    return notes.map((note) => {
        const start = Math.floor(note.t / beats) * beats;
        const end = Math.min(start + beats, bars * beats) - 0.001;
        const looser = drums ? (LOOSER[note.p] ?? 1) : 1;
        // A chord's notes a little apart, as fingers are
        const apart = (struck.get(note.t) ?? 0) > 1 ? 3 * bell(random) : 0;
        const ms =
            timing * (TIMING_MS * looser * (leans.get(note.t) ?? 0) + apart);
        const held = Math.max(-40 * timing, Math.min(40 * timing, ms));
        const accent = flat.has(note.p)
            ? 1 +
              Math.min(1, loudness * 2) * (accentOf(note.p, note.t, beats) - 1)
            : 1;

        return {
            ...note,
            t: round(
                Math.max(
                    start,
                    Math.min(
                        end,
                        note.t + (held / 1000) * (bpmAt(note.t) / 60),
                    ),
                ),
            ),
            v: round(
                Math.max(
                    0.05,
                    Math.min(
                        1,
                        note.v * accent + bell(random) * LOUDNESS * loudness,
                    ),
                ),
            ),
        };
    });
}

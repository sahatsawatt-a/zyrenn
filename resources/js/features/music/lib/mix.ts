import { masteringOn } from './masterChain';
import { secondsAt } from './tempo';
import type { AutoLane } from './song';
import type { LevelPoint, SongContent, Track } from './song';

// How a song is mixed, worked out apart from the sound itself so live play and
// an export can't disagree. Everything here is off when left out: a song made
// before the mixer sounds as it did.

/** What the echo waits, in beats: the choices it offers. */
export const ECHO_TIMES = [
    { value: 0.25, label: '1/16' },
    { value: 0.5, label: '1/8' },
    { value: 0.75, label: 'Dotted 1/8' },
    { value: 1, label: '1/4' },
    { value: 1.5, label: 'Dotted 1/4' },
    { value: 2, label: '1/2' },
];

/** How long the echo waits with no time chosen, in seconds, as ever. */
const ECHO_SECONDS = 0.25;

/** How much comes back with no repeats chosen, as ever. */
const ECHO_REPEATS = 0.3;

/** How long the room rings with no length chosen, in seconds, as ever. */
const ROOM_SECONDS = 2.8;

export const roomSeconds = (song: SongContent) => song.fx?.room ?? ROOM_SECONDS;

export const echoRepeats = (song: SongContent) =>
    song.fx?.repeats ?? ECHO_REPEATS;

export const echoSeconds = (song: SongContent) =>
    song.fx?.echo ? (song.fx.echo * 60) / song.tempo : ECHO_SECONDS;

export const masterLevel = (song: SongContent) => song.master ?? 0;

/**
 * A compressor for an amount from 0 to 1: more of it starts sooner and holds
 * down harder. The browser's own gives back what it takes off, so turning it up
 * evens a part out rather than only making it quieter.
 */
export const compressorFor = (amount: number) => ({
    threshold: -6 - amount * 24,
    ratio: 1.5 + amount * 4.5,
    attack: 0.008,
    release: 0.16,
});

/** Whether a track's sound must be heard whole to be right: see renderSong. */
export const worksOnTheWhole = (track: Track) =>
    masteringOn(track.chain) ||
    autoLanes(track).length > 0 ||
    (track.comp ?? 0) > 0 ||
    (track.duck ?? 0) > 0 ||
    (track.levels?.length ?? 0) > 0;

export const hasEq = (track: Track) =>
    !!track.eq &&
    (track.eq.low !== 0 || track.eq.mid !== 0 || track.eq.high !== 0);

/** A track's drawn points, by bar in order. */
const pointsOf = (track: Track): LevelPoint[] =>
    [...(track.levels ?? [])].sort((a, b) => a.bar - b.bar);

/**
 * How much louder or quieter a track is drawn at a beat, in dB: flat before
 * the first point and after the last, and a straight line between.
 */
export function levelAt(
    track: Track,
    beat: number,
    beatsToABar: number,
): number {
    const points = pointsOf(track);

    if (!points.length) {
        return 0;
    }

    const bar = beat / beatsToABar + 1;

    if (bar <= points[0].bar) {
        return points[0].db;
    }

    for (let at = 1; at < points.length; at++) {
        const [from, to] = [points[at - 1], points[at]];

        if (bar <= to.bar) {
            return (
                from.db +
                ((to.db - from.db) * (bar - from.bar)) / (to.bar - from.bar)
            );
        }
    }

    return points[points.length - 1].db;
}

export const gainOf = (db: number) => Math.pow(10, db / 20);

/**
 * Where a track's drawn level changes, as [seconds, gain]: enough corners that
 * the line stays straight in dB and through tempo changes.
 */
export function levelCorners(
    track: Track,
    song: SongContent,
): [number, number][] {
    const points = pointsOf(track);

    if (!points.length) {
        return [];
    }

    const corners: [number, number][] = [[0, gainOf(points[0].db)]];

    for (let at = 0; at < points.length; at++) {
        const point = points[at];
        const next = points[at + 1];
        const beat = (point.bar - 1) * song.beats;
        const seconds = secondsAt(song, beat);

        if (seconds > 0) {
            corners.push([seconds, gainOf(point.db)]);
        }

        if (next) {
            for (let bar = point.bar + 1; bar < next.bar; bar++) {
                const between = (bar - 1) * song.beats;
                corners.push([
                    secondsAt(song, between),
                    gainOf(levelAt(track, between, song.beats)),
                ]);
            }
        }
    }

    return corners;
}

/** How long ducking takes to let go, in seconds. */
export const DUCK_RELEASE = 0.18;

/** How far down an amount from 0 to 1 ducks a track: at most about 16 dB. */
export const duckGain = (amount: number) => 1 - amount * 0.85;

/**
 * Every kick in the song, in beats: what a ducking track dips under, even with
 * the drums muted, so soloing a part hears it as it sits in the song.
 */
export function kicksOf(song: SongContent): number[] {
    return song.tracks
        .filter((track) => track.kind === 'drums')
        .flatMap((track) => track.notes ?? [])
        .filter((note) => note.p === 36)
        .map((note) => note.t)
        .sort((a, b) => a - b);
}

/** Whether a song sends anything through a bus or a key, needing stems to render. */
export const isRouted = (song: SongContent) =>
    song.tracks.some(
        (track) =>
            track.output ||
            track.sends?.some((send) => send.level > 0) ||
            track.chain?.comp?.key,
    ) || (song.buses?.length ?? 0) > 0;

/** The settings a track has drawn. */
export const autoLanes = (track: Track): AutoLane[] =>
    (Object.keys(track.auto ?? {}) as AutoLane[]).filter(
        (lane) => (track.auto?.[lane]?.length ?? 0) > 0,
    );

/** What a lane is set to at a beat. */
export const autoAt = (
    track: Track,
    lane: AutoLane,
    beat: number,
    beatsToABar: number,
): number =>
    levelAt({ levels: track.auto?.[lane] } as Track, beat, beatsToABar);

/** Where a lane changes, as [seconds, value], a corner at each bar between. */
export function autoCorners(
    track: Track,
    lane: AutoLane,
    song: SongContent,
): [number, number][] {
    const points = [...(track.auto?.[lane] ?? [])].sort(
        (a, b) => a.bar - b.bar,
    );

    if (!points.length) {
        return [];
    }

    const corners: [number, number][] = [[0, points[0].db]];

    for (const point of points) {
        const seconds = secondsAt(song, (point.bar - 1) * song.beats);

        if (seconds > 0) {
            corners.push([seconds, point.db]);
        }
    }

    return corners;
}

export const hasFilter = (track: Track) => Boolean(track.filter?.on);

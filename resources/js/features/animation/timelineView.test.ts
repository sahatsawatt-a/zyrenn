import { describe, expect, it } from 'vitest';
import type { Tracks } from './timeline';
import {
    FPS,
    MAX_ZOOM,
    MIN_GAP,
    centeredScroll,
    clusters,
    keysPast,
    labelOf,
    lengthOf,
    movedKey,
    pxPerSecond,
    pxToTime,
    snapped,
    stepped,
    ticks,
    timeAtCenter,
    timeToPx,
    withoutKey,
    zoomToSeparate,
} from './timelineView';

const frame = 1 / FPS;

const make = (): Tracks => ({
    head: [
        { at: 0, value: 0 },
        { at: 1, value: 20, ease: 'ease-in' },
        { at: 2, value: -10, ease: 'step' },
    ],
    armL: [{ at: 0.5, value: 40, ease: 'linear' }],
});

describe('movedKey', () => {
    it('moves a key, keeping its value and ease', () => {
        const tracks = make();
        const after = movedKey(tracks, 'head', 1, 1.5);

        expect(after.head.map((key) => key.at)).toEqual([0, 1.5, 2]);
        expect(after.head[1]).toEqual({ at: 1.5, value: 20, ease: 'ease-in' });
    });

    it('keeps every other key and track the same objects, and the input as it was', () => {
        const tracks = make();
        const before = JSON.stringify(tracks);
        const after = movedKey(tracks, 'head', 1, 1.5);

        expect(after).not.toBe(tracks);
        expect(after.armL).toBe(tracks.armL);
        expect(after.head[0]).toBe(tracks.head[0]);
        expect(after.head[2]).toBe(tracks.head[2]);
        expect(JSON.stringify(tracks)).toBe(before);
    });

    it('finds the key within half a frame of `from`', () => {
        const tracks = make();

        expect(movedKey(tracks, 'head', 1 + frame / 3, 1.5).head[1].at).toBe(
            1.5,
        );
        // Over half a frame off is no key
        expect(movedKey(tracks, 'head', 1 + frame * 0.6, 1.5)).toBe(tracks);
    });

    it('snaps to a whole frame', () => {
        const after = movedKey(make(), 'head', 1, 1.51);

        expect(after.head[1].at).toBe(36 / 24);
        expect(after.head[1].at * FPS).toBeCloseTo(
            Math.round(after.head[1].at * FPS),
            9,
        );
    });

    it('clamps to 0 and to the length', () => {
        expect(movedKey(make(), 'head', 1, -3).head[0].at).toBe(0);
        // Onto 0 the moved key takes the place of the one there
        expect(movedKey(make(), 'head', 1, -3).head[0].value).toBe(20);
        expect(movedKey(make(), 'armL', 0.5, 9, 4).armL[0].at).toBe(4);
        expect(movedKey(make(), 'armL', 0.5, 9, 2.5).armL[0].at).toBe(2.5);
    });

    it('moved onto another key, the moved key wins and the other goes', () => {
        const tracks = make();
        const after = movedKey(tracks, 'head', 1, 2.01);

        expect(after.head).toHaveLength(2);
        expect(after.head[0]).toBe(tracks.head[0]);
        expect(after.head[1]).toEqual({ at: 2, value: 20, ease: 'ease-in' });
    });

    it('a key moved a frame from another leaves it', () => {
        const after = movedKey(make(), 'head', 1, 2 - frame);

        expect(after.head.map((key) => key.value)).toEqual([0, 20, -10]);
    });

    it('takes keys hidden behind it at the same millisecond with it', () => {
        const tracks: Tracks = {
            x: [
                { at: 1, value: 1 },
                { at: 1, value: 2 },
            ],
        };
        const after = movedKey(tracks, 'x', 1, 2);

        // The later one is the one valueAt reads, so it is the one moved
        expect(after.x).toEqual([{ at: 2, value: 2 }]);
    });

    it('gives back the tracks given when nothing matches or nothing moves', () => {
        const tracks = make();

        expect(movedKey(tracks, 'nope', 1, 2)).toBe(tracks);
        expect(movedKey(tracks, 'head', 0.5, 2)).toBe(tracks);
        expect(movedKey(tracks, 'head', 1, 1 + frame / 4)).toBe(tracks);
    });
});

describe('withoutKey', () => {
    it('removes the key near a time, keeping the rest the same objects', () => {
        const tracks = make();
        const after = withoutKey(tracks, 'head', 1 + frame / 3);

        expect(after.head).toEqual([tracks.head[0], tracks.head[2]]);
        expect(after.head[0]).toBe(tracks.head[0]);
        expect(after.armL).toBe(tracks.armL);
        expect(tracks.head).toHaveLength(3);
    });

    it('leaves a track emptied of its last key in place', () => {
        expect(withoutKey(make(), 'armL', 0.5).armL).toEqual([]);
    });

    it('gives back the tracks given when nothing matches', () => {
        const tracks = make();

        expect(withoutKey(tracks, 'head', 1.5)).toBe(tracks);
        expect(withoutKey(tracks, 'nope', 1)).toBe(tracks);
    });
});

describe('clusters', () => {
    // A frame apart for a second: 24 keys, as a captured or lip-synced track
    const everyFrame = Array.from({ length: 24 }, (_, i) => 1 + i / FPS);
    const bars = (perSecond: number) =>
        clusters(everyFrame, perSecond, MIN_GAP).length;

    // Track widths measured from the layout: a phone 390 px wide leaves about
    // 270 px of rows beside the labels, a 1400 px desktop about 1100
    const PHONE = 270;
    const DESKTOP = 1100;

    it('draws keys far apart on their own', () => {
        const runs = clusters([0, 1, 2], 100);

        expect(runs).toHaveLength(3);
        expect(runs.every((run) => run.times.length === 1)).toBe(true);
    });

    it('chains keys under minGap px apart into one bar, in order', () => {
        const runs = clusters([2, 0.5, 0.52, 0.54, 3], 100);

        expect(runs.map((run) => run.times)).toEqual([
            [0.5, 0.52, 0.54],
            [2],
            [3],
        ]);
        expect(runs[0]).toMatchObject({ from: 0.5, to: 0.54 });
    });

    it('splits keys exactly minGap px apart', () => {
        // A frame at 96 px/s is 4 px
        expect(bars(96)).toBe(24);
        expect(bars(95)).toBe(1);
    });

    it('on a desktop, 4 s: keys a frame apart are apart at every zoom', () => {
        for (let zoom = 1; zoom <= MAX_ZOOM; zoom++) {
            expect(bars(pxPerSecond(DESKTOP, 4, zoom))).toBe(24);
        }
    });

    it('on a phone, 4 s: a bar at 1x, apart from 2x', () => {
        expect(pxPerSecond(PHONE, 4, 1) / FPS).toBeCloseTo(2.81, 2);
        expect(bars(pxPerSecond(PHONE, 4, 1))).toBe(1);
        expect(bars(pxPerSecond(PHONE, 4, 2))).toBe(24);
        expect(bars(pxPerSecond(PHONE, 4, MAX_ZOOM))).toBe(24);
    });

    it('on a desktop, 30 s: a bar at 1x and 2x, apart from 3x', () => {
        expect(bars(pxPerSecond(DESKTOP, 30, 1))).toBe(1);
        expect(bars(pxPerSecond(DESKTOP, 30, 2))).toBe(1);
        expect(bars(pxPerSecond(DESKTOP, 30, 3))).toBe(24);
        expect(bars(pxPerSecond(DESKTOP, 30, MAX_ZOOM))).toBe(24);
    });

    it('on a phone, 30 s: still a bar at 8x (3 px a frame)', () => {
        expect(pxPerSecond(PHONE, 30, MAX_ZOOM) / FPS).toBeCloseTo(3, 5);
        expect(bars(pxPerSecond(PHONE, 30, MAX_ZOOM))).toBe(1);
    });
});

describe('zoomToSeparate', () => {
    it('zooms to the least half step that draws the keys apart', () => {
        const times = [1, 1 + frame, 1 + 2 * frame];
        // 67.5 px/s at 1x: a frame is 2.81 px, 4 px needs 1.42x
        const zoom = zoomToSeparate(times, 67.5, 1);

        expect(zoom).toBe(1.5);
        expect(clusters(times, 67.5 * zoom)).toHaveLength(3);
        expect(clusters(times, 67.5 * (zoom - 0.5))).toHaveLength(1);
    });

    it('goes at least a step in, and no further than the most', () => {
        expect(zoomToSeparate([1, 1 + frame], 67.5, 3)).toBe(3.5);
        expect(zoomToSeparate([1, 1 + frame], 9, 1)).toBe(MAX_ZOOM);
        expect(zoomToSeparate([1, 1.001], 9, 7.75)).toBe(MAX_ZOOM);
    });
});

describe('time and pixels', () => {
    it('round-trips every frame through pixels, at any zoom', () => {
        for (const perSecond of [9, 67.5, 96, 275, 2200]) {
            for (let f = 0; f <= 4 * FPS; f++) {
                const at = f / FPS;

                expect(pxToTime(timeToPx(at, perSecond), perSecond, 4)).toBe(
                    at,
                );
            }
        }
    });

    it('lands a place between frames on the nearest, within the length', () => {
        expect(pxToTime(100 * (1 + frame * 0.4), 100, 4)).toBe(1);
        expect(pxToTime(100 * (1 + frame * 0.6), 100, 4)).toBe(25 / 24);
        expect(pxToTime(-30, 100, 4)).toBe(0);
        expect(pxToTime(9999, 100, 4)).toBe(4);
    });

    it('fits the length in the track at 1x, never narrower than 120 px', () => {
        expect(pxPerSecond(800, 4)).toBe(200);
        expect(pxPerSecond(800, 4, 2.5)).toBe(500);
        expect(pxPerSecond(40, 4)).toBe(30);
    });

    it('centres a time and reads it back', () => {
        const scroll = centeredScroll(2.5, 400, 300, 6);

        expect(scroll).toBe(6 + 1000 - 150);
        expect(timeAtCenter(scroll, 400, 300, 6)).toBe(2.5);
        expect(centeredScroll(0.1, 400, 300, 6)).toBe(0);
    });
});

describe('frames, steps and the length', () => {
    it('snaps to a frame within 0 and the length', () => {
        expect(snapped(0.03)).toBe(1 / 24);
        expect(snapped(-0.01)).toBe(0);
        expect(Object.is(snapped(-0.01), 0)).toBe(true);
        expect(snapped(5, 4)).toBe(4);
    });

    it('steps a frame or a second, onto frames, within the length', () => {
        expect(stepped(1, frame, 4)).toBe(25 / 24);
        expect(stepped(1.01, -frame, 4)).toBe(23 / 24);
        expect(stepped(3.5, 1, 4)).toBe(4);
        expect(stepped(0.5, -1, 4)).toBe(0);
    });

    it('takes a length from 1 to 30 s in half seconds', () => {
        expect(lengthOf(2.3)).toBe(2.5);
        expect(lengthOf(2.2)).toBe(2);
        expect(lengthOf(0.2)).toBe(1);
        expect(lengthOf(45)).toBe(30);
    });

    it('counts keys past a length, of the tracks named', () => {
        const tracks = make();

        expect(keysPast(tracks, ['head', 'armL'], 2)).toBe(0);
        expect(keysPast(tracks, ['head', 'armL'], 1.5)).toBe(1);
        expect(keysPast(tracks, ['head', 'armL'], 0.25)).toBe(3);
        expect(keysPast(tracks, ['armL'], 0.25)).toBe(1);
    });
});

describe('ticks', () => {
    it('labels whole seconds when they fit, and marks halves', () => {
        const marks = ticks(4, 100);

        expect(marks.filter((mark) => mark.labelled).map((m) => m.at)).toEqual([
            0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4,
        ]);
        expect(marks).toHaveLength(17);
    });

    it('labels fewer as they crowd, never past the length', () => {
        const labelled = ticks(30, 9).filter((mark) => mark.labelled);

        expect(labelled.map((mark) => mark.at)).toEqual([
            0, 5, 10, 15, 20, 25, 30,
        ]);
        expect(ticks(2.5, 40).at(-1)?.at).toBe(2.5);
    });
});

describe('labelOf', () => {
    it('takes the name given, or makes one from the key', () => {
        expect(labelOf('head', { head: 'Head' })).toBe('Head');
        expect(labelOf('kneeR')).toBe('Right knee');
        expect(labelOf('openL')).toBe('Left open');
        expect(labelOf('eyes')).toBe('Eyes');
        expect(labelOf('x')).toBe('X');
    });
});

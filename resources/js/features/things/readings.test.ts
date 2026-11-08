import { describe, expect, it } from 'vitest';
import {
    graphsOf,
    lineOf,
    numbersOf,
    pinned,
    rangeOf,
    Readings,
    readingsFor,
    shown,
    spanOf,
    spanWords,
    stale,
    unpinned,
    WINDOW,
} from './readings';

describe('a thing’s readings', () => {
    it('are every number in what it says, by its path, true and false as 1 and 0', () => {
        expect(
            numbersOf({
                sensors: { knob: 402, soil: 0, temp_c: 27.4, name: 'left' },
                joints: { a: 90 },
                relay: true,
                list: [1, 'x', 3],
            }),
        ).toEqual([
            { path: 'sensors.knob', value: 402, boolean: false },
            { path: 'sensors.soil', value: 0, boolean: false },
            { path: 'sensors.temp_c', value: 27.4, boolean: false },
            { path: 'joints.a', value: 90, boolean: false },
            { path: 'relay', value: 1, boolean: true },
            { path: 'list.0', value: 1, boolean: false },
            { path: 'list.2', value: 3, boolean: false },
        ]);
        expect(numbersOf(5)).toEqual([]);
        expect(numbersOf({ a: Number.NaN })).toEqual([]);
    });

    it('keep the last two minutes of each, the one before for the line coming in', () => {
        const readings = new Readings();

        for (let second = 0; second <= 200; second++) {
            readings.add({ sensors: { knob: second } }, second * 1000);
        }

        readings.trim(200_000);
        const knob = readings.series.get('sensors.knob')!;

        expect(knob.name).toBe('knob');
        expect(knob.points[0].at).toBe(79_000);
        expect(knob.points[1].at).toBe(80_000);
        expect(knob.last).toEqual({ at: 200_000, value: 200 });
    });

    it('are on or off only once both have been said, or a true or false', () => {
        const readings = new Readings();

        readings.add({ relay: 0, soil: 0, pressed: false }, 0);
        expect(readings.series.get('relay')!.onOff).toBe(false);
        expect(readings.series.get('pressed')!.onOff).toBe(true);

        readings.add({ relay: 1, soil: 1 }, 500);
        expect(readings.series.get('relay')!.onOff).toBe(true);

        // A soil sensor reading 0 and 1 is a number once it says 2
        readings.add({ relay: 0, soil: 2 }, 1000);
        expect(readings.series.get('relay')!.onOff).toBe(true);
        expect(readings.series.get('soil')!.onOff).toBe(false);
    });

    it('grey out when they stop coming, after three of their usual gaps or 5 s', () => {
        const readings = new Readings();

        for (let at = 0; at <= 10_000; at += 500) {
            readings.add({ sensors: { knob: 1 } }, at);
        }

        const knob = readings.series.get('sensors.knob')!;
        expect(stale(knob, 12_000)).toBe(false);
        expect(stale(knob, 15_500)).toBe(true);

        // Said every 10 s, it is late after 30
        const slow = new Readings();
        for (let at = 0; at <= 40_000; at += 10_000) {
            slow.add({ t: 20 }, at);
        }
        expect(stale(slow.series.get('t')!, 65_000)).toBe(false);
        expect(stale(slow.series.get('t')!, 71_000)).toBe(true);
    });

    it('are kept for each thing while the page is open', () => {
        readingsFor('k3x9m2p7qa').add({ knob: 1 }, 0);
        expect(readingsFor('k3x9m2p7qa').series.has('knob')).toBe(true);
        expect(readingsFor('zz9zz9zz9z').series.size).toBe(0);
    });

    it('are shown as said, to two places at most', () => {
        expect(shown(402)).toBe('402');
        expect(shown(27.4)).toBe('27.4');
        expect(shown(0.12345)).toBe('0.12');
    });

    it('are drawn over the window to now, scaled to what is shown', () => {
        expect(rangeOf([{ at: 0, value: 5 }])).toEqual([4.5, 5.5]);
        expect(rangeOf([])).toEqual([0, 1]);

        const [low, high] = rangeOf([
            { at: 0, value: 0 },
            { at: 1, value: 100 },
        ]);
        expect(low).toBeLessThan(0);
        expect(high).toBeGreaterThan(100);

        const now = WINDOW;
        const points = [
            { at: 0, value: 0 },
            { at: WINDOW / 2, value: 1 },
        ];

        expect(lineOf(points, now, 100, 10, [0, 1])).toBe(
            'M0.0,10.0 L50.0,0.0',
        );
        // One point alone is a dash
        expect(lineOf([points[1]], now, 100, 10, [0, 1])).toBe(
            'M50.0,0.0 H54.0',
        );
        expect(lineOf(points, now, 100, 10, [0, 1], true)).toBe(
            'M0.0,10.0 H50.0 V0.0 H100.0',
        );
    });

    it('show as far back as they have been heard, 20 s to 2 min', () => {
        const readings = new Readings();

        readings.add({ knob: 1 }, 100_000);
        expect(spanOf(readings.series.values(), 105_000)).toBe(20_000);
        expect(spanOf(readings.series.values(), 145_000)).toBe(45_000);
        expect(spanOf(readings.series.values(), 400_000)).toBe(120_000);
        expect(spanWords(45_000)).toBe('45 s');
        expect(spanWords(120_000)).toBe('2 min');
        expect(spanWords(90_000)).toBe('1.5 min');
    });

    it('are graphs of their own, but those hidden, two pinned on one', () => {
        const paths = ['sensors.knob', 'sensors.soil', 'joints.a', 'relay'];
        let choices = { hidden: ['relay'], pins: [] as [string, string][] };

        expect(graphsOf(paths, choices)).toEqual([
            ['sensors.knob'],
            ['sensors.soil'],
            ['joints.a'],
        ]);

        choices = pinned(choices, 'joints.a', 'sensors.knob');
        expect(graphsOf(paths, choices)).toEqual([
            ['sensors.knob', 'joints.a'],
            ['sensors.soil'],
        ]);

        // Pinned again elsewhere, it leaves the first
        choices = pinned(choices, 'sensors.soil', 'joints.a');
        expect(choices.pins).toEqual([['sensors.soil', 'joints.a']]);

        // One of a pair hidden, the other is shown alone
        expect(graphsOf(paths, { ...choices, hidden: ['joints.a'] })).toEqual([
            ['sensors.knob'],
            ['sensors.soil'],
            ['relay'],
        ]);

        expect(unpinned(choices, 'joints.a').pins).toEqual([]);
    });

    it('makes each reading real by its part as it comes, the raw kept beside it (#172)', () => {
        const readings = new Readings();
        readings.real = (path, raw) =>
            path === 'sensors.soil' ? (2900 - raw) / 18 : raw;
        readings.add({ sensors: { soil: 2000, knob: 40 }, on: true }, 0);

        expect(readings.series.get('sensors.soil')!.last.value).toBe(50);
        expect(readings.series.get('sensors.soil')!.raw).toBe(2000);
        expect(readings.series.get('sensors.knob')!.last.value).toBe(40);
        expect(readings.series.get('on')!.last.value).toBe(1);
    });
});

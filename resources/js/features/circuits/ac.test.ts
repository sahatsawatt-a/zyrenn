import { describe, expect, it } from 'vitest';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { builtAs } from './fromDiagram';
import { benchAfter, runBench } from './simulate';

const part = (symbol: string, x = 0, y = 0, text = ''): Item => ({
    ...makeItem('symbol', x, y, { symbol }),
    text,
});

const wire = (from: Item, fromPin: string, to: Item, toPin: string): Item => ({
    ...makeItem('arrow', 0, 0),
    from: { item: from.id, pin: fromPin, side: null, x: 0, y: 0 },
    to: { item: to.id, pin: toPin, side: null, x: 0, y: 0 },
});

const still = () => ({
    pins: new Map(),
    pressed: new Set<string>(),
    knobs: new Map<string, number>(),
});

describe('the bench on AC', () => {
    it('reads an adapter as a meter on AC does: 9 V rms, 12.7 V peak', () => {
        const supply = part('bb_ac', 0, 0, 'V1\n9V 50Hz');
        const load = part('bb_resistor', 400, 0, 'R1\n1k');
        const bench = runBench(
            [
                supply,
                load,
                wire(supply, 'l', load, '1'),
                wire(load, '2', supply, 'n'),
            ],
            still(),
        );
        const reading = bench.parts.get(load.id)!.ac!;

        expect(reading.rms).toBeCloseTo(9 * (1000 / 1001.5), 1);
        expect(reading.peak).toBeCloseTo(9 * Math.SQRT2 * (1000 / 1001.5), 1);
        expect(reading.mean).toBeCloseTo(0, 3);
        expect(bench.period).toBeCloseTo(1 / 50, 6);
        expect(bench.waves?.get(load.id)).toHaveLength(40);
    });

    it('smooths a rectified supply, its ripple as I ÷ (f × C) says', () => {
        const supply = part('bb_ac', 0, 0, 'V1\n9V 50Hz');
        const diode = part('bb_diode', 300, 0, 'D1\n1N4001');
        const store = part('bb_capacitor_electrolytic', 500, 0, 'C1\n1000u');
        const load = part('bb_resistor', 700, 0, 'R1\n1k');
        const bench = runBench(
            [
                supply,
                diode,
                store,
                load,
                wire(supply, 'l', diode, 'a'),
                wire(diode, 'k', store, '+'),
                wire(store, '-', supply, 'n'),
                wire(diode, 'k', load, '1'),
                wire(load, '2', supply, 'n'),
            ],
            still(),
        );
        const smoothed = bench.parts.get(store.id)!.ac!;
        const drawn = smoothed.mean / 1000;

        // Its peak less the diode's drop, and a little ripple on it
        expect(smoothed.mean).toBeGreaterThan(11);
        expect(smoothed.mean).toBeLessThan(12.7);
        expect(smoothed.ripple).toBeCloseTo(drawn / (50 * 0.001), 1);
        // The diode has twice the peak across it backwards: within its 50 V
        expect(bench.parts.get(diode.id)!.ac!.peak).toBeGreaterThan(24);
        expect(bench.warnings).toEqual([]);
    });

    it('lets an inductor hold back AC by its reactance, 2πfL', () => {
        const supply = part('bb_ac', 0, 0, 'V1\n9V 50Hz');
        const coil = part('bb_inductor', 300, 0, 'L1\n100m');
        const load = part('bb_resistor', 500, 0, 'R1\n100');
        const bench = runBench(
            [
                supply,
                coil,
                load,
                wire(supply, 'l', coil, '1'),
                wire(coil, '2', load, '1'),
                wire(load, '2', supply, 'n'),
            ],
            still(),
        );
        // 100 Ω, its 150 Ω of wire and the adapter's 1.5, and 31.4 Ω of reactance
        const resistance = 100 + 150 + 1.5;
        const reactance = 2 * Math.PI * 50 * 0.1;
        const amps = 9 / Math.hypot(resistance, reactance);

        expect(bench.parts.get(load.id)!.ac!.current).toBeCloseTo(amps, 2);
    });

    it('says an LED on AC has too many volts backwards, and the diode that guards it', () => {
        const supply = part('bb_ac', 0, 0, 'V1\n9V 50Hz');
        const resistor = part('bb_resistor', 300, 0, 'R1\n1k');
        const led = part('bb_led', 500, 0, 'D1\nred');
        const items = [
            supply,
            resistor,
            led,
            wire(supply, 'l', resistor, '1'),
            wire(resistor, '2', led, 'a'),
            wire(led, 'k', supply, 'n'),
        ];
        const bench = runBench(items, still());

        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^D1 has 1\d\.\d+ V across it backwards: an LED takes 5 V that way at most\.$/,
            ),
        ]);
        expect(bench.fixes[0].fix).toMatch(
            /^Put a diode \(1N4148 or 1N4001\) across D1 the other way round/,
        );

        // Guarded: lit half of each cycle, nothing to say
        const guard = part('bb_diode', 500, 200, 'D2\n1N4148');
        const guarded = runBench(
            [
                ...items,
                guard,
                wire(guard, 'a', led, 'k'),
                wire(guard, 'k', led, 'a'),
            ],
            still(),
        );
        expect(guarded.warnings).toEqual([]);
        expect(guarded.parts.get(led.id)!.glow).toBeGreaterThan(0.2);
    });

    it('lights a bulb by its rms volts, and bursts an electrolytic left on AC', () => {
        const supply = part('bb_ac', 0, 0, 'V1\n6V 50Hz');
        const bulb = part('bb_bulb', 300, 0, 'LP1\n6V 0.1A');
        const lit = runBench(
            [
                supply,
                bulb,
                wire(supply, 'l', bulb, '1'),
                wire(bulb, '2', supply, 'n'),
            ],
            still(),
        );

        expect(lit.parts.get(bulb.id)!.glow).toBeGreaterThan(0.9);
        expect(lit.warnings).toEqual([]);

        const store = part('bb_capacitor_electrolytic', 300, 200, 'C1\n100u');
        const burst = runBench(
            [
                supply,
                store,
                wire(supply, 'l', store, '+'),
                wire(store, '-', supply, 'n'),
            ],
            still(),
        );
        expect(burst.breaks).toEqual([
            expect.objectContaining({ name: 'C1', what: 'part' }),
        ]);
    });

    it('carries on cycle by cycle, as the page and "after" step it', () => {
        const supply = part('bb_ac', 0, 0, 'V1\n9V 50Hz');
        const diode = part('bb_diode', 300, 0, 'D1\n1N4001');
        const store = part('bb_capacitor_electrolytic', 500, 0, 'C1\n1000u');
        const load = part('bb_resistor', 700, 0, 'R1\n1k');
        const items = [
            supply,
            diode,
            store,
            load,
            wire(supply, 'l', diode, 'a'),
            wire(diode, 'k', store, '+'),
            wire(store, '-', supply, 'n'),
            wire(diode, 'k', load, '1'),
            wire(load, '2', supply, 'n'),
        ];
        // A cycle in: charging still; a second on, full
        const first = runBench(items, { ...still(), step: 1 / 60 });
        expect(first.settling).toBe(true);
        expect(first.time).toBeCloseTo(0.02, 6);
        expect(
            benchAfter(items, still(), 1).parts.get(store.id)!.ac!.mean,
        ).toBeGreaterThan(11);
    });

    it('builds a drawn AC source as an adapter, and an inductor as one', () => {
        expect(builtAs(symbolOf('ac')!, '230V')).toBe('bb_ac');
        expect(builtAs(symbolOf('inductor')!, '10m')).toBe('bb_inductor');
    });
});

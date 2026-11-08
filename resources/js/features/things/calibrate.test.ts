// The owner's soil sensor, dry 2900 = 0 % and wet 1100 = 100 %: a raw
// reading made real on the straight line between, held at its ends, as
// ThingParts::calibrated does on the server; and readings named by parts.
import { describe, expect, it } from 'vitest';
import { calibrated, inUnit, namesOf } from './calibrate';
import type { ThingPart } from './things';

const SOIL = [
    { raw: 2900, value: 0 },
    { raw: 1100, value: 100 },
];

describe('calibrated', () => {
    it('is the straight line through its two points, held at their ends', () => {
        expect(calibrated(2900, SOIL)).toBe(0);
        expect(calibrated(1100, SOIL)).toBe(100);
        expect(calibrated(2000, SOIL)).toBe(50);
        expect(calibrated(3400, SOIL)).toBe(0);
        expect(calibrated(600, SOIL)).toBe(100);
    });

    it('is as read with no calibration, or two points at one raw reading', () => {
        expect(calibrated(1234, [])).toBe(1234);
        expect(
            calibrated(1234, [
                { raw: 5, value: 0 },
                { raw: 5, value: 9 },
            ]),
        ).toBe(1234);
    });
});

describe('namesOf', () => {
    const parts: ThingPart[] = [
        {
            name: 'soil',
            kind: 'soil',
            pins: {},
            settings: { unit: '%', decimals: 0, calibration: SOIL },
        },
        { name: 'dht', kind: 'dht22', pins: {}, settings: { decimals: 1 } },
        {
            name: 'distance',
            kind: 'hcsr04',
            pins: {},
            settings: { unit: 'cm', decimals: 1 },
        },
        { name: 'a', kind: 'servo', pins: {}, settings: { turn: '180' } },
    ];
    const names = namesOf(parts);

    it('names each path its parts say, in their units', () => {
        expect([...names.keys()]).toEqual([
            'sensors.soil',
            'sensors.dht_temp',
            'sensors.dht_humidity',
            'sensors.distance',
            'joints.a',
            // Said flat by a sketch of its own
            'soil',
            'dht_temp',
            'dht_humidity',
            'distance',
            'a',
        ]);
        expect(
            inUnit(
                calibrated(2450, names.get('sensors.soil')!.calibration),
                names.get('sensors.soil'),
            ),
        ).toBe('25%');
        expect(inUnit(27.34, names.get('sensors.dht_temp'))).toBe('27.3°C');
        expect(inUnit(12.345, names.get('sensors.distance'))).toBe('12.3 cm');
        expect(inUnit(90, names.get('joints.a'))).toBe('90°');
        expect(inUnit(0.123, undefined)).toBe('0.12');
    });
});

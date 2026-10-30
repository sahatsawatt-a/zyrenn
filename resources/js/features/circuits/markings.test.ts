import { describe, expect, it } from 'vitest';
import fixtures from '../../../../tests/fixtures/markings.json';
import {
    bandsFor,
    codeFor,
    markedAs,
    readAmount,
    readCode,
    readColours,
    seriesBetween,
    shortOf,
} from './markings';
import type { Colour } from './markings';

// Values as parts are marked with them, and back again (App\Support\Board
// \Markings reads the same cases)
describe('a value, marked as on the part', () => {
    it.each(fixtures.bands)(
        '$amount in $count bands',
        ({ amount, count, colours }) => {
            expect(bandsFor(amount, count as 4 | 5)).toEqual(colours);
            expect(readColours(colours as Colour[])?.ohms).toBeCloseTo(
                amount,
                6,
            );
        },
    );

    it.each(fixtures.codes)('$amount as the code $code', ({ amount, code }) => {
        expect(codeFor(amount)).toBe(code);
        expect(readCode(code)).toBeCloseTo(amount, 6);
    });

    it.each(fixtures.amounts)(
        '"$written" is $amount',
        ({ written, amount }) => {
            expect(readAmount(written)! / amount).toBeCloseTo(1, 9);
        },
    );

    it.each(fixtures.short)(
        '$amount is written $short',
        ({ amount, short }) => {
            expect(shortOf(amount)).toBe(short);
        },
    );

    it.each(fixtures.series)(
        '$series from $from to $to',
        ({ series, from, to, values }) => {
            const got = seriesBetween(series, from, to);

            expect(got.length).toBe(values.length);
            got.forEach((value, at) =>
                expect(value / values[at]).toBeCloseTo(1, 9),
            );
        },
    );

    it('says how it reads, in words', () => {
        expect(markedAs({ kind: 'bands' }, '4.7k', 'Ω', '4.7 kΩ')?.said).toBe(
            '4.7 kΩ: yellow 4, violet 7, red ×100, gold ±5%',
        );
        expect(
            markedAs({ kind: 'code', in: 'p' }, '100n', 'F', '100 nF'),
        ).toMatchObject({ code: '104' });
        expect(
            markedAs(
                { kind: 'printed', text: '{value} 25V' },
                '100µ',
                'F',
                '100 µF',
            ),
        ).toMatchObject({ text: '100µF 25V' });
    });
});

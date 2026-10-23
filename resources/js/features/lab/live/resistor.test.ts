import { describe, expect, it } from 'vitest';
import {
    alongLine,
    findBands,
    fromHex,
    nameColour,
    readBands,
    readColours,
    Steady,
} from './resistor';
import type { Rgb } from './resistor';
// Lines drawn along resistors in photos from Wikimedia Commons, sampled as the
// Live tab samples them (~/zyrenn-lab-work/resistors/strip.py made them)
import strips from './resistor-strips.json';

const read = (strip: string) => {
    const found = findBands(strip.split(' ').map(fromHex));

    return found ? readBands(found)[0] : null;
};

describe('reading resistors in photos', () => {
    it.each(strips)('reads $name', ({ strip, ohms, within }) => {
        const reading = read(strip);

        expect(reading?.ohms).toBe(ohms);
        // A gold band that shines as pale as the body can go unseen: then
        // there is no tolerance band, and it reads as ±20%
        expect([within, 20]).toContain(reading?.within);
    });

    it('reads the same from either end', () => {
        strips.forEach(({ strip, ohms }) => {
            const backwards = strip.split(' ').reverse().join(' ');

            expect(read(backwards)?.ohms).toBe(ohms);
        });
    });
});

describe('colours to a value', () => {
    it('reads four, five and six bands', () => {
        expect(readColours(['yellow', 'violet', 'red', 'gold'])).toMatchObject({
            ohms: 4700,
            within: 5,
            made: true,
        });
        expect(
            readColours(['brown', 'black', 'black', 'red', 'brown']),
        ).toMatchObject({ ohms: 10000, within: 1, made: true });
        expect(
            readColours(['brown', 'white', 'blue', 'brown', 'brown', 'red']),
        ).toMatchObject({ ohms: 1960, within: 1, drift: 50 });
        expect(readColours(['brown', 'black', 'gold', 'gold'])).toMatchObject({
            ohms: 1,
        });
    });

    it('turns down colours that cannot be there', () => {
        // Gold is never a figure, and orange no tolerance
        expect(readColours(['gold', 'red', 'red', 'red'])).toBeNull();
        expect(readColours(['red', 'red', 'red', 'orange'])).toBeNull();
    });

    it('knows values resistors are not made in', () => {
        expect(readColours(['red', 'orange', 'red', 'gold'])?.made).toBe(false);
    });
});

describe('naming a colour', () => {
    it('names plain colours', () => {
        const named = (rgb: Rgb) => nameColour(rgb)[0].colour;

        expect(named([200, 35, 40])).toBe('red');
        expect(named([30, 30, 30])).toBe('black');
        expect(named([40, 90, 200])).toBe('blue');
    });

    it('learns a colour from what it was told', () => {
        const odd: Rgb = [150, 60, 90];

        expect(nameColour(odd, [{ colour: 'brown', rgb: odd }])[0].colour).toBe(
            'brown',
        );
    });
});

describe('the line', () => {
    it('samples along a slanted line, across it', () => {
        // A 40x40 picture: red left of x=20, blue from it
        const data = new Uint8ClampedArray(40 * 40 * 4);

        for (let i = 0; i < 40 * 40; i++) {
            const right = i % 40 >= 20;

            data.set(right ? [0, 0, 255, 255] : [255, 0, 0, 255], i * 4);
        }

        const colours = alongLine(
            { data, width: 40, height: 40 },
            { x: 2, y: 5 },
            { x: 38, y: 35 },
            10,
        );

        expect(colours[0]).toEqual([255, 0, 0]);
        expect(colours[9]).toEqual([0, 0, 255]);
    });

    it('takes a piece of a picture where it lies', () => {
        const data = new Uint8ClampedArray(10 * 10 * 4).fill(200);
        const colours = alongLine(
            { data, width: 10, height: 10, left: 100, top: 50 },
            { x: 101, y: 55 },
            { x: 109, y: 55 },
            4,
        );

        expect(colours).toEqual(Array(4).fill([200, 200, 200]));
    });
});

describe('holding a reading steady', () => {
    it('holds what most frames agree on', () => {
        const steady = new Steady(5, 3);

        steady.add('a');
        steady.add('b');
        expect(steady.add('a')).toEqual({ key: 'a', steady: false });
        expect(steady.add('a')).toEqual({ key: 'a', steady: true });
    });
});

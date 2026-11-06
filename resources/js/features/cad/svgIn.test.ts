import { describe, expect, it } from 'vitest';
import { signedArea } from './outline';
import { opOf, readSvg, transformOf } from './svgIn';

const svg = (
    inside: string,
    size = 'width="100mm" height="50mm" viewBox="0 0 100 50"',
) =>
    `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" ${size}>${inside}</svg>`;

const box = (contour: [number, number][]) => {
    const xs = contour.map(([x]) => x);
    const ys = contour.map(([, y]) => y);

    return [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
    ].map((n) => Math.round(n * 100) / 100);
};

describe('an SVG brought in for the laser', () => {
    it('reads its shapes in millimetres, by what each is for', () => {
        const read = readSvg(
            svg(
                '<rect x="10" y="10" width="30" height="20" stroke="#ff0000" fill="none"/>' +
                    '<circle cx="70" cy="25" r="10" style="stroke:#0000ff;fill:none"/>' +
                    '<path d="M 5 45 h 10 v 3 h -10 z" fill="#000"/>',
            ),
        );
        const by = Object.fromEntries(
            read.map((one) => [one.op, one.outlines]),
        );

        expect(box(by.cut.closed[0])).toEqual([10, 10, 40, 30]);
        // A circle of 10 mm: its area (signedArea is twice it) within a percent of πr²
        expect(Math.abs(signedArea(by.score.closed[0])) / 2).toBeCloseTo(
            Math.PI * 100,
            -1,
        );
        expect(box(by.engrave.closed[0])).toEqual([5, 45, 15, 48]);
    });

    it('sizes by its width against its viewBox, and in inches or pixels too', () => {
        // 1 inch across a viewBox of 100: one unit is 0.254 mm
        const [inch] = readSvg(
            svg(
                '<rect x="0" y="0" width="100" height="50"/>',
                'width="1in" height="0.5in" viewBox="0 0 100 50"',
            ),
        );
        expect(box(inch.outlines.closed[0])).toEqual([0, 0, 25.4, 12.7]);

        // No size at all: pixels at 96 to the inch
        const [pixels] = readSvg(
            svg('<line x1="0" y1="0" x2="96" y2="0"/>', ''),
        );
        expect(box(pixels.outlines.open[0])).toEqual([0, 0, 25.4, 0]);
    });

    it('follows groups and shapes moved, scaled and turned, and leaves out what is only defined', () => {
        const [moved] = readSvg(
            svg(
                '<g transform="translate(20,5)"><g transform="scale(2)"><rect x="1" y="1" width="5" height="5" transform="rotate(90 3.5 3.5)"/></g></g>' +
                    '<defs><rect x="0" y="0" width="99" height="99"/></defs>',
            ),
        );

        expect(moved.outlines.closed).toHaveLength(1);
        expect(box(moved.outlines.closed[0])).toEqual([22, 7, 32, 17]);
        expect(transformOf('translate(3) scale(2)')).toEqual([
            2, 0, 0, 2, 3, 0,
        ]);
    });

    it('takes red as cut, blue as scored and a dark fill as engraved', () => {
        expect(opOf('red', 'none')).toBe('cut');
        expect(opOf('rgb(0, 0, 255)', 'none')).toBe('score');
        expect(opOf(undefined, '#111')).toBe('engrave');
        expect(opOf('#00aa00', 'none')).toBe('cut');
        expect(() => readSvg('<html></html>')).toThrow(
            'That isn’t an SVG file.',
        );
    });
});

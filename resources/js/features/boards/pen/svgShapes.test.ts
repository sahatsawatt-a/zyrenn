// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseTransform, svgShapes } from './svgShapes';

const svg = (
    body: string,
    attrs = 'width="200" height="100" viewBox="0 0 200 100"',
) => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;

describe('parseTransform', () => {
    it('reads a list of transforms, applied right to left', () => {
        expect(parseTransform('translate(10 20)')).toEqual([
            1, 0, 0, 1, 10, 20,
        ]);
        expect(parseTransform('translate(10,20) scale(2)')).toEqual([
            2, 0, 0, 2, 10, 20,
        ]);

        const [a, b, c, d, e, f] = parseTransform('rotate(90 50 50)');

        // A quarter turn round 50,50 takes 100,50 to 50,100
        expect(a * 100 + c * 50 + e).toBeCloseTo(50);
        expect(b * 100 + d * 50 + f).toBeCloseTo(100);
    });
});

describe('svgShapes', () => {
    it('is null for what is not an SVG', () => {
        expect(svgShapes('<html><body/></html>')).toBeNull();
        expect(svgShapes('<svg')).toBeNull();
    });

    it('makes each shape a path where it was drawn, with its colours', () => {
        const read = svgShapes(
            svg(
                '<rect x="10" y="20" width="50" height="30" fill="#e31b23"/>' +
                    '<circle cx="150" cy="50" r="25" fill="none" stroke="#0b2a5b" stroke-width="4"/>',
            ),
        )!;

        expect(read.width).toBe(200);
        expect(read.shapes).toHaveLength(2);

        const [rect, ring] = read.shapes;

        expect(rect).toMatchObject({
            kind: 'path',
            x: 10,
            y: 20,
            width: 50,
            height: 30,
            fill: '#e31b23',
        });
        expect(ring).toMatchObject({
            fill: 'transparent',
            stroke: '#0b2a5b',
            lineWidth: 4,
        });
        expect(ring.x).toBeCloseTo(125, 0);
        expect(ring.width).toBeCloseTo(50, 0);
    });

    it('follows groups, transforms and the viewBox to where things land', () => {
        const read = svgShapes(
            svg(
                '<g transform="translate(10 10)"><g transform="scale(2)"><rect width="5" height="5" fill="red"/></g></g>',
                'width="400" height="200" viewBox="0 0 200 100"',
            ),
        )!;

        // translate(10,10) then scale 2, all doubled by the viewBox
        expect(read.shapes[0]).toMatchObject({
            x: 20,
            y: 20,
            width: 20,
            height: 20,
        });
    });

    it('takes a look from classes and style, which wins over attributes', () => {
        const read = svgShapes(
            svg(
                '<style>.cls-1{fill:#f7941d;}.cls-2{fill:#1f6fe0}</style>' +
                    '<path class="cls-1" d="M0 0 L10 0 L10 10 Z"/>' +
                    '<path class="cls-2" fill="#000" style="fill:#0b3a8c; opacity:.5" d="M0 0 L10 0 L10 10 Z"/>',
            ),
        )!;

        expect(read.shapes[0].fill).toBe('#f7941d');
        expect(read.shapes[1]).toMatchObject({ fill: '#0b3a8c', opacity: 0.5 });
    });

    it('brings a straight fade in as stops at an angle, and a radial one as radial', () => {
        const read = svgShapes(
            svg(
                '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c8102e"/><stop offset="100%" style="stop-color:#ffc20e"/></linearGradient>' +
                    '<radialGradient id="r" href="#g"/></defs>' +
                    '<rect width="10" height="10" fill="url(#g)"/><rect width="10" height="10" fill="url(&quot;#r&quot;)"/>',
            ),
        )!;

        expect(read.shapes[0]).toMatchObject({
            gradientAngle: 90,
            gradientStops: [
                { at: 0, color: '#c8102e' },
                { at: 1, color: '#ffc20e' },
            ],
        });
        expect(read.shapes[1]).toMatchObject({ gradientType: 'radial' });
        expect(read.shapes[1].gradientStops).toHaveLength(2);
    });

    it('draws a line or a polyline unfilled, and a polygon closed', () => {
        const read = svgShapes(
            svg(
                '<polyline points="0,0 10,10 20,0" stroke="#000"/><polygon points="0,0 10,10 20,0" fill="#333"/>',
            ),
        )!;

        expect(read.shapes[0].fill).toBe('transparent');
        expect(read.shapes[1].d).toMatch(/Z$/);
    });

    it('brings words in as text, and counts what it leaves out', () => {
        const read = svgShapes(
            svg(
                '<text x="100" y="50" font-size="20" fill="#0b2a5b" text-anchor="middle">STORAGE  SPACE</text>' +
                    '<image href="a.png" width="10" height="10"/><foreignObject/>',
            ),
        )!;

        expect(read.shapes[0]).toMatchObject({
            kind: 'text',
            text: 'STORAGE SPACE',
            fontSize: 20,
            color: '#0b2a5b',
            align: 'center',
        });
        expect(read.skipped).toBe(2);
    });

    it('puts a <use> of a symbol where it is used', () => {
        const read = svgShapes(
            svg(
                '<defs><symbol id="box"><rect width="4" height="4"/></symbol></defs><use href="#box" x="30" y="40"/>',
            ),
        )!;

        expect(read.shapes[0]).toMatchObject({ x: 30, y: 40, width: 4 });
    });
});

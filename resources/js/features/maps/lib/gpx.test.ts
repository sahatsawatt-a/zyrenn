import { describe, expect, it } from 'vitest';
import { tripToGpx } from './gpx';

const gpx = tripToGpx(
    'Shanghai & Suzhou',
    [
        {
            name: 'Day 1',
            date: '2026-11-16',
            stops: [
                {
                    name: 'The Bund',
                    lat: 31.239,
                    lng: 121.4876,
                    note: 'Sunset <best>',
                },
                { name: 'Yu Garden', lat: 31.2272, lng: 121.4921 },
            ],
            lines: [
                [
                    [121.4876, 31.239],
                    [121.49, 31.233],
                    [121.4921, 31.2272],
                ],
                [[121.5, 31.2]],
            ],
        },
        { name: 'Day 2', date: '2026-11-17', stops: [], lines: [] },
    ],
    [
        {
            name: 'Pudong Airport',
            lat: 31.1434,
            lng: 121.8052,
            type: 'Airport',
        },
        {
            name: 'Pudong Airport',
            lat: 31.1434,
            lng: 121.8052,
            type: 'Airport',
        },
    ],
);

describe('a trip as a GPS file', () => {
    it('is GPX 1.1 with the trip as its name', () => {
        expect(gpx).toMatch(
            /^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1"/,
        );
        expect(gpx).toContain(
            '<metadata><name>Shanghai &amp; Suzhou</name></metadata>',
        );
        expect(gpx.trim().endsWith('</gpx>')).toBe(true);
    });

    it('has each stop as a waypoint of its day, and an airport once', () => {
        expect(gpx.match(/<wpt /g)).toHaveLength(3);
        expect(gpx).toContain('<wpt lat="31.239" lon="121.4876">');
        expect(gpx).toContain('<type>Day 1 · 2026-11-16</type>');
        expect(gpx).toContain('<desc>Sunset &lt;best&gt;</desc>');
    });

    it('has each routed day as a track, a point too few left out', () => {
        expect(gpx.match(/<trk>/g)).toHaveLength(1);
        expect(gpx.match(/<trkseg>/g)).toHaveLength(1);
        expect(gpx.match(/<trkpt /g)).toHaveLength(3);
        expect(gpx).toContain('<trkpt lat="31.233" lon="121.49"/>');
    });
});

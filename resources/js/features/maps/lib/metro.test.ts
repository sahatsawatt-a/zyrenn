import { describe, expect, it } from 'vitest';
import type { MetroRoute } from './metro';
import { linesIn, routeFeatures } from './metro';

describe('linesIn', () => {
    it('reads the lines a note says it takes, and not the other way it offers', () => {
        expect(
            linesIn(
                'Line 13 from Fengzhuang, change at Hanzhong Road to Line 12, 2 stops to Tiantong Road, exit 3',
            ),
        ).toEqual(['13', '12']);
        expect(
            linesIn(
                'Tiantong Road (Line 12) → Hanzhong Road → Line 13 to Fengzhuang; or East Nanjing Road (Line 2/10) after a walk',
            ),
        ).toEqual(['12', '13']);
        // Our own words for a way
        expect(
            linesIn(
                'Line 13 from Fengzhuang towards Zhangjiang Road, 7 stops; change at West Nanjing Road to Line 2 towards Pudong, 2 stops; get off at East Nanjing Road, exit 6',
            ),
        ).toEqual(['13', '2']);
        expect(
            linesIn(
                'Line 3 from A towards B, 1 stop; walk to C; Line 4 towards D, 2 stops',
            ),
        ).toEqual(['3', '4']);
        expect(linesIn('Line 13, 9 stops; change to Line 2')).toEqual([
            '13',
            '2',
        ]);
        expect(linesIn('Line 13; Line 2 is slower')).toEqual(['13']);
        expect(linesIn('line 2, then line 2 again')).toEqual(['2']);
        expect(linesIn('DiDi from the door, 55 min')).toEqual([]);
    });
});

describe('routeFeatures', () => {
    const station = { id: 's', name: 'East Nanjing Road', local: null };
    const route = {
        state: 'ready',
        minutes: 10,
        walk_minutes: 30,
        legs: [
            {
                steps: [
                    {
                        kind: 'walk',
                        minutes: 8,
                        metres: 600,
                        station,
                        exit: '6',
                        to_station: false,
                        // Platform, exit, two corners, the place
                        line: [
                            [0, 0],
                            [0, 2],
                            [1, 2],
                            [1, 3],
                            [2, 3],
                        ],
                        street: [1, 4],
                    },
                ],
            },
        ],
    } as unknown as MetroRoute;

    it('draws a walk on the streets apart from its part in the station', () => {
        expect(
            routeFeatures(route).map((one) => [
                one.properties?.inside,
                (one.geometry as GeoJSON.LineString).coordinates,
            ]),
        ).toEqual([
            [
                true,
                [
                    [0, 0],
                    [0, 2],
                ],
            ],
            [
                false,
                [
                    [0, 2],
                    [1, 2],
                    [1, 3],
                    [2, 3],
                ],
            ],
        ]);
    });
});

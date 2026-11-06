import { describe, expect, it } from 'vitest';
import { escaped, folded, stamp, tripCalendar } from './calendar';
import type { Row, TripContent, TripStop } from './trip';

const place = (id: string, name: string, extra: Partial<TripStop> = {}) =>
    ({
        id,
        name,
        address: 'Huangpu, Shanghai',
        kind: 'place',
        lat: 31.2304,
        lng: 121.4737,
        minutes: 60,
        cost: 0,
        note: '',
        ...extra,
    }) as TripStop;

const bund = place('s1', 'The Bund', {
    cost: 40,
    note: 'Sunset; bring a jacket',
});
const rest = place('s2', 'Rest', { rest: 'here' });
const hotel = place('h1', 'Hotel, Jing’an');
const airport = place('a1', 'Pudong Airport');

const trip: TripContent = {
    startDate: '2026-11-16',
    currency: '¥',
    arrival: {
        airport,
        at: '2026-11-16T09:10',
        clearMinutes: 60,
        restMinutes: 0,
    },
    departure: { airport, at: '2026-11-17T23:30', earlyMinutes: 180 },
    stays: [
        {
            id: 'st1',
            place: hotel,
            checkIn: '2026-11-16T14:00',
            checkOut: '2026-11-17T12:00',
            cost: 900,
        },
    ],
    fromHotel: true,
    days: [],
};

const stop = (s: TripStop, arrive: string, leave: string): Row => ({
    kind: 'stop',
    stop: s,
    index: 0,
    number: 1,
    arrive,
    leave,
    problem: null,
});

const ics = tripCalendar(
    'Shanghai, 2 days',
    trip,
    [
        {
            date: '2026-11-16',
            rows: [stop(bund, '17:00', '18:30'), stop(rest, '18:30', '19:00')],
        },
        {
            date: '2026-11-17',
            rows: [stop(place('s3', 'Night market'), '23:20', '00:40 +1')],
        },
    ],
    '20261106T000000Z',
);
const unfolded = ics.replace(/\r\n /g, '');
const events = unfolded.split('BEGIN:VEVENT').slice(1);
const field = (event: string, name: string) =>
    new RegExp(`^${name}[:;](.*)$`, 'm').exec(event)?.[1]?.replace(/\r$/, '');

describe('a trip as a calendar file', () => {
    it('is a calendar with CRLF lines', () => {
        expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
        expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
        expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
    });

    it('has the landing, the hotel, each sight and the flight out, not rests', () => {
        expect(events.map((one) => field(one, 'SUMMARY'))).toEqual([
            'Land at Pudong Airport',
            'Stay at Hotel\\, Jing’an',
            'The Bund',
            'Night market',
            'Flight from Pudong Airport',
        ]);
    });

    it('puts each at its own local time, past midnight on the next day', () => {
        const [land, stay, sight, late, fly] = events;

        expect([field(land, 'DTSTART'), field(land, 'DTEND')]).toEqual([
            '20261116T091000',
            '20261116T101000',
        ]);
        expect([field(stay, 'DTSTART'), field(stay, 'DTEND')]).toEqual([
            '20261116T140000',
            '20261117T120000',
        ]);
        expect([field(sight, 'DTSTART'), field(sight, 'DTEND')]).toEqual([
            '20261116T170000',
            '20261116T183000',
        ]);
        expect(field(late, 'DTEND')).toBe('20261118T004000');
        expect([field(fly, 'DTSTART'), field(fly, 'DTEND')]).toEqual([
            '20261117T203000',
            '20261117T233000',
        ]);
    });

    it('says where, with the map point, and what to know', () => {
        const sight = events[2];

        expect(field(sight, 'LOCATION')).toBe(
            'The Bund\\, Huangpu\\, Shanghai',
        );
        expect(field(sight, 'GEO')).toBe('31.230400;121.473700');
        expect(field(sight, 'DESCRIPTION')).toBe(
            String.raw`Sunset\; bring a jacket\n¥40`,
        );
    });

    it('folds long lines at 75 bytes without breaking a character', () => {
        const long = folded(`DESCRIPTION:${'ทะเลสาบ '.repeat(20)}`);
        const encoder = new TextEncoder();

        for (const line of long.split('\r\n')) {
            expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
        }

        expect(long.replace(/\r\n /g, '')).toBe(
            `DESCRIPTION:${'ทะเลสาบ '.repeat(20)}`,
        );
    });

    it("keeps one trip's events apart from another's", () => {
        const twice = (key: string) =>
            tripCalendar('Again', trip, [], '20261106T000000Z', key)
                .split('\r\n')
                .filter((line) => line.startsWith('UID:'));

        expect(twice('k3x9m2p7qa')[0]).toMatch(/-k3x9m2p7qa@zyrenn$/);
        expect(twice('k3x9m2p7qa')).not.toEqual(twice('b8n4t6w2zc'));
    });

    it('stamps and escapes as the standard says', () => {
        expect(stamp('2026-12-31', '00:15 +1')).toBe('20270101T001500');
        expect(escaped('a\\b;c,d\ne')).toBe(String.raw`a\\b\;c\,d\ne`);
    });
});

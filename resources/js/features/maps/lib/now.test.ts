import { describe, expect, it } from 'vitest';
import { nowIn, nowWords } from './now';
import type { Row } from './trip';

const place = (name: string) => ({ name, lat: 0, lng: 0 });
const leg = (to: string, leaves: number, takes: number | null) =>
    ({
        kind: 'leg',
        from: place('A'),
        to: place(to),
        transfer: false,
        key: to,
        since: leaves,
        leaves,
        takes,
    }) as unknown as Row;
const stop = (name: string, arrive: string, leave: string) =>
    ({ kind: 'stop', stop: place(name), arrive, leave }) as unknown as Row;

const rows = [
    leg('the market', 1028, 52),
    stop('the market', '18:00', '20:30'),
    leg('the bar', 1230, 15),
    stop('the bar', '20:45', '00:30 +1'),
];
const said = (minute: number) => {
    const now = nowIn(rows, minute);

    return now && Object.values(nowWords(now, () => 'metro')).join(' | ');
};

describe('nowIn', () => {
    it('says when to leave next, where one is, and on the way', () => {
        expect(said(900)).toBe(
            'Leave 17:08 for the market | Metro 52 min · in 2 h 8 min',
        );
        expect(said(1040)).toBe(
            'On the way to the market | Metro 52 min · there 18:00',
        );
        expect(said(1100)).toBe('At the market | until 20:30');
        expect(said(1231)).toBe(
            'On the way to the bar | Metro 15 min · there 20:45',
        );
    });

    it('goes on past midnight, and is over after the last', () => {
        expect(said(1445)).toMatch(/^At the bar/);
        expect(said(1471)).toBeNull();
        expect(nowIn([], 600)).toBeNull();
        // A way still being worked out has no time to leave
        expect(nowIn([leg('x', 600, null)], 500)).toBeNull();
    });
});

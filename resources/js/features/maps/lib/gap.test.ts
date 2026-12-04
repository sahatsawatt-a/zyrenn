import { describe, expect, it } from 'vitest';
import { gapOf, gapWords, setOff } from './gap';

const at = (time: string) => {
    const [hours, minutes] = time.split(':').map(Number);

    return hours * 60 + minutes;
};

describe('a booking', () => {
    const booked = { kind: 'booking' as const, from: at('18:00') };
    const market = { ...booked, until: at('21:30') };

    it('reached hours before it says how early, and when to leave instead', () => {
        expect(gapWords(gapOf(market, at('09:47'), 47))).toEqual({
            tone: 'wait',
            due: 'Booked 18:00–21:30',
            gap: '8 h 13 min early',
            there: 'There at 09:47',
            leave: 'Leave by 17:13 to be there at 18:00',
        });
    });

    it('reached a little before it is on time: nothing to change', () => {
        expect(gapWords(gapOf(booked, at('17:50'), 20))).toMatchObject({
            tone: 'ok',
            due: 'Booked for 18:00',
            gap: '10 min early',
            leave: '',
        });
        expect(gapWords(gapOf(booked, at('17:59') + 0.7, 20)).gap).toBe(
            'On time',
        );
    });

    it('that is a while can be come to until it ends, and is late after', () => {
        expect(gapWords(gapOf(market, at('18:40'), 30))).toMatchObject({
            tone: 'ok',
            gap: 'In time, 2 h 50 min left',
        });
        expect(gapWords(gapOf(market, at('21:50'), 30))).toMatchObject({
            tone: 'late',
            gap: '20 min late',
        });
        expect(gapWords(gapOf(booked, at('18:40'), 30))).toMatchObject({
            tone: 'late',
            gap: '40 min late',
            leave: 'Leave by 17:30 to be on time',
        });
    });

    it('whose way isn’t known yet makes nothing up', () => {
        expect(gapWords(gapOf(market, null, null))).toMatchObject({
            due: 'Booked 18:00–21:30',
            gap: '',
            there: '',
            leave: '',
        });
    });
});

describe('a check-in and a flight', () => {
    it('say the same of the gap, each in its own words', () => {
        expect(
            gapWords(
                gapOf({ kind: 'check-in', from: at('14:00') }, at('11:30'), 60),
            ),
        ).toMatchObject({
            tone: 'wait',
            due: 'Check-in from 14:00',
            gap: '2 h 30 min early',
            leave: 'Ask to leave your bags till then',
        });
        const flight = { kind: 'airport' as const, from: at('09:00') };
        expect(gapWords(gapOf(flight, at('08:10'), 70))).toMatchObject({
            tone: 'ok',
            gap: '50 min to spare',
            leave: 'Leave by 07:50 at the latest',
        });
        expect(gapWords(gapOf(flight, at('09:20'), 70))).toMatchObject({
            tone: 'late',
            gap: '20 min late',
        });
    });
});

describe('setOff', () => {
    const due = { kind: 'booking' as const, from: at('18:00') };

    it('leaves in time for a booking hours on, free until then', () => {
        expect(setOff(at('09:00'), 47, due)).toEqual({
            leaves: at('17:13'),
            takes: 47,
            free: 8 * 60 + 13,
        });
    });

    it('leaves at once for one that is soon, or late, or none', () => {
        for (const [since, to] of [
            [at('17:05'), due],
            [at('17:40'), due],
            [at('09:00'), undefined],
            // Bags can be left before check-in, and an hour before flying is no time off
            [at('09:00'), { kind: 'check-in' as const, from: at('14:00') }],
            [at('09:00'), { kind: 'airport' as const, from: at('10:40') }],
        ] as const) {
            expect(setOff(since, 47, to)).toEqual({
                leaves: since,
                takes: 47,
                free: 0,
            });
        }
    });

    it('is on time for it then, whatever is left of it', () => {
        expect(
            gapWords(gapOf({ ...due, until: at('21:30') }, at('18:00'), 47)),
        ).toMatchObject({ tone: 'ok', gap: 'On time' });
    });
});

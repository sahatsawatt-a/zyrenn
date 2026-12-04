import { describe, expect, it } from 'vitest';
import { chooseWay, waysOf } from './ways';

const taxi = { mode: 'taxi' as const, minutes: 55, cost: 150, note: 'DiDi' };
const found = {
    metro: [{ minutes: 47, note: 'Line 13 to Line 11' }],
    taxi: [{ minutes: 35, km: 22 }],
    walk: [{ minutes: 260, km: 20 }],
};
const brief = (ways: ReturnType<typeof waysOf>) =>
    ways.map((way) => [way.mode, way.minutes, way.chosen, way.quickest]);

describe('waysOf', () => {
    it('puts them side by side, the quickest first, the day’s own chosen', () => {
        const leg = {
            since: 660,
            transfer: false,
            leg: { km: 2, seconds: 1500 },
        };

        expect(
            brief(
                waysOf(leg, 'pedestrian', { ...found, taxi: [{ minutes: 9 }] }),
            ),
        ).toEqual([
            ['taxi', 14, false, true],
            ['walk', 25, true, false],
            ['metro', 47, false, false],
        ]);
    });

    it('takes what was typed in over what is worked out, and offers no walk of hours', () => {
        const leg = {
            since: 660,
            transfer: false,
            manual: {
                ...taxi,
                others: [{ ...taxi, mode: 'bus' as const, minutes: 90 }],
            },
        };
        const ways = waysOf(leg, 'pedestrian', found);

        expect(brief(ways)).toEqual([
            ['metro', 47, false, true],
            ['taxi', 55, true, false],
            ['bus', 90, false, false],
        ]);
        expect(ways[1]).toMatchObject({ cost: 150, note: 'DiDi', kept: true });
    });

    it('rides to the airport by car with nothing chosen', () => {
        const leg = {
            since: 660,
            transfer: true,
            leg: { km: 40, seconds: 3000 },
        };

        expect(brief(waysOf(leg, 'pedestrian', {}))).toEqual([
            ['taxi', 55, true, false],
        ]);
    });
});

describe('waysOf, by more than one metro route', () => {
    const typed = {
        mode: 'metro' as const,
        minutes: 47,
        cost: 5,
        note: 'Line 13, change to Line 12, exit 3',
    };
    const said = { rides: [], out: 'Tiantong Road', exit: '3', walk: 14 };
    const metros = {
        metro: [
            { minutes: 52, note: 'Line 13 to A, Line 2 to B; exit 6' },
            {
                minutes: 54,
                note: 'Line 13 to C, Line 12 to D; exit 3',
                metro: said,
            },
        ],
    };
    const leg = { since: 660, transfer: false, manual: typed };

    it('offers each, the one typed in standing in for ours by its lines', () => {
        const ways = waysOf(leg, 'pedestrian', metros);

        expect(brief(ways)).toEqual([
            ['metro', 47, true, false],
            ['metro', 52, false, false],
        ]);
        // With what we know of it, and our own time for it: not the quickest by that
        expect(ways[0]).toMatchObject({ metro: said, reckoned: 54, cost: 5 });
    });

    it('goes by another, and back to the one typed in', () => {
        const other = waysOf(leg, 'pedestrian', metros)[1];
        const now = chooseWay(typed, other, 'walk')!;
        expect(now).toEqual({
            mode: 'metro',
            minutes: 52,
            cost: 0,
            note: 'Line 13 to A, Line 2 to B; exit 6',
            others: [typed],
        });

        const ways = waysOf({ ...leg, manual: now }, 'pedestrian', metros);
        expect(brief(ways)).toEqual([
            ['metro', 47, false, false],
            ['metro', 52, true, false],
        ]);
        expect(chooseWay(now, ways[0], 'walk')).toMatchObject(typed);
    });
});

describe('waysOf, with a booking hours on', () => {
    it('says when to set off by each, to be there for it', () => {
        const leg = {
            since: 540,
            transfer: false,
            manual: { ...taxi, mode: 'metro' as const, minutes: 47 },
        };
        const due = { kind: 'booking' as const, from: 1080 };
        const ways = waysOf(
            leg,
            'pedestrian',
            { taxi: [{ minutes: 34, km: 17 }] },
            'wednesday',
            due,
        );

        // The taxi through the rush: 53 minutes of it, not 39
        expect(
            ways.map((way) => [way.mode, way.minutes, way.leaves, way.waits]),
        ).toEqual([
            ['metro', 47, 1033, true],
            ['taxi', 53, 1027, true],
        ]);
    });
});

describe('chooseWay', () => {
    const metro = {
        mode: 'metro' as const,
        minutes: 47,
        cost: 0,
        note: 'Line 13',
    };

    it('keeps what was typed in for the others, there and back', () => {
        const byMetro = chooseWay(taxi, metro, 'walk');
        expect(byMetro).toEqual({ ...metro, others: [taxi] });

        const back = chooseWay(byMetro!, taxi, 'walk');
        expect(back).toEqual({ ...taxi, others: [metro] });
    });

    it('is the router’s again for the day’s own way, with nothing to keep', () => {
        const walk = { mode: 'walk' as const, minutes: 25, cost: 0, note: '' };

        expect(chooseWay(undefined, walk, 'walk')).toBeNull();
        expect(chooseWay(walk, walk, 'walk')).toBeNull();
        expect(chooseWay(taxi, walk, 'walk')).toEqual({
            ...walk,
            others: [taxi],
        });
    });
});
